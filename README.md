# Gesture X 🚀

**Gesture X** is a modern, privacy-first Chrome Extension that enables completely hands-free browser and system control. It leverages **MediaPipe** for hand tracking, the **Web Speech API** for voice commands, and a **Python Native Messaging Host** to give you a system-wide Virtual Mouse.

---

## ✨ Features

- **🤲 Hand Gesture Control:** Scroll, switch tabs, navigate back/forward, and more using simple hand gestures.
- **🎙️ Voice Commands:** Navigate the web with short, highly responsive voice commands (e.g., "Back", "New", "Close").
- **🖱️ Virtual Mouse:** Control your actual computer cursor using your index finger, with complete click and drag support!
- **🔒 Privacy First:** All video and audio processing happens entirely locally on your device. No data is sent to external servers.
- **⚙️ Fully Customizable:** Remap gestures, adjust virtual mouse sensitivity, and toggle features on/off in the Settings UI.

---

## 🖐️ Hand Gestures

Gesture X supports several hand shapes out-of-the-box. You can bind these to any browser action (like scrolling or changing tabs) in the extension's Settings page.

- **Swipe Left / Right / Up / Down** (Hand movement)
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
| **Move Cursor** | Move your open hand or index finger. |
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
   - Open a terminal and run `python src/python_backend/install_host.py`.
   - Provide your Chrome Extension ID when prompted to link them together.

---

## 🧪 Development & Testing

```bash
# Run Unit Tests (Jest)
npm run test

# Run End-to-End Tests (Puppeteer)
npm run test:e2e

# Package for Chrome Web Store
npm run package
```
