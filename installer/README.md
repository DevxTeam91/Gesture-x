# GestureX Installer Documentation

This folder contains the scripts needed to build a single-click installer for GestureX using PyInstaller and Inno Setup.

## Prerequisites
1. **Python 3.x** installed on your system.
2. **PyInstaller and Pillow** installed (`pip install pyinstaller -r src/python_backend/requirements.txt` from the project root).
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
3. The user will still need to manually load the Chrome Extension by navigating to `chrome://extensions`, enabling "Developer mode", and clicking "Load unpacked" to select the installed `extension` folder located in their `%LOCALAPPDATA%/GestureX` directory.

The installer computes the unpacked Chrome ID from the installed extension directory. For a development checkout on Windows, run the following from the repository root with PyInstaller installed.

```powershell
python -m PyInstaller --noconfirm --onefile --name GestureXHost src/python_backend/main.py
python src/python_backend/install_host.py
```

Rebuild after Python changes. Register again after moving the checkout. To target a published extension, supply its actual 32-character ID as an argument to install_host.py. Registration is per user. Only run the helper from a trusted checkout.
