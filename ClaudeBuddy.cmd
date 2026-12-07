@echo off
rem Double-click to start Claude Buddy from source.
rem Clears ELECTRON_RUN_AS_NODE, which some editors set and which stops Electron apps from starting.
set ELECTRON_RUN_AS_NODE=
if not exist "%~dp0node_modules\electron\dist\electron.exe" (
  echo Electron is not installed yet. In this folder run:
  echo     npm install
  pause
  exit /b 1
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
