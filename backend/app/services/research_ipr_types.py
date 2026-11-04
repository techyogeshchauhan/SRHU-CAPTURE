"""Reusable IPR dropdown choices; record-specific Other text stays compatible."""

from pymongo import ASCENDING
from pymongo.errors import DuplicateKeyError

from app.database import research_ipr_types
from app.services.research_categories import CATEGORIES
from app.utils.serializers import utc_now


def builtin_ipr_types() -> tuple[str, ...]:
    return next(field.options for field in CATEGORIES["patent"].fields if field.key == "ipr_type")


def list_ipr_types() -> list[str]:
    builtins = [name for name in builtin_ipr_types() if name != "Other"]
    seen = {name.casefold() for name in builtins}
    names = list(builtins)
    for row in research_ipr_types.find({}, {"name": 1}).sort("name", ASCENDING):
        name = row.get("name")
        if name and name.casefold() not in seen and name.casefold() != "other":
            names.append(name)
            seen.add(name.casefold())
    return [*names, "Other"]


def add_ipr_type(name: str, actor_id: str) -> tuple[str, bool]:
    key = name.casefold()
    builtin = next((item for item in builtin_ipr_types() if item.casefold() == key), None)
    if builtin:
        return builtin, False
    existing = research_ipr_types.find_one({"_id": key})
    if existing:
        return existing["name"], False
    try:
        research_ipr_types.insert_one({"_id": key, "name": name, "created_by": actor_id, "created_at": utc_now()})
    except DuplicateKeyError:
        # A concurrent Add Category kept the canonical spelling first.
        existing = research_ipr_types.find_one({"_id": key})
        if not existing:
            raise
        return existing["name"], False
    return name, True
