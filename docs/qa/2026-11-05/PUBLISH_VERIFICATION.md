# Pre-merge verification

Reviewed the pending work on `fix/portal-audit-2026-11-04` before publishing:
portal audit fixes, reusable IPR categories, database seed improvements,
LAN firewall diagnostics, Dean autocomplete, inline custom dates, and
same-page Faculty-wise results.

The cancelled credentials-display request introduced no source changes.
The subsequently reverted Back button and download-label changes remain
reverted; Faculty-wise retains its toggle behavior.

Verification on the final source:

- Backend unittest discovery: 1,112 tests, 1,089 passed and 23 skipped.
  Installed the existing development requirement `pypdf==5.4.0` locally
  after the first run identified it as missing.
- Frontend: all 172 unit tests passed; production Vite build passed.
- Chromium against the loopback fake-database fixture: 12 cases passed
  on the first run. A mobile date test raced the clear-filter navigation;
  changed the test to await the cleared URL before entering another date.
  All three date cases passed on rerun, covering all 13 distinct cases.
  These checks cover autocomplete, inline dates, same-page Faculty-wise
  selection, exports, legacy redirects and Event Manager compatibility.
- Frontend lint completed with exit code zero and existing warnings.
- `git diff --check` passed.

This is source publication, not a production deployment. Local environment
files, runtime credentials, build output and temporary test sessions are
excluded. Database records stay in MongoDB; the seed scripts and their
documentation are included in the repository.
