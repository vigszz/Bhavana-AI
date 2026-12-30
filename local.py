from pathlib import Path
import numpy as np
from tokenizers import Tokenizer
import onnxruntime as ort
from threading import Lock

ROOT = Path(__file__).parent / "models"
LABELS = ["sadness", "joy", "love", "anger", "fear", "surprise"]
lock = Lock()


def load():
    tok = Tokenizer.from_file(str(ROOT / "tokenizer.json"))
    tok.enable_truncation(max_length=96)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    return tok, ort.InferenceSession(
        str(ROOT / "model.onnx"), options, providers=["CPUExecutionProvider"]
    )


def classify(pair, text):
    tok, net = pair
    with lock:
        x = tok.encode(text)
        ids = np.array([x.ids], dtype=np.int64)
        logits = net.run(None, {"input_ids": ids, "attention_mask": np.ones_like(ids)})[
            0
        ][0]
    p = np.exp(logits - logits.max())
    p /= p.sum()
    return dict(
        predicted_emotion=LABELS[p.argmax()],
        confidence=float(p.max()),
        all_probabilites=dict(zip(LABELS, map(float, p))),
        truncated=bool(x.overflowing),
    )
