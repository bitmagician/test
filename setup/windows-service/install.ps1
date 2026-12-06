param([string]$NgrokExe, [string]$ConfigPath, [string]$NodeExe)
$ErrorActionPreference = 'Stop'
$name = 'FoodInventoryTest'
$admin = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $admin.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run this script in an Administrator PowerShell.' }
if (Get-Service $name -ErrorAction SilentlyContinue) { throw 'Service already exists. Uninstall it first to reinstall or update.' }
if (-not $NgrokExe) { $cmd = Get-Command ngrok.exe -ErrorAction SilentlyContinue; if ($cmd) { $NgrokExe = $cmd.Source } }
if (-not $NgrokExe -or $NgrokExe -match 'WindowsApps') { $NgrokExe = (Read-Host 'Enter the full path to standalone ngrok.exe (not a Microsoft Store alias)').Trim('"') }
if (-not $NodeExe) { $cmd = Get-Command node.exe -ErrorAction SilentlyContinue; if ($cmd) { $NodeExe = $cmd.Source } else { $NodeExe = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' } }
if (-not $ConfigPath) { $ConfigPath = Join-Path $env:LOCALAPPDATA 'ngrok\ngrok.yml' }
foreach ($p in @($NgrokExe,$NodeExe,$ConfigPath)) { if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { throw "File not found: $p" } }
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
foreach ($file in @('server.cjs','index.html','app.js','style.css')) { Copy-Item -LiteralPath (Join-Path $app $file) -Destination $root }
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
