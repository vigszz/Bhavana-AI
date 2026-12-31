"""Anonymous demo quotas. Reserve before calling a provider, including on failures."""

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time
from collections import OrderedDict
from contextlib import closing
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock

import httpx
from fastapi import HTTPException

DB = Path(__file__).with_name("usage.sqlite3")
COOKIE = "bhavana_visitor"
visitor = ContextVar("visitor")
# Per-browser daily limits and configurable estimated cost reserves in cents.
FEATURES = {
    "analysis": ("DAILY_ANALYSES", 10, 3, "GPT analyses"),
    "audio": ("DAILY_RECORDINGS", 5, 1, "recordings"),
    "speech": ("DAILY_PLAYBACKS", 5, 5, "AI playbacks"),
    "rewrite": ("DAILY_REWRITES", 5, 3, "rewrites"),
}
RESET = "Resets at 05:30 IST."
BUSY = "Paid features are temporarily unavailable. You can still use MiniLM."


def public():
    return os.getenv("BHAVANA_PUBLIC", "").lower() in {"true", "1"}


def setting(name, default):
    value = int(os.getenv(name, str(default)))
    if not 0 <= value <= 10_000_000:
        raise ValueError(name)
    return value


# Sign anonymous cookies with a separate domain from quota identifiers.
# Local single-process demos without a configured secret use a temporary key.
_local_key = secrets.token_bytes(32)


def sign_visitor(nonce):
    key = os.getenv("BHAVANA_VISITOR_SECRET", "").encode() or _local_key
    day = datetime.now(timezone.utc).date().isoformat()
    tag = hmac.digest(key, f"visitor:{day}:{nonce}".encode(), "sha256").hex()
    return nonce + "." + tag


def identify(request):
    token = request.cookies.get(COOKIE, "")
    host = request.client.host if request.client else "unknown"
    if os.getenv("VERCEL") == "1":
        host = (
            request.headers.get("x-vercel-forwarded-for", "unknown")
            .split(",")[0]
            .strip()
        )
    if not (
        re.fullmatch(r"[a-f0-9]{48}\.[a-f0-9]{64}", token)
        and hmac.compare_digest(token, sign_visitor(token[:48]))
    ):
        # Direct API clients without a cookie share one network allowance.
        token = (
            sign_visitor(secrets.token_hex(24))
            if request.url.path in ("/", "/usage")
            else "api:" + host
        )
    return token, host


# Bound memory even if the shared counter service is offline. This protects
# free inference, audio decoding and usage reads independently of paid quotas.
_buckets = OrderedDict()
_lock = Lock()


