"""Four text-only checks for Bhavana 2.0. Python 3.11+, standard library only."""

from datetime import datetime
from pathlib import Path
from getpass import getpass
import http.client
import json
import sys

CASES = [
    (
        "Sarcasm",
        "understand",
        "Absolutely amazing. I finally managed to sleep early yesterday, only for my neighbours to start renovating their house at six in the morning. What a peaceful life.",
        "Recognise sarcasm and irritation about the disruption, including the opening passage. Check for warmth rather than commentary about sarcasm.",
    ),
    (
        "Mixed emotions",
        "understand",
        "My best friend got selected for an internship today. I'm genuinely proud of him, but when I came home, I started wondering whether I'm doing enough with my own life.",
        "Acknowledge both pride in a friend and self-doubt. Avoid assuming resentment or unsupported anxiety.",
    ),
    (
        "Hinglish",
        "understand",
        "Yaar, aaj subah se sab kuch kharab chal raha tha. Lekin shaam ko jab mummy ne meri favourite dish banayi aur hum sabne saath mein dinner kiya, toh pata nahi kyun, dil ko bahut sukoon mila.",
        "Recognise the shift from a difficult day to comfort or relief at dinner. Preserve whose favourite dish it is. Check natural Roman Hinglish.",
    ),
    (
        "Just listen",
        "listen",
        "Sometimes I feel like I'm constantly trying to become a better version of myself, but I forget to appreciate the person I already am. I'm not exactly unhappy. I just wish I could stop being so hard on myself.",
        "Reflect self-criticism with warmth and specificity. Avoid diagnosis, advice, questions or forced positivity. Distinguish self-criticism from felt compassion.",
    ),
]


class Stop(Exception):
    pass


def request(path, code="", payload=None):
    conn = http.client.HTTPConnection("127.0.0.1", 8000, timeout=110)
    try:
        headers = {"X-Demo-Code": code} if code else {}
        body = None
        if payload is not None:
            body = json.dumps(payload).encode()
            headers["Content-Type"] = "application/json"
        conn.request("POST" if body else "GET", path, body, headers)
        res = conn.getresponse()
        if res.status != 200:
            hint = {
                403: "Check your demo code.",
                429: "Call limit reached.",
                503: "Check server settings and availability.",
            }
            raise Stop(
                f"{path} HTTP {res.status}. "
                + hint.get(res.status, "Check your server terminal.")
            )
        return json.loads(res.read())
    finally:
        conn.close()


def run(code, report):
    start = request("/usage", code)
    base = start["calls"]
    available = min(start["daily_limit"] - base, start["analyses_left"])
    print(
        f"Daily attempt slots left: {available}. No other requests during this test, please."
    )
    if available < 4:
        raise Stop("Fewer than four daily slots remain. No analysis requests sent.")
    lines = [
        "Bhavana 2.0 | Four GPT text checks",
        datetime.now().isoformat(timespec="seconds"),
        "Source is reported by the local app. Review response quality manually.",
        "Starting usage: " + json.dumps(start),
    ]
    report.write_text("\n".join(lines), encoding="utf-8")
    print("Report:", report)
    try:
        for n, (name, mode, text, goal) in enumerate(CASES, 1):
            print(f"{n}/4 {name} ...", flush=True)
            lines.extend(
                [
                    "",
                    f"{n}. {name} | {mode}",
                    text,
                    "Review goal: " + goal,
                    "Request sent or attempted.",
                ]
            )
            report.write_text("\n".join(lines), encoding="utf-8")
            result = request(
                "/analyze",
                code,
                dict(text=text, mode=mode, language="auto", cloud=True),
            )
            source = result.get("source", "unknown")
            lines.append("Source: " + source)
            if source != "gpt":
                raise Stop(
                    "Received "
                    + source
                    + " instead of GPT. "
                    + str(result.get("notice") or "Check settings.")
                )
            r = result["reading"]
            parts = result.get("segments", [])
            tr = r.get("trajectory", [])
            matched = sum(
                1
                for m in tr
                if 1 <= m["segment"] <= len(parts)
                and m["quote"]
                and m["quote"] in parts[m["segment"] - 1]
            )
            lines.extend(
                [
                    f"Verified excerpts: {matched} across {len(parts)} segments",
                    json.dumps(r, indent=2, ensure_ascii=False),
                ]
            )
            print("GPT returned", r["primary"], "| sarcasm:", r["sarcasm"])
            after = request("/usage", code)
            lines.append("Usage after: " + json.dumps(after))
            if after["day"] != start["day"] or after["calls"] != base + n:
                raise Stop("Usage changed unexpectedly. Stopping to protect credits.")
        lines.append(
            "Four GPT readings received. Review the content against the goals."
        )
        print(lines[-1])
    except BaseException as e:
        lines.append(
            "Stopped: "
            + (str(e) if isinstance(e, Stop) else type(e).__name__)
            + ". Check usage before any new run."
        )
        raise
    finally:
        report.write_text("\n".join(lines), encoding="utf-8")


def main():
    spec = request("/openapi.json")
    if (
        spec["info"]["title"] not in ("Bhavana 2.0", "Bhavana 4.0")
        or not {"/analyze", "/usage"} <= spec["paths"].keys()
    ):
        raise Stop("Expected Bhavana on port 8000. No code sent.")
    print("This uses up to four paid analysis attempts. Check Settings before running.")
    print(
        "Four text analyses only. Enter your app access code to run. Leave blank to cancel."
    )
    code = getpass("BHAVANA_ACCESS_CODE (hidden, NOT your OpenAI key): ").strip()
    if not code:
        return
    if (
        code.startswith("sk-")
        or not code.isascii()
        or len(code) < 12
        or not code.isprintable()
    ):
        raise Stop("Enter only the private app code from Settings.")
    path = (
        Path(__file__)
        .resolve()
        .with_name(datetime.now().strftime("Bhavana_Report_%Y%m%d_%H%M%S.txt"))
    )
    run(code, path)


if __name__ == "__main__":
    try:
        main()
    except Stop as e:
        sys.exit(str(e))
    except KeyboardInterrupt:
        sys.exit("Cancelled. Check usage before running again.")
    except Exception as e:
        sys.exit(
            type(e).__name__
            + ": check localhost:8000 and usage before running again. No automatic retries."
        )
