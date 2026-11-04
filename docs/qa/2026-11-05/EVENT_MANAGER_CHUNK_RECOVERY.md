# Event Manager blank page after login

## Diagnosis

On 5 November 2026, direct HTTPS checks of `https://sst.ved.bio` confirmed:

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

## Changes

- Install Vite's `vite:preloadError` listener before React renders. Recognized
  module/CSS load failures trigger a refresh at the same URL. Login sessions
  and saved drafts remain in their existing storage.
- Persist a timestamp before refreshing. Allow at most one automatic reload
  in 60 seconds, including across document loads and concurrent failures. If
  storage is blocked, use the recovery screen without an automatic reload.
- Catch rejected lazy imports in an app error boundary. Persistent missing
  assets show a readable message and a working **Reload page** button.
  Other rendering errors show a generic message without automatic refresh.
- Correct the nginx example: HTML always revalidates; only existing hashed
  assets get long-lived caching; asset misses return 404. Document assets-first,
  HTML-last publication and retention of previous hashed assets.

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
serves the real production bundle. It intercepts the five screenshot chunk
types with HTTP 404, signs in using a local browser response fixture, and
checks automatic recovery, retained session/draft storage, persistent-failure
fallback at desktop/mobile widths, manual recovery, and ordinary login.
The browser suite does not use a production account or production API.

Results: **183 unit tests passed**, including 11 focused recovery cases;
**9 Chromium production-bundle tests passed**, including generic runtime-error
fallback without refresh. Both production builds completed successfully in
temporary directories, preserving the existing `frontend/dist`. Desktop and
mobile recovery screenshots were visually inspected. Focused lint and
`git diff --check` passed. The full source lint command exited successfully
with pre-existing warnings in unrelated files. nginx is not installed in this
local environment, so its example was checked against the official directive
documentation, not exercised with a local nginx process. Production account
login was not performed.

## Release scope

These are local source changes. No production configuration, files, users,
database records, commits, or remote branches were modified. Release the new
frontend and apply the nginx caching/publication guidance to make the fix
available on the hosted site. Older tabs running the previous frontend need
one manual refresh to pick up the recovery code. A hard refresh (`Ctrl+Shift+R`)
is the immediate workaround for those tabs.
