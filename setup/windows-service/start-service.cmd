@echo off
setlocal
set "FOOD_SERVICE_STATE=%~dp0set-service-state.ps1"
powershell.exe -NoProfile -Command "try { Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList ('-NoProfile -NoExit -ExecutionPolicy Bypass -File ' + [char]34 + $env:FOOD_SERVICE_STATE + [char]34 + ' -Action Start') -ErrorAction Stop } catch { Write-Host $_.Exception.Message; exit 1 }"
if errorlevel 1 pause
endlocal
