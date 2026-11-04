# Portal fixes and verification — 4 November 2026

All six findings from the [initial audit](PORTAL_AUDIT.md) are fixed and pass
normal regression checks on **`fix/portal-audit-2026-11-04`**. The branch was
created before editing application code. The existing untracked audit files
were preserved. Changes are local and uncommitted; no deployment was made.

## Changes and verified behavior

| Finding | Change | Verification |
|---|---|---|
| BUG-001: faculty email matches disappear | `Combobox` honors `filterLocally={false}` while keeping local name filtering as the default. | Browser tests select the API's exact-email result in both Journal and Conference. Existing name-selection/authorship flows also pass. |
| BUG-002: DOI button passes a click event to the lookup | The click handler invokes `fillFromDoi()` explicitly. | The real browser form and FastAPI fill title, journal and date after button, Enter and paste actions through a local HTTP simulation. 404, 503 and malformed JSON show controlled messages and preserve entered text. |
| BUG-003: pending count excludes manager events | Dashboard stats sums the same pending status/archival scope across teacher and manager collections. | API stats and analytics agree; the seeded queue is 2. Both Postman assertions pass. |
| BUG-004: referenced co-author account can be deleted | Super Admin deletion includes `co_faculty_ids`. Dean research counts include those references and deduplicate each record per teacher. | Super Admin and Dean single-delete return 409; Dean bulk-delete skips the referenced co-author; the research record still displays the name. |
| BUG-005: mobile Settings overflows | Settings cards can shrink; header content wraps and its formats chip stays within the card. | All three tabs fit at 320, 390, 768 and 1440px. The role-wide desktop/mobile sweep is green. |
| BUG-006: demo seed assumes field positions | The generator resolves journal, conference and book fields by key. | All three existing generator tests pass, including 125 schema-valid records across its five categories. |

The equivalent Dean co-author protection is part of BUG-004's fix: changing
only the Super Admin route would leave the same deletion gap through Dean
single/bulk operations. Its displayed research counts now include co-authored
work consistently.

An older gallery/research browser test still selected the removed research
radio-button wizard and old patent labels. It was updated to the current
research-type dropdown, inventor label, title label and required IPR field.
This was test maintenance; the application form was not reverted to the old
flow.

## Final results

| Check | Result |
|---|---|
| Full backend unittest discovery with pinned requirements and scratch MongoDB replica set | **1087 passed**. Runner discovered 1093, skipping six opt-in HTTP tests that were executed separately. No failures or errors. |
| Opt-in real HTTP/JWT/MongoDB/GridFS audit | **6/6 passed**, including 114 role-access checks, ownership controls, auth lifecycle, binary exports, pending totals and all three co-author deletion paths. No expected-failure decorators. |
| Frontend Vitest | **172/172 passed** across 17 files. |
| Portal/public/role browser sweep and bug regressions | **23/23 passed**, with zero skipped, unexpected or flaky results. No expected-failure markers. |
| Earlier Gallery/Research and Journal/Conference authorship browser suites | **11/11 passed**, including create → edit → submit/record and per-author role persistence at desktop/mobile widths. |
| Stronger settings content/screenshot recheck | **4/4 passed**; each tab's heading is present before its width is checked. These repeat four of the 23 portal cases and are not counted as extra unique coverage. |
| Postman stats request | **2/2 assertions passed**, exit 0; HTTP 200 and pending count 2. |
| Production build | Passed using a unique temporary output directory. |
| Lint | No errors; 77 existing frontend warnings remain. Modified frontend files pass targeted lint with warnings denied. |
| Diff and artifacts | `git diff --check` passed; 100 unique catalog IDs and evidence links checked. |

The browser total is **34 unique passing cases** across three spec files,
plus the four repeated Settings checks after strengthening their assertions.
This does not mean all 100 catalog rows were exercised as browser journeys.
The [catalog](PORTAL_TEST_CASES.md) distinguishes unit/API/browser evidence,
partial coverage, and scenarios still marked NOT RUN.

