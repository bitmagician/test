param([Parameter(Mandatory=$true)][ValidateSet('Start','Stop')][string]$Action)
$ErrorActionPreference = 'Stop'
$name = 'FoodInventoryTest'
$service = Get-Service -Name $name -ErrorAction SilentlyContinue
if (-not $service) { throw 'FoodInventoryTest service is not installed. Run install-service.cmd first.' }
if ($Action -eq 'Start') {
    if ($service.Status -eq 'Stopped') { Start-Service -Name $name }
    $service.WaitForStatus('Running', [TimeSpan]::FromSeconds(30))
    Write-Host 'Service started.' -ForegroundColor Green
} else {
    if ($service.Status -eq 'Running') { Stop-Service -Name $name }
    $service.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(30))
    Write-Host 'Service stopped.' -ForegroundColor Green
}
Get-Service -Name $name
