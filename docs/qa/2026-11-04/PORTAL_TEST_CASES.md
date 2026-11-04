# Portal test cases — 4 November 2026

Scope: public pages, Teacher, Event Manager, Dean, Super Admin, research,
uploads, reports, notifications, authorization, and responsive layouts.

Latest local verification: `fix/portal-audit-2026-11-04`. The six original
findings now pass their regression checks. See
[fix verification](PORTAL_FIX_VERIFICATION.md) for exact commands, counts and
remaining unexecuted cases. The original failure evidence remains in the audit.

Run against disposable data. T1 and T2 are different teachers; M is an Event
Manager, D a Dean, and A a Super Admin. Seed draft, pending, approved, rejected,
revoked, completed, and archived events before executing the relevant cases.
Use the current backdated-event rule: an event's schedule must not be in the
future. Older requirements documents describing future-only events are not the
current test oracle.

Priority: P1 = access/data/workflow integrity; P2 = normal functionality;
P3 = presentation. `UNIT` identifies an existing regression module exercised
in this audit, not a completed browser journey. `API` means the isolated real
HTTP/MongoDB fixture; `BROWSER` means Chromium at 1440px and 390px. `NOT RUN`
is an explicit remaining test, not a pass. Bug IDs refer to the audit report.

## Authentication and sessions

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| AUTH-01 | P1 | Register a new teacher with name, designation, email and valid password; verification disabled in fixture. | Account created; login works; public profile contains no password hash. | PASS — API `test_register_login_refresh_logout_and_revoke`; production email path not exercised. |
| AUTH-02 | P1 | Register twice using the same email with verification disabled. | Second request is 409; one account remains. | PASS — UNIT `test_auth_register`. |
| AUTH-03 | P1 | With verification enabled, register an email already belonging to an account. | Generic verification response; account is not taken over. | PASS — UNIT `test_auth_register`. |
| AUTH-04 | P1 | Sign in with wrong password, then with an unverified email. | Wrong password is 401; verification policy blocks the unverified account. | PASS — API wrong password; UNIT `test_auth_register` verification policy. |
| AUTH-05 | P1 | Send a newly chosen password exceeding 72 UTF-8 bytes, including multibyte characters. | Validation error; no truncated password is saved. | PASS — UNIT `test_auth_register`, `test_validation`. |
| AUTH-06 | P1 | Use a valid token, refresh it, log out, then reuse both original and refreshed tokens. | Tokens work before logout and return 401 after logout. | PASS — API `test_register_login_refresh_logout_and_revoke`. |
| AUTH-07 | P1 | Refresh an idle-expired session or a session older than maximum age. | Refresh refused; maximum lifetime cannot be extended. | PASS — UNIT `test_sessions`. |
| AUTH-08 | P1 | Reset or change a password, then reuse earlier sessions/reset links. | Previous sessions and superseded reset links are rejected. | PASS — UNIT `test_sessions`, `test_email_verification`. |
| AUTH-09 | P1 | Exceed the configured registration/login rate limit. | 429 with controlled response; no additional account/email side effect. | PASS — UNIT `test_auth_register`; rate limiting disabled only in the browser fixture. |
| AUTH-10 | P2 | Open login, registration, forgot-password, reset, invitation and verification pages without tokens. | Pages render; missing-link states are controlled; no uncaught page errors. | PASS — BROWSER `AUD-PUBLIC`. |
| AUTH-11 | P1 | Dean with `must_change_password` tries to reach a protected screen and a decision API before changing it. | UI enforces the first-login flow; decide and document the intended API restriction. | NOT RUN — combined first-login browser/API policy case. |
| AUTH-12 | P1 | Open a protected route anonymously, as the wrong role, and using T2 against T1's records. | No protected data is disclosed; role/ownership checks refuse access. | PASS — API 114-cell read matrix and ownership checks; UNIT auth suites. |

