[Setup]
AppName=GestureX
AppVersion=1.0.0
AppPublisher=Gesture X Team
PrivilegesRequired=lowest
DefaultDirName={localappdata}\GestureX
DefaultGroupName=GestureX
OutputBaseFilename=GestureX_Setup
Compression=lzma
SolidCompression=yes
ArchitecturesInstallIn64BitMode=x64
DisableWelcomePage=no

[Files]
; The compiled executable from PyInstaller
Source: "..\dist\GestureXHost.exe"; DestDir: "{app}"; Flags: ignoreversion
; The registry script
Source: "register_host.bat"; DestDir: "{app}"; Flags: ignoreversion

; The extension source code so users can load it locally
Source: "..\src\*"; DestDir: "{app}\extension\src"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\manifest.json"; DestDir: "{app}\extension"; Flags: ignoreversion
Source: "..\package.json"; DestDir: "{app}\extension"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}\extension"; Flags: ignoreversion

[Run]
; Run the registration batch script silently after copying files
Filename: "{app}\register_host.bat"; Flags: runhidden

[UninstallDelete]
Type: files; Name: "{app}\airmouse.json"

[UninstallRun]
; Clean up the registry key upon uninstallation
Filename: "reg.exe"; Parameters: "delete ""HKCU\Software\Google\Chrome\NativeMessagingHosts\com.gesturex.airmouse"" /f"; Flags: runhidden
