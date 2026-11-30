"""Research portfolio tools: exports, CVs, DOI and reminders.

The records themselves live in routers/research.py; this module reads them
through that module (``core.research_records``, ``core.users`` ...) so there
is one place a test patches a collection, and one set of access rules.

Who may use what
----------------
* The NAAC export: the Event Manager (read-only) and the Dean.
* The register export: the Dean, the Event Manager (everything) and a teacher
  (their own records).
* A research CV: the Dean and the Event Manager for anyone, a teacher for
  themselves.
* The faculty-wise summary: the Event Manager and the Dean.
* DOI look-up, outcomes due and reminders: both authoring roles.
"""

from __future__ import annotations

import logging
import re
from datetime import date, timedelta

from fastapi import APIRouter, File, Header, HTTPException, Query, Response, UploadFile, status
from pydantic import BaseModel
from pymongo import DESCENDING

from app.models.documents import (
    academic_year_of,
    new_history_entry,
    new_notification_document,
    new_research_record_document,
)
from app.routers import research as core
from app.services.research_analytics import compute_analytics, faculty_rows
from app.services.research_categories import (
    CATEGORIES,
    DetailsError,
    clean_details,
    clean_details_leniently,
    outcome_keys,
)
from app.services.research_doi import DoiError, lookup_doi
from app.services.research_identifiers import identifiers_of
from app.services.research_pdf import build_research_cv
from app.services.research_reminders import reminders_for
from app.services.research_spreadsheets import (
    ImportFileError,
    export_naac,
    export_records,
    import_template,
    parse_import,
)
from app.services.excel_export import build_workbook, xlsx_response
from app.services.storage_service import content_disposition
from app.utils.auth import require_role
from app.utils.serializers import to_object_id, utc_now

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Research tools"])

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

# How often the same reminder may be repeated.
TEACHER_REMINDER_DAYS = 30
MANAGER_DIGEST_DAYS = 7


# ============================================================
# HELPERS
# ============================================================

def _download(content: bytes, file_name: str, media_type: str) -> Response:
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": content_disposition("attachment", file_name),
            "Cache-Control": "no-store",
        },
    )


def _manager_or_dean(authorization: str | None) -> dict:
    return require_role(core.get_current_user(authorization), "event_manager", "dean")


def _event_manager(authorization: str | None) -> dict:
    return require_role(core.get_current_user(authorization), "event_manager")


def _people(faculty_ids) -> dict[str, dict]:
    object_ids = [oid for oid in {to_object_id(value) for value in faculty_ids if value} if oid is not None]
    people: dict[str, dict] = {}
    if object_ids:
        for person in core.users.find(
            {"_id": {"$in": object_ids}},
            {"name": 1, "email": 1, "designation": 1},
        ):
            people[str(person["_id"])] = {
                "name": person.get("name") or person.get("email"),
                "email": person.get("email"),
                "designation": person.get("designation"),
            }
    return people


def _slug(text: str | None) -> str:
    return "-".join("".join(c if c.isalnum() else " " for c in (text or "")).split())[:60] or "research"


def _period(academic_year: str | None) -> str:
    return f"Academic year {academic_year}" if academic_year else "All years"


# ============================================================
# EXPORTS
# ============================================================

def _export_query(
    user: dict,
    status_filter: str | None,
    category,
    academic_year,
    q,
    start_date: str | None = None,
    end_date: str | None = None,
    faculty_id: str | None = None,
) -> dict:
    if core._reviewing(user):  # the Dean's review export (not their own research)
        base: dict = {}
        core._apply_filters(base, category=category, academic_year=academic_year, faculty_id=faculty_id)
        core.apply_date_range(base, start_date, end_date)
        search = core._search_clause(q, include_people=True)
        if search:
            base.update(search)
        wanted = (status_filter or "all").strip().lower()
        return core.dean_query(base, wanted)

    query = core._read_scope(user)
    # A teacher's scope already pins faculty_id; they cannot widen it.
    core._apply_filters(
        query,
        category=category,
        academic_year=academic_year,
        faculty_id=faculty_id if user.get("role") == "event_manager" else None,
    )
    search = core._search_clause(q, include_people=user.get("role") != "teacher")
    if search:
        query.update(search)
    wanted = (status_filter or "all").strip().lower()
    if wanted != "all":
        if wanted not in core.RESEARCH_VERIFICATION_STATUSES:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown status filter.")
        query["verification_status"] = wanted
    return query


