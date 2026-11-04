"""Research pages keep a deterministic order when Mongo timestamps tie."""

from datetime import datetime, timezone
import unittest

from tests.test_research import ResearchFixture


class ResearchPaginationTests(ResearchFixture, unittest.TestCase):
    def test_equal_timestamps_have_unique_stable_pages_for_authors_and_dean(self):
        for index in range(6):
            self.create(title=f"Pagination example {index}")
        tied = datetime(2026, 11, 4, tzinfo=timezone.utc)
        ids = sorted(str(row["_id"]) for row in self.records.docs)
        for role, path, status, descending in (
            ("manager", "/research/records", "all", True),
            ("teacher", "/research/records", "all", True),
            ("dean", "/dean/research/records", "event_manager", True),
            ("dean", "/dean/research/records", "all", True),
            ("dean", "/dean/research/records", "submitted", False),
        ):
            with self.subTest(role=role, status=status):
                for row in self.records.docs:
                    row.update(updated_at=tied, submitted_at=tied,
                               verification_status="submitted" if status == "submitted" else "verified",
                               verified_by=None if status == "submitted" else {"role": "event_manager"})
                found = []
                for skip in (0, 2, 4):
                    body = self.call("GET", path, role, params={"status": status, "skip": skip, "limit": 2})
                    self.assertEqual(body["total"], 6)
                    found.extend(row["id"] for row in body["records"])
                self.assertEqual(found, list(reversed(ids)) if descending else ids)
                self.assertEqual(len(set(found)), 6)
