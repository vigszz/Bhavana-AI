# Bhavana 2.0

**Explore how a feeling changes across a story, in your own words or voice.**

Built by [Vighnesh Sarmalkar](https://github.com/vigszz) · [**Try Bhavana live**](https://bhavana-ai.vercel.app/) · [See an example](#a-reading-in-context) · [Model results](#model-results) · [Run locally](#run-locally)

![Python](https://img.shields.io/badge/Python-3.11%20%7C%203.12-3776AB) ![FastAPI](https://img.shields.io/badge/API-FastAPI-008578) ![LangChain](https://img.shields.io/badge/LangChain-Pydantic-59498C) ![ONNX Runtime](https://img.shields.io/badge/ONNX%20Runtime-INT8-474675)

Bhavana lets you choose what you need from a reflection. **Just listen** keeps the focus on being heard. **Help me understand** explores what might be behind a feeling. **Help me move forward** invites a practical next step.

![Bhavana home screen with an animated orb, three listening modes, text input and voice recording](docs/preview.png)

## A reading in context

> I finally got to sleep early, only for my neighbours to start renovating their house at six in the morning. What a peaceful life.

“Peaceful” sounds positive in isolation. In this example, the early wake-up changes how the last line reads. Bhavana flags likely sarcasm and traces the shift from relief to frustration and irritation.

<p align="center">
  <img src="docs/dashboard.png" width="540" alt="Example GPT reading showing irritation at intensity six out of ten, likely sarcasm and a highlighted passage about the renovation">
</p>

- **Follow the shift.** Select a point on the chart to inspect the passage, the estimated intensity and the words behind the interpretation.
- **Hear a reflection.** Review a transcript before analysis. Choose a listening mode and play the response aloud. Language options include English, Hindi, Marathi and Hinglish.
- **Rephrase a message.** Try one of nine tones, including calm, assertive and empathetic. The rewrite prompt asks the model to preserve facts, boundaries and intent.

## Two ways to try Bhavana

| | Local text | Optional cloud features |
|---|---|---|
| Access | No API key or access code | Server-side OpenAI key · no visitor login in public mode |
| Analysis | Fine-tuned multilingual MiniLM on CPU | GPT with 24 emotions plus neutral and uncertain |
| Output | Six model scores and a caution when context is unclear | Reflection, supporting excerpts, emotional trajectory and rewrites |
| Audio | Typed input, optional browser speech | Transcription, acoustic measurements and AI playback |

Try the [public demo](https://bhavana-ai.vercel.app/) or run it locally. This repository includes the MiniLM model through Git LFS. In public mode, the host supplies the key. Visitors can select **Use GPT** without entering credentials. Each browser gets up to 10 GPT analyses, 5 recordings, 5 AI playbacks and 5 rewrites per UTC day, subject to [shared limits](docs/setup.md#public-demo-limits). Choose **Settings → Check usage** for your counts.

## How it works

```mermaid
flowchart TD
    A[Voice recording] --> B[Transcription and voice measurements]
    B --> C[Review transcript]
    C --> D[FastAPI analysis]
    E[Typed text] --> D
    D -->|Local mode| F[MiniLM via ONNX Runtime]
    D -->|GPT enabled| G[Check access and usage]
    G -->|Allowed| H[LangChain and GPT]
    G -->|Limit reached| F
    H -->|Analysis unavailable| F
    H --> I[Validate structured output with Pydantic]
    I --> J[Reflection and passage evidence]
    F --> K[Six scores and uncertainty checks]
```

[FastAPI](main.py) routes each request. The [LangChain pipeline](intelligence.py) separates the text into passages and checks quoted evidence against the input. A matching quote helps the reader inspect a claim. It cannot prove the interpretation is correct.

[Praat and Librosa](acoustics.py) estimate pitch, energy and pauses. Editing the transcript removes the associated measurements. These signals cannot establish how someone feels.

## Model results

The [original Bhavana](https://github.com/vigszz/Bhavana-predictor) used a BiGRU. I evaluated a multilingual MiniLM replacement on 2,000 English examples and a separate 350-example synthetic challenge set.

| Classifier | English accuracy | English macro F1 | Challenge accuracy | Challenge macro F1 |
|---|---:|---:|---:|---:|
| BiGRU | 91.70% | 0.8762 | 52.57% | 0.5245 |
| Fine-tuned MiniLM | **92.85%** | **0.8875** | **75.14%** | **0.7612** |
| MiniLM INT8, bundled | 92.65% | 0.8859 | 74.86% | 0.7579 |

**Why MiniLM?** The bundled CPU model gained 22.29 percentage points over BiGRU on the challenge set. The gain varied by task. Before quantization, MiniLM got 27 of 30 negation examples right, but only 5 of 40 sarcasm examples. The local app can flag uncertainty when a sentence contains contrast or negation.

These scores cover six-label text classification only. GPT interpretations, transcription and the effect of voice measurements have not been benchmarked here.

[Training notebook](notebooks/Bhavana_MiniLM.ipynb) · [Original comparison](evaluation/summary.csv) · [Results by category](evaluation/slices.csv) · [Reproduce the challenge](benchmark.py)

## Run locally

On Windows, install Python 3.11 or 3.12, Git and Git LFS. Run in PowerShell.

```powershell
git lfs install
git clone https://github.com/vigszz/Bhavana-AI.git
cd Bhavana-AI
git lfs pull
.\Start-Bhavana.cmd
```

Leave the credentials blank when Notepad opens, save and close it, then open [localhost:8000](http://127.0.0.1:8000). Leave GPT unchecked, select an example and press **Reflect with me**. No GPU or training is required.

See the [setup and testing guide](docs/setup.md) for macOS, Linux, API examples, optional cloud configuration and usage limits.

## Privacy and limits

- Public mode sets an anonymous browser cookie until midnight UTC. Network limits also apply.
- Local text analysis stays on the machine running the server. Recording sends audio to OpenAI when you submit it or reach 30 seconds, even if GPT text analysis is off.
- Cloud analysis sends the text and available voice summary. Rewriting and AI playback send text separately. Browser speech may use device-provider services.
- Saved reflections stay in unencrypted browser storage until deleted. Bhavana does not use them as conversation memory.
- Bhavana estimates emotions expressed in language. It cannot diagnose a condition or provide emergency support.