## Teacher events

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| TEA-01 | P2 | T1 opens Dashboard, My Events, Create Event and Profile. | Correct pages load, owned data appears, no 5xx or page errors. | PASS — BROWSER role smoke. |
| TEA-02 | P2 | Save incomplete event as draft with no uploads. | Draft saved; Dean cannot review it. | PASS — UNIT `test_event_mandatory_uploads`, `test_event_history`. |
| TEA-03 | P1 | Submit with required photo or document missing; test a video in place of a photo. | Submission blocked according to active upload requirements. | PASS — UNIT `test_uploads`. |
| TEA-04 | P1 | Submit a valid completed/backdated event, including optional blank contact. | Pending event created; metadata retained; Deans notified. | PASS — UNIT `test_event_history`, `test_validation`. |
| TEA-05 | P2 | Enter future date/time, impossible date, reversed date range or end time before start. | Invalid schedule rejected by server; no partial update. | PASS — UNIT `test_validation`. |
| TEA-06 | P1 | After rejection/revocation, correct details and resubmit. | Pending status restored; reason retained in history; fresh review notification. | PASS — UNIT `test_event_history`, `test_event_lifecycle`. |
| TEA-07 | P1 | Race a teacher edit with Dean approval; attempt a second approval. | Conflict returned; approved data is not overwritten; one transition recorded. | PASS — UNIT `test_event_history`. |
| TEA-08 | P2 | Search/filter/page My Events; combine date, status and event type filters. | Returned rows/counts honor all filters; no rows from another owner. | PASS — UNIT `test_pagination`, `test_date_range_filter`; list rendering BROWSER. |
| TEA-09 | P2 | Add, rename and delete/reassign a custom event type. | Registry and referenced events stay consistent; prohibited changes fail atomically. | PASS — UNIT `test_event_type_management` on a disposable replica set. |
| TEA-10 | P2 | Edit a browser-local draft, reload, duplicate it, then change the target event query string. | Correct draft restored; existing event is not accidentally overwritten. | UNIT draft utilities passed; full browser journey NOT RUN. |

## Event Manager events

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| MGR-01 | P2 | M opens Dashboard, My Events, Create Event and Profile. | Manager navigation and manager-owned records load. | PASS — BROWSER role smoke. |
| MGR-02 | P1 | M requests teacher-only event APIs. | 403; manager operations use `/event-manager`. | PASS — API read matrix. |
| MGR-03 | P2 | Save a new manager event as draft. | Draft remains editable and outside Dean's submitted queue. | PASS — UNIT `test_event_manager`. |
| MGR-04 | P1 | Submit a complete manager event with required evidence. | New event goes to pending Dean approval. | PASS — UNIT `test_event_manager_approval_workflow`, `test_event_manager`. |
| MGR-05 | P1 | Dean rejects manager event; M corrects and resubmits; Dean approves. | Rejection remark visible; resubmission pending; approval locks normal editing. | PASS — UNIT full approval workflow with real MongoDB/GridFS. |
| MGR-06 | P1 | Generate a new-policy manager report while draft, pending, rejected or revoked. | Report creation refused before PDF work. | PASS — UNIT `test_event_manager_report_approval`. |
| MGR-07 | P2 | Generate an approved manager report with one selected image. | Valid PDF produced with selected report settings. | PASS — API binary check; UNIT report tests. |
| MGR-08 | P2 | View legacy manager records alongside new approval-policy records. | Legacy access follows compatibility rules; new records keep approval gating. | PASS — UNIT `test_event_manager_report_approval`. |
| MGR-09 | P1 | Bulk-submit mixed valid/invalid events and bulk-delete mixed owned/unowned IDs. | Per-item/atomic policy is respected; unowned data stays intact. | PASS — UNIT `test_bulk_drafts`, `test_event_manager`. |
| MGR-10 | P2 | Add faculty coordinator and organizer; reload event and inspect stored contacts. | Selected names and contact values persist. | PASS — UNIT `test_event_organizers`, `test_faculty_directory`; full browser mutation NOT RUN. |

## Dean portal

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| DEAN-01 | P2 | D opens Dashboard, Events, Archive, Gallery, Teachers, Profile and Research. | Pages render at desktop/mobile widths without page errors or API 5xx. | PASS — BROWSER role smoke. |
| DEAN-02 | P1 | Approve or reject pending teacher and manager submissions. | Only legal transitions accepted; current state/history/notifications agree. | PASS — UNIT `test_event_history`, manager approval workflow. |
| DEAN-03 | P1 | Submit blank rejection/request-changes remarks. | 400; status unchanged. | PASS — UNIT `test_event_history`. |
| DEAN-04 | P1 | Decide on a draft or reject an already completed event. | Invalid transition refused; no duplicate history or notification. | PASS — UNIT `test_event_history`. |
| DEAN-05 | P2 | Archive an event, filter archive, restore it. | Archive shelf changes without losing original lifecycle/data. | PASS — UNIT `test_archive`. |
| DEAN-06 | P2 | Filter Events by source/status/date/type/name and request later pages. | Matching records/counts across both event collections. | PASS — UNIT `test_pagination`, `test_platform_performance`; BROWSER basic list. |
| DEAN-07 | P2 | Expand Gallery albums, open image viewer and try expired image links. | Correct images shown; expired signed URLs can refresh without disclosure. | PASS — UNIT `test_dean_gallery`; gallery page BROWSER; live expiry recovery NOT RUN. |
| DEAN-08 | P1 | Add/edit/deactivate/reactivate/remove/restore teachers. | Valid changes audited; invalid roles denied; records preserved. | PASS — UNIT `test_dean_teacher_management`. |
| DEAN-09 | P2 | Preview/import teacher worksheet with duplicates, missing columns and invalid addresses. | Preview explains row errors; valid rows handled without accidental duplicates. | PASS — UNIT `test_dean_teacher_import`, `test_dean_teacher_management`. |
| DEAN-10 | P1 | Send invitations/reset links and accept them through a real mail inbox. | Delivery, single-use expiry, user identity and resulting login are correct. | UNIT token/delivery-control tests passed; live inbox NOT RUN. |

