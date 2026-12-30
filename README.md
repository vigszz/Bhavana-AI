# Bhavana 2.0 • Local edition
**Existing installation** — Stop the old server. Extract this complete version to a fresh directory. Copy your own .env and usage.sqlite3 (if present) beside main.py before starting. This preserves the existing daily counts. Leave your old .venv behind. Keep a backup.

**Testing** — Test_Reflections.py is optional and uses up to four paid GPT requests. The offline tests described below use mocks.

A private space for reflection. The UI uses the animated orb, a choice of three listening modes and response-first results. The included CPU model needs no training, GPU or OpenAI key.

## Windows quick start
1. Extract the entire ZIP to a new folder. Keep version 3 separate. Install 64-bit Python 3.11 or 3.12. Stop the previous server if it uses port 8000.
2. Double-click Start-Bhavana.cmd. It creates an isolated .venv and opens .env in Notepad on first launch. Save the file and close Notepad to continue. Initial installation needs internet. Leave credentials empty for local mode.
3. For cloud features, set OPENAI_API_KEY to your own key and BHAVANA_ACCESS_CODE to a NEW random ASCII string of at least 12 characters. Never reuse the code from screenshots. Restart after editing .env. Never commit .env.
4. Open http://127.0.0.1:8000 in Chrome or Edge, not index.html. Open Settings and enter only the access code. Check Use GPT for full analysis. Choose a listening mode and type, select an example or press Record voice.
5. Stop & send (or 30 seconds) uploads the clip for transcription. Discard cancels before upload. Review the transcript. Editing removes associated voice measurements to avoid linking them to changed text. Press Reflect with me. Listen is optional. Expand Explore your emotions for the trajectory and evidence. A saved reflection is a snapshot, not conversation memory.

### VS Code alternative
From the extracted directory in PowerShell, with .env copied from .env.example if needed

    py -3.12 -m venv .venv
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt
    .\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000

On macOS/Linux use python3.12 -m venv .venv and .venv/bin/python instead of the Windows interpreter path. Check /health for local model readiness. Do not expose this local demo directly to the internet.

## Controls and data flow
- GPT is primary when explicitly enabled. It receives the text, mode, response language and usable numeric acoustic summary. The 24 labels plus neutral and uncertain, up to three secondary labels, valence, arousal, intensity and narrative are estimates. Exact excerpt checks cannot verify an interpretation. Modes and language instructions apply to GPT only. Typing is animated after validation. No chat memory.
- GPT_MODEL inherits the 3.0 default. Your account must support the configured model, Responses API, structured outputs and the configured reasoning setting. If denied, incomplete or over quota, check the notice and Settings. MiniLM takes over on failure. TRANSCRIPTION_MODEL defaults to gpt-transcribe. TTS_MODEL defaults to gpt-4o-mini-tts. Models depend on provider availability. No paid API requests were used in package testing.
- Transcription sends audio to OpenAI regardless of the text analysis checkbox. Audio playback and rewrite send the corresponding text separately when clicked. Browser voice can use device-provider services. Cached MP3s are cleared on New reflection. No application archive of raw audio. Upload handling may use temporary files. OpenAI data handling is separate. Keep external tracing disabled.
- Only save reflections on a trusted device. Browser history is unencrypted, opt-in and includes any applied correction and available voice metrics. Local feedback does not retrain the model. Delete saved items through History. Copy and PNG exports leave the app under your control.
- SQLite usage.sqlite3 stores daily request counts and reported token counts, no messages. GPT analysis defaults to five attempts per UTC day (DAILY_ANALYSES=5). The separate shared DAILY_CALLS cap and CALLS_PER_MINUTE still apply. The template uses 15 total attempts/day and 5/minute. Existing .env values are preserved. This is not a dollar cap. Check your provider dashboard for billing. Failed GPT requests can use an analysis slot. Audio, playback and rewrites count only against shared limits. The local model remains available after limits are reached.
- Audio limits are 2 MB and 30 seconds in the UI. Very quiet/short files are rejected. Quality checks are heuristic. The first Librosa call can take extra time. Pitch is estimated by Praat. RMS energy, pauses and silence use Librosa and NumPy. Jitter and shimmer are withheld unless voicing is unusually stable. These features have no validated diagnostic or emotion-detection accuracy.
- The safety response is a limited English template triggered by selected phrases or a GPT flag. It can miss danger or misinterpret context. This app is not a clinician, crisis service or emergency monitor.

## Verification and model provenance
This build uses the user-supplied fine-tuned sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 checkpoint, converted to ONNX with dynamic INT8 quantization. Training, conversion and server environments are separate. The older comparison notebook is historical and its pinned PyTorch version may conflict with Colab. No notebook is needed for running this app.

| Checkpoint | English accuracy / macro F1 (2000) | Synthetic challenge accuracy / macro F1 (350) |
|---|---|---|
| BiGRU | 91.70% / .8762 | 52.57% / .5245 |
| MiniLM FP32 | 92.85% / .8875 | 75.14% / .7612 |
| Shipped MiniLM INT8 | 92.65% / .8859 | 74.86% / .7579 |

The evaluation CSVs are the original Colab comparison. INT8 was remeasured on CPU individually with the bundled tokenizer. Run python benchmark.py to rerun the challenge. Optional JSON argument is a list of [text, label] pairs for the English test. English data source is dair-ai/emotion. The synthetic challenge is small, particularly the Hindi and Marathi slices. Sarcasm and mixed emotion remain weak. Local predictions use up to 96 tokens and six labels. The .65 uncertainty cutoff and caution flags for truncation, negation and contrast are heuristic and raw softmax scores are uncalibrated. There is no benchmark yet for the 24-label GPT path, live speech accuracy or any gains from acoustic features.

Run python -m pip install pytest then python -m pytest -q test_app.py for offline tests. Paid endpoints are mocked. export_onnx.py is optional for rebuilding from the original checkpoint with CPU torch 2.8, transformers 4.57.3, onnx 1.19.1 and onnxruntime 1.23.2. Provide the original checkpoint directory and destination ONNX path as arguments, allowing space for base.onnx.

Before public hosting, review model and dataset terms, platform size and memory limits, authenticated access, rate limiting, privacy and persistent metering. Vercel deployment is intentionally outside this local build.
