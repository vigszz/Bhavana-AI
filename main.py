"""Bhavana: serve the homepage while the emotion classifier warms up."""

from local import load as load_classifier, classify
import re, os
from typing import Literal
from fastapi import Header, UploadFile
import intelligence as ai
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from time import perf_counter

from fastapi import FastAPI, HTTPException, Response
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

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
    response = await call_next(request)
    response.headers["Server-Timing"] = (
        f"backend;dur={(perf_counter() - start) * 1000:.1f}"
    )
    response.headers["Cache-Control"] = "no-store"
    return response


if STATIC.is_dir():
    app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.head("/", include_in_schema=False)
@app.get("/", include_in_schema=False)
def homepage():
    index = STATIC / "index.html"
    if index.is_file():
        return FileResponse(index)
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
            notice = exc.detail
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
    ai.authorize(x_demo_code)
    return ai.meter()