## Research in Teacher, Event Manager and Dean panels

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| RES-01 | P2 | Open research list/new form and each seeded category record. | Role-scoped metadata renders and category definitions load. | PASS — BROWSER lists/new/journal detail; UNIT all active categories. |
| RES-02 | P2 | Search faculty by name. | Matching active teacher can be selected once. | PASS — UNIT research tools; prior authorship browser regression. |
| RES-03 | P2 | Search faculty using the exact email advertised by the placeholder. | The API's matching teacher is visible and selectable. | PASS — fixed BUG-001; browser checks select the result in Journal and Conference. |
| RES-04 | P2 | Select Journal or Conference and compare author-input/dropdown top and height. | Aligned controls on desktop; usable stacked controls on mobile. | Existing authorship regression; new-form role smoke passed. |
| RES-05 | P1 | Add two authors with different roles; save and reopen/edit. | Per-author roles persist with correct faculty IDs. | PASS — UNIT `test_journal_authorship`. |
| RES-06 | P1 | Leave an author's role empty, save draft, then submit. | Draft allowed; submit blocked until every selected author has a role. | PASS — UNIT `test_journal_authorship`. |
| RES-07 | P1 | Remove the first author before saving; add them again as another author. | Remaining author's role is preserved; removed role is not reused incorrectly. | PASS — journal/conference browser regressions recheck save/edit and author promotion at both widths. |
| RES-08 | P1 | Submit an unknown author ID, invalid role or teacher-supplied assignments for other authors. | 400/403; no unauthorized role assignment saved. | PASS — UNIT `test_journal_authorship`. |
| RES-09 | P2 | Type a DOI manually and click Fetch details. | Lookup request starts; controlled success/error message; no JS exception. | PASS — fixed BUG-002; real form/API fill metadata through the local Postman simulation. |
| RES-10 | P2 | Paste DOI or press Enter, then reconcile suggested metadata with paper. | Correct record is updated; invalid/unreachable DOI yields a controlled message. | PASS — simulated HTTP browser success, 404, 503 and invalid JSON; live provider NOT RUN. |
| RES-11 | P1 | Edit an older journal/conference record with retired choices or no per-author map. | Existing supported legacy values stay readable/editable. | PASS — UNIT research and authorship suites. |
| RES-12 | P1 | Submit, request changes, resubmit and verify teacher research. | Correct permissions, status, remarks and verification history. | PASS — UNIT `test_research`. |
| RES-13 | P1 | Teacher opens someone else's research; a named co-author tries to edit it. | Unrelated teacher denied; co-author access remains read-only. | PASS — API ownership check; UNIT `test_research_tools`. |
| RES-14 | P2 | Export register and NAAC workbook; download research CV. | Filters and author names retained; actual workbook/PDF returned. | PASS — API register XLSX; UNIT `test_research_tools` other exports. |
| RES-15 | P2 | Run `seed_research_ui_demo.build_records(125, ...)` for all configured categories. | 125 schema-valid sample records generated. | PASS — fixed BUG-006; existing three generator tests pass. |
| RES-16 | P1 | Delete a teacher whose only link to research is as co-author. | Block permanent deletion or explicitly preserve the author identity. | PASS — fixed BUG-004; Super Admin/Dean single delete return 409; Dean bulk delete skips the user. |

