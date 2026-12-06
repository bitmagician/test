@echo off
setlocal
set "FOOD_SERVICE_UNINSTALL=%~dp0uninstall.ps1"
powershell.exe -NoProfile -Command "try { Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList ('-NoProfile -NoExit -ExecutionPolicy Bypass -File ' + [char]34 + $env:FOOD_SERVICE_UNINSTALL + [char]34) -ErrorAction Stop } catch { Write-Host $_.Exception.Message; exit 1 }"
if errorlevel 1 pause
endlocal
