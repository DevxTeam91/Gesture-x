import ctypes as c
import math
from ctypes import wintypes as w
from pathlib import Path
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root/'src/python_backend'))
from trail import render

points = [(25+i*7,130-int(55*math.sin(i/6)),i/80) for i in range(24)]
image, origin = render(points, points[-1][2])
assert image.width > 200
assert image.getchannel('A').getextrema() == (0,255)
still, _ = render(points[-1:], points[-1][2])
assert still.width == 106
assert still.getbbox() is None, 'No duplicate live arrow on overlay'
from cursor_session import IconInfo, ARROW_ID

def hotspot():
    api = c.windll.user32
    api.LoadCursorW.restype = w.HANDLE
    info = IconInfo()
    assert api.GetIconInfo(w.HANDLE(api.LoadCursorW(None, ARROW_ID)), c.byref(info))
    for handle in [info.mask, info.color]:
        if handle:
            c.windll.gdi32.DeleteObject(w.HBITMAP(handle))
    return info.x, info.y


if '--hotspot' in sys.argv:
    print(hotspot())
    sys.exit(0)

if sys.platform == 'win32':
    user=c.windll.user32
    user.FindWindowW.restype=w.HWND
    def find():
        return user.FindWindowW('STATIC','Gesture X Trail')
    assert not find(), 'Turn off other Air Mouse sessions before testing'
    original = hotspot()
    host=subprocess.Popen([str(root/'dist/GestureXHost.exe'),'chrome-extension://test/'],
        stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
        creationflags=subprocess.CREATE_NO_WINDOW)
    try:
        for _ in range(120):
            hwnd=w.HWND(find())
            if hwnd and user.IsWindowVisible(hwnd):
                break
            time.sleep(.1)
        assert hwnd and user.IsWindowVisible(hwnd), 'Trail did not appear'
        for _ in range(50):
            if hotspot() == (12,12):
                break
            time.sleep(.1)
        assert hotspot() == (12,12), hotspot()
        flags = user.GetWindowLongW(hwnd,-20)
        assert flags & 0x080800A8 == 0x080800A8
        print('PASS visible, click-through, topmost, non-activating')
    finally:
        host.stdin.close()
        host.wait(timeout=10)
        print(host.stderr.read().decode(errors='replace'))
    assert hotspot() == original, hotspot()
    assert host.returncode==0 and not find()
    print('PASS trail removed after disconnect')
