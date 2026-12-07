param([string]$NgrokExe, [string]$ConfigPath, [string]$NodeExe)
$ErrorActionPreference = 'Stop'
$name = 'FoodInventoryTest'
$admin = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $admin.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run this script in an Administrator PowerShell.' }
if (Get-Service $name -ErrorAction SilentlyContinue) { throw 'Service already exists. Uninstall it first to reinstall or update.' }
# Find the actual executable instead of a Microsoft Store execution alias.
function Find-NgrokExecutable {
    $aliasDir = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps'
    $candidates = @(Get-Command ngrok.exe -All -ErrorAction SilentlyContinue | ForEach-Object { $_.Source })
    $candidates += @(Get-Process ngrok -ErrorAction SilentlyContinue | ForEach-Object { $_.Path })
    $candidates += @(
        (Join-Path $env:USERPROFILE 'Downloads\ngrok.exe'),
        (Join-Path $env:USERPROFILE 'Downloads\ngrok\ngrok.exe'),
        (Join-Path $env:LOCALAPPDATA 'ngrok\ngrok.exe'),
        (Join-Path $env:ProgramFiles 'ngrok\ngrok.exe'),
        (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\ngrok.exe')
    )
    if (Get-Command Get-AppxPackage -ErrorAction SilentlyContinue) {
        $packages = @(Get-AppxPackage -Name '*ngrok*' -ErrorAction SilentlyContinue)
        $packages += @(Get-AppxPackage -AllUsers -Name '*ngrok*' -ErrorAction SilentlyContinue)
        foreach ($package in $packages) {
            if ($package.InstallLocation) {
                $candidates += @(Get-ChildItem -LiteralPath $package.InstallLocation -Filter ngrok.exe -File -Recurse -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
            }
        }
    }
    $winget = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
    foreach ($package in @(Get-ChildItem -LiteralPath $winget -Directory -Filter '*ngrok*' -ErrorAction SilentlyContinue)) {
        $candidates += @(Get-ChildItem -LiteralPath $package.FullName -Filter ngrok.exe -File -Recurse -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
    }
    foreach ($candidate in ($candidates | Select-Object -Unique)) {
        if ([string]::IsNullOrWhiteSpace($candidate)) { continue }
        if ($candidate.StartsWith($aliasDir + '\', [StringComparison]::OrdinalIgnoreCase)) { continue }
        if (Test-Path -LiteralPath $candidate -PathType Leaf -ErrorAction SilentlyContinue) { return $candidate }
    }
    return $null
}
if (-not $NgrokExe) { $NgrokExe = Find-NgrokExecutable }
if (-not $NgrokExe) { throw 'ngrok.exe を自動検出できませんでした。ngrok がインストールされていることを確認してください。サービスは未登録です。' }
Write-Host "ngrok.exe detected: $NgrokExe"
if (-not $NodeExe) { $cmd = Get-Command node.exe -ErrorAction SilentlyContinue; if ($cmd) { $NodeExe = $cmd.Source } else { $NodeExe = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' } }
if (-not $ConfigPath) {
    $configCandidates = @(
        (Join-Path $env:LOCALAPPDATA 'ngrok\ngrok.yml'),
        (Join-Path $env:USERPROFILE '.ngrok2\ngrok.yml')
    )
    $packageRoot = Join-Path $env:LOCALAPPDATA 'Packages'
    foreach ($package in @(Get-ChildItem -LiteralPath $packageRoot -Directory -Filter '*ngrok*' -ErrorAction SilentlyContinue)) {
        $configCandidates += Join-Path $package.FullName 'LocalCache\Local\ngrok\ngrok.yml'
    }
    $ConfigPath = $configCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf -ErrorAction SilentlyContinue } | Select-Object -First 1
}
if (-not $ConfigPath) { throw 'ngrok の認証設定が見つかりません。通常の PowerShell で認証設定を確認してください。' }
foreach ($p in @($NgrokExe,$NodeExe,$ConfigPath)) {
    if ([string]::IsNullOrWhiteSpace($p) -or -not (Test-Path -LiteralPath $p -PathType Leaf)) { throw "File not found: $p" }
}
& $NgrokExe config check --config $ConfigPath
if ($LASTEXITCODE -ne 0) { throw 'ngrok configuration check failed.' }
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { throw '.NET Framework compiler not found.' }
$root = Join-Path $env:ProgramFiles 'FoodInventoryTest'
if (Test-Path -LiteralPath $root) { throw 'Installation directory already exists. Use uninstall first.' }
$app = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'app'
New-Item -ItemType Directory -Path $root | Out-Null
# Only administrators and SYSTEM can write. LocalService needs read/execute only.
& icacls $root /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-19:(OI)(CI)RX' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not secure service directory.' }
foreach ($file in @('server.cjs','index.html','app.js','style.css','ocr_worker.py','ocr-requirements.txt')) { Copy-Item -LiteralPath (Join-Path $app $file) -Destination $root }
. (Join-Path $PSScriptRoot 'ocr-runtime.ps1')
New-FoodOcrRuntime (Join-Path $root 'ocr-runtime') (Join-Path $app 'ocr-requirements.txt')
Copy-Item -LiteralPath $NodeExe -Destination (Join-Path $root 'node.exe')
Copy-Item -LiteralPath $NgrokExe -Destination (Join-Path $root 'ngrok.exe')
Copy-Item -LiteralPath $ConfigPath -Destination (Join-Path $root 'ngrok.yml')
& $csc /nologo /target:exe /reference:System.ServiceProcess.dll "/out:$root\FoodService.exe" (Join-Path $PSScriptRoot 'FoodService.cs')
if ($LASTEXITCODE -ne 0) { throw 'Service compilation failed.' }
New-Service -Name $name -BinaryPathName ('"' + (Join-Path $root 'FoodService.exe') + '"') -StartupType Manual -DisplayName 'Food Inventory Test' | Out-Null
& sc.exe config $name obj= 'NT AUTHORITY\LocalService' start= auto
if ($LASTEXITCODE -ne 0) { throw 'Service registration failed.' }
& sc.exe failure $name reset= 86400 actions= restart/10000/restart/30000/restart/60000
Start-Service $name
Get-Service $name
