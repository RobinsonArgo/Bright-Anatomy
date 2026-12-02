# Install Bright Anatomy into an Obsidian vault on Windows.
# One line, in PowerShell:
#   irm https://raw.githubusercontent.com/RobinsonArgo/Bright-Anatomy/main/install.ps1 | iex
# Or double-click "Install Bright Anatomy.cmd".
# It downloads the latest release from GitHub, puts it in the vault you pick, turns it on,
# and, if you use BRAT, adds it to BRAT so it updates itself.
# Answers can be preset: $env:BA_VAULT = "C:\path\to\vault"; $env:BA_YES = "1".
$ErrorActionPreference = "Stop"
$Repo = if ($env:BA_REPO) { $env:BA_REPO } else { "RobinsonArgo/Bright-Anatomy" }
$Id = "bright-anatomy"
$Base = if ($env:BA_RELEASE_URL) { $env:BA_RELEASE_URL } else { "https://github.com/$Repo/releases/latest/download" }

Write-Host "`nBright Anatomy: your vault as a glowing 3D brain and body`n"

# 1. Find the vault
$Vault = $env:BA_VAULT
if (-not $Vault) {
  $Conf = Join-Path $env:APPDATA "obsidian\obsidian.json"
  $Vaults = @()
  if (Test-Path $Conf) {
    $j = Get-Content $Conf -Raw | ConvertFrom-Json
    if ($j.vaults) { $Vaults = @($j.vaults.PSObject.Properties | ForEach-Object { $_.Value.path }) }
  }
  if ($Vaults.Count -eq 0) {
    $Vault = (Read-Host "Paste your vault folder's path, then press Enter").Trim('"', ' ')
  } elseif ($Vaults.Count -eq 1) {
    $Vault = $Vaults[0]
  } else {
    Write-Host "Your Obsidian vaults:"
    for ($i = 0; $i -lt $Vaults.Count; $i++) { Write-Host ("  {0}. {1}" -f ($i + 1), $Vaults[$i]) }
    $n = Read-Host "Which one? [1]"
    if (-not $n) { $n = "1" }
    $Vault = $Vaults[[int]$n - 1]
  }
}
if (-not (Test-Path $Vault -PathType Container)) { Write-Host "Couldn't find the vault folder: $Vault"; exit 1 }
Write-Host "OK  Vault: $Vault"

# 2. Obsidian rewrites its plugin list when it quits, so it has to be closed while we change it
if (-not $env:BA_YES -and (Get-Process Obsidian -ErrorAction SilentlyContinue)) {
  Write-Host "Obsidian is open. Close it."
  while (Get-Process Obsidian -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 1 }
}

# 3. Download the latest release
$Cfg = Join-Path $Vault ".obsidian"
$Dir = Join-Path $Cfg "plugins\$Id"
New-Item -ItemType Directory -Force $Dir | Out-Null
foreach ($f in "main.js", "manifest.json", "styles.css") {
  try { Invoke-WebRequest "$Base/$f" -OutFile (Join-Path $Dir $f) -UseBasicParsing }
  catch { Write-Host "Couldn't download $f from github.com/$Repo. Check your internet and try again."; exit 1 }
}
$Ver = (Get-Content (Join-Path $Dir "manifest.json") -Raw | ConvertFrom-Json).version
Write-Host "OK  Downloaded Bright Anatomy $Ver"

# 4. Turn it on
$List = Join-Path $Cfg "community-plugins.json"
# Windows PowerShell 5.1 hands a parsed JSON list back as one item, so walk it with foreach
$on = @()
if (Test-Path $List) { $raw = Get-Content $List -Raw; if ($raw -and $raw.Trim()) { foreach ($x in ($raw | ConvertFrom-Json)) { $on += [string]$x } } }
if ($on -notcontains $Id) { $on += $Id }
[IO.File]::WriteAllText($List, (ConvertTo-Json @($on)), (New-Object Text.UTF8Encoding $false))
Write-Host "OK  Turned on"

# 5. Updates through BRAT, if it's installed
$Brat = Join-Path $Cfg "plugins\obsidian42-brat\data.json"
if (Test-Path $Brat) {
  $b = Get-Content $Brat -Raw | ConvertFrom-Json
  $have = @(); foreach ($x in $b.pluginList) { $have += [string]$x }
  if ($have -notcontains $Repo) {
    $b.pluginList = $have + $Repo
    [IO.File]::WriteAllText($Brat, ($b | ConvertTo-Json -Depth 10), (New-Object Text.UTF8Encoding $false))
    Write-Host "OK  Added to BRAT, so it updates itself when Obsidian starts"
  }
} else {
  Write-Host "    To get updates: run this installer again, or install BRAT and add $Repo."
}

Write-Host "`nDone. Open Obsidian and click the brain icon (or Ctrl+P, then 'Open brain view')."
Write-Host "If plugins are off: Settings, Community plugins, Turn on community plugins."
Write-Host "Set your own areas of life in Settings, Bright Anatomy.`n"