def _register_export(
    user: dict,
    status_filter,
    category,
    academic_year,
    q,
    start_date: str | None = None,
    end_date: str | None = None,
    faculty_id: str | None = None,
) -> Response:
    query = _export_query(
        user, status_filter, category, academic_year, q,
        start_date=start_date, end_date=end_date, faculty_id=faculty_id,
    )
    records = list(core.research_records.find(query).sort([("record_date", DESCENDING)]))
    people = _people({fid for r in records for fid in core.authors_of(r)} | {faculty_id})
    stamp = date.today().isoformat()
    # One faculty member's research: a portfolio named after them (a teacher's,
    # or the Dean's own, are always their own).
    if user.get("role") == "teacher" or (user.get("role") == "dean" and not core._reviewing(user)):
        owner = user.get("name") or ""
    else:
        owner = (people.get((faculty_id or "").strip()) or {}).get("name")
    if owner is not None:
        heading = f"Research portfolio — {owner}"
        file_name = f"research-{_slug(owner)}-{stamp}.xlsx"
    else:
        heading = "Research register"
        file_name = f"research-register-{stamp}.xlsx"
    content = export_records(records, people, heading=heading)
    return _download(content, file_name, XLSX)


@router.get("/research/export.xlsx")
def author_export(
    authorization: str | None = Header(default=None),
    status_filter: str | None = Query(default=None, alias="status", max_length=30),
    category: str | None = Query(default=None, max_length=30),
    academic_year: str | None = Query(default=None, max_length=10),
    q: str | None = Query(default=None, max_length=200),
    faculty_id: str | None = Query(default=None, max_length=40),
):
    user = core._author(authorization)
    return _register_export(user, status_filter, category, academic_year, q, faculty_id=faculty_id)


@router.get("/dean/research/export.xlsx")
def dean_export(
    authorization: str | None = Header(default=None),
    status_filter: str | None = Query(default=None, alias="status", max_length=30),
    category: str | None = Query(default=None, max_length=30),
    academic_year: str | None = Query(default=None, max_length=10),
    q: str | None = Query(default=None, max_length=200),
    start_date: str | None = Query(default=None, max_length=10),
    end_date: str | None = Query(default=None, max_length=10),
    faculty_id: str | None = Query(default=None, max_length=40),
):
    user = core._dean(authorization)
    return _register_export(
        user, status_filter, category, academic_year, q,
        start_date=start_date, end_date=end_date, faculty_id=faculty_id,
    )


def _naac(academic_year: str | None, *, dean: bool = False) -> Response:
    query: dict = {"verification_status": "verified"}
    if dean:
        query["dean_removed_at"] = None  # not what the Dean took off their list
    core._apply_filters(query, category=None, academic_year=academic_year, faculty_id=None)
    records = list(core.research_records.find(query))
    content = export_naac(records, _people({fid for r in records for fid in core.authors_of(r)}), period=_period(academic_year))
    suffix = academic_year or "all-years"
    return _download(content, f"naac-criterion-3-research-{suffix}.xlsx", XLSX)


@router.get("/research/export/naac.xlsx")
def manager_naac(
    authorization: str | None = Header(default=None),
    academic_year: str | None = Query(default=None, max_length=10),
):
    _event_manager(authorization)
    return _naac(academic_year)


@router.get("/dean/research/export/naac.xlsx")
def dean_naac(
    authorization: str | None = Header(default=None),
    academic_year: str | None = Query(default=None, max_length=10),
):
    core._dean(authorization)
    return _naac(academic_year, dean=True)


# ============================================================
# RESEARCH CV
# ============================================================

