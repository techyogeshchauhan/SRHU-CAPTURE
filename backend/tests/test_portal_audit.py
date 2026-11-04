"""Opt-in regression checks against the disposable portal audit database."""
import json
import os
import unittest
from pathlib import Path
from uuid import uuid4

import httpx

API = "http://127.0.0.1:8765"


@unittest.skipUnless(os.environ.get("PORTAL_AUDIT_SESSION_FILE"), "Requires the isolated portal audit fixture")
class PortalAuditTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture = json.loads(Path(os.environ["PORTAL_AUDIT_SESSION_FILE"]).read_text(encoding="utf8"))
        cls.http = httpx.Client(base_url=API, timeout=15)

    @classmethod
    def tearDownClass(cls):
        cls.http.close()

    def call(self, method, path, role=None, **kwargs):
        headers = {"Authorization": f"Bearer {self.fixture['sessions'][role]['access_token']}"} if role else {}
        return self.http.request(method, path, headers=headers, **kwargs)

    def test_role_read_access_matrix(self):
        routes = {
            "/auth/me": {"teacher", "other_teacher", "event_manager", "dean", "superadmin"},
            "/users/me": {"teacher", "other_teacher", "event_manager", "dean", "superadmin"},
            "/teacher/events": {"teacher", "other_teacher"},
            "/event-manager/events": {"event_manager"},
            "/dean/events": {"dean", "superadmin"},
            "/dean/dashboard/stats": {"dean"},
            "/dean/archive/events": {"dean", "superadmin"},
            "/dean/gallery": {"dean", "superadmin"},
            "/dean/teachers": {"dean"},
            "/superadmin/dashboard/stats": {"superadmin"},
            "/superadmin/dashboard/analytics": {"superadmin"},
            "/superadmin/users": {"superadmin"},
            "/superadmin/upload-limits": {"superadmin"},
            "/superadmin/audit-logs": {"superadmin"},
            "/research/records": {"teacher", "other_teacher", "event_manager"},
            "/research/faculty": {"event_manager"},
            "/research/faculty-summary": {"event_manager"},
            "/dean/research/records": {"dean"},
            "/dean/research/faculty-summary": {"dean"},
        }
        for route, allowed in routes.items():
            for role in [None, *self.fixture["sessions"]]:
                with self.subTest(route=route, role=role):
                    expected = 401 if role is None else 200 if role in allowed else 403
                    self.assertEqual(self.call("GET", route, role).status_code, expected)

    def test_other_teacher_cannot_read_owner_events_or_research(self):
        for path in (
            f"/teacher/events/{self.fixture['events']['teacher_approved']}",
            f"/research/records/{self.fixture['research']['journal']}",
        ):
            with self.subTest(path=path):
                self.assertIn(self.call("GET", path, "other_teacher").status_code, (403, 404))

    def test_register_login_refresh_logout_and_revoke(self):
        email = f"portal-audit-{uuid4().hex}@example.com"
        password = "Disposable-Audit-Only-2026!"
        created = self.call("POST", "/auth/register", json={
            "name": "Disposable Audit Teacher", "email": email,
            "designation": "Assistant Professor", "password": password,
        })
        self.assertEqual(created.status_code, 201, created.text)
        person_id = None
        try:
            invalid = self.call("POST", "/auth/login", json={"email": email, "password": "wrong-password"})
            self.assertEqual(invalid.status_code, 401)
            signed_in = self.call("POST", "/auth/login", json={"email": email, "password": password})
            self.assertEqual(signed_in.status_code, 200, signed_in.text)
            session = signed_in.json()
            person_id = session["user"]["id"]
            self.assertNotIn("password_hash", session["user"])
            headers = {"Authorization": f"Bearer {session['access_token']}"}
            self.assertEqual(self.http.get("/auth/me", headers=headers).status_code, 200)
            refreshed = self.http.post("/auth/refresh", headers=headers)
            self.assertEqual(refreshed.status_code, 200)
            self.assertEqual(self.http.post("/auth/logout", headers=headers).status_code, 200)
            self.assertEqual(self.http.get("/auth/me", headers=headers).status_code, 401)
            refreshed_headers = {"Authorization": f"Bearer {refreshed.json()['access_token']}"}
            self.assertEqual(self.http.get("/auth/me", headers=refreshed_headers).status_code, 401)
        finally:
            if person_id:
                self.call("DELETE", f"/superadmin/users/{person_id}", "superadmin")

    def test_exports_are_real_xlsx_and_reports_are_pdf(self):
        for role, path, magic in (
            ("event_manager", "/research/export.xlsx", b"PK"),
            ("dean", "/dean/research/export.xlsx", b"PK"),
            ("superadmin", "/superadmin/events/export.xlsx", b"PK"),
            ("event_manager", f"/event-manager/events/{self.fixture['events']['event_manager_approved']}/report", b"%PDF"),
        ):
            with self.subTest(role=role, path=path):
                response = self.call("GET", path, role)
                self.assertEqual(response.status_code, 200, response.text[:200] if response.status_code != 200 else "")
                self.assertTrue(response.content.startswith(magic))

    def test_bug_003_superadmin_pending_card_includes_manager_events(self):
        stats = self.call("GET", "/superadmin/dashboard/stats", "superadmin").json()
        analytics = self.call("GET", "/superadmin/dashboard/analytics", "superadmin").json()
        # Both dashboard endpoints are expected to describe the same queue.
        self.assertEqual(stats["pending_events"], analytics["kpis"]["pending_events"])

    def test_bug_004_coauthor_account_cannot_be_deleted_while_referenced(self):
        name = f"Audit coauthor {uuid4().hex[:10]}"
        person = self.call("POST", "/research/faculty", "event_manager", json={
            "name": name, "email": f"audit-{uuid4().hex}@example.com", "designation": "Assistant Professor", "send_invite": False,
        })
        self.assertEqual(person.status_code, 201, person.text)
        coauthor_id = person.json()["faculty"]["id"]
        paper = self.call("POST", "/research/records", "event_manager", json={
            "category": "journal", "title": name + " paper", "faculty_id": self.fixture["sessions"]["teacher"]["user"]["id"],
            "co_faculty_ids": [coauthor_id], "details": {"author_position": "Corresponding author"},
        })
        self.assertEqual(paper.status_code, 201, paper.text)
        try:
            dean_result = self.call("DELETE", f"/dean/teachers/{coauthor_id}", "dean")
            self.assertEqual(dean_result.status_code, 409, dean_result.text)
            bulk = self.call("POST", "/dean/teachers/bulk-delete", "dean", json={"user_ids": [coauthor_id]})
            self.assertEqual(bulk.status_code, 200, bulk.text)
            self.assertEqual(bulk.json()["done_count"], 0)
            self.assertEqual(bulk.json()["results"][0]["status"], "skipped")
            result = self.call("DELETE", f"/superadmin/users/{coauthor_id}", "superadmin")
            self.assertEqual(result.status_code, 409, result.text)
            saved = self.call("GET", f"/research/records/{paper.json()['record']['id']}", "event_manager")
            self.assertEqual(saved.json()["record"]["co_faculty"][0]["name"], name)
        finally:
            self.call("DELETE", f"/research/records/{paper.json()['record']['id']}", "event_manager")
            self.call("DELETE", f"/superadmin/users/{coauthor_id}", "superadmin")
