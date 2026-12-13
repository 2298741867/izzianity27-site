"""izzianity27 — TensorFlow Soil & Vermiculture Vitality Model

Connects AI directly to grassroots soil stewardship:
predicts earthworm habitat vitality (0-100) and 500-year soil carbon outlook
from four accessible home-bin measurements:
  - moisture_pct (30..100, optimal ~75%)
  - temp_f       (40..95, optimal ~67 F)
  - cn_ratio     (10..60, optimal ~30:1 Carbon:Nitrogen)
  - ph           (4.5..9.0, optimal ~6.8)

Usage:
  pip install -r ml/requirements.txt
  python3 ml/soil_health_model.py
"""

import json
import math
from pathlib import Path
import numpy as np
import tensorflow as tf

RANGES = {
    "moisture_pct": (30.0, 100.0),
    "temp_f": (40.0, 95.0),
    "cn_ratio": (10.0, 60.0),
    "ph": (4.5, 9.0),
}


def target_scores(moisture: float, temp_f: float, cn: float, ph: float) -> tuple[float, float]:
    """Ecological ground-truth scoring curve for Eisenia fetida vermicomposting."""
    m_score = math.exp(-((moisture - 75.0) / 16.0) ** 2)
    t_score = math.exp(-((temp_f - 67.0) / 13.0) ** 2)
    cn_score = math.exp(-((cn - 30.0) / 14.0) ** 2)
    ph_score = math.exp(-((ph - 6.8) / 1.1) ** 2)

    vitality = 0.32 * m_score + 0.28 * t_score + 0.22 * cn_score + 0.18 * ph_score
    carbon_horizon = 0.45 * cn_score + 0.30 * m_score + 0.15 * ph_score + 0.10 * t_score
    return float(np.clip(vitality, 0.0, 1.0)), float(np.clip(carbon_horizon, 0.0, 1.0))


def build_dataset(samples: int = 2400, seed: int = 27):
    rng = np.random.default_rng(seed)
    m = rng.uniform(*RANGES["moisture_pct"], size=samples)
    t = rng.uniform(*RANGES["temp_f"], size=samples)
    cn = rng.uniform(*RANGES["cn_ratio"], size=samples)
    ph = rng.uniform(*RANGES["ph"], size=samples)

    x = np.stack([
        (m - 30.0) / 70.0,
        (t - 40.0) / 55.0,
        (cn - 10.0) / 50.0,
        (ph - 4.5) / 4.5,
    ], axis=1).astype(np.float32)

    y = np.array([target_scores(m[i], t[i], cn[i], ph[i]) for i in range(samples)], dtype=np.float32)
    return x, y


def main():
    tf.keras.utils.set_random_seed(27)
    x, y = build_dataset()

    model = tf.keras.Sequential([
        tf.keras.layers.Input(shape=(4,)),
        tf.keras.layers.Dense(12, activation="relu", name="hidden_1"),
        tf.keras.layers.Dense(8, activation="relu", name="hidden_2"),
        tf.keras.layers.Dense(2, activation="sigmoid", name="soil_outputs"),
    ])
    model.compile(optimizer=tf.keras.optimizers.Adam(learning_rate=0.015), loss="mse", metrics=["mae"])
    history = model.fit(x, y, epochs=120, batch_size=64, validation_split=0.15, verbose=0)

    val_mae = float(history.history["val_mae"][-1])
    print(f"Trained izzianity27 TensorFlow Soil Model — val_mae={val_mae:.4f}")

    layers_export = []
    for layer in model.layers:
        w, b = layer.get_weights()
        layers_export.append({
            "name": layer.name,
            "activation": layer.activation.__name__,
            "kernel": np.round(w, 6).tolist(),
            "bias": np.round(b, 6).tolist(),
        })

    payload = {
        "model": "izzianity27-soil-vitality-v1",
        "framework": f"tensorflow-{tf.__version__}",
        "inputs": ["moisture_pct", "temp_f", "cn_ratio", "ph"],
        "ranges": RANGES,
        "outputs": ["vitality", "carbon_horizon"],
        "val_mae": round(val_mae, 5),
        "layers": layers_export,
    }

    out_path = Path(__file__).resolve().parent.parent / "site" / "soil-model-weights.json"
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"Exported portable TF.js/Edge weights to {out_path}")


if __name__ == "__main__":
    main()