## Uploads and files

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| UPL-01 | P1 | Upload SVG/HTML disguised as PNG/PDF or mismatch extension/MIME/magic bytes. | Invalid content rejected; no executable file exposed inline. | PASS — UNIT `test_uploads`. |
| UPL-02 | P2 | Upload valid PNG/JPEG/PDF with generic browser MIME and Unicode filename. | Canonical type/name retained; supported content accepted. | PASS — UNIT `test_uploads`, `test_file_names`. |
| UPL-03 | P1 | Exceed single-file, per-kind combined-size and count limits. | Server enforces configured limits independently of UI. | PASS — UNIT `test_uploads`, `test_upload_limits`, `test_direct_upload`. |
| UPL-04 | P1 | Delete the final mandatory photo/document from a submitted event. | Required evidence cannot be removed while policy requires it. | PASS — UNIT `test_uploads`. |
| UPL-05 | P1 | Open unsigned, tampered, expired or another scope's file link. | Invalid signatures/scopes refused; valid authorized files still work. | PASS — UNIT `test_files_range`. |
| UPL-06 | P2 | Request full and partial byte ranges, including malformed/out-of-bounds ranges. | Correct 200/206/416 and range headers; no file corruption. | PASS — UNIT `test_files_range`. |
| UPL-07 | P1 | Abort/expire an R2 multipart upload; retry completion; sweep abandoned sessions. | No duplicate record or quota leak; orphan cleanup follows policy. | PASS — UNIT `test_direct_upload`; real R2 NOT RUN. |
| UPL-08 | P2 | Interrupt a large mobile upload, reconnect and retry from the browser. | Progress/failure is clear; retries do not duplicate stored evidence. | NOT RUN — real mobile/network interruption journey. |

## Reports and exports

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| RPT-01 | P1 | Try report generation for draft/unapproved new-policy manager events. | Rejected before storage/PDF generation. | PASS — UNIT `test_event_manager_report_approval`. |
| RPT-02 | P2 | Download an approved event report. | Valid PDF header/body returned, not JSON or HTML under a PDF name. | PASS — API `test_exports_are_real_xlsx_and_reports_are_pdf`. |
| RPT-03 | P2 | Toggle description, schedule, documents and photographs. | Selected sections included; deselected sections absent. | PASS — UNIT `test_report_section_selection`, `test_event_report`. |
| RPT-04 | P2 | Select/clear report photos, including more than four images and save failure. | Selection persisted correctly; failure does not falsely show success. | PASS — UNIT photo/report tests; browser rollback NOT RUN. |
| RPT-05 | P2 | Generate long-text, Unicode and multi-page reports. | No layout exception; text remains extractable and pages readable. | PASS — UNIT PDF tests; visual review of every generated layout NOT RUN. |
| RPT-06 | P1 | R2 image times out, drips data or exceeds size while producing PDF. | Bounded failure; appropriate UI recovery; no hung server worker. | PASS — UNIT `test_report_download_recovery`; live provider NOT RUN. |
| RPT-07 | P1 | Export values beginning with `=`, `+`, `-`, `@` to CSV/XLSX. | Spreadsheet-formula injection neutralized where exported as text. | PASS — UNIT export tests. |
| RPT-08 | P2 | Export event/research register with the same active filters as the list. | Exported rows and counts match list scope. | PASS — UNIT export/filter suites; API real XLSX signature. |

## Super Admin

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| ADM-01 | P2 | Open Dashboard, Events, Users, Create Dean, Create Event Manager, Settings, Audit Logs and Profile. | Correct pages render; no unexpected page error or API 5xx. | PASS — BROWSER desktop/mobile; Settings overflow fixed. |
| ADM-02 | P1 | Seed one teacher pending event and one manager pending event; compare dashboard stats/analytics. | Both endpoints count the same two pending submissions. | PASS — fixed BUG-003; both responses are 2; Postman assertions pass. |
| ADM-03 | P1 | Non-admin calls user/settings/audit administration endpoints. | 401 anonymously; 403 for other roles. | PASS — API read matrix; UNIT write authorization tests. |
| ADM-04 | P1 | Promote/demote users and deactivate an active user with outstanding sessions. | Role/access changes and session invalidation follow policy; changes audited. | PASS — UNIT `test_superadmin_features`, `test_superadmin_fixes`. |
| ADM-05 | P1 | Delete self, another Super Admin, or a user owning events/research. | Guard rails refuse deletion; historical records retained. | PASS — UNIT owner guards and API co-author preservation checks. |
| ADM-06 | P2 | Create Dean/Event Manager with duplicate email or invalid input. | Validation/duplicate handling controlled; no duplicate account. | PASS — UNIT `test_superadmin_auth`, `test_superadmin_event_managers`. |
| ADM-07 | P1 | Save inconsistent upload limits or values above deployment ceiling. | API rejects invalid configuration; current settings remain unchanged. | PASS — UNIT `test_upload_limits`. |
| ADM-08 | P2 | Update valid upload requirements and reset defaults. | Public upload configuration and enforcement reflect saved/reset values. | PASS — UNIT `test_upload_limits`, `test_email_delivery_switch`. |
| ADM-09 | P2 | Simulate settings load/save errors and navigate with dirty changes. | No default overwrite; clear error/retry and unsaved-change handling. | UNIT utility coverage; full browser failure journey NOT RUN. |
| ADM-10 | P2 | Filter audit logs and export events; inspect credential redaction. | Correct filtered rows; audit/user responses exclude private credential fields. | PASS — UNIT admin suites; API read/export checks. |

