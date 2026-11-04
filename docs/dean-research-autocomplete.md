# Dean Research autocomplete

Suggestions are available in every existing Dean Research search control:

- The Research overview and all six category record pages.
- Faculty-wise Research, including when filtered by year or research dates.

Typing one character starts case-insensitive suggestions for research titles,
faculty names and emails containing that text. Suggestions come from MongoDB
through the API, across all matching pages. They follow the selected status,
category, academic year, date range and faculty filters. Drafts and removed
records are excluded by the same visibility rules as the Dean's lists.

Suggestions include both faculty and titles so one kind cannot crowd out the
other. Select with a click or Arrow Up/Down followed by Enter. Selection fills
the search and applies it immediately; free typing keeps the existing 350ms
search delay. Escape and Tab close the dropdown. Clearing removes the search.
In the Dean's inline Faculty-wise view, selecting a faculty suggestion applies
that person's ID filter immediately and shows their records on the same page.
No matches and temporary suggestion failures leave normal text search usable.
Obsolete requests are cancelled and cannot replace a newer query's results.

## API contract

`GET /dean/research/search-suggestions` requires Dean authentication.

Parameters: `q` (up to 200 characters), `status` (defaults to `event_manager`),
`category`, `academic_year`, `faculty_id`, `start_date`, `end_date`, and `limit`
(default 20, maximum 30). Blank text returns an empty suggestion list.

```json
{
  "success": true,
  "suggestions": [
    { "kind": "faculty", "value": "Gauri Rao", "label": "Gauri Rao", "faculty_id": "000000000000000000000001", "email": "gauri@example.test" },
    { "kind": "title", "value": "Genomics study", "label": "Genomics study" }
  ]
}
```

The response above illustrates the shape; names and titles are not hardcoded
in the app. Email-only matches use the email as `value` and the faculty name
as `label`. Long title values are limited to the existing 200-character search
limit while their full label remains visible.

## Verification

- 124 research backend tests passed, including eight suggestion cases for
  substring matching, coauthors, limits, duplicate removal, filters, privacy,
  email matching, literal regex characters, long titles, same-name faculty IDs and authorization.
- 172 frontend unit tests passed.
- Five Chromium browser cases passed at desktop 1440px and mobile 390px:
  typed suggestions, results beyond the first page, mouse and keyboard
  selection, clear, no-match search, Escape/Tab, category and faculty views,
  delayed-response cancellation, API-failure fallback and Event Manager
  search behavior.
- A read-only check against the running API on port 8001 and configured MongoDB
  verified that returned suggestions match visible stored titles and faculty.
  Three Postman assertions passed for response status, single-character
  matching, bounded results and duplicate removal. No data was added or edited.
- Production build and focused autocomplete lint passed. The two existing
  state-in-effect lint warnings in the Dean and Faculty page loaders remain
  unchanged.

Changes are uncommitted on `fix/portal-audit-2026-11-04`. No production release
was performed.

[Desktop screenshot](qa/2026-11-04/evidence/dean-suggestions-1440.png) ·
[Mobile screenshot](qa/2026-11-04/evidence/dean-suggestions-390.png)

To rerun browser verification, start the isolated fixture with
`python -m tests.research_suggestions_browser_server` from `backend`, start Vite
on port 5179 with `VITE_API_BASE_URL=http://127.0.0.1:8765`, then run from `frontend`:

```powershell
$env:DEAN_RESEARCH_AUTOCOMPLETE_TEST_API="http://127.0.0.1:8765"
$env:PW_BASE_URL="http://127.0.0.1:5179"
node node_modules/@playwright/test/cli.js test tests/dean-research-autocomplete.spec.js --project=chromium --workers=1 --reporter=line
```
