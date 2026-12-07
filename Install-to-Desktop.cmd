@echo off
setlocal
set "SG_SOURCE=%~dp0GrabStudent"
if not exist "%SG_SOURCE%\server\start.cjs" goto not_extracted
set "SG_DESKTOP="
for /f "usebackq delims=" %%D in (`powershell.exe -NoProfile -Command "[Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)"`) do set "SG_DESKTOP=%%D"
if not defined SG_DESKTOP goto missing_desktop
set "SG_DEST=%SG_DESKTOP%\GrabStudent"
if /I "%SG_SOURCE%"=="%SG_DEST%" goto launch
if not exist "%SG_DEST%" goto copy_project
dir /b /a "%SG_DEST%" 2>nul | findstr "." >nul
if not errorlevel 1 goto occupied
:copy_project
robocopy "%SG_SOURCE%" "%SG_DEST%" /E /XJ /R:1 /W:1 /NFL /NDL /NJH /NJS /NP
if errorlevel 8 goto copy_error
:launch
echo Student Grab is installed in "%SG_DEST%".
call "%SG_DEST%\Start-GrabStudent.cmd"
exit /b 0
:not_extracted
echo Extract the complete ZIP before opening this installer.
goto finish_error
:missing_desktop
echo Windows could not identify your Desktop. Copy the GrabStudent folder to your chosen location.
goto finish_error
:occupied
echo "%SG_DEST%" already contains files. They have been preserved.
echo Open its Start-GrabStudent.cmd if it is your existing installation, or choose a separate folder for this copy.
goto finish_error
:copy_error
echo Windows could not finish copying the project. Check the available space and folder permissions.
:finish_error
pause
exit /b 1
