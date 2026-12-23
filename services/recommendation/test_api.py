from __future__ import annotations

import unittest

from fastapi.testclient import TestClient

from main import app


class ApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_health(self) -> None:
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")

    def test_rank_returns_ids(self) -> None:
        response = self.client.post("/rank", json={
            "candidates": [
                {"id": "1", "owner": "u1", "content": "#ai", "created_at": "2026-01-01T00:00:00Z", "like_count": 10},
                {"id": "2", "owner": "u2", "content": "plain", "created_at": "2026-01-01T00:00:00Z", "like_count": 2},
            ],
            "context": {"followed_ids": ["u1"], "interests": ["ai"]},
        })
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(len(body["ranked_ids"]), 2)
        self.assertEqual(body["ranked_ids"][0], "1")

    def test_rejects_empty_candidates(self) -> None:
        response = self.client.post("/rank", json={"candidates": [], "context": {}})
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()