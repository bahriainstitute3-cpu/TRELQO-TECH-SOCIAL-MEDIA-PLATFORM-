from __future__ import annotations

import unittest

from ranking import hashtags, rank_candidates, score_candidate


class RankingTests(unittest.TestCase):
    def test_hashtags(self) -> None:
        self.assertEqual(hashtags("Hello #Travel and #travel_friendly #AI"), ["travel", "travel_friendly", "ai"])

    def test_followed_author_is_preferred(self) -> None:
        candidates = [
            {"id": "1", "owner": "u2", "content": "generic", "created_at": "2026-01-01T00:00:00Z", "like_count": 500},
            {"id": "2", "owner": "u1", "content": "hello", "created_at": "2026-01-01T00:00:00Z", "like_count": 2},
        ]
        ranked = rank_candidates(candidates, {"followed_ids": ["u1"]})
        self.assertEqual(ranked[0]["id"], "2")

    def test_interest_matching(self) -> None:
        candidates = [
            {"id": "1", "owner": "u2", "content": "a #cooking post", "created_at": "2026-01-01T00:00:00Z"},
            {"id": "2", "owner": "u3", "content": "a #travel post", "created_at": "2026-01-01T00:00:00Z"},
        ]
        ranked = rank_candidates(candidates, {"interests": ["cooking"]})
        self.assertEqual(ranked[0]["id"], "1")

    def test_seen_candidates_are_excluded(self) -> None:
        candidates = [
            {"id": "1", "owner": "u1", "content": "one", "created_at": "2026-01-01T00:00:00Z"},
            {"id": "2", "owner": "u2", "content": "two", "created_at": "2026-01-01T00:00:00Z"},
        ]
        ranked = rank_candidates(candidates, {"exclude_ids": ["1"]})
        self.assertEqual([item["id"] for item in ranked], ["2"])

    def test_not_interested_and_hidden_creators_are_excluded(self) -> None:
        candidates = [
            {"id": "1", "owner": "u1", "content": "one"},
            {"id": "2", "owner": "u2", "content": "two"},
            {"id": "3", "owner": "u3", "content": "three"},
        ]
        ranked = rank_candidates(candidates, {"not_interested_ids": ["1"], "hidden_creator_ids": ["u2"]})
        self.assertEqual([item["id"] for item in ranked], ["3"])

    def test_muted_tags_lower_and_show_more_feedback_ranks_up(self) -> None:
        candidates = [
            {"id": "1", "owner": "u1", "content": "#gardening", "created_at": "2026-01-01T00:00:00Z"},
            {"id": "2", "owner": "u2", "content": "#cooking", "created_at": "2026-01-01T00:00:00Z"},
        ]
        ranked = rank_candidates(candidates, {"interests": ["gardening"], "muted_hashtags": ["gardening"], "more_like_this_ids": ["2"]})
        self.assertEqual(ranked[0]["id"], "2")

    def test_home_and_explore_use_distinct_ranking_weights(self) -> None:
        candidates = [
            {"id": "1", "owner": "followed", "content": "#general", "created_at": "2026-01-01T00:00:00Z"},
            {"id": "2", "owner": "other", "content": "#gardening", "created_at": "2026-01-01T00:00:00Z"},
        ]
        shared = {"followed_ids": ["followed"], "interests": ["gardening"]}
        home = rank_candidates(candidates, {**shared, "feed_type": "home"})
        explore = rank_candidates(candidates, {**shared, "feed_type": "explore"})
        self.assertEqual(home[0]["id"], "1")
        self.assertEqual(explore[0]["id"], "2")

    def test_diversity_limits_repeated_authors(self) -> None:
        candidates = [
            {"id": "1", "owner": "u1", "content": "one", "created_at": "2026-01-01T00:00:00Z", "like_count": 10},
            {"id": "2", "owner": "u2", "content": "two", "created_at": "2026-01-01T00:00:01Z", "like_count": 9},
            {"id": "3", "owner": "u1", "content": "three", "created_at": "2026-01-01T00:00:02Z", "like_count": 8},
        ]
        ranked = rank_candidates(candidates, {})
        self.assertNotEqual(ranked[0]["owner"], ranked[1]["owner"])

    def test_score_features_are_normalized(self) -> None:
        candidate = {"id": "1", "owner": "u1", "content": "#ai", "created_at": "2026-01-01T00:00:00Z", "like_count": 10, "comment_count": 2, "view_count": 100}
        score, features = score_candidate(candidate, {"followed_ids": ["u1"], "interests": ["ai"]})
        self.assertGreater(score, 0)
        self.assertEqual(features["follow_affinity"], 1.0)
        self.assertEqual(features["interest_match"], 1.0)
        self.assertGreaterEqual(features["engagement"], 0.0)
        self.assertLessEqual(features["engagement"], 1.0)
        self.assertGreaterEqual(features["recency"], 0.0)
        self.assertLessEqual(features["recency"], 1.0)

    def test_custom_weights(self) -> None:
        candidates = [
            {"id": "1", "owner": "u1", "content": "x", "created_at": "2026-01-01T00:00:00Z"},
            {"id": "2", "owner": "u2", "content": "y", "created_at": "2026-01-02T00:00:00Z"},
        ]
        ranked = rank_candidates(candidates, {}, {"follow_affinity": 0.0, "interest_match": 0.0, "engagement": 0.0, "recency": 1.0, "novelty": 0.0})
        self.assertEqual(ranked[0]["id"], "2")


if __name__ == "__main__":
    unittest.main()
