# Running Bhavana locally

[Back to the project](../README.md)

Install 64-bit Python 3.11 or 3.12, Git and Git LFS. From a terminal, run

```shell
git lfs install
git clone https://github.com/vigszz/Bhavana-AI.git
cd Bhavana-AI
git lfs pull
```

If model loading fails, check that `models/model.onnx` is 118,219,079 bytes. A small text pointer means the Git LFS download still needs to complete.

## Windows

1. Close any previous server on port 8000. If moving an existing installation, keep a backup and copy your private `.env` and `usage.sqlite3` beside `main.py` to retain private-mode settings and counts. Public mode uses separate counters.
2. Double-click Start-Bhavana.cmd. It creates an isolated .venv and opens .env in Notepad on first launch. Save the file and close Notepad to continue. Initial installation needs internet. Leave credentials empty for local mode.
3. For cloud features, set `OPENAI_API_KEY` only on the server. Use `BHAVANA_PUBLIC=true` for a code-free demo. Restart after editing `.env`. Never commit this file.
4. Open http://127.0.0.1:8000 in Chrome or Edge, not index.html. In public mode visitors skip sign-in. Check Use GPT for full analysis. Choose a listening mode and type, select an example or press Record voice.
5. Stop & send (or 30 seconds) uploads the clip for transcription. Discard cancels before upload. Review the transcript. Editing removes associated voice measurements to avoid linking them to changed text. Press Reflect with me. Listen is optional. Expand Explore your emotions for the trajectory and evidence. A saved reflection is a snapshot, not conversation memory.

### VS Code alternative
From the repository root in PowerShell, with .env copied from .env.example if needed

    py -3.12 -m venv .venv
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt
    .\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000

## macOS and Linux

