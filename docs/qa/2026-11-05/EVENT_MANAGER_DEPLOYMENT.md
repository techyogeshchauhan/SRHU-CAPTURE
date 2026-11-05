# Event Manager chunk recovery deployment

Deployed on 5 November 2026 with the user's explicit authorization. Scope:
`/var/www/SRHU-CAPTURE` and the frontend nginx site for `sst.ved.bio`.

## Published changes

- Transferred the reviewed local source changes directly; no Git commits,
  pushes, pulls, resets or dependency upgrades to the active checkout.
- Installed the pinned build dependencies into an isolated staging directory,
  leaving the active frontend's `node_modules` and all other apps alone.
- Used the existing production API URL, `https://campus.mybharat.io`.
- Built into staging, copied new static files first, retained all 77 existing
  assets byte for byte, and atomically published `index.html` last.
- Added the exact `/index.html` cache-control location only to
  `/etc/nginx/sites-available/campus-fe`. Its enabled symlink points to the
  same file. Existing domain, root, TLS and API routing settings were retained.
- Ran `nginx -t` successfully before gracefully reloading nginx. The `campus`
  API service stayed running; a backend restart was unnecessary.

The live entry is `/assets/index-DZ3jr_B7.js`.

## Verification

| Check | Result |
| --- | --- |
| Unit tests on the server in isolated staging | 185 passed across 18 files |
| Production build on the server | Passed; 763 modules |
| Local two-release production browser regression suite | 11 passed |
| Live `/`, `/login`, `/index.html`, `/event_manager/dashboard` | HTTP 200 with `Cache-Control: no-cache, must-revalidate` |
| Live current entry | Contains the cache-bypass recovery marker |
| 71 JS/CSS references in the live entry | All HTTP 200 with expected content types |
| Deliberately nonexistent asset | HTTP 404 without immutable/long-lived caching |
| Live API `/health` | `{"status":"ok"}` before and after publication |
| Browser smoke against deployed UI: fresh first login | Dashboard rendered with one document load and no manual refresh |
| Browser smoke against deployed UI: one missing dashboard chunk | Dashboard recovered automatically with no manual refresh |

The live browser smoke used intercepted test authentication and data responses;
it loaded the actual deployed UI/assets but did not authenticate a production
user, create a user, or write production data. Real-account login remains a
user acceptance check. The initial remote test attempt found `vitest` absent
from the active checkout; the isolated dependency installation resolved this
without changing its installed dependencies.

All 57 nginx file hashes were recorded before publication. Only the target
site file and its enabled symlink changed; the other 55 paths were unchanged.
All 37 running services retained their main process IDs and active/sub states.

## Rollback and source state

The server backup is `/var/backups/srhu-capture/20261105-c8f3a2/`. It contains
the previous nginx site config, public `dist` archive, original source files,
previous `index.html`, and baseline/release reports. It contains no copied
environment files or SSH credentials. Staging is under
`/var/tmp/srhu-capture-deploy-20261105-c8f3a2/`.

The deployed source changes remain uncommitted in the server checkout and the
local workspace. No other application's configuration, dependencies, source
or services were modified.

Older tabs still running the original build without a recovery listener need
one hard refresh to pick up the new code. New requests now receive the correct
HTML revalidation policy, and subsequent releases retain the old chunk files.