def _cv(faculty_id: str, *, dean: bool = False) -> Response:
    object_id = to_object_id(faculty_id)
    person = core.users.find_one(
        {"_id": object_id, "role": {"$in": list(core.RESEARCHER_ROLES)}}
    ) if object_id else None
    if not person:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Faculty member not found")
    query = {**core.authored_by(str(person["_id"])), "verification_status": "verified"}
    if dean:
        query["dean_removed_at"] = None  # not what the Dean took off their list
    records = list(core.research_records.find(query))
    content = build_research_cv(
        {
            "name": person.get("name") or person.get("email"),
            "email": person.get("email"),
            "designation": person.get("designation"),
        },
        records,
    )
    return _download(content, f"research-cv-{_slug(person.get('name'))}.pdf", "application/pdf")


@router.get("/research/faculty/{faculty_id}/cv.pdf")
def author_cv(faculty_id: str, authorization: str | None = Header(default=None)):
    user = core._author(authorization)
    if user.get("role") == "teacher" and faculty_id != user["id"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can download your own research CV only.")
    return _cv(faculty_id)


@router.get("/dean/research/faculty/{faculty_id}/cv.pdf")
def dean_cv(faculty_id: str, authorization: str | None = Header(default=None)):
    core._dean(authorization)
    return _cv(faculty_id, dean=True)


# ============================================================
# SPREADSHEET IMPORT (EVENT MANAGER)
# ============================================================

class ImportRowsRequest(BaseModel):
    rows: list[dict]


@router.get("/research/import/template.xlsx")
def download_import_template(authorization: str | None = Header(default=None)):
    _event_manager(authorization)
    return _download(import_template(), "research-import-template.xlsx", XLSX)


@router.post("/research/import/preview")
async def preview_import(
    file: UploadFile = File(...),
    authorization: str | None = Header(default=None),
):
    _event_manager(authorization)
    try:
        content = await file.read()
        rows = parse_import(content)
    except ImportFileError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err)) from None
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Could not read the uploaded spreadsheet.") from None

    preview_rows = []
    for row in rows:
        errors: list[str] = []
        warnings: list[str] = []
        category_key = row.get("category")
        category = CATEGORIES.get(category_key)
        if not category:
            errors.append(f"Unknown category '{category_key}'")

        email = (row.get("email") or "").strip().lower()
        person = core.users.find_one({"email": email, "role": "teacher"}) if email else None
        if not person:
            errors.append(f"No teacher account found with email '{email}'")

        title = str(row.get("title") or "").strip()
        if not title:
            errors.append("Title is required.")

        raw_outcome = row.get("outcome_status")
        outcome = category.outcomes[0][0] if category else "published"
        if category and raw_outcome:
            matched = False
            for k, label in category.outcomes:
                if str(raw_outcome).strip().casefold() in (k.casefold(), label.casefold()):
                    outcome = k
                    matched = True
                    break
            if not matched:
                outcome = str(raw_outcome).strip().casefold()
                if outcome not in outcome_keys(category):
                    errors.append(f"Status '{raw_outcome}' is not valid for {category.label}.")

        cleaned_details = {}
        if category:
            try:
                cleaned_details, missing = clean_details(category, row.get("details"), outcome)
                for label in missing:
                    warnings.append(f"{label} is required before submission.")
            except DetailsError as err:
                errors.append(str(err))

        payload = None
        if not errors and person and category:
            payload = {
                "faculty_id": str(person["_id"]),
                "category": category.key,
                "title": title,
                "record_date": row.get("record_date"),
                "outcome_status": outcome,
                "details": cleaned_details,
                "link": row.get("link"),
            }

        preview_rows.append({
            "sheet": row.get("sheet"),
            "row": row.get("row"),
            "category": category.key if category else category_key,
            "title": title or row.get("title"),
            "record_date": row.get("record_date"),
            "faculty": {
                "id": str(person["_id"]),
                "name": person.get("name") or person.get("email"),
                "email": person.get("email"),
            } if person else None,
            "errors": errors,
            "warnings": warnings,
            "payload": payload,
        })

    return {
        "success": True,
        "total": len(preview_rows),
        "valid": len([r for r in preview_rows if r["payload"] is not None]),
        "invalid": len([r for r in preview_rows if r["payload"] is None]),
        "rows": preview_rows,
    }


