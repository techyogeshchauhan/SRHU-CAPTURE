"""Per-author publication roles, using real routes with isolated collections."""

import unittest

from tests.test_research import ResearchFixture, TEACHER_ID, OTHER_TEACHER_ID, MANAGER_ID


class JournalAuthorshipTest(ResearchFixture, unittest.TestCase):
    category = "journal"
    outcome = "published"
    details = {"author_position": "Corresponding author", "journal": "Research Journal", "indexing": ["Scopus"]}

    def paper(self, **overrides):
        return self.create(
            category=self.category, outcome_status=self.outcome,
            details=dict(self.details),
            co_faculty_ids=[str(OTHER_TEACHER_ID)],
            **overrides,
        )

    def test_roles_persist_across_save_read_edit_and_verify(self):
        owner, other = str(TEACHER_ID), str(OTHER_TEACHER_ID)
        roles = {owner: "Corresponding author", other: "Co-author"}
        paper = self.paper(authorship_by_faculty=roles)
        path = f"/research/records/{paper['id']}"
        self.assertEqual(paper["authorship_by_faculty"], roles)
        self.assertEqual(self.call("GET", path, "other-teacher")["record"]["authorship_by_faculty"], roles)
        roles[other] = "Corresponding author"
        edited = self.call("PATCH", path, "manager", json={"authorship_by_faculty": roles})["record"]
        self.assertEqual(edited["authorship_by_faculty"], roles)
        self.call("POST", path + "/submit", "manager")
        verified = self.call("PATCH", f"/dean/research/records/{paper['id']}/verify", "dean")["record"]
        self.assertEqual(verified["verified_snapshot"]["authorship_by_faculty"], roles)

    def test_draft_allows_missing_role_but_submit_requires_every_author(self):
        paper = self.paper(authorship_by_faculty={str(OTHER_TEACHER_ID): ""})
        path = f"/research/records/{paper['id']}"
        self.assertIn("Authorship for every selected author", self.call("POST", path + "/submit", "manager", 400)["detail"])
        self.call("PATCH", path, "manager", json={"co_faculty_ids": []})
        saved = self.call("GET", path, "manager")["record"]
        self.assertEqual(saved["authorship_by_faculty"], {str(TEACHER_ID): "Corresponding author"})
        self.call("POST", path + "/submit", "manager")

    def test_rejects_unselected_ids_invalid_roles_and_conflicting_owner_role(self):
        for roles in ({str(MANAGER_ID): "Co-author"}, {str(OTHER_TEACHER_ID): "Editor"}, {str(TEACHER_ID): "Co-author"}):
            with self.subTest(roles=roles):
                body = {"category": self.category, "title": "Publication validation", "faculty_id": str(TEACHER_ID),
                        "co_faculty_ids": [str(OTHER_TEACHER_ID)], "details": {"author_position": "Corresponding author"},
                        "authorship_by_faculty": roles}
                self.call("POST", "/research/records", "manager", 400, json=body)
        self.call("POST", "/research/records", "manager", 400, json={
            "category": "patent", "title": "Patent", "faculty_id": str(TEACHER_ID),
            "authorship_by_faculty": {str(TEACHER_ID): "Co-author"},
        })

    def test_the_records_teacher_assigns_every_authors_role_and_the_owner_role_stays_in_sync(self):
        owner, other = str(TEACHER_ID), str(OTHER_TEACHER_ID)
        paper = self.paper(authorship_by_faculty={owner: "Corresponding author", other: "Co-author"})
        path = f"/research/records/{paper['id']}"
        # The teacher the record belongs to sets each author's authorship, as the Event Manager does.
        roles = {owner: "Corresponding author", other: "Corresponding author"}
        self.assertEqual(self.call("PATCH", path, "teacher", json={"authorship_by_faculty": roles})["record"]["authorship_by_faculty"], roles)
        # A co-author cannot change it.
        self.call("PATCH", path, "other-teacher", 404, json={"authorship_by_faculty": {other: "Co-author"}})
        updated = self.call("PATCH", path, "teacher", json={"details": {**paper["details"], "author_position": "Co-author"}})["record"]
        self.assertEqual(updated["authorship_by_faculty"], {owner: "Co-author", other: "Corresponding author"})

    def test_a_teacher_names_co_authors_with_their_roles_on_a_new_paper(self):
        owner, other = str(TEACHER_ID), str(OTHER_TEACHER_ID)
        details = {**self.details, "author_position": "First author / Corresponding author"}
        roles = {owner: "First author / Corresponding author", other: "Co-author"}
        paper = self.call("POST", "/research/records", "teacher", 201, json={
            "category": self.category, "title": "Joint paper", "record_date": "2026-03-10",
            "outcome_status": self.outcome, "details": details,
            "co_faculty_ids": [other], "authorship_by_faculty": roles,
        })["record"]
        self.assertEqual((paper["faculty_id"], paper["co_faculty_ids"]), (owner, [other]))
        self.assertEqual(paper["authorship_by_faculty"], roles)

    def test_legacy_records_keep_existing_behavior(self):
        paper = self.paper()
        self.assertNotIn("authorship_by_faculty", paper)
        self.call("POST", f"/research/records/{paper['id']}/submit", "manager")


class ConferenceAuthorshipTest(JournalAuthorshipTest):
    category = "conference"
    outcome = "presented"
    details = {
        "author_position": "Corresponding author", "presentation_type": "Oral presentation",
        "mode": "Offline", "conference": "Research Conference", "organiser": "SRHU", "level": "National",
    }

    def test_legacy_conference_without_authorship_can_still_be_recorded(self):
        details = {key: value for key, value in self.details.items() if key != "author_position"}
        paper = self.create(category=self.category, outcome_status=self.outcome, details=details)
        self.call("POST", f"/research/records/{paper['id']}/submit", "manager")

    def test_conference_requires_owner_role_when_per_author_roles_are_enabled(self):
        paper = self.create(
            category=self.category, outcome_status=self.outcome,
            details={key: value for key, value in self.details.items() if key != "author_position"},
            authorship_by_faculty={},
        )
        self.assertIn("Authorship for every selected author", self.call(
            "POST", f"/research/records/{paper['id']}/submit", "manager", 400,
        )["detail"])
