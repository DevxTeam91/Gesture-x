@echo off
echo Building GestureX Virtual Mouse Host executable...

:: Navigate to the project root directory
cd ..

:: Compile the python script into a single executable
pyinstaller --noconfirm --onefile --name "GestureXHost" "src\python_backend\main.py"

if %ERRORLEVEL% equ 0 (
    echo.
    echo Build complete! The executable is located in the "dist" folder.
) else (
    echo.
    echo Build failed. Please ensure PyInstaller is installed.
)
