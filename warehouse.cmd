@echo off
setlocal
cd /d "%~dp0"
set "TEMP=%CD%\.tmp"
set "TMP=%TEMP%"
if not exist ".tmp" mkdir ".tmp"
set "PIP_CACHE_DIR=%CD%\.cache\pip"
set "PIP_DISABLE_PIP_VERSION_CHECK=1"
set "PIP_REQUIRE_VIRTUALENV=true"
set "PYTHONNOUSERSITE=1"
set "npm_config_cache=%CD%\.cache\npm"
set "npm_config_update_notifier=false"
set "PLAYWRIGHT_BROWSERS_PATH=%CD%\.cache\playwright"
if not exist ".venv\Scripts\python.exe" (
  echo Create .venv first. See README.md.
  exit /b 1
)
if "%~1"=="install" goto install
if "%~1"=="check" goto check
if not "%~1"=="" if not "%~1"=="start" exit /b 2
".venv\Scripts\python.exe" scripts\dev.py
exit /b %errorlevel%

:install
".venv\Scripts\python.exe" -m pip install --only-binary=:all: -r requirements.lock
if errorlevel 1 exit /b 1
cd frontend
call npm.cmd ci --no-audit
exit /b %errorlevel%

:check
".venv\Scripts\python.exe" -m pip check
if errorlevel 1 exit /b 1
".venv\Scripts\ruff.exe" check backend scripts tests
if errorlevel 1 exit /b 1
".venv\Scripts\ruff.exe" format --check backend scripts tests
if errorlevel 1 exit /b 1
".venv\Scripts\python.exe" -m pytest
if errorlevel 1 exit /b 1
cd frontend
call npm.cmd run lint
if errorlevel 1 exit /b 1
call npm.cmd run build
if errorlevel 1 exit /b 1
set "NO_COLOR="
call npm.cmd run test:e2e
exit /b %errorlevel%
