# Gesture X 🚀

**Gesture X** is a modern, privacy-first Chrome Extension that enables completely hands-free browser and system control. It leverages **MediaPipe** for hand tracking, the **Web Speech API** for voice commands, and a **Python Native Messaging Host** to give you a system-wide Virtual Mouse.

---

## ✨ Features

- **🤲 Hand Gesture Control:** Scroll, switch tabs, navigate back/forward, and more using simple hand gestures.
- **🎙️ Voice Commands:** Navigate the web with short, highly responsive voice commands (e.g., "Back", "New", "Close").
- **🖱️ Virtual Mouse:** Control your actual computer cursor using your index finger, with complete click and drag support!
- **🔒 Privacy First:** Gesture recognition runs locally. The browser may send audio to a remote speech service when voice commands are enabled.
- **⚙️ Fully Customizable:** Remap gestures, adjust virtual mouse sensitivity, and toggle features on/off in the Settings UI.

---

## 🖐️ Hand Gestures

Gesture X supports several hand shapes out-of-the-box. You can bind these to any browser action (like scrolling or changing tabs) in the extension's Settings page.

- **Point Left / Right / Up / Down** — extend only your index finger, hold steady, then relax before repeating. Defaults are Back, Forward, Scroll Up and Scroll Down.
- **Peace Sign** ✌️
- **Open Palm** 🖐️
- **Thumbs Up / Down** 👍 👎
- **Fist** ✊
- **Pinch** 🤌

---

## 🖱️ Virtual Mouse Controls

When the **Virtual Mouse** is enabled in Settings, the Python backend takes over to move your actual OS cursor.

| Action | Gesture to use |
| :--- | :--- |
| **Move Cursor** | Point your index finger and move your hand. |
| **Left Click** | **Pinch** (Bring thumb and index finger together). |
| **Right Click** | **Fist** (Closed hand). |
| **Double Click**| **Thumbs Up** (Thumb pointing up). |
| **Drag & Drop** | **Three Fingers** (Index, Middle, Ring extended). |
| **Scroll** | **Peace Sign** ✌️ + Move hand Up/Down. |
| **Pause/Freeze**| **Open Palm** 🖐️ (Holds cursor in place). |

---

## 🗣️ Voice Commands

Voice control is highly forgiving and accurate. Just say the word!

- **Navigation:** `Back`, `Forward`, `Reload`, `Home`
- **Tabs:** `New`, `Close`, `Next tab`, `Previous tab`, `Reopen tab`
- **Scrolling:** `Scroll down`, `Scroll up`, `Scroll to top`, `Scroll to bottom`
- **Zooming:** `Zoom in`, `Zoom out`, `Reset zoom`
- **System:** `Fullscreen`, `Minimize`, `Bookmark this`

---

## 🛠️ Architecture

- **Extension (JS):** Built specifically for Manifest V3. It leverages the `chrome.offscreen` API to keep camera and microphone processing alive in the background without blocking your active tabs.
- **Native Host (Python):** Communicates with the extension via Chrome's Native Messaging API to execute system-level mouse commands (using `ctypes` on Windows).

---

## 🚀 Installation & Setup

### For End Users (One-Click Installer for Windows)

**Step 1: Download & Install**
1. Go to the [Gesture X Releases page](https://github.com/DevxTeam91/Gesture-x/releases).
2. Download the latest **`GestureX_Setup.exe`** file under the "Assets" section.
3. Double-click the downloaded file to run the installer.
4. Follow the setup wizard. (This automatically installs the Virtual Mouse backend and links it to Chrome).

**Step 2: Add the Extension to Chrome**
Since Gesture X is not yet on the Chrome Web Store, you need to load it locally:
1. Open Google Chrome.
2. Type `chrome://extensions/` into your address bar and press **Enter**.
3. In the top right corner of the page, turn on the switch for **Developer mode**.
4. In the top left corner, click the **Load unpacked** button.
5. A file browser will open. Navigate to `C:\Program Files (x86)\GestureX` (or wherever you installed the app).
6. Select the **`extension`** folder inside that directory and click **Select Folder**.

**Step 3: Pin & Activate**
1. Click the puzzle piece icon (🧩) in the top right of your Chrome browser.
2. Find **Gesture X** and click the pin icon (📌) next to it.
3. Click the new Gesture X icon in your toolbar to open the settings menu.
4. Turn it on, enable your camera, and enjoy hands-free browsing!

### For Developers (Manual Setup)
1. Clone this repository.
2. Run `npm install` and then `npm run setup` to download the required ML models.
3. Load the unpacked extension in Chrome via `chrome://extensions/`.
4. To enable the Virtual Mouse, you must register the local Python host manually:
   - Ensure Python 3.10+ is installed on your Windows PC.
   - In the checkout you loaded with Developer Mode, run these commands once from PowerShell.

     ```powershell
     python -m pip install pyinstaller -r src/python_backend/requirements.txt
     python -m PyInstaller --noconfirm --onefile --name GestureXHost src/python_backend/main.py
     python src/python_backend/install_host.py
     ```

   - Registration reads local Chrome extension entries matching this folder and includes the Windows path-based IDs. No ID entry is required. Repeat the last command if you move the checkout. Chrome must still load the unpacked folder.
   - Air Mouse temporarily replaces the standard Windows arrow and draws fading trails. Text and resize cursors remain available. Disconnecting restores the saved arrow.
   - Air Mouse pauses browser gesture shortcuts until you turn it off. Voice commands remain available.

---

## 🧪 Development & Testing

```bash
# Run Unit Tests (Jest)
npm run test

# Run End-to-End Tests (Puppeteer)
npm run test:e2e

# Run 20 automated attempts per gesture, voice phrase and Air Mouse scenario
npm run test:repeat

# Check popup, settings, native host integration and live dashboard
npm run test:controls
npm run test:mouse
npm run test:lab
npm run test:scene

# Package for Chrome Web Store
npm run package
```

### Interactive WebGL preview

The 3D hand follows the pointer across the popup, settings and live dashboard.
Drag to rotate it manually. Reduced motion keeps direct pointer tracking with a smaller tilt and disables idle animation. Use the
arrow keys for fine adjustments and Home or double-click to reset. The hand
renders locally and pauses when out of view. Static artwork appears when WebGL is unavailable.

### What the tests measure

The repeat suite injects hand landmarks and model labels into GestureEngine and
transcripts into SpeechEngine in an isolated Chrome profile. It checks one
recognition per input, then runs separate browser action checks. The Windows
host tests replay mouse frames with the Windows input API mocked. The host
integration test requires a registered local helper. Set PUPPETEER_EXECUTABLE_PATH
if Chrome for Testing is installed outside Puppeteer's cache.

For live accuracy, open **Live testing & calibration** in the popup. Starting a
sensor disables normal controls. Select a gesture or voice phrase and start a
20-attempt round. Point with the index finger and curl the remaining fingers.
For voice, speak after GO. Export CSV before closing the tab. Response time
includes the time from GO to speaking or posing. The voice notes distinguish
first text, eligible early phrases and final matches. Air Mouse target practice
simulates a cursor inside the dashboard.
