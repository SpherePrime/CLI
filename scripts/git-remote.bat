@echo off
setlocal EnableExtensions DisableDelayedExpansion
git %*
set "GIT_RESULT=%errorlevel%"
if not "%GIT_RESULT%"=="128" exit /b %GIT_RESULT%
git remote get-url origin | findstr /i /b /c:"https://" >nul
if errorlevel 1 exit /b %GIT_RESULT%
echo  Retrying git %1 over HTTPS with OpenSSL and HTTP/1.1 ... 1>&2
git -c http.sslBackend=openssl -c http.version=HTTP/1.1 %*
exit /b %errorlevel%
