"""What a teacher may still do with their own event: delete only drafts and
refused events, never change one the Director archived, and never learn that
the Director removed it from their own view."""

from __future__ import annotations

import unittest
from unittest.mock import MagicMock, patch

from bson import ObjectId

from app.schemas.events import campus_now
from tests.test_event_history import EVENT_PAYLOAD, EventHistoryTests


class TeacherEventRulesTests(EventHistoryTests):
    def setUp(self) -> None:
        super().setUp()
        audit = patch("app.services.audit_service.audit_logs", MagicMock())
        audit.start()
        self.patches.append(audit)

    def decide(self, event_id: str, verb: str, body: dict | None = None) -> None:
        response = self.client.patch(f"/dean/events/{event_id}/{verb}", json=body, headers=self.as_dean())
        self.assertEqual(response.status_code, 200, response.text)

    def status_of(self, event_id: str) -> str:
        return self.events.docs[ObjectId(event_id)]["status"]

    # ------------------------------------------------------------ delete window
    def test_a_teacher_cannot_delete_an_event_waiting_for_the_director(self) -> None:
        waiting = self.create_pending_event()
        response = self.client.delete(f"/teacher/events/{waiting}", headers=self.as_teacher())
        self.assertEqual(response.status_code, 400, response.text)
        self.assertIn("waiting for the Director", response.json()["detail"])
        self.assertEqual(self.status_of(waiting), "pending")

        bulk = self.client.post("/teacher/events/bulk-delete", json={"event_ids": [waiting]},
                                headers=self.as_teacher()).json()
        self.assertEqual(bulk["deleted_count"], 0)
        self.assertIn("waiting for the Director", bulk["results"][0]["reason"])
        self.assertIn(ObjectId(waiting), self.events.docs)

    def test_a_teacher_still_deletes_drafts_and_refused_events(self) -> None:
        draft = self.create_draft()
        refused = self.create_pending_event()
        self.decide(refused, "reject", {"rejection_reason": "Wrong venue."})
        revoked = self.create_pending_event()
        self.decide(revoked, "approve")
        self.decide(revoked, "revoke", {"revocation_reason": "Date clash."})
        for event_id in (draft, refused, revoked):
            response = self.client.delete(f"/teacher/events/{event_id}", headers=self.as_teacher())
            self.assertEqual(response.status_code, 200, response.text)
            self.assertNotIn(ObjectId(event_id), self.events.docs)

    # ------------------------------------------------------------ archived events
    def test_an_event_the_director_archived_is_read_only_for_its_teacher(self) -> None:
        event_id = self.create_pending_event()
        self.decide(event_id, "reject", {"rejection_reason": "Fix the venue."})
        self.decide(event_id, "archive")

        # Readable (a notification links to it), but out of the teacher's hands.
        self.assertEqual(self.client.get(f"/teacher/events/{event_id}", headers=self.as_teacher()).status_code, 200)
        attempts = (
            self.client.patch(f"/teacher/events/{event_id}", json={**EVENT_PAYLOAD, "save_as_draft": False},
                              headers=self.as_teacher()),
            self.client.patch(f"/teacher/events/{event_id}/resubmit", headers=self.as_teacher()),
            self.client.post(f"/teacher/events/{event_id}/media", files={"file": ("a.png", b"x", "image/png")},
                             headers=self.as_teacher()),
            self.client.delete(f"/teacher/events/{event_id}", headers=self.as_teacher()),
        )
        for response in attempts:
            self.assertEqual(response.status_code, 400, response.text)
            self.assertIn("archived", response.json()["detail"])
        # Never "pending" on the shelf, where no Director queue would show it.
        self.assertEqual(self.status_of(event_id), "rejected")

    # ------------------------------------------------------------ Director's delete
    def test_the_directors_removal_never_reaches_the_teacher(self) -> None:
        event_id = self.create_pending_event()
        self.decide(event_id, "approve")
        self.assertEqual(self.client.delete(f"/dean/events/{event_id}", headers=self.as_dean()).status_code, 200)
        self.assertIsNotNone(self.events.docs[ObjectId(event_id)]["dean_removed_at"])

        one = self.client.get(f"/teacher/events/{event_id}", headers=self.as_teacher()).json()["event"]
        listed = self.client.get("/teacher/events", headers=self.as_teacher()).json()["events"]
        for item in (one, *listed):
            self.assertNotIn("dean_removed_at", item)
            self.assertNotIn("dean_removed_by", item)

    # ------------------------------------------------------------ older reminder pages
    def test_reminders_leave_out_revoked_events(self) -> None:
        today = campus_now().strftime("%Y-%m-%d")
        going_ahead = self.create_pending_event(event_name="Going ahead", event_date=today)
        self.decide(going_ahead, "approve")
        revoked = self.create_pending_event(event_name="Called off", event_date=today)
        self.decide(revoked, "approve")
        self.decide(revoked, "revoke", {"revocation_reason": "Called off."})
        rows = self.client.get("/teacher/events?reminders=true", headers=self.as_teacher()).json()["events"]
        self.assertEqual([row["id"] for row in rows], [going_ahead])


if __name__ == "__main__":
    unittest.main()
