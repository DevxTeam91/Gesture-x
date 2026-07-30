@echo off
setlocal

:: Get the directory where this script and the exe are located (usually {app})
set "HOST_DIR=%~dp0"
set "EXE_PATH=%HOST_DIR%GestureXHost.exe"

:: Escape backslashes for JSON format
set "EXE_PATH_ESCAPED=%EXE_PATH:\=\\%"
set "MANIFEST_PATH=%HOST_DIR%host.json"

echo Creating host.json manifest...

:: Write the JSON file dynamically with the absolute path
(
echo {
echo   "name": "com.gesturex.mouse",
echo   "description": "GestureX Virtual Mouse Host",
echo   "path": "%EXE_PATH_ESCAPED%",
echo   "type": "stdio",
echo   "allowed_origins": [
echo     "chrome-extension://mokcmchabhagnfijefckkanfmhaaoakd/"
echo   ]
echo }
) > "%MANIFEST_PATH%"

echo Registering Native Messaging Host in Windows Registry...

:: Add the key to the registry for Google Chrome
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.gesturex.mouse" /ve /t REG_SZ /d "%MANIFEST_PATH%" /f

if %ERRORLEVEL% equ 0 (
    echo Successfully registered GestureX Native Messaging Host!
) else (
    echo Failed to register GestureX Native Messaging Host.
)
