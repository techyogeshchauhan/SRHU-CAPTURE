# Local DOI regression simulation

This mock models only the fields consumed by `research_doi.py` and the six
synthetic `10.5555/audit-*` DOI paths used in the portal regression tests.
It never forwards to Crossref. Unknown calls return 501.

```powershell
postman simulation run postman/simulations/portal-doi.sim.yaml --port 4908 --no-history --output ndjson
```

Start the real audit API from `backend` with:

```powershell
$env:PORTAL_AUDIT_CROSSREF_URL = 'http://127.0.0.1:4908/crossref/works/{doi}'
python -m tests.portal_audit_server
```

Use the pinned dependency environment documented in the portal audit, rather
than the system Python if its versions differ. The address override is
restricted to this test fixture and is not a production configuration change.
Then run `frontend/tests/portal-audit.spec.js` using the fixture session file.

Success cases cover button, Enter and paste. Failure cases cover 404, 503 and
an invalid JSON body. See `portal-doi.context.yaml` for the evidence and limits
of what the mock establishes. Owner-mock discovery was skipped because the
CLI is signed out; no cloud workspace or deployed mock is required.
