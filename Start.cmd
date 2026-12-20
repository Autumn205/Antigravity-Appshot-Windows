@echo off
setlocal
echo Appshot uses local debugging. Only use this launcher on a trusted PC.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\manage.ps1" -Launch
if errorlevel 1 pause
