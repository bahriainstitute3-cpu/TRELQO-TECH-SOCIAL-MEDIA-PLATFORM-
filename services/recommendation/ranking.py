from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from typing import Any, Mapping, Sequence

HASH_TAG = re.compile(r"#([A-Za-z0-9_]+)")

DEFAULT_WEIGHTS = {
    "follow_affinity": 2.0,
    "interest_match": 1.6,
    "creator_affinity": 0.75,
    "feedback": 0.8,
    "engagement": 0.9,
    "recency": 0.7,
    "novelty": 0.45,
}

FEED_WEIGHTS = {
    "for_you": DEFAULT_WEIGHTS,
    "home": {**DEFAULT_WEIGHTS, "follow_affinity": 2.8, "interest_match": 1.4, "engagement": 0.55, "recency": 1.0},
    "explore": {**DEFAULT_WEIGHTS, "follow_affinity": 0.25, "interest_match": 2.4, "engagement": 0.5, "recency": 0.85},
    "trending": {**DEFAULT_WEIGHTS, "follow_affinity": 0.2, "interest_match": 0.75, "engagement": 1.6, "recency": 1.4},
}

DIVERSITY_PENALTY = 0.35


def _as_id(value: Any) -> str:
    return str(value or "")


def _timestamp(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def hashtags(text: Any) -> list[str]:
    if not text:
        return []
    return [match.group(1).lower() for match in HASH_TAG.finditer(str(text))]


def _engagement(candidate: Mapping[str, Any]) -> float:
    likes = max(0.0, float(candidate.get("like_count") or 0))
    comments = max(0.0, float(candidate.get("comment_count") or 0))
    reposts = max(0.0, float(candidate.get("repost_count") or 0))
    views = max(0.0, float(candidate.get("view_count") or 0))
    return math.log1p(likes) + (2.0 * math.log1p(comments)) + (1.5 * math.log1p(reposts)) + (0.45 * math.log1p(views))


def score_candidate(
    candidate: Mapping[str, Any],
    context: Mapping[str, Any],
    weights: Mapping[str, float] | None = None,
) -> tuple[float, dict[str, float]]:
    feed_type = str((context or {}).get("feed_type") or "for_you")
    merged = {**FEED_WEIGHTS.get(feed_type, DEFAULT_WEIGHTS), **(weights or {})}
    owner = _as_id(candidate.get("owner") or candidate.get("owner_id"))
    followed = {_as_id(item) for item in (context.get("followed_ids") or [])}
    excluded = {_as_id(item) for item in (context.get("exclude_ids") or context.get("seen_ids") or [])}
    candidate_id = _as_id(candidate.get("id"))
    less_like_ids = {_as_id(item) for item in (context.get("less_like_this_ids") or [])}
    more_like_ids = {_as_id(item) for item in (context.get("more_like_this_ids") or [])}
    affinity = context.get("creator_affinity") or {}
    creator_affinity = min(1.0, max(0.0, float(affinity.get(owner, 0.0)))) if isinstance(affinity, Mapping) else 0.0
    created = _timestamp(candidate.get("created_at"))
    age_hours = max(0.0, (datetime.now(timezone.utc) - created).total_seconds() / 3600) if created else 24.0

    follow_affinity = 1.0 if owner in followed else 0.0
    candidate_tags = {tag.lower() for tag in hashtags(candidate.get("content"))}
    category = candidate.get("category")
    if isinstance(category, str) and category.strip():
        candidate_tags.add(category.strip().lower().lstrip("#"))
    elif isinstance(category, Sequence) and not isinstance(category, (str, bytes)):
        candidate_tags.update(str(item).lower().strip().lstrip("#") for item in category if str(item).strip())
    interests = {str(tag).lower() for tag in (context.get("interests") or [])}
    muted = {str(tag).lower().strip().lstrip("#") for tag in (context.get("muted_hashtags") or [])}
    interest_match = min(1.0, len(candidate_tags.intersection(interests)) / max(1, min(3, len(interests)))) if candidate_tags else 0.0
    if candidate_tags.intersection(muted):
        interest_match *= 0.15
    feedback = 1.0 if candidate_id in more_like_ids else -1.0 if candidate_id in less_like_ids else 0.0
    novelty = 0.0 if candidate_id in excluded else 1.0
    recency = math.exp(-min(age_hours, 24.0 * 7) / (24.0 * 2))
    engagement = min(_engagement(candidate), 24.0) / 24.0

    features = {
        "follow_affinity": follow_affinity,
        "interest_match": interest_match,
        "creator_affinity": creator_affinity,
        "feedback": feedback,
        "engagement": engagement,
        "recency": recency,
        "novelty": novelty,
    }
    score = sum(merged.get(key, 0.0) * value for key, value in features.items())
    return score, features


def _author(candidate: Mapping[str, Any]) -> str:
    return _as_id(candidate.get("owner") or candidate.get("owner_id"))


def rank_candidates(
    candidates: Sequence[Mapping[str, Any]],
    context: Mapping[str, Any] | None = None,
    weights: Mapping[str, float] | None = None,
) -> list[dict[str, Any]]:
    ctx = context or {}
    feed_type = str(ctx.get("feed_type") or "for_you")
    merged = {**FEED_WEIGHTS.get(feed_type, DEFAULT_WEIGHTS), **(weights or {})}
    excluded = {_as_id(item) for item in (ctx.get("exclude_ids") or ctx.get("seen_ids") or [])}
    not_interested = {_as_id(item) for item in (ctx.get("not_interested_ids") or [])}
    hidden_creators = {_as_id(item) for item in (ctx.get("hidden_creator_ids") or [])}
    pool = [
        candidate for candidate in candidates
        if _as_id(candidate.get("id")) not in excluded | not_interested
        and _author(candidate) not in hidden_creators
    ]
    if not pool:
        return []

    scored: list[tuple[float, Mapping[str, Any], dict[str, float]]] = []
    for candidate in pool:
        base, features = score_candidate(candidate, ctx, merged)
        scored.append((base, candidate, features))
    scored.sort(
        key=lambda item: (
            -item[0],
            str(item[1].get("created_at") or ""),
            _as_id(item[1].get("id")),
        )
    )

    author_counts: dict[str, int] = {}
    ranked: list[dict[str, Any]] = []
    remaining = scored[:]
    while remaining:
        best_index = 0
        best_key: tuple[float, str, str] | None = None
        for index, (base, candidate, _) in enumerate(remaining):
            author = _author(candidate)
            penalty = DIVERSITY_PENALTY * min(1.0, author_counts.get(author, 0) / 2.0)
            key = (base - penalty, str(candidate.get("created_at") or ""), _as_id(candidate.get("id")))
            if best_key is None or key[:2] > best_key[:2] or (key[:2] == best_key[:2] and key[2] > best_key[2]):
                best_index = index
                best_key = key
        base, candidate, features = remaining.pop(best_index)
        author_counts[_author(candidate)] = author_counts.get(_author(candidate), 0) + 1
        ranked.append({
            "id": _as_id(candidate.get("id")),
            "owner": _author(candidate),
            "score": round(base, 6),
            "features": features,
        })

    return ranked


def rank_ids(
    candidates: Sequence[Mapping[str, Any]],
    context: Mapping[str, Any] | None = None,
    weights: Mapping[str, float] | None = None,
) -> list[str]:
    return [str(item["id"]) for item in rank_candidates(candidates, context, weights)]


def load_weights(path: str | None = None) -> dict[str, float] | None:
    if not path:
        return None
    try:
        import json
        from pathlib import Path

        payload = json.loads(Path(path).read_text(encoding="utf-8"))
        return {str(key): float(value) for key, value in payload.get("weights", payload).items() if key in DEFAULT_WEIGHTS}
    except (OSError, ValueError, TypeError):
        return None