def throttle(host, group):
    key = (int(time.time() // 60), hash(host), group)
    with _lock:
        count = _buckets.get(key, 0) + 1
        _buckets[key] = count
        if len(_buckets) > 4096:
            _buckets.popitem(last=False)
    return count <= (12 if group == "audio" else 60)


@dataclass(frozen=True)
class Counter:
    key: str
    amount: int
    limit: int
    message: str


def sqlite_counters(rows, expiry, now):
    with closing(sqlite3.connect(DB, timeout=3)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute(
            "CREATE TABLE IF NOT EXISTS counters(k TEXT PRIMARY KEY, n INTEGER, expires INTEGER)"
        )
        db.execute("DELETE FROM counters WHERE expires <= ?", (now,))
        values = []
        for row in rows:
            previous = db.execute(
                "SELECT n FROM counters WHERE k=?", (row.key,)
            ).fetchone()
            n = (previous[0] if previous else 0) + row.amount
            if row.amount and n > row.limit:
                raise HTTPException(429, row.message)
            values.append(n)
        db.executemany(
            "INSERT OR REPLACE INTO counters VALUES(?,?,?)",
            [(row.key, n, expiry) for row, n in zip(rows, values) if row.amount],
        )
        return values


# All keys share a Redis hash slot. Test every counter before any mutation.
SCRIPT = """
local values = {}
for i,key in ipairs(KEYS) do
  local amount = tonumber(ARGV[2*i])
  values[i] = tonumber(redis.call('GET', key) or '0') + amount
  if amount > 0 and values[i] > tonumber(ARGV[2*i+1]) then return -i end
end
for i,key in ipairs(KEYS) do
  if tonumber(ARGV[2*i]) > 0 then
    redis.call('SET',key,values[i],'EXAT',ARGV[1])
  end
end
return values
"""


def redis_counters(rows, expiry, url, token):
    if not url.startswith("https://") or not token:
        raise ValueError("Missing shared storage configuration")
    command = ["EVAL", SCRIPT, len(rows), *(r.key for r in rows), expiry]
    for r in rows:
        command.extend((r.amount, r.limit))
    response = httpx.post(
        url.rstrip("/"),
        json=command,
        headers={"Authorization": "Bearer " + token},
        timeout=3,
    )
    response.raise_for_status()
    result = response.json()["result"]
    if type(result) is int and -len(rows) <= result < 0:
        raise HTTPException(429, rows[-result - 1].message)
    if (
        not isinstance(result, list)
        or len(result) != len(rows)
        or not all(type(n) is int and n >= 0 for n in result)
    ):
        raise ValueError("Invalid quota response")
    return result


def meter(kind=None):
    try:
        return _meter(kind, datetime.now(timezone.utc))
    except HTTPException:
        raise
    except Exception:
        # Never retry a paid call against a different store.
        raise HTTPException(503, BUSY) from None


def _meter(kind, now):
    token, host = visitor.get()
    day = now.date().isoformat()
    timestamp = int(now.timestamp())
    expiry = (timestamp // 86400 + 1) * 86400
    url = os.getenv("UPSTASH_REDIS_REST_URL", "")
    auth = os.getenv("UPSTASH_REDIS_REST_TOKEN", "")
    # Vercel Marketplace supplies the KV_* pair. Never mix two stores' credentials.
    if not (url or auth) and os.getenv("VERCEL") == "1":
        url = os.getenv("KV_REST_API_URL", "")
        auth = os.getenv("KV_REST_API_TOKEN", "")
    shared = bool(url or auth or os.getenv("VERCEL") == "1")
    salt = os.getenv("BHAVANA_VISITOR_SECRET", "")
    if shared and len(salt) < 32:
        raise ValueError("Set a stable visitor secret")
    if not salt:
        # The local SQLite edition needs a stable random salt across restarts.
        with closing(sqlite3.connect(DB, timeout=3)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS demo_salt(id INTEGER PRIMARY KEY, salt TEXT)"
            )
            db.execute(
                "INSERT OR IGNORE INTO demo_salt VALUES(1,?)", (secrets.token_hex(32),)
            )
            salt = db.execute("SELECT salt FROM demo_salt WHERE id=1").fetchone()[0]

    def digest(value):
        return hmac.new(
            salt.encode(), (day + ":" + value).encode(), hashlib.sha256
        ).hexdigest()[:32]

    root = "bhavana:{demo}:" + day + ":"
    user = root + "user:" + digest(token) + ":"
    network = root + "network:" + digest(host)
    daily = setting("DAILY_CALLS", 100)
    budget = setting("DAILY_BUDGET_CENTS", 100)
    cost = 0
    if kind is not None:
        cost = setting("RESERVE_" + kind.upper() + "_CENTS", FEATURES[kind][2])
        if not cost:
            raise ValueError("Invalid reserve")
    attempt = int(kind is not None)
    rows = [
        Counter(
            root + "paid",
            attempt,
            daily,
            "Today's shared demo limit is reached. " + RESET,
        ),
        Counter(root + "budget", cost, budget, "Today's demo budget is used. " + RESET),
        Counter(
            network,
            attempt,
            setting("NETWORK_DAILY_CALLS", 40),
            "Daily network limit reached. " + RESET,
        ),
        Counter(
            network + ":" + str(timestamp // 60),
            attempt,
            setting("CALLS_PER_MINUTE", 5),
            "Please wait a minute before trying again.",
        ),
    ]
    for name, (env, default, _, label) in FEATURES.items():
        rows.append(
            Counter(
                user + name,
                int(kind == name),
                setting(env, default),
                f"Today's allowance for {label} is used. " + RESET,
            )
        )
    counts = (
        redis_counters(rows, expiry, url, auth)
        if shared
        else sqlite_counters(rows, expiry, timestamp)
    )
    if kind:
        return
    # A feature can exceed the remaining reserve before the total hits the cap.
    remaining = budget - counts[1]
    return {
        "retry_after": 60 - timestamp % 60 if counts[3] >= rows[3].limit else 0,
        "network_limit_reached": counts[2] >= rows[2].limit,
        "analysis_budget_low": remaining < setting("RESERVE_ANALYSIS_CENTS", FEATURES["analysis"][2]),
        "public": True,
        "day": day,
        "shared_limit_reached": counts[0] >= daily
        or counts[1] >= budget
        or counts[2] >= rows[2].limit,
        "features": {
            name: {"used": n, "limit": row.limit}
            for name, row, n in zip(FEATURES, rows[4:], counts[4:])
        },
    }
