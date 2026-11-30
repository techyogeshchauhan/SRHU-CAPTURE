"""Built-in IPR choices and reusable custom names with legacy record storage."""

import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

from app.services.research_ipr_types import add_ipr_type
from tests.test_research import FakeCollection, PATENT, ResearchFixture, TOKENS


class ResearchIprTypesTests(ResearchFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.types = FakeCollection()

        def authenticate(authorization):
            if authorization not in TOKENS:
                raise HTTPException(401, "Authorization token required")
            return dict(TOKENS[authorization])

        for target, value in (
            ("app.services.research_ipr_types.research_ipr_types", self.types),
            ("app.routers.research.get_current_user", authenticate),
        ):
            patcher = patch(target, value)
            self.patches.append(patcher)
            patcher.start()

    def tearDown(self):
        # The auth override nests the shared fixture's patch: restore it first.
        for patcher in reversed(self.patches):
            patcher.stop()

    def test_design_patent_copyright_and_trademark_round_trip(self):
        types = self.call("GET", "/research/ipr-types", "manager")["ipr_types"]
        self.assertEqual(types[-1], "Other")
        for name in ("Design Patent", "Copyright", "Trademark"):
            with self.subTest(name=name):
                self.assertIn(name, types)
                paper = self.create(details={**PATENT["details"], "ipr_type": name})
                self.assertEqual(paper["details"]["ipr_type"], name)
                self.call("POST", f"/research/records/{paper['id']}/submit", "manager")

    def test_add_category_is_reusable_case_insensitive_and_keeps_first_spelling(self):
        added = self.call("POST", "/research/ipr-types", "manager", 201, json={"name": "  Utility   Model  "})
        self.assertTrue(added["created"])
        self.assertEqual(added["ipr_type"], "Utility Model")
        again = self.call("POST", "/research/ipr-types", "teacher", json={"name": "utility model"})
        self.assertFalse(again["created"])
        self.assertEqual(again["ipr_type"], "Utility Model")
        self.assertEqual(len(self.types.docs), 1)
        self.assertEqual(self.call("GET", "/research/ipr-types", "dean")["ipr_types"].count("Utility Model"), 1)

    def test_builtin_duplicates_are_not_stored(self):
        result = self.call("POST", "/research/ipr-types", "manager", json={"name": "copyright"})
        self.assertEqual(result["ipr_type"], "Copyright")
        self.assertFalse(result["created"])
        self.assertEqual(self.types.docs, [])

    def test_input_and_role_validation(self):
        for name in (" ", "Other", "x" * 81, "Invalid\x00name"):
            with self.subTest(name=name):
                self.call("POST", "/research/ipr-types", "manager", 422, json={"name": name})
        self.assertEqual(self.client.get("/research/ipr-types").status_code, 401)
        self.assertEqual(self.client.post("/research/ipr-types", json={"name": "Utility Model"}).status_code, 401)
        self.assertEqual(self.types.docs, [])
        # The Director keeps their own research with the same form, so may add one too.
        self.call("POST", "/research/ipr-types", "dean", 201, json={"name": "Utility Model"})

    def test_custom_and_unregistered_legacy_other_records_remain_editable(self):
        self.call("POST", "/research/ipr-types", "manager", 201, json={"name": "Utility Model"})
        for name in ("Utility Model", "Older custom registration"):
            with self.subTest(name=name):
                paper = self.create(details={**PATENT["details"], "ipr_type": "Other", "ipr_type_other": name})
                edited = self.call("PATCH", f"/research/records/{paper['id']}", "manager", json={
                    "title": "Updated custom IPR record", "details": paper["details"],
                })["record"]
                self.assertEqual(edited["details"]["ipr_type"], "Other")
                self.assertEqual(edited["details"]["ipr_type_other"], name)
                self.call("POST", f"/research/records/{paper['id']}/submit", "manager")

    def test_concurrent_duplicate_uses_the_saved_name(self):
        collection = MagicMock()
        collection.find_one.side_effect = [None, {"name": "Utility Model"}]
        collection.insert_one.side_effect = DuplicateKeyError("concurrent category")
        with patch("app.services.research_ipr_types.research_ipr_types", collection):
            self.assertEqual(add_ipr_type("utility model", "manager-id"), ("Utility Model", False))
