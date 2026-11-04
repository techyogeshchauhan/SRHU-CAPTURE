# LAN login investigation

Checked the running services on 4 November 2026 for the frontend origin
`http://172.16.11.25:5173`.

## Confirmed findings

- Wi-Fi address is `172.16.11.25`, with the Private network profile.
- The frontend opens successfully at the LAN URL. An incoming connection from
  another LAN device to port 5173 was present during inspection.
- The running frontend maps its configured `http://localhost:8001` API address
  to `http://172.16.11.25:8001` when opened through the LAN URL.
- Both loopback and LAN-address API health requests returned 200 with
  `{"status":"ok"}` from this host. Port 8000 refused connections.
- A real Chromium page opened through the LAN URL resolved the correct API
  address and fetched API health successfully, with no failed requests.
- Login preflight accepts `http://172.16.11.25:5173`: status 200 and matching
  Access-Control-Allow-Origin. Two Postman preflight assertions passed.
- Windows Firewall has an enabled inbound **Block** rule for TCP, all ports,
  on the **Private** profile for the running backend executable:
  `C:\Users\yc993\.conda\envs\dean\python.exe`.
- Node.js has an inbound Private TCP allow rule. This explains how the page
  can open from another device while the Python API is blocked.

The explicit Private TCP block is the strongest identified cause. Tests from
the host do not establish reachability from the second computer. Its health
result and exact login error were requested separately; a successful login
using the user's credentials has not been tested.

## Remediation

In Windows Defender Firewall with Advanced Security, disable the inbound
Private TCP **Block** rule for the exact Python executable above. Then, from
an Administrator PowerShell, run the existing narrow LAN-port helper:

```powershell
powershell -ExecutionPolicy Bypass -File "D:\SRHU-Projects\SRHU-CAPTURE\backend\scripts\allow-lan-firewall.ps1"
```

The helper allows TCP 8000/8001 only from the local subnet on Private networks.
Adding an allow rule by itself does not overcome an explicit block. Leave
Windows Firewall enabled. No firewall rules were changed during this check;
the current shell is not running as Administrator.

From the second computer, `http://172.16.11.25:8001/health` should return
`{"status":"ok"}`. Then retry login at the frontend LAN URL. If health works
but login fails, inspect the actual login response/error to distinguish an
account/authentication failure from browser-side blocking.

Keep the backend on port 8001, matching the frontend configuration. The
default `python run.py` port is 8000 unless PORT is set to 8001.

The configured FRONTEND_URL still uses the previous `192.168.43.123:5173`
address. This does not block the tested LAN login origin because the LAN CORS
pattern accepts it, but email/invitation/reset links can use that old address.

## Follow-up after the allow rules were added

Rechecked after the user reported that the other computer still times out:
both Campus Capture API allow rules (8000 and 8001, Private) now exist and are
enabled, but the same Python Private TCP Block rule is also still enabled.
The explicit block takes precedence, explaining why adding the allow rules
alone did not restore access. Local health and CORS preflight still return 200;
the API process was started with `--host 0.0.0.0 --port 8001`.

The helper now accepts `-BackendPythonPath` to resolve the matching Private-only
TCP application block before recreating its narrow LAN allow rules:

```powershell
powershell -ExecutionPolicy Bypass -File "D:\SRHU-Projects\SRHU-CAPTURE\backend\scripts\allow-lan-firewall.ps1" -BackendPythonPath "C:\Users\yc993\.conda\envs\dean\python.exe"
```

The command requires Administrator PowerShell. A `-WhatIf` run found exactly
one matching Private TCP block and planned changes only to that rule and the
two API allow rules. No firewall changes were applied by this session.
