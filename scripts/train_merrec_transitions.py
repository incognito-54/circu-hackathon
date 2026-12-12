"""Train Circu's category transition prior from one pinned MerRec shard.

Requires pandas and pyarrow. Download the file identified by SOURCE from the
publisher into a temporary directory, then run:

    python scripts/train_merrec_transitions.py /tmp/000000000000.parquet \
        --output web/merrec-category-transitions.json

Only aggregates are saved. This is one May 2023 Mercari US shard; sessions
are observed as far as this shard covers them. Neither the mapping nor this
sample represents the full US or Japanese market or Circu's own customers.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path

import pandas as pd
import pyarrow.parquet as pq


CATEGORIES = ("ファッション", "本・ホビー", "家電", "暮らし")
ROOT_CATEGORIES = {
    "Women": "ファッション",
    "Men": "ファッション",
    "Books": "本・ホビー",
    "Toys & Collectibles": "本・ホビー",
    "Arts & Crafts": "本・ホビー",
    "Electronics": "家電",
    "Home": "暮らし",
}
SUBCATEGORIES = {
    ("Electronics", "Media"): "本・ホビー",
    ("Electronics", "Video games & consoles"): "本・ホビー",
    ("Electronics", "Video Game Merchandise"): "本・ホビー",
    ("Home", "Home appliances"): "家電",
    ("Home", "Kitchen Small Appliances"): "家電",
}
SESSION = ["user_id", "session_id"]
COLUMNS = [*SESSION, "stime", "item_id", "event_id", "c0_name", "c1_name"]
CUTOFF = pd.Timestamp("2023-05-25T00:00:00Z")
PRIOR_STRENGTH = 20
SOURCE = {
    "dataset": "MerRec",
    "authors": "Lichi Li, Zainul Abi Din, Zhen Tan, Sam London, Tianlong Chen, Ajay Daptardar",
    "datasetUrl": "https://huggingface.co/datasets/mercari-us/merrec",
    "paperUrl": "https://doi.org/10.1145/3690624.3709394",
    "revision": "dd2b3c6f6f19d4814bb839ee6e8ab41926a14343",
    "shard": "20230501/000000000000.parquet",
    "sha256": "a313f33486c8c2fdb2f40be3d0570a27fe814d0436bd4c1e8050522d4449b468",
    "license": "CC BY-NC 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-nc/4.0/",
    "modifications": "Mapped categories and aggregated timestamp-ordered item views into transition counts and probabilities.",
    "limitations": "One May 2023 Mercari US shard and four mapped categories. Sessions may be partial; results describe only this sample and do not measure Circu users, purchases, or text matching.",
}


def file_sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def observed_transitions(rows):
    views = rows.loc[rows["event_id"].eq("item_view")].dropna(subset=[*SESSION, "stime", "item_id"]).copy()
    views["stime"] = pd.to_datetime(views["stime"], utc=True)
    count = {
        "sourceRows": len(rows),
        "itemViewRows": len(views),
        "firstViewUtc": views["stime"].min().isoformat(),
        "lastViewUtc": views["stime"].max().isoformat(),
    }
    views["category"] = views["c0_name"].map(ROOT_CATEGORIES)
    for (root, subcategory), target in SUBCATEGORIES.items():
        views.loc[views["c0_name"].eq(root) & views["c1_name"].eq(subcategory), "category"] = target
    count["mappedViewRows"] = int(views["category"].notna().sum())

    # Sessions with distinct items at the same timestamp have no known ordering.
    timestamp_keys = [*SESSION, "stime"]
    views = views.drop_duplicates([*timestamp_keys, "item_id"])
    ambiguous = views.loc[views.duplicated(timestamp_keys, keep=False), SESSION].drop_duplicates()
    if not ambiguous.empty:
        invalid = pd.MultiIndex.from_frame(ambiguous)
        views = views.loc[~pd.MultiIndex.from_frame(views[SESSION]).isin(invalid)]
    count["timeTieSessionsExcluded"] = len(ambiguous)

    bounds = views.groupby(SESSION, sort=False)["stime"].agg(started="min", ended="max")
    bounds["partition"] = "crossing"
    bounds.loc[bounds["ended"].lt(CUTOFF), "partition"] = "train"
    bounds.loc[bounds["started"].ge(CUTOFF), "partition"] = "test"

    # Keep unmapped views even when repeated, so they break adjacent mapped pairs.
    ordered = views.sort_values(timestamp_keys)
    repeat = ordered.duplicated([*SESSION, "item_id"])
    ordered = ordered.loc[~repeat | ordered["category"].isna()].copy()
    count["repeatedMappedViewsExcluded"] = len(views) - len(ordered)
    ordered["from"] = ordered.groupby(SESSION, sort=False)["category"].shift()
    pairs = ordered.dropna(subset=["from", "category"]).join(bounds["partition"], on=SESSION)
    count["crossingSessionsExcluded"] = int(bounds["partition"].eq("crossing").sum())
    count["observedSessions"] = len(bounds) + len(ambiguous)
    return pairs, count


def learn(pairs):
    train = pairs.loc[pairs["partition"].eq("train")]
    test = pairs.loc[pairs["partition"].eq("test")]
    if train.empty or test.empty:
        raise ValueError("Expected transitions in both the training and test partitions")

    popular = train["category"].value_counts().reindex(CATEGORIES, fill_value=0)
    prior = {category: (int(popular[category]) + 1) / (len(train) + len(CATEGORIES)) for category in CATEGORIES}
    counts = train.groupby(["from", "category"]).size().unstack(fill_value=0)
    counts = counts.reindex(index=CATEGORIES, columns=CATEGORIES, fill_value=0)
    probabilities = {}
    for origin in CATEGORIES:
        row = counts.loc[origin]
        total = int(row.sum()) + PRIOR_STRENGTH
        probabilities[origin] = {
            target: round((int(row[target]) + PRIOR_STRENGTH * prior[target]) / total, 9)
            for target in CATEGORIES
        }

    # Stronger reference: assume the same retention rate in all four categories.
    stay_count = sum(int(counts.loc[category, category]) for category in CATEGORIES)
    stay_rate = (stay_count + 1) / (len(train) + 2)
    same_category = {
        origin: {
            target: stay_rate if target == origin else (1 - stay_rate) * prior[target] / (1 - prior[origin])
            for target in CATEGORIES
        }
        for origin in CATEGORIES
    }
    test_counts = test.groupby(["from", "category"]).size()

    def measure(distributions):
        top = {origin: max(CATEGORIES, key=distribution.get) for origin, distribution in distributions.items()}
        correct = sum(count for (origin, target), count in test_counts.items() if top[origin] == target)
        loss = sum(-count * math.log(distributions[origin][target]) for (origin, target), count in test_counts.items())
        return {"hitAt1": round(correct / len(test), 6), "logLoss": round(loss / len(test), 6)}

    evaluation = {
        "target": "category of the next distinct mapped listing view in that session, without crossing unmapped events",
        "splitCutoffUtc": CUTOFF.isoformat(),
        "trainSessionsWithTransitions": len(train[SESSION].drop_duplicates()),
        "testSessionsWithTransitions": len(test[SESSION].drop_duplicates()),
        "trainTransitions": len(train),
        "testTransitions": len(test),
        "trainTransitionsFromCategory": {origin: int(counts.loc[origin].sum()) for origin in CATEGORIES},
        "model": measure(probabilities),
        "baseline": measure({origin: prior for origin in CATEGORIES}),
        "baselineMethod": "global next-view category popularity with add-one smoothing, fitted only on training sessions",
        "sameCategoryBaseline": measure(same_category),
        "sameCategoryBaselineMethod": "one shared probability of staying in the source category, with other destinations based on training popularity",
    }
    return probabilities, prior, evaluation


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="pinned MerRec Parquet shard on the local filesystem")
    parser.add_argument("--output", type=Path, required=True, help="destination for the aggregate model JSON")
    args = parser.parse_args()
    if file_sha256(args.source) != SOURCE["sha256"]:
        parser.error("The input SHA-256 does not match the documented MerRec shard.")

    rows = pq.read_table(args.source, columns=COLUMNS).to_pandas()
    pairs, counts = observed_transitions(rows)
    probabilities, prior, evaluation = learn(pairs)
    source = {
        **SOURCE,
        "downloadUrl": f"{SOURCE['datasetUrl']}/resolve/{SOURCE['revision']}/{SOURCE['shard']}",
        **counts,
    }
    result = {
        "schemaVersion": 1,
        "source": source,
        "rootCategoryMapping": ROOT_CATEGORIES,
        "subcategoryOverrides": {f"{root} > {sub}": cat for (root, sub), cat in SUBCATEGORIES.items()},
        "priorStrength": PRIOR_STRENGTH,
        "evaluation": evaluation,
        "priorProbabilities": {category: round(value, 9) for category, value in prior.items()},
        "probabilities": probabilities,
    }
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(evaluation, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
