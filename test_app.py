import json
import pytest
import numpy as np
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
import main, intelligence as ai
from unittest.mock import MagicMock
from io import BytesIO
import wave

CODE = {"X-Demo-Code": "testing-only-demo"}


@pytest.fixture
def client(monkeypatch, tmp_path):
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
    monkeypatch.setenv("DAILY_ANALYSES", "5")
    monkeypatch.setenv("CALLS_PER_MINUTE", "10")
    for kind in ["audio", "speech", "rewrite"] + ["analysis"] * 5:
        ai.meter(kind)
    res = client.post(
        "/analyze", headers=CODE, json=dict(text="I feel happy", cloud=True)
    ).json()
    assert res["source"] == "minilm" and "analysis limit" in res["notice"]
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
