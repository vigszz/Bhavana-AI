from local import *
import time, json, csv, sys
from sklearn.metrics import f1_score, accuracy_score


def evaluate(rows):
    pair = load()
    y = []
    pred = []
    times = []
    for text, label in rows:
        now = time.perf_counter()
        r = classify(pair, text)
        times.append(time.perf_counter() - now)
        y.append(label)
        pred.append(r["predicted_emotion"])
    print(
        len(y),
        accuracy_score(y, pred),
        f1_score(y, pred, average="macro"),
        np.median(times) * 1000,
        flush=True,
    )


if __name__ == "__main__":
    with open("evaluation/challenge_predictions.csv", encoding="utf8") as f:
        evaluate([(x["text"], x["primary"]) for x in csv.DictReader(f)])
    if len(sys.argv) > 1:
        evaluate(json.load(open(sys.argv[1], encoding="utf8")))
