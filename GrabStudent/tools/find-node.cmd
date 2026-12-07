@echo off
set "SG_NODE="
for /f "delims=" %%I in ('where node.exe 2^>nul') do if not defined SG_NODE call :try_node "%%I"
if not defined SG_NODE call :try_node "%ProgramFiles%\nodejs\node.exe"
if not defined SG_NODE call :try_node "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if defined SG_NODE exit /b 0
echo Student Grab needs Node.js 24 or later on the host computer.
echo Install the official LTS runtime from https://nodejs.org/ then open the launcher again.
exit /b 1
:try_node
if not exist "%~1" exit /b 1
"%~1" -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1); require('node:sqlite');" >nul 2>nul
if errorlevel 1 exit /b 1
set "SG_NODE=%~1"
exit /b 0
