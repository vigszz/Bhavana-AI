import json
import wave
from io import BytesIO
from unittest.mock import MagicMock

import numpy as np
import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage

import intelligence as ai
import limits
import main

CODE = {"X-Demo-Code": "testing-only-demo"}


@pytest.fixture(scope="module")
def classifier():
    return main.load_classifier()


@pytest.fixture
def client(monkeypatch, tmp_path, classifier):
    monkeypatch.setattr(main, "load_classifier", lambda: classifier)
    from dotenv import dotenv_values

    for name, value in dotenv_values(".env.example").items():
        monkeypatch.setenv(name, value)
    for name in ("VERCEL", "KV_REST_API_URL", "KV_REST_API_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.delenv("BHAVANA_CHECK_CONNECTION", raising=False)
    monkeypatch.setenv("BHAVANA_PUBLIC", "false")
    monkeypatch.setattr(limits, "DB", tmp_path / "demo.db")
    monkeypatch.setattr(limits, "_buckets", limits.OrderedDict())
    monkeypatch.setenv("OPENAI_API_KEY", "test-only")
    monkeypatch.setenv("BHAVANA_ACCESS_CODE", CODE["X-Demo-Code"])
    monkeypatch.setenv("DAILY_CALLS", "10")
    monkeypatch.setattr(ai, "DB", tmp_path / "usage.db")
    with TestClient(main.app) as c:
        main.app.state.classifier.result()
        yield c


def test_local(client):
    assert client.get("/health").json()["model_loaded"]
    assert client.post("/analyze", json={"text": "   "}).status_code == 422
    r = client.post(
        "/analyze", json={"text": "I am so happy today", "cloud": True}
    ).json()
    assert r["source"] == "minilm" and "code" in r["notice"]
    assert r["result"]["predicted_emotion"] == "joy"
    assert abs(sum(r["result"]["all_probabilites"].values()) - 1) < 1e-5
    assert client.post("/predict", json={"text": "hello " * 200}).json()["truncated"]
    assert client.get("/usage").status_code == 403


def test_response(client, monkeypatch):
    data = dict(
        primary="relief",
        secondary=["joy", "relief"],
        intensity=5,
        safety=False,
        voice_note="",
        valence="pleasant",
        arousal="low",
        sentiment="positive",
        sarcasm="unlikely",
        response="You finally got a moment to breathe.",
        explanation="Relief after work.",
        trajectory=[
            dict(
                segment=1,
                emotion="relief",
                intensity=5,
                quote="finally",
                reason="A turning point.",
            ),
            dict(segment=2, emotion="joy", intensity=3, quote="made up", reason="Fake"),
        ],
    )
    mock = MagicMock()
    monkeypatch.setattr(ai, "model", lambda: mock)
    call = mock.bind.return_value.invoke
    payload = dict(text="I finally finished. I smiled.", mode="forward", cloud=True)
    call.return_value = AIMessage(content=json.dumps(data))

    def fetch():
        return client.post("/analyze", json=payload, headers=CODE).json()

    result = fetch()
    assert result["source"] == "gpt", result
    assert len(result["reading"]["trajectory"]) == 1
    assert result["reading"]["secondary"] == ["joy"]
    assert "forward" in str(call.call_args)
    call.return_value = AIMessage(content="invalid")
    assert fetch()["source"] == "minilm"
    data["safety"] = True
    call.return_value = AIMessage(content=json.dumps(data))
    assert fetch()["source"] == "support"
    assert (
        client.post("/analyze", json={"text": "I want to kill myself"}).json()["source"]
        == "support"
    )
    mock.stream.return_value = [AIMessage(content="Please follow up.")]
    assert (
        "Please follow up"
        in client.post(
            "/rewrite", json={"text": "Reply", "tone": "professional"}, headers=CODE
        ).text
    )


def test_audio(client, monkeypatch):
    audio = BytesIO()
    with wave.open(audio, "wb") as w:
        w.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        w.writeframes(
            (12000 * np.sin(np.arange(32000) * 2 * np.pi * 210 / 16000))
            .astype("<i2")
            .tobytes()
        )
    transport = MagicMock()
    transport.return_value.json.return_value = {"text": "Test voice"}
    transport.return_value.content = b"test-mp3"
    monkeypatch.setattr(ai.httpx, "post", transport)

    def send(b):
        return client.post(
            "/transcribe", headers=CODE, files={"file": ("voice.wav", b, "audio/wav")}
        )

    assert send(b"").status_code == 413
    assert abs(send(audio.getvalue()).json()["features"]["pitch_hz"] - 210) < 2
    assert (
        client.post("/speak", json={"text": "hello"}, headers=CODE).content
        == b"test-mp3"
    )
    usage = client.get("/usage", headers=CODE).json()
    assert usage["speech_attempts"] == usage["audio_attempts"] == 1
    monkeypatch.setenv("DAILY_CALLS", "2")
    assert (
        client.post("/speak", json={"text": "hello"}, headers=CODE).status_code == 429
    )


def test_five_analysis_limit(client, monkeypatch):
    model = MagicMock()
    monkeypatch.setattr(ai, "model", model)
    monkeypatch.setenv("DAILY_ANALYSES", "5")
    monkeypatch.setenv("CALLS_PER_MINUTE", "10")
    for kind in ["audio", "speech", "rewrite"] + ["analysis"] * 5:
        ai.meter(kind)
    res = client.post(
        "/analyze", headers=CODE, json=dict(text="I feel happy", cloud=True)
    ).json()
    assert res["source"] == "minilm" and "analysis limit" in res["notice"]
    model.return_value.bind.return_value.invoke.assert_not_called()
    usage = client.get("/usage", headers=CODE).json()
    assert (
        usage["calls"],
        usage["analyses_left"],
        usage["analyses"],
        usage["rewrites"],
    ) == (8, 0, 5, 1)
    for t in [
        "I am not happy at all.",
        "Absolutely amazing, only for my neighbours to start renovating.",
    ]:
        assert client.post("/analyze", json={"text": t}).json()["uncertain"]


@pytest.fixture
def public(client, monkeypatch):
    monkeypatch.setenv("BHAVANA_PUBLIC", "true")
    monkeypatch.setenv("BHAVANA_ACCESS_CODE", "")
    monkeypatch.setenv("DAILY_CALLS", "100")
    monkeypatch.setenv("CALLS_PER_MINUTE", "50")
    page = client.get("/")
    assert 'data-public="true"' in page.text
    assert "test-only" not in page.text
    assert "HttpOnly" in page.headers["set-cookie"]
    return client


def test_public_analysis(public, monkeypatch):
    model = MagicMock()
    monkeypatch.setattr(ai, "model", lambda: model)
    call = model.bind.return_value.invoke
    result = dict(
        primary="joy",
        secondary=[],
        intensity=5,
        safety=False,
        voice_note="",
        valence="pleasant",
        arousal="low",
        sentiment="positive",
        sarcasm="unlikely",
        response="That sounds lovely.",
        explanation="You feel happy.",
        trajectory=[],
    )
    call.return_value = AIMessage(content=json.dumps(result))

    def submit():
        return public.post(
            "/analyze", json={"text": "I feel happy.", "cloud": True}
        ).json()

    for i in range(10):
        r = submit()
        assert r["source"] == "gpt", r
    blocked = submit()
    assert blocked["source"] == "minilm" and "allowance" in blocked["notice"]
    assert call.call_count == 10
    assert public.get("/usage").json()["features"]["analysis"] == {
        "used": 10,
        "limit": 10,
    }
    public.cookies.clear()
    public.get("/")
    assert public.get("/usage").json()["features"]["analysis"]["used"] == 0
    assert submit()["source"] == "gpt"


def test_public_voice_and_rewrite(public, monkeypatch):
    import acoustics

    monkeypatch.setattr(acoustics, "decode", lambda b: np.zeros(16000))
    monkeypatch.setattr(acoustics, "measure", lambda y: {"seconds": 1})
    transport = MagicMock()
    transport.return_value.json.return_value = {"text": "Hello"}
    transport.return_value.content = b"mp3"
    monkeypatch.setattr(ai.httpx, "post", transport)
    model = MagicMock()
    model.stream.return_value = [AIMessage(content="Hello")]
    monkeypatch.setattr(ai, "model", lambda: model)
    for url, kwargs in [
        ("/speak", dict(json={"text": "Hello"})),
        ("/rewrite", dict(json={"text": "Hello", "tone": "calm"})),
        ("/transcribe", dict(files={"file": ("test.wav", b"audio", "audio/wav")})),
    ]:
        for _ in range(5):
            assert public.post(url, **kwargs).status_code == 200
        assert public.post(url, **kwargs).status_code == 429
    assert model.stream.call_count == 5 and transport.call_count == 10
    counts = public.get("/usage").json()["features"]
    assert [counts[k]["used"] for k in ("analysis", "audio", "speech", "rewrite")] == [
        0,
        5,
        5,
        5,
    ]


@pytest.mark.parametrize(
    "key,value",
    [
        ("DAILY_CALLS", "1"),
        ("DAILY_BUDGET_CENTS", "5"),
        ("NETWORK_DAILY_CALLS", "1"),
        ("CALLS_PER_MINUTE", "1"),
    ],
)
def test_shared_limits(public, monkeypatch, key, value):
    monkeypatch.setenv(key, value)
    transport = MagicMock()
    transport.return_value.content = b"mp3"
    monkeypatch.setattr(ai.httpx, "post", transport)
    assert public.post("/speak", json={"text": "Hi"}).status_code == 200
    public.cookies.clear()
    public.get("/")
    assert public.post("/speak", json={"text": "Hi"}).status_code == 429
    assert transport.call_count == 1
    assert public.get("/usage").json()["features"]["speech"]["used"] == 0
    assert (
        public.post("/analyze", json={"text": "Hi", "cloud": True}).json()["source"]
        == "minilm"
    )


def test_failed_closed(public, monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setattr(ai, "model", MagicMock())
    assert public.get("/usage").status_code == 503
    assert (
        public.post("/analyze", json={"text": "Hi", "cloud": True}).json()["source"]
        == "minilm"
    )
    ai.model.assert_not_called()
    assert public.post("/speak", json={"text": "Hi"}).status_code == 503
    assert public.post("/predict", json={"text": "Hi"}).status_code == 200


def test_atomic_reservations(public, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from datetime import datetime, timedelta, timezone

    from fastapi import HTTPException

    now = datetime.now(timezone.utc)
    monkeypatch.setenv("DAILY_CALLS", "4")

    def reserve(i):
        limits.visitor.set((str(i), "network"))
        try:
            limits._meter("analysis", now)
            return True
        except HTTPException as exc:
            assert exc.status_code == 429
            return False

    with ThreadPoolExecutor(8) as pool:
        assert sum(pool.map(reserve, range(25))) == 4
    with limits.closing(limits.sqlite3.connect(limits.DB)) as db:
        assert (
            db.execute(
                "SELECT sum(n) FROM counters WHERE k LIKE '%:analysis'"
            ).fetchone()[0]
            == 4
        )
    token = limits.visitor.set(("new", "network"))
    try:
        limits._meter("analysis", now + timedelta(days=1))
    finally:
        limits.visitor.reset(token)


@pytest.mark.parametrize("prefix", ["UPSTASH_REDIS_REST_", "KV_REST_API_"])
def test_shared_store(public, monkeypatch, prefix):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("BHAVANA_VISITOR_SECRET", "t" * 32)
    monkeypatch.setenv(prefix + "TOKEN", "testing-only")
    monkeypatch.setenv(prefix + "URL", "https://quota.invalid")
    transport = MagicMock()
    monkeypatch.setattr(limits.httpx, "post", transport)
    transport.return_value.json.return_value = {"result": [5, 15, 5, 1, 5, 0, 0, 0]}
    response = public.get("/usage", headers={"x-vercel-forwarded-for": "192.0.2.4"})
    assert response.json()["features"]["analysis"]["used"] == 5
    body = transport.call_args.kwargs["json"]
    assert body[0] == "EVAL" and body[2] == 8
    assert "192.0.2.4" not in str(body) and public.cookies.get(
        limits.COOKIE
    ) not in str(body)
    transport.return_value.json.return_value = {"result": -7}
    res = public.post("/speak", json={"text": "hi"})
    assert res.status_code == 429 and "playbacks" in res.json()["detail"]
    transport.side_effect = TimeoutError()
    assert public.post("/speak", json={"text": "hi"}).status_code == 503
    assert not limits.DB.exists()


def test_no_key_and_cross_site(public, monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY")
    assert public.get("/usage").json()["configured"] is False
    assert public.post("/speak", json={"text": "hi"}).status_code == 503
    assert (
        public.post("/analyze", json={"text": "I am happy", "cloud": True}).json()[
            "source"
        ]
        == "minilm"
    )
    assert (
        public.post(
            "/analyze", json={"text": "Hello"}, headers={"Sec-Fetch-Site": "cross-site"}
        ).status_code
        == 403
    )


def test_public_rate_guard(public, monkeypatch):
    monkeypatch.setattr(limits, "time", MagicMock(time=lambda: 123456))
    for _ in range(65):
        response = public.post("/predict", json={"text": "Test"})
        if response.status_code == 429:
            break
    assert response.status_code == 429


def test_check_connection(monkeypatch, caplog):
    monkeypatch.setenv("OPENAI_API_KEY", ' "test-value" \r\n')
    ai.normalize_key()
    get = MagicMock()
    monkeypatch.setattr(ai.httpx, "get", get)
    get.return_value.status_code = 200
    ai.connection_check()
    assert get.call_args.kwargs["headers"]["Authorization"] == "Bearer test-value"
    assert "HTTP 200" in caplog.text
    assert "test-value" not in caplog.text


def test_signed_visitor_and_usage(public, monkeypatch):
    cookie = public.cookies.get(limits.COOKIE)
    assert cookie == limits.sign_visitor(cookie[:48])
    public.cookies.clear()
    public.cookies.set(limits.COOKIE, "0" * 48)
    res = public.get("/usage")
    assert limits.COOKIE in res.headers["set-cookie"]
    assert res.json()["retry_after"] == 0
    assert "frame-ancestors 'none'" in res.headers["content-security-policy"]
    monkeypatch.setenv("DAILY_BUDGET_CENTS", "2")
    assert public.get("/usage").json()["analysis_budget_low"]