```shell
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
test -f .env || cp .env.example .env
.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Open [Bhavana](http://127.0.0.1:8000) or check [model readiness](http://127.0.0.1:8000/health). For cloud features, configure the credentials described in step 3 above and restart the server. Keep the server bound to localhost.

## Try the local API

Run in a second PowerShell terminal while the server is running.

```powershell
$body = @{text="I am excited to see my friends today."; cloud=$false} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/analyze -ContentType application/json -Body $body
```

The [interactive API documentation](http://127.0.0.1:8000/docs) lists request schemas. The optional `Test_Reflections.py` script can spend up to four paid GPT requests.

## Public demo limits

For a new installation start with [the template](../.env.example). To upgrade a previous private installation, keep your key, set `BHAVANA_PUBLIC=true`, set `DAILY_ANALYSES=10` and `DAILY_CALLS=100`, and check the remaining settings against the template. Existing environment variables take precedence. With the flag absent or false, private mode still requires a new `BHAVANA_ACCESS_CODE` of at least 12 ASCII characters. Use different credentials for local experiments and production.

| Feature | Daily attempts per browser | Estimated cents reserved per attempt |
|---|---:|---:|
| GPT analysis | 10 | 3 |
| Transcription | 5 | 1 |
| AI playback | 5 | 5 |
| Rewrite | 5 | 3 |

- **Shared limits.** The site allows up to 100 paid attempts per UTC day across all visitors. An IP address shares a limit of 40 per day and 5 per minute. Free text has no daily quota. Each server process also limits general requests to 60 per minute per IP and transcription uploads to 12.
- **Estimated spend.** The default daily allowance is 100 cents in estimated reserves. Each attempt consumes its configured reserve before calling OpenAI, even if the call fails. The first applicable limit wins. For example, 33 GPT analyses reserve 99 cents, so another 3-cent request is blocked. These are planning assumptions, independent of the provider's actual charges. Monitor billing and adjust `RESERVE_*_CENTS` for your models. Set `DAILY_BUDGET_CENTS=0` to pause paid features.
- **Visitor privacy.** A random HttpOnly cookie identifies a browser until 00:00 UTC (05:30 IST). Clearing cookies can reset the browser allowance. Direct requests without cookies use a network allowance. Daily counters use keyed hashes of browser identifiers and IP addresses. The counters store no message text or audio. SQLite removes expired counters on the next access. Shared Redis keys expire at reset.
- **Fallback.** Limits and availability errors route text analysis to MiniLM. Transcription, AI playback and rewriting need their own paid slots. Browser speech may be available instead. Visitors can check their counts in Settings.

### Shared hosting

On one persistent machine, public mode can use SQLite. For multiple instances configure one shared Upstash Redis database for the deployment. Set `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` and a stable random `BHAVANA_VISITOR_SECRET` of at least 32 characters as backend secrets. On Vercel, the Marketplace integration can supply `KV_REST_API_URL` and `KV_REST_API_TOKEN` instead of the two Upstash variables. You still need the visitor secret. Generate the latter locally with `python -c "import secrets; print(secrets.token_urlsafe(32))"`. Use a separate database for staging. Disable eviction so quota keys survive until reset.

The app reserves counters together in a single Redis script. When `VERCEL=1` or a Redis setting is present, missing storage credentials or a failed reservation disable paid requests. On Vercel the app uses the platform's `x-vercel-forwarded-for` header. For other hosts, configure the ASGI server to trust only the actual reverse proxy. Add edge rate limiting before public launch. Validate that the hosting plan can serve the ONNX weights and audio dependencies.

## Controls and data flow
- GPT is primary when explicitly enabled. It receives the text, mode, response language and usable numeric acoustic summary. The 24 labels plus neutral and uncertain, up to three secondary labels, valence, arousal, intensity and narrative are estimates. Exact excerpt checks cannot verify an interpretation. Modes and language instructions apply to GPT only. Typing is animated after validation. No chat memory.
- Choose a supported `GPT_MODEL` in `.env`. Your account must support the configured model, Responses API, structured outputs and the configured reasoning setting. If denied, incomplete or over quota, check the notice and Settings. MiniLM takes over on failure. TRANSCRIPTION_MODEL defaults to gpt-transcribe. TTS_MODEL defaults to gpt-4o-mini-tts. Models depend on provider availability. 
- Transcription sends audio to OpenAI regardless of the text analysis checkbox. Audio playback and rewrite send the corresponding text separately when clicked. Browser voice can use device-provider services. Cached MP3s are cleared on New reflection. Bhavana does not archive raw audio. Upload handling may use temporary files. OpenAI data handling is separate. Keep external tracing disabled.
- Only save reflections on a trusted device. Browser history is unencrypted, opt-in and includes any applied correction and available voice metrics. Local feedback does not retrain the model. Delete saved items through History. Copy and PNG exports leave the app under your control.
- Audio limits are 2 MB and 30 seconds in the UI. Very quiet/short files are rejected. Quality checks are heuristic. The first Librosa call can take extra time. Pitch is estimated by Praat. RMS energy, pauses and silence use Librosa and NumPy. Jitter and shimmer are withheld unless voicing is unusually stable. These features have no validated diagnostic or emotion-detection accuracy.
- The safety response is a limited English template triggered by selected phrases or a GPT flag. It can miss danger or misinterpret context. This app is not a clinician, crisis service or emergency monitor.

## Verification and model provenance
This build uses a fine-tuned sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 checkpoint, converted to ONNX with dynamic INT8 quantization. Training, conversion and server environments are separate. The older `Bhavana_Train.ipynb` comparison notebook is historical and its pinned PyTorch version may conflict with Colab. No notebook is needed for running this app.

| Checkpoint | English accuracy / macro F1 (2000) | Synthetic challenge accuracy / macro F1 (350) |
|---|---|---|
| BiGRU | 91.70% / .8762 | 52.57% / .5245 |
| MiniLM FP32 | 92.85% / .8875 | 75.14% / .7612 |
| Shipped MiniLM INT8 | 92.65% / .8859 | 74.86% / .7579 |

The evaluation CSVs are the original Colab comparison. INT8 was remeasured on CPU individually with the bundled tokenizer. Run python benchmark.py to rerun the challenge. Optional JSON argument is a list of [text, label] pairs for the English test. English data source is dair-ai/emotion. The synthetic challenge is small, particularly the Hindi and Marathi slices. Sarcasm and mixed emotion remain weak. Local predictions use up to 96 tokens and six labels. The .65 uncertainty cutoff and caution flags for truncation, negation and contrast are heuristic and raw softmax scores are uncalibrated. There is no benchmark yet for the 24-label GPT path, live speech accuracy or any gains from acoustic features.

Run `python -m pip install pytest` then `python -m pytest -q test_app.py` for offline tests. Paid endpoints are mocked. export_onnx.py is optional for rebuilding from the original checkpoint with CPU torch 2.8, transformers 4.57.3, onnx 1.19.1 and onnxruntime 1.23.2. Provide the original checkpoint directory and destination ONNX path as arguments, allowing space for base.onnx.

Before public hosting, review model and dataset terms, platform size and memory limits, authenticated access, rate limiting, privacy and persistent metering. Enable Git LFS before deploying and confirm that `/health` returns `model_loaded: true` after startup.
