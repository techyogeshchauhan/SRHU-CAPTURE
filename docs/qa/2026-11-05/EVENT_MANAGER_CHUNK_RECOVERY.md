# Event Manager blank page after login

## Diagnosis

Initial checks on 5 November 2026 confirmed:

- All five asset URLs in the supplied screenshots returned HTTP 404:
  `TeacherDashboard-DE78-hw6.js`, `ReportCustomizationModal-BsmBARLQ.js`,
  `TeacherShell-CPoYzO8C.js`, `EventReportButton-CbmEcPGy.js`, and
  `Lifecycle-C0TaYB4f.js`.
- The current HTML and `/event_manager/dashboard` returned HTTP 200, with no
  explicit `Cache-Control` header. The HTML referenced `index-ZuSkYWkw.js`.
- That current entry referenced replacement versions of all five assets;
  every replacement returned HTTP 200 with JavaScript content type.

This evidence points to an older running/cached frontend referencing chunks
removed during an update. The screenshots show a frontend module-loading
failure; they do not establish a rejected login or incorrect Event Manager
permissions. Event Manager intentionally shares the Teacher dashboard modules.

After the user reported first-login failure again, direct HTTPS checks found
the newer `index-ChboX-N1.js` **does contain the first recovery fix**. Its 71
referenced JS/CSS asset URLs all returned HTTP 200 with the expected content
types. However, `/`, `/login`, `/index.html` and `/event_manager/dashboard`
still returned HTML without `Cache-Control`. The screenshot shows the much
older `index-Dta8rQSZ.js` trying to load the original removed chunks. The
deployed JavaScript changed, while HTML cache policy was still missing.

The initial browser tests simulated a one-time missing file and a persistent
file failure. They did not simulate an ordinary reload receiving the same old
HTML again. A new regression reproduces precisely that case using two real
production builds: the old HTML keeps being returned, its old dashboard chunk
is permanently unavailable, and only a request with a fresh query string gets
the new HTML. **This regression failed before the cache-bypass change and
passed afterwards.**

## Changes

- Install Vite's `vite:preloadError` listener before React renders. Recognized
  module/CSS load failures replace the document URL with a unique `__cc_reload`
  query value, bypassing cached HTML and the failed module map. Once the fresh
  entry loads, remove just that marker using `history.replaceState`; retain
  the original route, query, hash, history state, session and saved drafts.
- Persist a timestamp before refreshing. Allow at most one automatic reload
  in 60 seconds, including across document loads and concurrent failures. If
  storage is blocked, use the recovery screen without an automatic reload.
- Catch rejected lazy imports in an app error boundary. Persistent missing
  assets show a readable message and a working **Reload page** button.
  The button also bypasses cached HTML. Other rendering errors show a generic
  message without automatic refresh.
- Set Vite's `build.emptyOutDir` to `false` so subsequent builds retain the old
  hashed assets required by already-open tabs. Deployment tools must retain
  these files too; cleanup is a separate operation.
- Provide `frontend/nginx-spa.conf`, ready to include in the existing frontend
  nginx server block: HTML always revalidates; only existing hashed assets get
  long-lived caching; asset misses return 404. Keep assets-first, HTML-last
  publication and retention of previous hashed assets.

Vite documents this deployment failure and its preload error event in
[Load error handling](https://vite.dev/guide/build.html#load-error-handling).
nginx's [headers module](https://nginx.org/en/docs/http/ngx_http_headers_module.html)
and [try_files](https://nginx.org/en/docs/http/ngx_http_core_module.html#try_files)
document the caching and file lookup directives used in the example.

## Verification

Run from `frontend/`:

```powershell
npm run test:unit
npm run test:production
npx oxlint src tests/unit/chunkRecovery.test.js tests/production/chunk-recovery.spec.js tests/serve-production.mjs playwright.production.config.js
```

The production browser suite builds into a unique temporary directory and
serves two real production releases. It checks that the new build retains all
emitted files from the previous release. It intercepts the five screenshot chunk
types with HTTP 404, signs in using a local browser response fixture, and
checks automatic recovery, retained session/draft storage, persistent-failure
fallback at desktop/mobile widths, manual recovery, and ordinary login.
It also verifies login from an older retained release without any refresh and
automatic recovery from persistently stale HTML with deleted old chunks.
The browser suite does not use a production account or production API.

Results: **185 unit tests passed**, including 13 focused recovery cases;
**11 Chromium production-bundle tests passed**, including generic runtime-error
fallback without refresh. Both production builds completed successfully in
temporary directories, preserving the existing `frontend/dist`. Desktop and
mobile recovery screenshots were visually inspected. Focused lint and
`git diff --check` passed. The full source lint command exited successfully
with pre-existing warnings in unrelated files during the initial fix. nginx is not installed in this
local environment, so its example was checked against the official directive
documentation, not exercised with a local nginx process. Production account
login was not performed.

## Release scope

This follow-up was initially completed locally. The user subsequently
authorized server deployment, which is now complete; see
[deployment evidence and rollback details](EVENT_MANAGER_DEPLOYMENT.md).
The following steps describe the publication requirements for future releases.

1. Build with the real production `VITE_API_BASE_URL` into a staging directory.
   Copy assets into the live root without deleting older hashed files, then
   publish the new HTML last. `npm run build` retains existing output assets
   by default; do not use `--emptyOutDir` or deployment mirroring with deletion.
2. In the existing frontend nginx `server` block, replace the equivalent
   location blocks with `include /actual/repo/path/frontend/nginx-spa.conf;`.
   Keep its existing root, hostname, TLS and proxy settings. Run `nginx -t`
   successfully before reloading nginx. Do not include duplicate locations.
3. Confirm `/login` and `/event_manager/dashboard` return
   `Cache-Control: no-cache, must-revalidate`. Existing hashed assets should
   return JavaScript/CSS and long-lived caching; a nonexistent `/assets/*.js`
   should return 404 without long-lived caching.
4. Sign in with the real Event Manager account in a fresh browser context and
   verify the first navigation renders without manual reload. Repeat from a
   tab left open across a deployment. These are server-side acceptance checks;
   local browser tests use response fixtures instead of a real production API.

Tabs still running the original build without any recovery listener need one
manual hard refresh (`Ctrl+Shift+R`) to receive recovery code. Local code cannot
modify JavaScript already running from an older cached release.
