@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "errorlevel="
set "nodePath="
for %%N in (node.exe) do set "nodePath=%%~$PATH:N"
if not defined nodePath (
  echo node.exe not found in PATH. Node.js 24.2 or newer is required. 1>&2
  goto :failed
)
pushd "%~dp0" || goto :failed
"%nodePath%" monitor.mjs --pets --solo --magpie
set "rc=%errorlevel%"
popd
if not "%rc%"=="0" (
  echo Monitor exited with code %rc%. 1>&2
  pause
)
exit /b %rc%

:failed
pause
exit /b 1
