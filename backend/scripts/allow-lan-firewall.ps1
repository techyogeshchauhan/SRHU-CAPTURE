# Lets other devices on your local network reach the Campus Capture API.
#
# Run once, from an *Administrator* PowerShell:
#     powershell -ExecutionPolicy Bypass -File backend\scripts\allow-lan-firewall.ps1
#
# If Windows has an explicit Private TCP block for the backend Python, pass
# its exact path with -BackendPythonPath. Only matching Private-only TCP
# blocks are disabled; other applications and profiles are left alone.
# Use -WhatIf to inspect the planned changes without Administrator rights.
#
# Why it is needed: Windows Firewall blocks inbound connections to a program
# unless a rule allows it. The backend usually runs from a conda env whose
# python.exe has no such rule, so phones and laptops on the Wi-Fi can be refused
# on its API port even once the server listens on 0.0.0.0.
#
# The rule is deliberately narrow:
#   - TCP 8000 and 8001 only (the API; 8000 is run.py's default and 8001 is
#     the current frontend/.env API port)
#   - Private network profile only, so it is inert on public Wi-Fi
#   - Remote address LocalSubnet, so only devices on the same network can use it
#
# MongoDB (27017) is intentionally NOT opened. Browsers never talk to the
# database; only this backend does, on the same machine, over localhost.
#
# To undo:  Get-NetFirewallRule -DisplayName "Campus Capture API (TCP 8000, LAN)", "Campus Capture API (TCP 8001, LAN)" | Remove-NetFirewallRule

[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$BackendPythonPath
)

$ErrorActionPreference = 'Stop'
$ports = @(8000, 8001)

$principal = New-Object Security.Principal.WindowsPrincipal(
    [Security.Principal.WindowsIdentity]::GetCurrent()
)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -and -not $WhatIfPreference) {
    Write-Error "Run this from an Administrator PowerShell (right-click > Run as administrator)."
    exit 1
}

$blockingRules = @()
if ($BackendPythonPath) {
    $pythonFile = Get-Item -LiteralPath $BackendPythonPath
    if ($pythonFile.PSIsContainer -or $pythonFile.Name -ine 'python.exe') {
        throw '-BackendPythonPath must name the exact backend python.exe file.'
    }
    $BackendPythonPath = $pythonFile.FullName
    $candidates = @(Get-NetFirewallApplicationFilter -Program $BackendPythonPath |
        Get-NetFirewallRule |
        Where-Object { $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' })
    foreach ($rule in $candidates) {
        $portFilter = $rule | Get-NetFirewallPortFilter
        if ($portFilter.Protocol -notin @('TCP', '6', 'Any', '256')) { continue }
        $profiles = [int]$rule.Profile
        if ($profiles -ne 0 -and ($profiles -band 2) -eq 0) { continue }
        if ($profiles -ne 2 -or $portFilter.Protocol -notin @('TCP', '6')) {
            throw "A broader block also applies to this Python: $($rule.Name). Review it manually; no rules changed."
        }
        $blockingRules += $rule
    }
    foreach ($rule in $blockingRules) {
        if ($PSCmdlet.ShouldProcess($rule.Name, "Disable Private inbound TCP block for $BackendPythonPath")) {
            Disable-NetFirewallRule -Name $rule.Name | Out-Null
        }
    }
    Write-Host "Matching Private TCP blocks: $($blockingRules.Count)"
} else {
    Write-Warning 'Explicit application block rules override port allow rules. If Python is blocked, rerun with -BackendPythonPath pointing to its exact python.exe.'
}

# Re-running replaces the rule for each port rather than stacking duplicates.
foreach ($port in $ports) {
    $name = "Campus Capture API (TCP $port, LAN)"
    if ($PSCmdlet.ShouldProcess($name, 'Replace Private local-subnet TCP allow rule')) {
        Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule

        New-NetFirewallRule `
            -DisplayName $name `
            -Description "Lets devices on the same private network reach the Campus Capture FastAPI backend. Local subnet only, Private profile only." `
            -Direction Inbound `
            -Action Allow `
            -Protocol TCP `
            -LocalPort $port `
            -Profile Private `
            -RemoteAddress LocalSubnet | Out-Null

        Write-Host "Added firewall rule: $name"
    }
}

$category = (Get-NetConnectionProfile | Select-Object -First 1).NetworkCategory
if ($category -ne "Private") {
    Write-Warning ("This network is marked '$category'. The rule only applies on Private " +
        "networks: Settings > Network & internet > Wi-Fi > (your network) > Private.")
}