@router.post("/research/import")
def commit_import(
    body: ImportRowsRequest,
    authorization: str | None = Header(default=None),
):
    user = _event_manager(authorization)
    created: list[dict] = []
    failed: list[dict] = []
    teachers_to_notify: set[str] = set()

    for item in body.rows:
        faculty_id = item.get("faculty_id")
        faculty_oid = to_object_id(faculty_id)
        person = core.users.find_one({"_id": faculty_oid, "role": "teacher"}) if faculty_oid else None
        if not person:
            failed.append({"title": item.get("title"), "error": "Faculty member not found"})
            continue

        cat = CATEGORIES.get(item.get("category"))
        if not cat:
            failed.append({"title": item.get("title"), "error": "Invalid category"})
            continue

        title = str(item.get("title") or "").strip()
        if not title:
            failed.append({"title": title, "error": "Title is required"})
            continue

        outcome = item.get("outcome_status") or cat.outcomes[0][0]
        try:
            cleaned, _ = clean_details(cat, item.get("details"), outcome)
        except DetailsError as err:
            failed.append({"title": title, "error": str(err)})
            continue

        record_date = item.get("record_date") or date.today().isoformat()
        doc = new_research_record_document(
            faculty_id=str(person["_id"]),
            created_by=user,
            category=cat.key,
            title=title,
            record_date=record_date,
            outcome_status=outcome,
            details=cleaned,
            link=item.get("link"),
        )
        doc["history"] = [
            new_history_entry(
                action="created",
                status="draft",
                actor=user,
                note="Imported from a spreadsheet",
            )
        ]
        doc["identifiers"] = identifiers_of(doc["category"], doc["title"], doc["details"])
        inserted = core.research_records.insert_one(doc)
        created_id = str(inserted.inserted_id)
        created.append({"id": created_id, "title": doc["title"]})
        teachers_to_notify.add(str(person["_id"]))

    for teacher_id in teachers_to_notify:
        core.notifications.insert_one(new_notification_document(
            user_id=teacher_id,
            event_id=None,
            notification_type="research_added",
            title="Research drafts added",
            message="The Event Manager imported research records for you to review.",
            data={"imported": True},
        ))

    return {"success": True, "created": created, "failed": failed}


# ============================================================
# ANALYTICS
# ============================================================

@router.get("/dean/research/analytics")
def dean_analytics(
    authorization: str | None = Header(default=None),
    include_pending: bool = Query(default=False),
    category: str | None = Query(default=None, max_length=30),
    academic_year: str | None = Query(default=None, max_length=10),
):
    core._dean(authorization)
    query: dict = {"dean_removed_at": None}
    if include_pending:
        query["verification_status"] = {"$in": ["verified", "submitted", "changes_requested"]}
    else:
        query["verification_status"] = "verified"
    core._apply_filters(query, category=category, academic_year=academic_year, faculty_id=None)
    records = list(core.research_records.find(query))
    people = _people({fid for r in records for fid in core.authors_of(r)})
    return compute_analytics(records, people)


@router.get("/research/analytics")
def manager_analytics(
    authorization: str | None = Header(default=None),
    category: str | None = Query(default=None, max_length=30),
    academic_year: str | None = Query(default=None, max_length=10),
):
    _event_manager(authorization)
    query: dict = {"verification_status": "verified"}
    core._apply_filters(query, category=category, academic_year=academic_year, faculty_id=None)
    records = list(core.research_records.find(query))
    people = _people({fid for r in records for fid in core.authors_of(r)})
    return compute_analytics(records, people)


# ============================================================
# FACULTY-WISE
# ============================================================

def _faculty_summary(query: dict, scope: dict) -> dict:
    """``scope``: the records the page covers before its filters, for the
    academic years to choose from."""
    records = list(core.research_records.find(query, {"faculty_id": 1, "co_faculty_ids": 1, "category": 1}))
    rows = faculty_rows(records, _people({fid for r in records for fid in core.authors_of(r)}))
    return {
        "success": True,
        "faculty": rows,
        "total": len(records),
        "academic_years": core._academic_years(scope),
    }


