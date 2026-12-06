$ErrorActionPreference = 'Stop'
$name = 'FoodInventoryTest'
if (Get-Service $name -ErrorAction SilentlyContinue) {
    Stop-Service $name -ErrorAction Stop
    & sc.exe delete $name
    if ($LASTEXITCODE -ne 0) { throw 'Service removal failed.' }
}
$root = Join-Path $env:ProgramFiles 'FoodInventoryTest'
if (Test-Path -LiteralPath $root) {
    $resolved = (Resolve-Path -LiteralPath $root).Path
    if ($resolved -ne $root -or (Get-Item -LiteralPath $root).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected installation directory.' }
    Remove-Item -LiteralPath $root -Recurse -Force
}
