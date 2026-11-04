# Campus Capture portal audit — 4 November 2026

**Follow-up:** all six findings were fixed and reverified on
`fix/portal-audit-2026-11-04`. See [fix verification](PORTAL_FIX_VERIFICATION.md)
for current results. The findings and counts below preserve the initial audit.

Five portal bugs and one demo-data tooling bug were reproduced locally.
Application behavior was not changed during this audit. New files provide
the report, 100 test cases, an isolated audit fixture, and executable checks.

Source baseline: branch `feature/research-fields-funded-projects`, commit
`927e827b8c2ad03d14b529fc80cc8a5bbe0ed0cd`. The working tree was clean before
the audit. Findings reflect this checkout, not a verification of the deployed
portal.

## Confirmed findings

| ID | Priority | Area | Observed problem | Evidence |
|---|---|---|---|---|
| BUG-001 | P2 | Event Manager → Research | Faculty search by email hides valid results returned by the server. | Browser regression; exact-email API query returns QA Teacher, but no selectable option appears. |
| BUG-002 | P2 | Research DOI lookup | Clicking Fetch details throws a JavaScript error before starting a lookup. | Browser: `value.trim is not a function`; zero `/research/doi` requests. |
| BUG-003 | P2 | Super Admin dashboard | Pending card omits Event Manager submissions. | One pending teacher event plus one manager event: stats says **1**, analytics says **2**. Real HTTP and Postman reproduced it. |
| BUG-004 | P1 | Super Admin account deletion | A teacher referenced only as co-author can be permanently deleted, leaving a dangling research author reference. | Create teacher → add as co-author → DELETE user returns **200**, despite a live research reference. |
| BUG-005 | P3 | Super Admin Settings on mobile | Settings cards create horizontal page overflow. | At **390px** viewport, document width is **398px**; photo/video settings sections extend to about **397.52px**. |
| BUG-006 | P2 / QA tooling | Research demo generator | Generating the standard 125-record demo batch raises a validation exception. | Existing `test_research_ui_seed` errors: `Type: “Co-author” is not one of the choices.` |

### BUG-001 — faculty email search

1. Sign in as Event Manager, open Research → New → Journal publication.
2. Search Author name using the full email address of an active teacher whose
   name does not contain that address.
3. Inspect `/research/faculty?q=<email>`: it returns the matching teacher.
4. The dropdown shows no matching teacher.

Expected: every valid server result can be selected when server filtering is
requested. This affects the advertised email search and the shared author
picker used by conference records too.

Cause: `ResearchForm.jsx:680` passes `filterLocally={false}`, but
`Combobox.jsx:13` does not accept that prop and `Combobox.jsx:41-43` always
filters `option.name` again. Email matches disappear in that second filter.

Suggested correction: honor the server-filtering flag, or explicitly search
the same name/email fields in the shared component. Preserve name filtering
for its other callers. Regression: `BUG-001` in `portal-audit.spec.js`.

### BUG-002 — DOI button handler

1. Open the Event Manager Journal form.
2. Type a DOI manually, for example `10.1234/audit-paper`.
3. Click Fetch details.

Expected: a lookup request, followed by a success/error message. Actual:
`value.trim is not a function` and no lookup request. The reproduction aborts
any matching lookup request as a precaution; no real Crossref request was
made. DOI validity is immaterial to this failure because the handler crashes
before HTTP.

Cause: `ResearchForm.jsx:482` binds `onClick={fillFromDoi}`. React passes its
click event as the function's first argument, while `ResearchForm.jsx:207`
expects a string and calls `value.trim()` before its try/catch.

Suggested correction: call the lookup with the DOI string, or wrap the click
handler with `() => fillFromDoi()`. Review the other DOI entry paths separately.
Regression: `BUG-002` in `portal-audit.spec.js`.

### BUG-003 — inconsistent pending totals

1. Seed a non-archived pending teacher event and a pending Event Manager event.
2. Request `/superadmin/dashboard/stats` and
   `/superadmin/dashboard/analytics` as Super Admin.
3. Compare `pending_events` with `kpis.pending_events`.

Expected: 2 in both responses. Actual: 1 and 2. The visible dashboard card
uses the stats response (`SuperAdminDashboard.jsx:141`), so this is a user-facing
undercount, not merely an unused endpoint discrepancy.

Cause: `superadmin.py:142-144` counts `events` only, while analytics combines
`events` and `managed_events` at `superadmin.py:1262-1275`.

Suggested correction: use a common pending scope over both sources, retaining
the same status/archival exclusions. Regression:
`test_bug_003_superadmin_pending_card_includes_manager_events`.

### BUG-004 — co-author identity lost on account deletion

1. Create a disposable teacher C through the manager's Add faculty API.
2. Create a journal record owned by T1 and entered by M, with C in
   `co_faculty_ids`. C owns no events and did not create the record.
