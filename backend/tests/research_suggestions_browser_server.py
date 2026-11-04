"""Loopback-only autocomplete fixture using real routes and disposable fakes."""

import os

os.environ["RATE_LIMIT_ENABLED"] = "false"

from tests.gallery_research_browser_server import configure
from tests.test_research import TEACHER_ID, OTHER_TEACHER_ID, TOKENS
from app.main import app
from app.routers import research
from app.models.documents import new_research_record_document


def seed_suggestions():
    configure()
    research.users.update_one({"_id": TEACHER_ID}, {"$set": {"name": "Gauri Rao"}})
    research.users.update_one({"_id": OTHER_TEACHER_ID}, {"$set": {"name": "Megha Sen"}})
    for index in range(45):
        row = new_research_record_document(
            faculty_id=str(TEACHER_ID), created_by=TOKENS["Bearer manager"],
            category="journal", title=f"Genomics record {index:02d}", record_date="2026-10-01",
            outcome_status="published", details={"author_position": "Corresponding author", "journal": "Clinical Genetics", "indexing": ["Scopus"]},
        )
        row.update(verification_status="verified", verified_by={"role": "event_manager"},
                   co_faculty_ids=[str(OTHER_TEACHER_ID)],
                   authorship_by_faculty={str(TEACHER_ID): "Corresponding author", str(OTHER_TEACHER_ID): "Co-author"})
        research.research_records.insert_one(row)
    row = new_research_record_document(
        faculty_id=str(TEACHER_ID), created_by=TOKENS["Bearer manager"],
        category="patent", title="Gravitational design", record_date="2026-10-01",
        outcome_status="filed", details={"ipr_type": "Design Patent", "inventors": "Gauri Rao", "office": "India (IPO)", "application_number": "SUGGEST-01"},
    )
    row.update(verification_status="verified", verified_by={"role": "event_manager"})
    research.research_records.insert_one(row)


if __name__ == "__main__":
    import uvicorn
    seed_suggestions()
    uvicorn.run(app, host="127.0.0.1", port=8765, lifespan="off", access_log=False)
