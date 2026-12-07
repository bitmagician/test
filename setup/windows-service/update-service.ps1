$ErrorActionPreference = 'Stop'
$name = 'FoodInventoryTest'
$admin = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $admin.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run as administrator.' }
$service = Get-Service -Name $name -ErrorAction Stop
$root = Join-Path $env:ProgramFiles 'FoodInventoryTest'
if (-not (Test-Path -LiteralPath (Join-Path $root 'FoodService.exe'))) { throw 'Service installation not found.' }
$app = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'app'
. (Join-Path $PSScriptRoot 'ocr-runtime.ps1')
New-FoodOcrRuntime (Join-Path $root 'ocr-runtime') (Join-Path $app 'ocr-requirements.txt')
try {
    if ($service.Status -ne 'Stopped') { Stop-Service -Name $name; $service.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(30)) }
    foreach ($file in @('server.cjs','index.html','app.js','style.css','ocr_worker.py','ocr-requirements.txt')) {
        Copy-Item -LiteralPath (Join-Path $app $file) -Destination $root -Force
    }
} finally {
    Start-Service -Name $name
    (Get-Service -Name $name).WaitForStatus('Running', [TimeSpan]::FromSeconds(30))
}
# Verify the actual LocalService process, not only the administrator's Python runtime.
$blankImage = 'iVBORw0KGgoAAAANSUhEUgAAAIAAAAAwCAIAAABWluXpAAAAhElEQVR4nO3TMREAMAwDsbT8OScwfpEIePjz292h88NtBOh5QEyAmAAxAWICxASICRATICZATICYADEBYgLEBIgJEBMgJkBMgJgAMQFiAsQEiAkQEyAmQEyAmAAxAWICxASICRATICZATICYADEBYgLEBIgJEBMgJkBMgJgAMQFiAkzrAJARA13qRQnqAAAAAElFTkSuQmCC'
$body = @{ image = $blankImage } | ConvertTo-Json -Compress
foreach ($kind in @('date','barcode')) {
    $ready = $false
    for ($attempt = 0; $attempt -lt 3; $attempt++) {
        try {
            Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/ocr/$kind" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 25 | Out-Null
            $ready = $true
            break
        } catch { Start-Sleep -Seconds 2 }
    }
    if (-not $ready) { throw "OCR service check failed: $kind. The application is running but local recognition is not ready." }
    Write-Host "OCR service check OK: $kind" -ForegroundColor Green
}
Write-Host 'FoodInventoryTest updated.' -ForegroundColor Green