3. As A, DELETE `/superadmin/users/<C>`.

Expected: the existing research-preservation rule blocks permanent deletion,
or a deliberate author-preservation mechanism retains C's identity. Actual:
200 and C's account is removed while the record still refers to C's ID.
Research presentation resolves people from the users collection, so that
author can subsequently appear as Unknown faculty member.

Cause: `superadmin.py:649-650` protects research references in `faculty_id` and
`created_by` but excludes `co_faculty_ids`. `_attach_people` in `research.py`
cannot resolve the deleted user. The test only deletes disposable audit users
and removes its research record afterward.

Suggested correction: include co-author references in the permanent-deletion
guard; review equivalent Dean permanent-deletion behavior as a separate
follow-up. Regression:
`test_bug_004_coauthor_account_cannot_be_deleted_while_referenced`.

### BUG-005 — mobile settings overflow

1. Open `/superadmin/settings` at a 390px viewport with real settings loaded.
2. Compare `document.documentElement.scrollWidth` with `window.innerWidth`.

Expected: no horizontal document overflow. Actual: 398px versus 390px.
The default Images/Video settings sections extend beyond the viewport.
See [mobile screenshot](evidence/mobile-settings-overflow.png).

Likely cause: settings cards/header content retain an intrinsic minimum width.
`SettingsCard.jsx` uses an unwrapped header with a nonshrinking formats chip;
its card/grid children lack adequate narrow-width constraints. This is a
layout diagnosis, not a verified fix. Test wrapping/shrinking the header and
card before choosing the final CSS change.

Regression: `AUD-SMOKE superadmin pages at 390px`; its soft assertion continues
through later screens and still reports the overflow as a failure.

### BUG-006 — conference demo-data schema drift

Run the existing
`tests.test_research_ui_seed.ResearchUiSeedTests.test_default_size_batch_covers_five_categories_with_schema_valid_data`.
It fails inside `seed_research_ui_demo.build_records(125, ...)`.

Cause: `seed_research_ui_demo.py:147` obtains conference presentation choices
from `category.fields[0].options`. The first conference field is now Authorship,
so the generator assigns an author role such as Co-author to
`presentation_type`. Category validation correctly refuses it.

Suggested correction: resolve fields by key, especially `presentation_type`,
instead of positional indexes. The existing regression already detects this
failure; no redundant test was added.

## Checks actually run

| Check | Target and method | Result |
|---|---|---|
| Existing backend regression suite | Full unittest discovery with project-pinned dependencies and a disposable MongoDB 8.2.6 replica set. | **1087 executed: 1086 passed, 1 error (BUG-006).** The captured discovery run also skipped five then-present opt-in audit cases. |
| New API audit checks | Six unittest methods against real loopback HTTP, JWT, MongoDB and GridFS. | **4 passed; 2 expected failures** for BUG-003/004. |
| Authorization matrix inside API audit | 19 read endpoints × anonymous plus five account identities. | **114/114 expected status checks passed.** Includes positive and negative role access. |
| Ownership control | T2 reads T1 event/research IDs. | Refused as expected. |
| Auth integration | Disposable registration, wrong-password login, correct login, refresh, logout and reuse of both tokens. | Passed. No external email delivery. |
| Binary downloads | Manager/Dean research XLSX, Super Admin events XLSX, approved manager PDF. | Four 200 responses with actual ZIP/XLSX or PDF signatures. |
| Frontend unit suite | Vitest, 17 files. | **172/172 passed.** |
| Browser sweep | Chromium, 1440×950 and 390×950; 47 sampled URLs spanning public screens and all four roles. | **9 ordinary test groups passed, 1 failed (BUG-005), 2 expected failures (BUG-001/002).** |
| Postman one-off assertion | Real HTTP stats response in the audit database. | **1 failed assertion**, exit 1: pending expected 2, actual 1. HTTP itself returned 200. |
| Frontend lint | Oxlint over frontend. | Exit 0, **77 warnings, 0 errors**. Warnings are not included in the confirmed functional bug count. |
| Production build | Vite to a unique temporary directory. | Passed, 758 modules. First attempt at existing `dist` hit Windows EPERM; isolated output succeeded. |
| Source/diff hygiene | `git diff --check`; only audit/test artifacts added. | Passed. |

`expected failure` means the test demonstrated a known defect; it is not a
behavioral pass. Playwright's console groups its expected-failure cases under
“passed”; the breakdown above distinguishes them explicitly.

The browser sweep checks rendering, expected URL, uncaught errors, API 5xx and
horizontal overflow. It samples existing detail records and opens all main
role screens. It does not prove every form mutation or every record/status
combination. The 100-row [test catalog](PORTAL_TEST_CASES.md) supplies that
broader acceptance checklist and labels unexecuted work.

## Environment and evidence

