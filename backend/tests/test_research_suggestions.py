"""Dean autocomplete uses the same visibility and filters as the research lists."""

import unittest
from unittest.mock import patch

from app.models.documents import new_research_record_document
from app.utils.auth import get_current_user
from tests.test_research import ResearchFixture, TEACHER_ID, OTHER_TEACHER_ID, TOKENS


class ResearchSuggestionTests(ResearchFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        for row in self.users.docs:
            if row["_id"] == TEACHER_ID:
                row.update(name="Gauri Rao", email="gauri@faculty.test")
            elif row["_id"] == OTHER_TEACHER_ID:
                row.update(name="Megha Sen", email="megha@faculty.test")

    def record(self, title, **overrides):
        row = new_research_record_document(
            faculty_id=str(TEACHER_ID), created_by=TOKENS["Bearer manager"],
            category="journal", title=title, record_date="2026-10-01",
            outcome_status="published", details={},
        )
        row.update(verification_status="verified", verified_by={"role": "event_manager"})
        row.update(overrides)
        self.records.insert_one(row)

    def suggest(self, q, **filters):
        return self.call("GET", "/dean/research/search-suggestions", "dean", params={"q": q, **filters})["suggestions"]

    def test_single_character_prefix_and_contains_matches_titles_and_coauthors(self):
        self.record("Genomics study", co_faculty_ids=[str(OTHER_TEACHER_ID)])
        self.record("Mountain diagnostics")
        self.record("Genomics study")
        choices = self.suggest("g")
        self.assertEqual({item["value"] for item in choices}, {"Gauri Rao", "Megha Sen", "Genomics study", "Mountain diagnostics"})
        self.assertEqual(len(choices), 4)
        self.assertEqual(choices, self.suggest("G"))
        self.assertEqual({item["kind"] for item in choices}, {"title", "faculty"})

    def test_results_come_from_all_records_and_have_a_bounded_limit(self):
        for index in range(40):
            self.record(f"Genomics research {index:02d}")
        choices = self.suggest("Genomics research 39")
        self.assertEqual([item["value"] for item in choices], ["Genomics research 39"])
        self.assertEqual(len(self.suggest("genomics", limit=5)), 5)
        self.records.docs[0]["co_faculty_ids"] = [str(OTHER_TEACHER_ID)]
        limited = self.suggest("g", limit=5)
        self.assertEqual({item["kind"] for item in limited}, {"title", "faculty"})
        self.assertIn("Megha Sen", [item["value"] for item in limited])

    def test_drafts_removed_records_and_people_without_visible_research_are_excluded(self):
        self.record("Ghost draft", verification_status="draft")
        self.record("Gone record", manager_removed_at="2026-11-04")
        self.record("Graduate submission", verification_status="submitted", verified_by=None)
        self.assertEqual(self.suggest("g"), [])
        choices = self.suggest("g", status="all")
        self.assertEqual({item["value"] for item in choices}, {"Gauri Rao", "Graduate submission"})
        self.assertNotIn("Megha Sen", [item["value"] for item in choices])

    def test_category_year_dates_status_and_faculty_filters_match_the_list(self):
        self.record("Gene journal", co_faculty_ids=[str(OTHER_TEACHER_ID)])
        self.record("Gene book", category="book")
        self.record("Gene earlier", record_date="2024-01-01", academic_year="2023-24")
        # A teacher's own record, verified by the Dean: in the "verified" list.
        self.record("Gene teacher", verified_by={"role": "dean"}, created_by_role="teacher")
        filters = dict(category="journal", academic_year="2026-27", start_date="2026-09-01", end_date="2026-10-31", faculty_id=str(OTHER_TEACHER_ID))
        self.assertEqual([item["value"] for item in self.suggest("gene", **filters)], ["Gene journal"])
        self.assertEqual(self.suggest("gene", category="patent"), [])
        self.assertEqual([item["value"] for item in self.suggest("gene", status="verified")], ["Gene teacher"])

    def test_email_matching_regex_characters_and_blank_search(self):
        self.record("Gene [trial]")
        choices = self.suggest("@faculty")
        self.assertEqual(choices, [{"kind": "faculty", "value": "gauri@faculty.test", "label": "Gauri Rao",
                                    "faculty_id": str(TEACHER_ID), "email": "gauri@faculty.test"}])
        self.assertEqual([item["value"] for item in self.suggest("[trial]")], ["Gene [trial]"])
        self.assertEqual(self.suggest(".*"), [])
        self.assertEqual(self.suggest("  "), [])

    def test_same_name_faculty_keep_their_own_ids_and_email_choices(self):
        self.users.update_one({"_id": OTHER_TEACHER_ID}, {"$set": {"name": "Gauri Rao"}})
        self.record("Gene study", co_faculty_ids=[str(OTHER_TEACHER_ID)])
        choices = [item for item in self.suggest("gauri") if item["kind"] == "faculty"]
        self.assertEqual({item["faculty_id"] for item in choices}, {str(TEACHER_ID), str(OTHER_TEACHER_ID)})
        self.assertEqual({item["email"] for item in choices}, {"gauri@faculty.test", "megha@faculty.test"})

    def test_long_titles_fit_the_existing_search_query_limit(self):
        title = "Genomics " + "x" * 250
        self.record(title)
        choice = self.suggest("genomics")[0]
        self.assertEqual(choice["label"], title)
        self.assertEqual(choice["value"], title[:200])

    def test_endpoint_requires_dean_and_valid_filters(self):
        for role in ("teacher", "manager"):
            self.call("GET", "/dean/research/search-suggestions", role, 403, params={"q": "g"})
        with patch("app.routers.research.get_current_user", get_current_user):
            self.assertEqual(self.client.get("/dean/research/search-suggestions?q=g").status_code, 401)
        for params, status in (({"q": "x" * 201}, 422), ({"limit": 31}, 422), ({"status": "draft"}, 400), ({"category": "invalid"}, 400), ({"start_date": "bad"}, 400)):
            self.call("GET", "/dean/research/search-suggestions", "dean", status, params=params)
