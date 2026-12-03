"""Small, reproducible models for the local hackathon demo."""

import math
import random
from statistics import mean


CATEGORIES = {"ファッション": 4800, "本・ホビー": 3000, "家電": 11000, "暮らし": 5600}
CONDITIONS = {"新品同様": 1.0, "良好": 0.78, "使用感あり": 0.53}


def demo_data():
    rng = random.Random(12)
    return [
        (category, condition, round(base * ratio * rng.uniform(0.75, 1.25)))
        for category, base in CATEGORIES.items()
        for condition, ratio in CONDITIONS.items()
        for _ in range(24)
    ]


def fit_prices(rows):
    groups = {}
    for category, condition, price in rows:
        groups.setdefault((category, condition), []).append(price)
    return {key: mean(values) for key, values in groups.items()}


def train():
    rows = demo_data()
    test = rows[::4]
    training = [row for index, row in enumerate(rows) if index % 4]
    predictions = fit_prices(training)
    baseline = mean(row[2] for row in training)
    mae = mean(abs(predictions[(category, condition)] - price) for category, condition, price in test)
    baseline_mae = mean(abs(baseline - row[2]) for row in test)

    # Train k-means on log prices, with condition represented on a comparable scale.
    points = sorted((math.log(price), CONDITIONS[condition]) for _, condition, price in training)
    centers = [points[round((len(points) - 1) * q)] for q in (0.2, 0.5, 0.8)]
    for _ in range(30):
        groups = [[] for _ in centers]
        for point in points:
            index = min(range(len(centers)), key=lambda i: math.dist(point, centers[i]))
            groups[index].append(point)
        updated = [tuple(map(mean, zip(*group))) if group else center for group, center in zip(groups, centers)]
        if updated == centers:
            break
        centers = updated
    return predictions, sorted(centers), {"test_count": len(test), "mae": round(mae), "baseline_mae": round(baseline_mae)}


PREDICTIONS, CENTERS, METRICS = train()


def estimate(category, condition):
    return round(PREDICTIONS[(category, condition)] / 100) * 100


def cluster(price, condition):
    point = (math.log(price), CONDITIONS[condition])
    index = min(range(len(CENTERS)), key=lambda i: math.dist(point, CENTERS[i]))
    return ["お手頃", "スタンダード", "プレミアム"][index]
