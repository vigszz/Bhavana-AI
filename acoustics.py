import io, math
import numpy as np
from fastapi import HTTPException


def decode(raw):
    import av

    try:
        samples = []
        with av.open(
            io.BytesIO(raw), options={"protocol_whitelist": "filex,pipe"}
        ) as stream:
            res = av.AudioResampler(format="s16", layout="mono", rate=16000)
            n = 0
            for frame in stream.decode(audio=0):
                for chunk in res.resample(frame):
                    samples.append(chunk.to_ndarray().flatten())
                    n += chunk.samples
                    if n > 512000:
                        raise ValueError()
        y = np.concatenate(samples).astype(float) / 32768
    except Exception:
        raise HTTPException(422, "Use a readable recording under 30 seconds.") from None
    if len(y) < 8000 or np.mean(y * y) < 1e-7:
        raise HTTPException(422, "Too short or quiet. Please record again.")
    return y


def measure(y):
    import librosa, parselmouth as pm
    from parselmouth.praat import call

    rms = librosa.feature.rms(y=y, frame_length=800, hop_length=320)[0]
    db = 20 * np.log10(rms + 1e-8)
    silent = db < max(-55, np.percentile(db, 95) - 28)
    gaps = np.diff(np.where(np.r_[True, ~silent, True])[0]) - 1
    gaps = gaps[gaps >= 12] * 0.02
    sound = pm.Sound(y, sampling_frequency=16000)
    pitch = sound.to_pitch(time_step=0.02, pitch_floor=65, pitch_ceiling=480)
    f = pitch.selected_array["frequency"]
    v = f[f > 0]
    weak = len(v) < 25 or len(v) < 0.15 * len(f) or np.mean(abs(y) > 0.99) > 0.01
    a = dict(
        seconds=round(len(y) / 16000, 2),
        energy_dbfs=round(float(10 * np.log10(np.mean(y * y))), 1),
        silence_pct=round(100 * float(silent.mean())),
        pause_s=round(float(gaps.mean()), 2) if len(gaps) else 0,
        quality="limited" if weak else "usable",
        energy=db[::4].round(1).tolist(),
    )
    if not weak:
        lo, mid, hi = np.percentile(v, [5, 50, 95])
        a.update(
            pitch_hz=round(mid),
            range_hz=[round(lo), round(hi)],
            variation_st=round(float(12 * np.log2(hi / lo)), 1),
            pitch_start=round(float(pitch.x1), 4),
            contour=f[::4].round().tolist(),
        )
        # Restrict perturbation measures to stable, mostly voiced recordings.
        if len(v) > 0.85 * len(f) and hi / lo < 1.18 and len(v) > 70:
            try:
                pulses = call(sound, "To PointProcess (periodic, cc)", 65, 480)
                j = call(pulses, "Get jitter (local)", 0, 0, 0.0001, 0.02, 1.3)
                s = call(
                    [sound, pulses], "Get shimmer (local)", 0, 0, 0.0001, 0.02, 1.3, 1.6
                )
                if math.isfinite(j + s):
                    a.update(
                        jitter_pct=round(j * 100, 2), shimmer_pct=round(s * 100, 2)
                    )
            except RuntimeError:
                pass
    return a