def _faculty_workbook(summary: dict, period: str) -> Response:
    """The faculty-wise table as the page shows it, one row per person."""
    labels = [category.label for category in CATEGORIES.values()]
    rows = [
        [row["name"], row.get("designation"), row.get("email"),
         *[row.get(key, 0) for key in CATEGORIES], row["total"]]
        for row in summary["faculty"]
    ]
    content = build_workbook(
        "Faculty-wise research", ["Faculty member", "Designation", "Email", *labels, "Total"], rows,
        note=f"{period} · {len(rows)} faculty member{'s' if len(rows) != 1 else ''} · "
        f"a co-authored record counts for each of its authors",
    )
    return xlsx_response(content, f"faculty-wise-research-{date.today().isoformat()}.xlsx")


def _manager_summary_query(user: dict, academic_year, q) -> tuple[dict, dict]:
    scope = {**core._scope(user), "verification_status": "verified"}
    query = dict(scope)
    core._apply_filters(query, category=None, academic_year=academic_year, faculty_id=None)
    search = core._search_clause(q, include_people=True)
    if search:
        query.update(search)
    return query, scope


def _dean_summary_query(academic_year, q, start_date, end_date, category=None, status_filter="event_manager") -> dict:
    query: dict = core.dean_status_query(status_filter)
    core._apply_filters(query, category=category, academic_year=academic_year, faculty_id=None)
    core.apply_date_range(query, start_date, end_date)
    search = core._search_clause(q, include_people=True)
    if search:
        query.update(search)
    return query


@router.get("/research/faculty-summary")
def manager_faculty_summary(
    authorization: str | None = Header(default=None),
    academic_year: str | None = Query(default=None, max_length=10),
    q: str | None = Query(default=None, max_length=200),
):
    """How much research each faculty member has: their accepted records, per
    category."""
    user = _event_manager(authorization)
    return _faculty_summary(*_manager_summary_query(user, academic_year, q))


@router.get("/research/faculty-summary.xlsx")
def manager_faculty_summary_xlsx(
    authorization: str | None = Header(default=None),
    academic_year: str | None = Query(default=None, max_length=10),
    q: str | None = Query(default=None, max_length=200),
):
    user = _event_manager(authorization)
    return _faculty_workbook(_faculty_summary(*_manager_summary_query(user, academic_year, q)), _period(academic_year))


@router.get("/dean/research/faculty-summary")
def dean_faculty_summary(
    authorization: str | None = Header(default=None),
    academic_year: str | None = Query(default=None, max_length=10),
    q: str | None = Query(default=None, max_length=200),
    start_date: str | None = Query(default=None, max_length=10),
    end_date: str | None = Query(default=None, max_length=10),
    category: str | None = Query(default=None, max_length=30),
    status_filter: str = Query(default="event_manager", alias="status", max_length=30),
):
    """Faculty counts under the Research page filters; default to manager records."""
    core._dean(authorization)
    return _faculty_summary(_dean_summary_query(academic_year, q, start_date, end_date, category, status_filter), core.dean_status_query(status_filter))


@router.get("/dean/research/faculty-summary.xlsx")
def dean_faculty_summary_xlsx(
    authorization: str | None = Header(default=None),
    academic_year: str | None = Query(default=None, max_length=10),
    q: str | None = Query(default=None, max_length=200),
    start_date: str | None = Query(default=None, max_length=10),
    end_date: str | None = Query(default=None, max_length=10),
    category: str | None = Query(default=None, max_length=30),
    status_filter: str = Query(default="event_manager", alias="status", max_length=30),
):
    core._dean(authorization)
    summary = _faculty_summary(_dean_summary_query(academic_year, q, start_date, end_date, category, status_filter), core.dean_status_query(status_filter))
    span = " – ".join(day for day in (start_date, end_date) if day)
    return _faculty_workbook(summary, f"Research dates {span}" if span else _period(academic_year))


# ============================================================
# DOI
# ============================================================