## Notifications and data preservation

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| NOT-01 | P1 | Submit a draft for the first time, then edit a pending event. | Deans notified on actual submission; no repeated submission notification on plain edit. | PASS — UNIT `test_notifications`. |
| NOT-02 | P2 | Reject/request changes/approve/revoke an event. | Relevant owner receives correct stage/reason and event link. | PASS — UNIT `test_notifications`, `test_event_history`. |
| NOT-03 | P1 | T2 attempts to read/delete/mark T1 notifications. | No cross-user notification access. | PASS — UNIT `test_notifications`. |
| NOT-04 | P2 | Mark one/read-all, delete one/clear-all, then refresh. | Unread counts and persisted feed stay consistent. | PASS — UNIT `test_notifications`; browser bell mutations NOT RUN. |
| NOT-05 | P2 | Generate repeated reminders under active throttling rules. | Only permitted reminders; bounded payload/feed; no arbitrary notifications. | PASS — UNIT `test_notifications`. |
| NOT-06 | P1 | Deactivate/remove/restore a teacher with events and research. | Login restricted while disabled; evidence and history preserved. | PASS — UNIT teacher-management suites. |

## Browser, accessibility and resilience

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| UI-01 | P2 | Open each audited public/role route at 1440px and 390px. | No horizontal body overflow or uncaught render error. | PASS — fixed BUG-005; all role smoke checks and all Settings tabs at 320/390/768/1440px pass. |
| UI-02 | P2 | Use keyboard only for author/type dropdowns, dates, modals and submit/cancel. | Focus is visible/logical; Escape and selection work; modal focus returns. | NOT RUN — complete keyboard accessibility pass. |
| UI-03 | P2 | Switch light/dark theme on every role and open validation/error/empty states. | Readable controls and contrast; no hidden content. | NOT RUN — full visual/contrast audit. |
| UI-04 | P1 | Change filters quickly while earlier requests are delayed; switch record while saving. | Stale responses cannot overwrite current screen/data. | Existing race/unit coverage; full browser fault journey NOT RUN. |
| UI-05 | P2 | Open unknown routes and invalid record IDs; simulate offline API. | Clear not-found/error/retry state; no blank screen or silent write success. | Public unknown route BROWSER; API/unit invalid IDs; offline browser journey NOT RUN. |
| UI-06 | P2 | Repeat representative flows in Firefox, WebKit and physical mobile browsers. | Same authorization, input, download and rendering behavior. | NOT RUN — this sweep used Chromium only. |

## Operations

| ID | Priority | Setup and steps | Expected result | Audit evidence / status |
|---|---|---|---|---|
| OPS-01 | P1 | Install pinned backend dependencies in isolated environment; run full unittest discovery on scratch MongoDB replica set. | No unexpected regression failures. | PASS — 1087 backend regression tests, plus six opt-in HTTP audit tests run separately. |
| OPS-02 | P2 | Run frontend unit tests, lint, and production build to a unique output directory. | Tests/build succeed; lint findings triaged separately. | PASS — 172 tests; build successful; 77 lint warnings, zero errors. |
| OPS-03 | P1 | Start with missing API URL, unreachable MongoDB, absent SMTP, and missing storage config. | Controlled config/health response; no secret disclosure or accidental data writes. | UNIT `test_deploy_config` passed with pinned packages; full deployed failure exercise NOT RUN. |
| OPS-04 | P1 | Test deployed HTTPS/CORS, reverse-proxy limits, real SMTP, R2, backup/restore and sustained load. | Operational requirements met with evidence from deployment. | NOT RUN — outside the isolated local audit. |

## Execution notes

The 100 rows are a reusable functional test catalog, not a claim that 100
browser journeys passed. Detailed counts, confirmed reproductions, setup
commands and limitations are in [PORTAL_AUDIT.md](PORTAL_AUDIT.md).

New executable cases are in `backend/tests/test_portal_audit.py` and
`frontend/tests/portal-audit.spec.js`. They are opt-in and depend on
`backend/tests/portal_audit_server.py`. All six findings are now normal passing
regression checks, with no expected-failure markers. DOI HTTP scenarios also
use `postman/simulations/portal-doi.sim.yaml`.
