from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any

FEATURES = ("follow_affinity", "interest_match", "engagement", "recency", "novelty")


def load_rows(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            if "label" not in row:
                raise ValueError(f"Missing label in training row: {line[:120]}")
            rows.append(row)
    return rows


def train(rows: list[dict[str, Any]], epochs: int = 400, learning_rate: float = 0.25) -> tuple[dict[str, float], float]:
    if len(rows) < 4:
        raise ValueError("Need at least four labeled rows to train the recommender")
    weights = {feature: 0.0 for feature in FEATURES}
    bias = 0.0
    for _ in range(epochs):
        gradients = {feature: 0.0 for feature in FEATURES}
        bias_gradient = 0.0
        for row in rows:
            features = {feature: max(0.0, min(1.0, float(row.get(feature) or 0.0))) for feature in FEATURES}
            label = 1.0 if int(row["label"]) == 1 else 0.0
            z = bias + sum(weights[feature] * features[feature] for feature in FEATURES)
            prediction = 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z))))
            error = prediction - label
            for feature in FEATURES:
                gradients[feature] += error * features[feature]
            bias_gradient += error
        count = max(1, len(rows))
        for feature in FEATURES:
            weights[feature] -= learning_rate * gradients[feature] / count
        bias -= learning_rate * bias_gradient / count
    return weights, bias


def main() -> None:
    parser = argparse.ArgumentParser(description="Train the Qlipzagram reel ranking model")
    parser.add_argument("--input", required=True, help="JSONL rows with features and label (0/1)")
    parser.add_argument("--output", default="weights.json", help="Output weights file")
    parser.add_argument("--epochs", type=int, default=400)
    parser.add_argument("--learning-rate", type=float, default=0.25)
    args = parser.parse_args()

    rows = load_rows(Path(args.input))
    weights, bias = train(rows, epochs=args.epochs, learning_rate=args.learning_rate)
    payload = {"weights": weights, "bias": bias}
    Path(args.output).write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(payload, indent=2))


if __name__ == "__main__":
    main()