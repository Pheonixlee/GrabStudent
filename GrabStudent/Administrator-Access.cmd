@echo off
setlocal
cd /d "%~dp0"
call "%~dp0tools\find-node.cmd"
if errorlevel 1 goto done
echo Only the person who controls this server should use this tool.
echo [1] Create the first administrator    [2] Reset administrator password
choice /C 12 /N /M "Select 1 or 2: "
if errorlevel 2 goto reset
"%SG_NODE%" tools\admin.cjs create
goto done
:reset
"%SG_NODE%" tools\admin.cjs reset
:done
pause