## Evidence and dependency limits

- [Machine-readable fix summary](evidence/fix-verification-summary.json)
- [Fixed mobile Settings screenshot](evidence/fixed-settings-390.png)
- [Six observed dependency requests](evidence/fixed-crossref-requests.json)
- Historical failing screenshots and JSON remain linked from the initial audit.

The DOI tests ran the actual frontend and backend against a **local Postman
Crossref stand-in**. The simulation recorded six requests: three successful
lookups, one 404, one 503 and one HTTP 200 with malformed JSON. Its response
shape comes from the existing consumer/parser tests. This demonstrates the
application's behavior against those scenarios, not live Crossref availability
or provider-contract certification. Owner-mock discovery was skipped because
the Postman CLI is signed out. No cloud mock was published.

Production HTTPS/proxy/CORS behavior, live SMTP/R2/Crossref, physical devices,
Firefox/WebKit, complete keyboard/contrast accessibility, sustained load and
backup/restore remain outside the executed local checks. Cases with these
requirements retain their NOT RUN or partial-coverage labels. No credentials
or production database were used.

## Rerun commands

Use the isolated MongoDB replica set and pinned environment setup from the
initial audit. Stop/restart fixtures when switching between the real database
audit server and the in-memory gallery server; both intentionally bind the
same loopback API port, 8765.

```powershell
# In each PowerShell terminal:
$auditRoot = Join-Path $env:TEMP 'srhu-portal-audit-20261104'
$auditPython = Join-Path $auditRoot 'venv\Scripts\python.exe'

# Repository root, separate terminal; keep the simulation running:
postman simulation run postman/simulations/portal-doi.sim.yaml --port 4908 --no-history --output ndjson

# backend, separate terminal:
$env:PORTAL_AUDIT_CROSSREF_URL = 'http://127.0.0.1:4908/crossref/works/{doi}'
& $auditPython -m tests.portal_audit_server

# frontend, separate terminal:
$env:VITE_API_BASE_URL = 'http://127.0.0.1:8765'
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5179 --strictPort

# backend, against the audit fixture:
$env:PORTAL_AUDIT_SESSION_FILE = Join-Path $auditRoot 'sessions.json'
& $auditPython -m unittest tests.test_portal_audit -v

# frontend, against the audit fixture:
$env:PORTAL_AUDIT_SESSION_FILE = Join-Path $auditRoot 'sessions.json'
$env:PW_BASE_URL = 'http://127.0.0.1:5179'
node node_modules/@playwright/test/cli.js test tests/portal-audit.spec.js --project=chromium --workers=2 --reporter=line

# backend, full regression suite on the separate scratch database:
Remove-Item Env:PORTAL_AUDIT_SESSION_FILE -ErrorAction SilentlyContinue
$env:TEST_MONGODB_URI = 'mongodb://127.0.0.1:27019/?replicaSet=portalAudit'
$env:TEST_EVENT_TYPES_URI = $env:TEST_MONGODB_URI
$env:ALLOW_TESTS_ON_CONFIGURED_DB = '0'
& $auditPython -m unittest discover -s tests -t . -v

# Stop the audit API; then backend, for the earlier browser specs:
& $auditPython -m tests.gallery_research_browser_server

# frontend, against the freshly started gallery fixture:
$env:GALLERY_RESEARCH_TEST_API = 'http://127.0.0.1:8765'
$env:PW_BASE_URL = 'http://127.0.0.1:5179'
node node_modules/@playwright/test/cli.js test tests/gallery-research.spec.js tests/journal-authorship.spec.js --project=chromium --workers=1 --reporter=line

# frontend:
node node_modules/vitest/vitest.mjs run
node node_modules/vite/bin/vite.js build --outDir (Join-Path $auditRoot 'fixed-build')
```

Detailed local logs and JSON runner reports are under `$auditRoot`. Session
tokens stay in its temporary session file and are excluded from the evidence.
The installed CLI still does not support `postman status`; the successful
one-off assertions and local simulation do not depend on that command.