The system Python environment did not match 13 pinned package versions,
including PyMongo 4.7.2 versus required 4.18.1. Its first run had an additional
MongoDB import-test failure. A temporary virtual environment was created with
the project's pinned `requirements-dev.txt`; the startup test then passed.
That first failure is an environment mismatch, **not** a seventh product bug.
The final API/browser run used the pinned backend environment too.

An unrelated inherited Streamlit/Starlette dependency warning occurred while
installing into the temporary environment with system packages visible.
Streamlit is not used by this application or the audit. Global Python packages
were not modified.

The database was loopback-only on port 27019. Regression tests used
`campus_capture_test`; the HTTP fixture used the separate
`campus_capture_portal_audit_20261104` database. SMTP and R2 credentials were
blanked by the test bootstrap. Session tokens were written only into a
temporary local file and are not included in these artifacts.

Durable evidence:

- [Verification summary](evidence/verification-summary.json)
- [Mobile settings screenshot](evidence/mobile-settings-overflow.png)
- [Faculty email search screenshot](evidence/faculty-email-search.png)
- [DOI button runtime evidence](evidence/doi-button-evidence.json)

Detailed local runner logs were kept under
`$env:TEMP\srhu-portal-audit-20261104`; this location also held the temporary
dependency environment and session file. Runner logs are not a deployed
monitor or production incident log.

## Reproducing the audit

Use separate terminals for MongoDB, backend and frontend. These commands are
for disposable local data only. No drop/reset operation is required.

```powershell
# Repository root: use the project's pinned backend dependencies.
$auditRoot = Join-Path $env:TEMP 'srhu-portal-audit-20261104'
New-Item -ItemType Directory -Path (Join-Path $auditRoot 'mongo') -Force | Out-Null
python -m venv --system-site-packages (Join-Path $auditRoot 'venv')
$auditPython = Join-Path $auditRoot 'venv\Scripts\python.exe'
& $auditPython -m pip install -r backend\requirements-dev.txt

# Terminal 1: use a local mongod binary, on the isolated audit port.
mongod --port 27019 --bind_ip 127.0.0.1 --dbpath (Join-Path $auditRoot 'mongo') --replSet portalAudit
```

If `mongod` is not on PATH, invoke its full installed path. This audit used
`C:\Users\yc993\.cache\mongodb-binaries\mongod-x64-win32-8.2.6.exe`.

```powershell
# Initialize only on first start of this audit replica set.
& $auditPython -c "from pymongo import MongoClient; c=MongoClient('mongodb://127.0.0.1:27019/?directConnection=true'); print(c.admin.command('replSetInitiate', {'_id':'portalAudit','members':[{'_id':0,'host':'127.0.0.1:27019'}]}))"

# Terminal 2, from backend:
& $auditPython -m tests.portal_audit_server

# Terminal 3, from frontend:
$env:VITE_API_BASE_URL = 'http://127.0.0.1:8765'
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5179 --strictPort

# API audit, from backend, after fixture starts:
$env:PORTAL_AUDIT_SESSION_FILE = Join-Path $auditRoot 'sessions.json'
& $auditPython -m unittest tests.test_portal_audit -v

# Browser audit, from frontend:
$env:PORTAL_AUDIT_SESSION_FILE = Join-Path $auditRoot 'sessions.json'
$env:PW_BASE_URL = 'http://127.0.0.1:5179'
node node_modules/@playwright/test/cli.js test tests/portal-audit.spec.js --project=chromium --workers=2 --reporter=line

# Existing backend regression suite, from backend:
Remove-Item Env:PORTAL_AUDIT_SESSION_FILE -ErrorAction SilentlyContinue
$env:TEST_MONGODB_URI = 'mongodb://127.0.0.1:27019/?replicaSet=portalAudit'
$env:TEST_EVENT_TYPES_URI = $env:TEST_MONGODB_URI
$env:ALLOW_TESTS_ON_CONFIGURED_DB = '0'
& $auditPython -m unittest discover -s tests -t . -v
```

Set `$auditRoot` / `$auditPython` in each new PowerShell terminal; variables
do not carry across terminals. Existing test databases may retain disposable
fixtures between runs. The browser overflow case and baseline demo generator
are expected to leave their respective commands nonzero until fixed.

The installed Postman CLI does not implement `postman status`; it reports
“unknown command”. This did not prevent the one-off HTTP assertion. No Postman
workspace was created, pushed, or required.

## Not verified

- Deployed domain, live production database, HTTPS/proxy/CORS deployment behavior.
- Actual SMTP inbox delivery, live Crossref responses, or real R2 faults.
- Firefox/WebKit/physical-device behavior, accessibility conformance or contrast.
- Every interactive mutation in every role, sustained load, backups/restores.
- The suggested corrections: this task identified bugs and created cases; it
  did not implement production fixes.
