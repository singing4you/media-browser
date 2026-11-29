# JavBoss web player patch: inject player-controls.css / player-controls.js into web/dist.
# Usage (run from image-viewer repo root):
#   powershell -ExecutionPolicy Bypass -File .\javboss-player-patch\apply.ps1
#   powershell -ExecutionPolicy Bypass -File .\javboss-player-patch\apply.ps1 -Revert
# Keep this script ASCII-only: Windows PowerShell 5.1 reads .ps1 as ANSI unless it has a BOM.
param(
  [string]$Target = 'D:\JavBoss\web\dist',
  [switch]$Revert
)

$ErrorActionPreference = 'Stop'
$patchDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$cssSrc = Join-Path $patchDir 'player-controls.css'
$jsSrc = Join-Path $patchDir 'player-controls.js'
$indexPath = Join-Path $Target 'index.html'
$backupPath = Join-Path $Target 'index.html.javboss-patch-backup'

if (-not (Test-Path -LiteralPath $indexPath)) {
  throw "index.html not found: $indexPath (check the JavBoss web/dist path or pass -Target)"
}

$html = Get-Content -LiteralPath $indexPath -Raw -Encoding UTF8

if ($Revert) {
  if (Test-Path -LiteralPath $backupPath) {
    Copy-Item -LiteralPath $backupPath -Destination $indexPath -Force
    Remove-Item -LiteralPath $backupPath -Force
    Write-Host '[patch] index.html restored from backup'
  } else {
    $html = $html -replace '(?m)^[ \t]*<link[^>]*javboss-player-controls\.css[^>]*>\r?\n', ''
    $html = $html -replace '(?m)^[ \t]*<script[^>]*javboss-player-controls\.js[^>]*></script>\r?\n', ''
    Set-Content -LiteralPath $indexPath -Value $html -Encoding UTF8 -NoNewline
    Write-Host '[patch] backup not found; patch tags removed from index.html'
  }
  Remove-Item -LiteralPath (Join-Path $Target 'javboss-player-controls.css') -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath (Join-Path $Target 'javboss-player-controls.js') -Force -ErrorAction SilentlyContinue
  Write-Host '[patch] reverted (press Ctrl+F5 in the browser)'
  exit 0
}

if (-not (Test-Path -LiteralPath $backupPath)) {
  Copy-Item -LiteralPath $indexPath -Destination $backupPath -Force
  Write-Host "[patch] backed up index.html -> $backupPath"
}

Copy-Item -LiteralPath $cssSrc -Destination (Join-Path $Target 'javboss-player-controls.css') -Force
Copy-Item -LiteralPath $jsSrc -Destination (Join-Path $Target 'javboss-player-controls.js') -Force

$changed = $false
if ($html -notmatch 'javboss-player-controls\.css') {
  $html = $html -replace '(?i)(\s*)</head>', ('<link rel="stylesheet" href="/javboss-player-controls.css" />' + "`r`n" + '$1</head>')
  $changed = $true
}
if ($html -notmatch 'javboss-player-controls\.js') {
  $html = $html -replace '(?i)(\s*)</body>', ('<script src="/javboss-player-controls.js"></script>' + "`r`n" + '$1</body>')
  $changed = $true
}

if ($changed) {
  Set-Content -LiteralPath $indexPath -Value $html -Encoding UTF8 -NoNewline
  Write-Host '[patch] patch tags inserted into index.html'
} else {
  Write-Host '[patch] index.html already patched, skipped'
}

Write-Host '[patch] done. Hard refresh (Ctrl+F5): the control bar now shows only when the mouse reaches the bottom area'
