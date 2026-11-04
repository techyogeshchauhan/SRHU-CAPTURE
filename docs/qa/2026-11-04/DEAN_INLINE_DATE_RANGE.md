# Dean Research inline Custom Range

Selecting Custom Range now expands Start Date, End Date, Apply Filter and
Clear filter directly below the Research header. This works on the overview
and category pages. The former date modal is no longer used on these pages;
other portal date controls retain their existing behavior.

Applied dates stay visible and survive reloads through the existing URL
filters. Either boundary may be blank, equal dates form an inclusive one-day
range, and invalid or reversed dates cannot be applied. Applying or clearing
the range preserves the search, category and page size, and resets pagination.
Selecting All time or This month closes the custom controls and uses the
existing preset behavior.

## Verification

- Three new Chromium cases passed at 1440px and 390px, covering inline
  display without a dialog, Apply/Clear, reversed and impossible dates,
  open-ended and inclusive ranges, preset switching, reload, category/search
  preservation and pagination reset.
- Five existing Dean autocomplete browser cases passed with the inline UI.
- Production build, focused component/test lint and git diff checks passed.
- Desktop and mobile screenshots were visually inspected.

These browser checks used the isolated
`tests.research_suggestions_browser_server` fixture. No database or API
contract changes were needed. Source remains uncommitted on
`fix/portal-audit-2026-11-04`; no production release was performed.

[Desktop](evidence/dean-inline-range-1440.png) ·
[Mobile](evidence/dean-inline-range-390.png)
