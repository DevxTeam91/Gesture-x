# GestureX Installer Documentation

This folder contains the scripts needed to build a single-click installer for GestureX using PyInstaller and Inno Setup.

## Prerequisites
1. **Python 3.x** installed on your system.
2. **PyInstaller** installed (`pip install pyinstaller`).
3. **Inno Setup** installed (Download from [jrsoftware.org](https://jrsoftware.org/isdl.php)).

## Step 1: Build the Python Executable
1. Double-click on `build_exe.bat`.
2. This will run PyInstaller and create a hidden, standalone executable for the Python Native Messaging Host.
3. Once complete, you should see `GestureXHost.exe` located in the `dist` folder at the root of the project.

## Step 2: Build the Installer
1. Right-click on `GestureX_Setup.iss` and select **Compile** (or open it in Inno Setup Compiler and click the Compile button).
2. Inno Setup will bundle the extension files, the executable from `dist/`, and the `register_host.bat` script.
3. The final installer `GestureX_Setup.exe` will be generated in a new `Output` folder (inside `installer/Output`).

## Step 3: Install
1. Distribute `GestureX_Setup.exe` to your users.
2. When they run the installer, it will copy the files and automatically configure the Windows Registry so Chrome can communicate with the Python backend.
3. The user will still need to manually load the Chrome Extension by navigating to `chrome://extensions`, enabling "Developer mode", and clicking "Load unpacked" to select the installed `extension` folder located in their `Program Files/GestureX` directory.

> **Note on Chrome Extension ID:** If you publish the extension to the Chrome Web Store, its ID will change. You must update `register_host.bat` to include the new Extension ID in the `allowed_origins` list so the Native Messaging host accepts connections from it.
