"""Portal audit fixture: real API, JWT, MongoDB transactions and GridFS.

Start a disposable MongoDB replica set on 127.0.0.1:27019 first, then run:
  python -m tests.portal_audit_server

Only the explicitly named audit database is allowed. No production accounts,
email, R2, or configured database are used. Session tokens go to a temp file.
"""

import io
import json
import os
import tempfile
from pathlib import Path

os.environ["TEST_MONGODB_URI"] = "mongodb://127.0.0.1:27019/?replicaSet=portalAudit"
os.environ["TEST_MONGODB_DB_NAME"] = "campus_capture_portal_audit_20261104"
os.environ["MONGODB_URI"] = os.environ["TEST_MONGODB_URI"]
os.environ["MONGODB_DB_NAME"] = os.environ["TEST_MONGODB_DB_NAME"]
os.environ["ALLOW_TESTS_ON_CONFIGURED_DB"] = "0"
os.environ["JWT_SECRET_KEY"] = "portal-audit-only-secret-20261104"
os.environ["FRONTEND_URL"] = "http://127.0.0.1:5179"
os.environ["RATE_LIMIT_ENABLED"] = "false"

from PIL import Image
from reportlab.pdfgen import canvas

from app import database
from app.main import app
from app.models.documents import new_event_document, new_research_record_document, new_user_document
from app.services.research_categories import CATEGORIES, clean_details
from app.services import research_doi
from app.utils.auth import public_user
from app.utils.security import create_access_token, hash_password


SESSION_FILE = Path(tempfile.gettempdir()) / "srhu-portal-audit-20261104" / "sessions.json"
PASSWORD = "Portal-Audit-Only-2026!"  # Disposable local fixture only.
CROSSREF_SIMULATION = os.environ.get("PORTAL_AUDIT_CROSSREF_URL", "")
if CROSSREF_SIMULATION:
    if CROSSREF_SIMULATION != "http://127.0.0.1:4908/crossref/works/{doi}":
        raise RuntimeError("Only the local Postman Crossref simulation is allowed")
    research_doi.CROSSREF_URL = CROSSREF_SIMULATION


def configure():
    if database.db.name != "campus_capture_portal_audit_20261104":
        raise RuntimeError("Audit fixture refuses to seed any other database")
    database.ensure_indexes()
    sessions = {}
    people = {}
    for key, role, name in (
        ("teacher", "teacher", "QA Teacher"), ("other_teacher", "teacher", "QA Other Faculty"),
        ("event_manager", "event_manager", "QA Event Manager"), ("dean", "dean", "QA Dean"),
        ("superadmin", "superadmin", "QA Super Admin"),
    ):
        email = f"qa-{key}@example.test"
        user = database.users.find_one({"email": email})
        if not user:
            user = new_user_document(name=name, email=email, role=role, password_hash=hash_password(PASSWORD),
                                     email_verified=True, phone="9876543210", designation="Assistant Professor")
            user["_id"] = database.users.insert_one(user).inserted_id
        people[key] = public_user(user)
        token, expires = create_access_token(str(user["_id"]), role, token_version=user.get("token_version", 0))
        sessions[key] = {"access_token": token, "expires_in": expires, "user": people[key]}

    sample_image = io.BytesIO()
    Image.new("RGB", (80, 60), "navy").save(sample_image, format="PNG")
    sample_pdf = io.BytesIO()
    pdf = canvas.Canvas(sample_pdf)
    pdf.drawString(60, 750, "Portal audit supporting document")
    pdf.save()
    event_ids = {}
    for key, collection, owner_key in (("teacher", database.events, "teacher_id"),
                                        ("event_manager", database.managed_events, "owner_id")):
        for state in ("draft", "pending", "approved", "rejected", "completed", "revoked"):
            title = f"QA {key} {state} workshop"
            event = collection.find_one({"event_name": title})
            if not event:
                event = new_event_document(teacher_id=people[key]["id"], event_name=title, event_date="2026-10-01",
                    event_type="Workshop", location="QA Test Hall", description="Portal audit evidence.",
                    social_network_url=None, status=state, organizer="SRHU", start_time="10:00", end_time="11:00")
                if owner_key == "owner_id":
                    event["owner_id"] = event.pop("teacher_id")
                    event["owner_name"] = people[key]["name"]
                    event["report_approval_required"] = True
                event["_id"] = collection.insert_one(event).inserted_id
                event_key = str(event["_id"])
                media = database.event_media if key == "teacher" else database.managed_event_media
                documents = database.event_documents if key == "teacher" else database.managed_event_documents
                for target, content, name, mime in (
                    (media, sample_image.getvalue(), "audit-photo.png", "image/png"),
                    (documents, sample_pdf.getvalue(), "audit-document.pdf", "application/pdf"),
                ):
                    file_id = database.fs.put(content, filename=name, content_type=mime)
                    target.insert_one({"event_id": event_key, "file_name": name, "file_name_key": name,
                        "file_id": str(file_id), "file_size": len(content), "file_type": mime, "content_type": mime,
                        "storage": "gridfs", "media_type": "image" if mime == "image/png" else "document",
                        "created_at": event["created_at"]})
            event_ids[f"{key}_{state}"] = str(event["_id"])

    research_ids = {}
    for category, outcome, details in (
        ("journal", "published", {"author_position": "Corresponding author", "journal": "QA Journal", "indexing": ["Scopus"]}),
        ("conference", "presented", {"author_position": "Co-author", "presentation_type": "Oral presentation",
            "mode": "Offline", "conference": "QA Conference", "organiser": "SRHU", "level": "National"}),
        ("patent", "filed", {"ipr_type": "Patent", "inventors": people["teacher"]["name"], "office": "India (IPO)", "application_number": "QA-2026-0001"}),
        ("book", "published", {"book_type": "Authored book", "authors": people["teacher"]["name"], "publisher": "QA Press"}),
        ("funded_project", "ongoing", {"funding_type": "Intramural", "role": "Principal Investigator", "amount": 100000}),
        ("other", "recorded", {"kind": "Fellowship", "awarded_by": "QA Council"}),
    ):
        definition = CATEGORIES[category]
        if outcome not in {key for key, _ in definition.outcomes}:
            raise RuntimeError(f"Invalid audit outcome for {category}")
        details, missing = clean_details(definition, details, outcome)
        if missing:
            raise RuntimeError(f"Incomplete audit research fixture: {category}: {missing}")
        title = f"QA {category} research publication"
        record = database.research_records.find_one({"title": title})
        if not record:
            record = new_research_record_document(faculty_id=people["teacher"]["id"], created_by=people["event_manager"],
                category=category, title=title, record_date="2026-10-01", outcome_status=outcome, details=details)
            record.update(verification_status="verified", verified_by=people["event_manager"])
            record["_id"] = database.research_records.insert_one(record).inserted_id
        else:
            database.research_records.update_one({"_id": record["_id"]}, {"$set": {"details": details, "outcome_status": outcome}})
        research_ids[category] = str(record["_id"])
    payload = {"sessions": sessions, "events": event_ids, "research": research_ids,
               "crossref_simulation": bool(CROSSREF_SIMULATION)}
    SESSION_FILE.parent.mkdir(parents=True, exist_ok=True)
    SESSION_FILE.write_text(json.dumps(payload), encoding="utf8")
    print(f"Audit sessions: {SESSION_FILE}", flush=True)


if __name__ == "__main__":
    import uvicorn
    configure()
    uvicorn.run(app, host="127.0.0.1", port=8765, lifespan="off", access_log=False)