@router.get("/research/doi")
def doi_lookup(doi: str = Query(min_length=3, max_length=300), authorization: str | None = Header(default=None)):
    user = core._author(authorization)
    try:
        found = lookup_doi(doi)
    except DoiError as error:
        raise HTTPException(status_code=error.status, detail=str(error)) from None
    category = CATEGORIES.get(found["category"])
    # A status the category does not have (a conference paper "published" in
    # proceedings) is left for the form's own default.
    if category and found.get("outcome_status") not in outcome_keys(category):
        found["outcome_status"] = None
    # Whatever does not fit the form (a value Crossref spells differently)
    # is dropped field by field rather than refusing the whole suggestion.
    details = clean_details_leniently(category, found["details"], found["outcome_status"]) if category else {}
    found["details"] = details
    identifiers = identifiers_of(found["category"], found.get("title"), details)
    matches = core.find_duplicates(identifiers, user)
    found["duplicates"] = core.duplicates_for({"_id": "", "identifiers": identifiers, "faculty_id": None}, matches)
    return {"success": True, "suggestion": found}


# ============================================================
# OUTCOMES DUE AND REMINDERS
# ============================================================

def _due(user: dict) -> list[tuple[dict, list]]:
    query = {**core._scope(user), "verification_status": {"$ne": "rejected"}}
    today = date.today()
    found = []
    for record in core.research_records.find(query):
        reminders = reminders_for(record, today)
        if reminders:
            found.append((record, reminders))
    return found


@router.get("/research/outcomes-due")
def outcomes_due(authorization: str | None = Header(default=None)):
    user = core._author(authorization)
    due = _due(user)
    people = _people({record.get("faculty_id") for record, _ in due})
    items = [
        {
            "id": str(record["_id"]),
            "title": record.get("title"),
            "category": record.get("category"),
            "outcome_status": record.get("outcome_status"),
            "verification_status": record.get("verification_status"),
            "faculty": {"id": record.get("faculty_id"), **(people.get(str(record.get("faculty_id"))) or {})},
            "reminders": [{"key": r.key, "message": r.message, "action": r.action} for r in reminders],
        }
        for record, reminders in due
    ]
    items.sort(key=lambda item: (item["faculty"].get("name") or "", item["title"] or ""))
    return {"success": True, "items": items, "total": len(items)}


def _recently(user_id: str, query: dict, days: int) -> bool:
    since = utc_now() - timedelta(days=days)
    return core.notifications.find_one({
        "user_id": user_id,
        "notification_type": "research_reminder",
        "created_at": {"$gte": since},
        **query,
    }) is not None


@router.post("/research/reminders/check")
def check_reminders(authorization: str | None = Header(default=None)):
    """Turn due outcomes into notifications, without repeating them.

    A teacher gets one per record and reason, at most monthly. An Event
    Manager -- who keeps every teacher's records -- gets one digest a week
    instead of one per record.
    """
    user = core._author(authorization)
    due = _due(user)
    created = 0

    # A teacher, or the Dean with their own research: one per record and reason.
    if user.get("role") != "event_manager":
        for record, reminders in due:
            for reminder in reminders:
                key = {"data.research_id": str(record["_id"]), "data.reason": reminder.key}
                if _recently(user["id"], key, TEACHER_REMINDER_DAYS):
                    continue
                core.notifications.insert_one(new_notification_document(
                    user_id=user["id"],
                    event_id=None,
                    notification_type="research_reminder",
                    title=f"Update needed: {record.get('title')}",
                    message=reminder.message,
                    data={"research_id": str(record["_id"]), "reason": reminder.key, "research_title": record.get("title")},
                ))
                created += 1
    elif due and not _recently(user["id"], {"data.digest": True}, MANAGER_DIGEST_DAYS):
        count = len(due)
        core.notifications.insert_one(new_notification_document(
            user_id=user["id"],
            event_id=None,
            notification_type="research_reminder",
            title="Research records need an update",
            message=(
                f"{count} research {'record needs' if count == 1 else 'records need'} an update — patents due for "
                "publication, papers since published. See Outcomes due on the Research page."
            ),
            data={"digest": True, "research_list": True},
        ))
        created = 1

    return {"success": True, "created": created, "due": len(due)}

