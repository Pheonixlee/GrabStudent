@echo off
setlocal
cd /d "%~dp0"
call "%~dp0tools\find-node.cmd"
if errorlevel 1 goto done
"%SG_NODE%" server\start.cjs --open
:done
pause
