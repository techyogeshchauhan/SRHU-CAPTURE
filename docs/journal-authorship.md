# Journal and conference authorship

In Event Manager → Research → Journal publication or Conference paper / presentation, select every SRHU author
using the author search. Each selected author has an adjacent Authorship
dropdown. Roles are independent of the order authors are selected; multiple
authors may have the same role. The existing journal choices remain available:
First author / Corresponding author, Corresponding author, and Co-author.

`POST /research/records` and `PATCH /research/records/{id}` accept the optional
`authorship_by_faculty` object, keyed by the selected faculty IDs, for journals and conferences.
Only an Event Manager may supply this object. IDs must belong to `faculty_id`
or `co_faculty_ids`; both categories share the same authorship choices. The owner's role
is also stored in `details.author_position` for existing callers and reports.
When both values are supplied, they must match. Previously stored retired
roles may be kept unchanged on edit.

Drafts may omit roles or send blank roles. When the object is present, the
submit/record routes require a role for every selected author. Omission of the
object preserves the existing behavior for older clients and records. Editing
an owner's legacy `author_position` also updates their saved role; removing a
co-author drops their role. Teachers retain their existing ability to edit
their own record, but cannot assign roles to other authors.

Conference authorship remains optional for older clients and records that do
not supply the per-author object. The Event Manager form requires it for each
selected author before submission, as for journals.

Save/edit responses and GET record responses include the saved object.
The research details page shows each author's name and role.
