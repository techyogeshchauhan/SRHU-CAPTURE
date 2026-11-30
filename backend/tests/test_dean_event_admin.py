"""Event ordering, the Dean's delete (off the Dean's view only) and the
superadmin's event delete (for good)."""

from __future__ import annotations

import unittest
from unittest.mock import MagicMock, patch

from bson import ObjectId

from tests.test_event_history import TOKENS, EventHistoryTests

SUPERADMIN = {"id": str(ObjectId()), "name": "Root", "email": "root@srhu.edu.in", "role": "superadmin"}


def any_user(authorization):
    if authorization == "Bearer superadmin":
        return SUPERADMIN
    return TOKENS[authorization]


class EventAdminTests(EventHistoryTests):
    def setUp(self) -> None:
        super().setUp()
        self.audit = MagicMock()
        self.cascade = MagicMock()
        for item in (
            patch("app.routers.events.delete_event_cascade", self.cascade),
            patch("app.services.audit_service.audit_logs", self.audit),
            patch("app.utils.auth.get_current_user", any_user),
        ):
            item.start()
            self.patches.append(item)

    def submit(self, event_id: str) -> None:
        from tests.test_event_history import EVENT_PAYLOAD

        self.attach_evidence(event_id)
        response = self.client.patch(
            f"/teacher/events/{event_id}",
            json={**EVENT_PAYLOAD, "save_as_draft": False},
            headers=self.as_teacher(),
        )
        self.assertEqual(response.status_code, 200, response.text)

    def dean_list(self) -> list[str]:
        response = self.client.get("/dean/events", headers=self.as_dean())
        self.assertEqual(response.status_code, 200, response.text)
        return [e["id"] for e in response.json()["events"]]

    def audit_actions(self) -> list[str]:
        return [c.args[0]["action"] for c in self.audit.insert_one.call_args_list]

    def decided_event(self, verb: str = "approve", **extra) -> str:
        """An event the Dean has decided on, so it no longer waits for them."""
        event_id = self.create_pending_event(**extra)
        body = {"rejection_reason": "Not a departmental event."} if verb == "reject" else None
        response = self.client.patch(f"/dean/events/{event_id}/{verb}", json=body, headers=self.as_dean())
        self.assertEqual(response.status_code, 200, response.text)
        return event_id

    def teacher_sees(self, event_id: str) -> bool:
        return self.client.get(f"/teacher/events/{event_id}", headers=self.as_teacher()).status_code == 200

    # ------------------------------------------------------------ ordering
    def test_newest_submission_is_at_the_top(self) -> None:
        drafted_first = self.create_draft(event_name="Drafted first")
        drafted_second = self.create_draft(event_name="Drafted second")
        self.submit(drafted_second)
        self.submit(drafted_first)  # submitted last, though its draft is older
        self.assertEqual(self.dean_list()[:2], [drafted_first, drafted_second])

        newest = self.create_pending_event(event_name="Brand new")
        self.assertEqual(self.dean_list()[0], newest)

    # ------------------------------------------------------------ Dean bulk delete
    def test_dean_bulk_delete_only_leaves_the_deans_view(self) -> None:
        a = self.decided_event(event_name="A")
        b = self.decided_event("reject", event_name="B")
        waiting = self.create_pending_event(event_name="Waiting")
        draft = self.create_draft(event_name="Teacher draft")
        response = self.client.post(
            "/dean/events/bulk-delete",
            json={"event_ids": [a, b, waiting, draft, str(ObjectId()), a]},
            headers=self.as_dean(),
        )
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(
            (data["requested_count"], data["deleted_count"], data["waiting_count"], data["not_found_count"]),
            (5, 2, 1, 2),
        )
        self.assertIn("waiting for your decision", data["message"])
        # Gone from the Dean's list; a waiting event stays until it is decided.
        self.assertEqual(self.dean_list(), [waiting])
        # Nothing is deleted: the teacher still has every one of them.
        for event_id in (a, b, waiting, draft):
            self.assertIn(ObjectId(event_id), self.events.docs)
        self.assertTrue(self.teacher_sees(a) and self.teacher_sees(b))
        self.assertEqual(self.cascade.call_count, 0)
        self.assertIn("events_bulk_removed_by_dean", self.audit_actions())

    def test_teacher_cannot_bulk_delete(self) -> None:
        event_id = self.create_pending_event()
        response = self.client.post(
            "/dean/events/bulk-delete", json={"event_ids": [event_id]}, headers=self.as_teacher()
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn(ObjectId(event_id), self.events.docs)

    def test_dean_delete_only_leaves_the_deans_view(self) -> None:
        event_id = self.decided_event()
        response = self.client.delete(f"/dean/events/{event_id}", headers=self.as_dean())
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn("event_removed_by_dean", self.audit_actions())
        # Gone for the Dean: list, detail, decisions, a second delete.
        self.assertEqual(self.dean_list(), [])
        self.assertEqual(self.client.get(f"/dean/events/{event_id}", headers=self.as_dean()).status_code, 404)
        self.assertEqual(self.client.patch(f"/dean/events/{event_id}/archive", headers=self.as_dean()).status_code, 404)
        self.assertEqual(self.client.delete(f"/dean/events/{event_id}", headers=self.as_dean()).status_code, 404)
        # Kept for the teacher, as it was, with nothing deleted.
        self.assertTrue(self.teacher_sees(event_id))
        self.assertEqual(self.events.docs[ObjectId(event_id)]["status"], "approved")
        self.assertEqual(self.cascade.call_count, 0)
        # The superadmin still sees it.
        with patch("app.routers.events.get_current_user", any_user):
            admin = self.client.get("/dean/events", headers={"Authorization": "Bearer superadmin"})
            one = self.client.get(f"/dean/events/{event_id}", headers={"Authorization": "Bearer superadmin"})
        self.assertEqual([e["id"] for e in admin.json()["events"]], [event_id])
        self.assertEqual(one.status_code, 200)

    def test_dean_cannot_delete_an_event_waiting_for_them(self) -> None:
        event_id = self.create_pending_event()
        response = self.client.delete(f"/dean/events/{event_id}", headers=self.as_dean())
        self.assertEqual(response.status_code, 409, response.text)
        self.assertIn("waiting for your decision", response.json()["detail"])
        self.assertEqual(self.dean_list(), [event_id])

    def test_a_removed_event_comes_back_when_resubmitted(self) -> None:
        from tests.test_event_history import EVENT_PAYLOAD

        event_id = self.decided_event("reject")
        self.client.delete(f"/dean/events/{event_id}", headers=self.as_dean())
        self.assertEqual(self.dean_list(), [])
        response = self.client.patch(
            f"/teacher/events/{event_id}",
            json={**EVENT_PAYLOAD, "event_name": "Corrected", "save_as_draft": False},
            headers=self.as_teacher(),
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.dean_list(), [event_id])
        self.assertIsNone(self.events.docs[ObjectId(event_id)]["dean_removed_at"])

    # ------------------------------------------------------------ superadmin delete
    def test_superadmin_can_delete_any_event(self) -> None:
        pending = self.create_pending_event()
        draft = self.create_draft()
        for event_id in (pending, draft):
            response = self.client.delete(
                f"/superadmin/events/{event_id}", headers={"Authorization": "Bearer superadmin"}
            )
            self.assertEqual(response.status_code, 200, response.text)
            self.assertNotIn(ObjectId(event_id), self.events.docs)
        self.assertEqual(self.audit_actions(), ["event_deleted", "event_deleted"])
        self.assertEqual(self.audit.insert_one.call_args_list[0].args[0]["actor_id"], SUPERADMIN["id"])

        again = self.client.delete(f"/superadmin/events/{pending}", headers={"Authorization": "Bearer superadmin"})
        self.assertEqual(again.status_code, 404)

    def test_only_the_superadmin_uses_the_admin_route(self) -> None:
        event_id = self.create_pending_event()
        for who in ("Bearer dean", "Bearer teacher"):
            response = self.client.delete(f"/superadmin/events/{event_id}", headers={"Authorization": who})
            self.assertEqual(response.status_code, 403, who)
        self.assertIn(ObjectId(event_id), self.events.docs)

    def test_teacher_still_deletes_own_draft(self) -> None:
        draft = self.create_draft()
        response = self.client.delete(f"/teacher/events/{draft}", headers=self.as_teacher())
        self.assertEqual(response.status_code, 200, response.text)


if __name__ == "__main__":
    unittest.main()
