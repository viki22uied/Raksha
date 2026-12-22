"""Train the LSTM autoencoder and export it for the TypeScript server.

It only ever sees normal trips. A trip it cannot rebuild well is unusual.

    pip install -r ml/requirements.txt
    python ml/train.py
"""

import gzip
import json
from pathlib import Path

import numpy as np
import tensorflow as tf
from simulate import PINGS, labelled, normal

ROOT = Path(__file__).resolve().parents[1]
SEED = 42
TRAIN_WINDOWS = 12_500  # x 20 pings = 250,000 GPS samples
FEATURES = ["implied_speed", "reported_speed", "turn", "time_gap", "jolt"]


def features(windows):
    """Must match `buildFeatures` in src/services/lstm.service.ts.

    The server drops the first ping when it builds a sequence, and the first
    step has no previous point, so 20 pings give 18 steps.
    """
    points = windows[:, 1:]
    gaps = np.diff(windows[:, :, 3], axis=1)[:, 1:]
    lat, lng = np.radians(points[:, :, 0]), np.radians(points[:, :, 1])
    dlat, dlng = np.diff(lat, axis=1), np.diff(lng, axis=1)
    a = np.sin(dlat / 2) ** 2 + np.cos(lat[:, :-1]) * np.cos(lat[:, 1:]) * np.sin(dlng / 2) ** 2
    metres = 2 * 6_371_000 * np.arctan2(np.sqrt(a), np.sqrt(1 - a))

    bearing = np.arctan2(dlng * np.cos(lat[:, :-1]), dlat)
    change = np.abs((np.diff(bearing, axis=1) + np.pi) % (2 * np.pi) - np.pi) / np.pi
    far = metres > 30  # below this, direction is mostly GPS error
    turn = np.zeros_like(metres)
    turn[:, 1:] = np.where(far[:, 1:] & far[:, :-1], change, 0)

    accel = points[:, 1:, 4]
    return np.stack(
        [
            np.log1p(metres / np.maximum(gaps, 1) * 3.6),
            np.log1p(points[:, 1:, 2]),
            turn,
            np.log1p(gaps / 60),
            np.where(accel > 0, np.log1p(np.abs(accel - 9.8)), 0),
        ],
        axis=2,
    )


def main():
    tf.keras.utils.set_random_seed(SEED)
    raw = features(normal(np.random.default_rng(SEED), TRAIN_WINDOWS))
    mean, std = raw.mean((0, 1)), raw.std((0, 1))
    data = ((raw - mean) / std).astype("float32")
    steps, width = data.shape[1:]

    model = tf.keras.Sequential(
        [
            tf.keras.layers.Input((steps, width)),
            tf.keras.layers.LSTM(24),
            tf.keras.layers.Dense(12, activation="tanh"),
            tf.keras.layers.RepeatVector(steps),
            tf.keras.layers.LSTM(24, return_sequences=True),
            tf.keras.layers.Dense(width),
        ]
    )
    model.compile(tf.keras.optimizers.Adam(3e-3), "mse")
    split = int(len(data) * 0.9)
    stop = tf.keras.callbacks.EarlyStopping(patience=6, restore_best_weights=True)
    slow = tf.keras.callbacks.ReduceLROnPlateau(patience=3, factor=0.4)
    model.fit(data[:split], data[:split], validation_data=(data[split:], data[split:]),
              epochs=60, batch_size=128, callbacks=[stop, slow], verbose=2)

    def errors(windows):
        x = ((features(windows) - mean) / std).astype("float32")
        # The worst step, so one strange moment is not averaged away.
        return ((model.predict(x, verbose=0) - x) ** 2).mean(2).max(1)

    # Normal trips that were not used for training set the limit: 1 in 100 passes it.
    threshold = float(np.quantile(errors(normal(np.random.default_rng(SEED + 1), 4000)), 0.99))

    encoder, bottleneck, _, decoder, output = model.layers
    lstm = lambda layer: dict(zip(("kernel", "recurrent", "bias"), (w.tolist() for w in layer.get_weights())))
    dense = lambda layer: dict(zip(("kernel", "bias"), (w.tolist() for w in layer.get_weights())))
    exported = {
        "version": "lstm-autoencoder-v1",
        "steps": steps,
        "features": FEATURES,
        "mean": mean.tolist(),
        "std": std.tolist(),
        "threshold": threshold,
        "encoder": lstm(encoder),
        "bottleneck": dense(bottleneck),
        "decoder": lstm(decoder),
        "output": dense(output),
    }
    rounded = json.loads(json.dumps(exported), parse_float=lambda x: float(f"{float(x):.7g}"))
    (ROOT / "models").mkdir(exist_ok=True)
    (ROOT / "models/anomaly-lstm.json").write_text(json.dumps(rounded) + "\n")

    # A separate test set, scored by the server's own code: npm run evaluate
    windows, kinds = labelled(np.random.default_rng(SEED + 2), 4000)
    assert windows.shape[1] == PINGS
    test = [
        {"kind": kind, "error": round(float(error), 5),
         "pings": [[round(v, d) for v, d in zip(row, (6, 6, 2, 1, 2))] for row in trip.tolist()]}
        for trip, kind, error in zip(windows, kinds, errors(windows))
    ]
    with gzip.GzipFile(ROOT / "ml/test-set.json.gz", "wb", mtime=0) as file:
        file.write(json.dumps(test).encode())

    found = np.array([t["error"] for t in test]) > threshold
    truth = np.array([bool(k) for k in kinds])
    print(f"threshold {threshold:.3f}  precision {truth[found].mean():.3f}  recall {found[truth].mean():.3f}")
    for kind in sorted(set(kinds)):
        mask = np.array(kinds) == kind
        print(f"  {kind or 'normal':18} flagged {found[mask].mean():.3f} of {mask.sum()}")


if __name__ == "__main__":
    main()
