# Keeps the news videos' transcripts current: runs tools/build_news.py now, or
# registers it to run every three hours while this PC is on.
#
#   .\tools\news_task.ps1              run once, now
#   .\tools\news_task.ps1 -Register    register the three-hourly task (Ya News)
#   .\tools\news_task.ps1 -Remove      remove it
#
# The run needs two keys and prints neither: ANTHROPIC_API_KEY is read from
# backend\.dev.vars, CLOUDFLARE_API_TOKEN from the user's environment.
# ASCII only (CLAUDE.md 23).

param([switch]$Register, [switch]$Remove)

$root = Split-Path -Parent $PSScriptRoot
$name = "Ya News"

if ($Remove) {
  Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
  Write-Output "removed: $name"
  exit 0
}

if ($Register) {
  $action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`""
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) `
    -RepetitionInterval (New-TimeSpan -Hours 3)
  Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Force | Out-Null
  Write-Output "registered: $name, every 3 hours"
  exit 0
}

$line = Get-Content (Join-Path $root "backend\.dev.vars") | Where-Object { $_ -match "^ANTHROPIC_API_KEY=" } | Select-Object -First 1
if ($line) { $env:ANTHROPIC_API_KEY = ($line -replace "^ANTHROPIC_API_KEY=", "").Trim('"') }
$env:CLOUDFLARE_API_TOKEN = [Environment]::GetEnvironmentVariable("CLOUDFLARE_API_TOKEN", "User")
$env:PYTHONIOENCODING = "utf-8"
$log = Join-Path $root "data\_work\news\last-run.log"
New-Item -ItemType Directory -Force (Split-Path -Parent $log) | Out-Null
Set-Location $root
cmd /c "py tools\build_news.py --per 2 > `"$log`" 2>&1"
Get-Content $log -Tail 3
