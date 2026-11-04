# Patent / IPR types and Add Category

Patent / IPR includes Patent, Design Patent, Copyright, Trademark, Industrial
design, Geographical indication, and Other.

Choose **Add Category** beside the IPR type dropdown, enter a category name,
then choose **Add and select**. The button is always visible, including when
**Other** is selected. The name becomes a reusable IPR dropdown choice for teachers and
Event Managers. The Other achievement research section is unchanged.

`GET /research/ipr-types` returns built-in and custom names in `ipr_types` to
authenticated users. `POST /research/ipr-types` accepts `{ "name": "Utility Model" }`
from Teacher or Event Manager. It returns the canonical `ipr_type`, `created`,
and updated `ipr_types`. New names return 201; existing names return 200.
Whitespace and case variants reuse the first saved spelling. Blank/control
character names, names longer than 80 characters, and the reserved name Other
are rejected. Dean and Super Admin cannot add categories.

Custom names persist in `research_ipr_types`; their normalized name is the
unique MongoDB `_id`, including during concurrent adds. No separate migration
or secondary index is needed.

Records retain the existing compatible format: a custom selection is saved as
`details.ipr_type = "Other"` and `details.ipr_type_other = "Utility Model"`.
Existing custom records stay editable, including names not added to the shared
dropdown. The free-text Other field is still available for record-only names.
API clients should map a custom display choice to this Other/text pair rather
than sending its name directly as `details.ipr_type`.

## Verification

- 1,093 backend tests passed (1,099 discovered; six opt-in audit cases skipped).
  This includes six new IPR tests covering standard choices, registration,
  duplicates, validation, authorization, legacy records and concurrent inserts.
- 172 frontend unit tests passed.
- Three desktop/mobile IPR browser cases passed: Design Patent save/edit,
  Other → Add Category, required-name validation, cancellation, custom
  save/reopen/reload, reuse in new forms and role restrictions.
- All 11 existing Gallery/Research and Journal/Conference authorship browser
  regressions passed.
- Two Postman assertions passed for standard choices and persisted duplicate-free
  custom names. Custom names also survived an API process restart.
- Production build, targeted frontend lint and diff checks passed.

These are local checks against isolated data. Changes remain uncommitted on
`fix/portal-audit-2026-11-04`.

[Mobile Add Category screenshot](qa/2026-11-04/evidence/ipr-add-category-390.png)

Follow-up placement check: Add Category stays beside the IPR type dropdown,
including before choosing a type and with Other selected. All three IPR browser
cases passed again with inline-position assertions at 1440px and 390px, along
with the production build and targeted lint.

[Mobile inline button screenshot](qa/2026-11-04/evidence/ipr-type-inline-390.png)

Run the feature browser suite against `tests.portal_audit_server` using its
temporary session file, as documented in the portal audit:

```powershell
node node_modules/@playwright/test/cli.js test tests/research-ipr-types.spec.js --project=chromium --workers=1 --reporter=line
```
