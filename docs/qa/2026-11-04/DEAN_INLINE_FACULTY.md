# Faculty-wise Research on the existing Dean Research page

Faculty-wise is now a toggle on the Research overview and category pages.
It opens the faculty summary below the existing search/filters. Searching
updates that summary and the records below without leaving the page. Clicking
a faculty name suggestion filters the records immediately by its faculty ID,
including coauthored work. The summary's name and View buttons also filter in
place. Faculty suggestions include email addresses to distinguish equal names.
Show everyone removes the person filter. The selected view survives reloads
through `view=faculty` in the query string; the page pathname is unchanged.

The existing summary Excel, individual Excel and CV PDF downloads remain
available. Legacy `/dean/research/faculty` links redirect to the inline view
and preserve their filters. The Event Manager's separate faculty page retains
its existing behavior.

The Dean faculty-summary JSON and Excel endpoints now accept optional
`category` and `status` parameters, matching the main page. `status` defaults
to `event_manager` for existing clients. Both endpoints retain Dean-only
authorization and exclude drafts through the existing Dean visibility rules.

## Verification

- 124 research backend tests passed, including summary/Excel filter
  consistency, selected status, draft exclusion, authorization and selecting
  distinct faculty IDs when names are identical.
- 172 frontend unit tests passed.
- 13 Chromium cases passed: five inline-faculty cases plus the eight existing
  autocomplete and inline-date cases. Desktop 1440px and mobile 390px covered
  same-page searching and immediate faculty selection with zero document
  navigation requests, coauthor naming, reload, Show everyone,
  category/date/year/status preservation, Excel/PDF downloads, legacy links
  and the Event Manager page.
- Three Postman assertions passed against the isolated API, checking the
  faculty identity fields and distinct IDs. Production build, focused lint and
  diff checks passed.

Changes remain uncommitted on `fix/portal-audit-2026-11-04`; no production
release was performed. The subsequently cancelled credentials-display request
produced no credential-related source changes and required no rollback.
