from __future__ import annotations

import os
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from ranking import load_weights, rank_candidates

app = FastAPI(title="Qlipzagram Recommendation Service", version="1.0.0")

allowed_origins = [origin.strip() for origin in os.environ.get("ALLOWED_ORIGINS", "*").split(",") if origin.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

WEIGHTS = load_weights(os.environ.get("RECOMMENDATION_WEIGHTS"))


class RankRequest(BaseModel):
    candidates: list[dict[str, Any]] = Field(min_length=1, max_length=200)
    context: dict[str, Any] = Field(default_factory=dict)


class RankResponse(BaseModel):
    ranked_ids: list[str]
    scores: dict[str, float]
    model: str = "hybrid-v1"


@app.get("/health")
def health() -> dict[str, object]:
    return {"status": "ok", "model": "hybrid-v1", "weights_loaded": WEIGHTS is not None}


@app.post("/rank", response_model=RankResponse)
def rank(payload: RankRequest) -> RankResponse:
    try:
        ranked = rank_candidates(payload.candidates, payload.context, WEIGHTS)
    except Exception as error:  # pragma: no cover - defensive boundary
        raise HTTPException(status_code=422, detail=f"Could not rank recommendations: {error}") from error
    return RankResponse(
        ranked_ids=[str(item["id"]) for item in ranked],
        scores={str(item["id"]): float(item["score"]) for item in ranked},
    )