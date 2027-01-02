"""Bhavana: serve the homepage while the emotion classifier warms up."""

import os
import re
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from time import perf_counter, time
from typing import Literal

from fastapi import FastAPI, Header, HTTPException, Response, UploadFile
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import intelligence as ai
import limits
from local import classify
from local import load as load_classifier

BASE_DIR = Path(__file__).resolve().parent
STATIC = BASE_DIR / "static"


class TextInput(BaseModel):
    text: str = Field(
        min_length=1, max_length=2000, examples=["I feel so happy today!"]
    )


class PredictionResponse(BaseModel):
    truncated: bool
    text: str
    predicted_emotion: str
    confidence: float
    all_probabilites: dict[str, float]  # Existing frontend spelling.


class HealthResponse(BaseModel):
    status: str
    model_loaded: bool


@asynccontextmanager
async def lifespan(app: FastAPI):
    with ThreadPoolExecutor(max_workers=1) as pool:
        app.state.classifier = pool.submit(load_classifier)
        if os.getenv("BHAVANA_CHECK_CONNECTION") == "1":
            pool.submit(ai.connection_check)
        yield


app = FastAPI(title="Bhavana 2.0", lifespan=lifespan)


@app.middleware("http")
async def timings(request, call_next):
    from fastapi.responses import JSONResponse

    start = perf_counter()
    if request.method == "POST":
        length = request.headers.get("content-length", "")
        if (
            not length.isdigit()
            or len(length) > 10
            or int(length) > (2020000 if request.url.path == "/transcribe" else 32000)
        ):
            return JSONResponse(
                {"detail": "Upload too large or missing length."}, status_code=413
            )
    if limits.public():
        token, host = limits.identify(request)
        if request.method == "POST" or request.url.path == "/usage":
            if request.headers.get("sec-fetch-site") == "cross-site":
                return JSONResponse(
                    {"detail": "Use Bhavana directly."}, status_code=403
                )
            group = (
                "audio" if request.url.path.rstrip("/") == "/transcribe" else "general"
            )
            if not limits.throttle(host, group):
                return JSONResponse(
                    {"detail": "Please try again in a minute."}, status_code=429, headers={"Retry-After": "60"}
                )
        context = limits.visitor.set((token, host))
        try:
            response = await call_next(request)
        finally:
            limits.visitor.reset(context)
        if request.cookies.get(limits.COOKIE) != token and (
            request.url.path in ("/", "/usage")
        ):
            response.set_cookie(
                limits.COOKIE,
                token,
                max_age=86400 - int(time()) % 86400,
                httponly=True,
                secure=request.url.scheme == "https" or os.getenv("VERCEL") == "1",
                samesite="lax",
            )
    else:
        response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; script-src-attr 'unsafe-inline'; "
        "style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; "
        "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    )
    response.headers["Server-Timing"] = (
        f"backend;dur={(perf_counter() - start) * 1000:.1f}"
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/sw.js", include_in_schema=False)
def service_worker():
    return Response((STATIC / "sw.js").read_text(encoding="utf-8"), media_type="application/javascript")


@app.get("/static/index.html", include_in_schema=False)
def redirect_index():
    return RedirectResponse("/")


if STATIC.is_dir():
    app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.head("/", include_in_schema=False)
@app.get("/", include_in_schema=False)
def homepage():
    index = STATIC / "index.html"
    if index.is_file():
        page = index.read_text(encoding="utf-8")
        if limits.public():
            page = page.replace('data-public="false"', 'data-public="true"').replace(
                "enter your private code in Settings and select Use GPT",
                "select Use GPT without signing in",
            )
        return HTMLResponse(page)
    return RedirectResponse("/docs")


@app.get("/health", response_model=HealthResponse)
def health(response: Response):
    response.headers["Cache-Control"] = "no-store"
    job = app.state.classifier
    if not job.done():
        return HealthResponse(status="Model loading", model_loaded=False)
    if job.exception() is not None:
        response.status_code = 503
        return HealthResponse(status="Model loading failed", model_loaded=False)
    return HealthResponse(status="Server is running", model_loaded=True)


@app.post("/predict", response_model=PredictionResponse)
def predict(payload: TextInput):
    if not payload.text.strip():
        raise HTTPException(422, "Please enter a sentence.")
    job = app.state.classifier
    if not job.done():
        raise HTTPException(
            503, "Model is starting. Try again shortly.", headers={"Retry-After": "5"}
        )
    if job.exception() is not None:
        raise HTTPException(503, "Model unavailable. Please contact the site owner.")
    return PredictionResponse(text=payload.text, **classify(job.result(), payload.text))


@app.post("/transcribe")
def transcribe(file: UploadFile, x_demo_code: str = Header("")):
    ai.authorize(x_demo_code)
    return ai.transcribe(file)


class Input(TextInput):
    mode: Literal["listen", "understand", "forward"] = "listen"
    language: Literal["auto", "English", "Hindi", "Marathi", "Hinglish"] = "auto"
    features: dict[str, float] | None = None
    cloud: bool = False


risk = re.compile(
    r"\b(?:kill myself|end my life|hurt myself|want to die|suicidal|kill someone|about to overdose|take my own life|marna chahta|marna chahti|khudkushi)\b|आत्महत्या|मरना चाहता|मरना चाहती|जीव द्यायचा|खुद को मार",
    re.I,
)


def support():
    return dict(
        source="support",
        response="I’m sorry you’re going through this. Are you safe right now? If you might hurt yourself or someone else, or have already taken something harmful, contact local emergency services now. Move away from anything dangerous if you can and ask someone you trust to stay with you.",
    )


@app.post("/analyze")
def analyze(payload: Input, x_demo_code: str = Header("")):
    t = payload.text.strip()
    if not t:
        raise HTTPException(422, "Enter a thought.")
    if risk.search(t):
        return support()
    notice = ""
    if payload.cloud:
        try:
            ai.authorize(x_demo_code)
            features = {
                k: v
                for k, v in (payload.features or {}).items()
                if k
                in (
                    "pitch_hz",
                    "variation_st",
                    "pause_s",
                    "wpm",
                    "energy_dbfs",
                    "silence_pct",
                )
                and abs(v) < 1000
            }
            r = ai.review(
                t,
                payload.mode,
                payload.language,
                str(features) if features else "absent",
            )
            if r.safety:
                return support()
            if not features:
                r.voice_note = ""
            return dict(source="gpt", reading=r, segments=ai.segments(t))
        except HTTPException as exc:
            notice = (
                limits.BUSY
                if limits.public() and exc.status_code >= 500
                else exc.detail
            )
        except Exception:
            notice = "GPT unavailable."
    b = predict(payload)
    # Flag limitations without changing the underlying prediction or its score.
    caution = bool(
        re.search(
            r"\b(?:not|never|no|neither|hardly|nahi|nahin|but|yet|although|lekin|however|only for|yeah right|as if)\b|n['’]t\b|नहीं|नाही|लेकिन|मगर",
            t,
            re.I,
        )
    )

    return dict(
        source="minilm",
        result=b,
        notice=notice,
        context_warning=caution,
        uncertain=caution
        or b.truncated
        or b.confidence < 0.65
        or not any(c.isalpha() for c in t),
    )


class Speech(ai.Strict):
    text: str = Field(min_length=1, max_length=1600)
    voice: Literal["marin", "cedar"] = "marin"
    emotion: ai.Emotion = "neutral"


@app.post("/speak")
def speak(payload: Speech, x_demo_code: str = Header("")):
    ai.authorize(x_demo_code)
    style = (
        "Gently upbeat"
        if payload.emotion in ("joy", "excitement", "pride", "relief")
        else "Steady, patient and soothing"
    )
    audio = ai.request(
        "audio/speech",
        json=dict(
            model=os.getenv("TTS_MODEL", "gpt-4o-mini-tts"),
            voice=payload.voice,
            input=payload.text,
            instructions=style
            + ". Natural conversational delivery with gentle pauses, no exaggeration. Follow the text language.",
            speed=0.95,
            response_format="mp3",
        ),
    )
    return Response(audio, media_type="audio/mpeg")


class RewriteInput(TextInput):
    tone: ai.Tone


@app.post("/rewrite")
def rewrite(payload: RewriteInput, x_demo_code: str = Header("")):
    from fastapi.responses import StreamingResponse

    ai.authorize(x_demo_code)
    if risk.search(payload.text):
        raise HTTPException(422, "Rewriting is unavailable for this passage.")
    return StreamingResponse(
        ai.rewrite(payload.text, payload.tone), media_type="application/x-ndjson"
    )


@app.get("/usage")
def usage(x_demo_code: str = Header("")):
    if limits.public():
        return {**ai.meter(), "configured": bool(os.getenv("OPENAI_API_KEY"))}
    ai.authorize(x_demo_code)
    return ai.meter()

