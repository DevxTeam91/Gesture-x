"""A separate cursor owner restores the arrow on native host pipe loss."""
import ctypes as c
from ctypes import wintypes as w
import subprocess
import sys

ARROW_ID = 32512


class IconInfo(c.Structure):
    _fields_ = [('icon', w.BOOL), ('x', w.DWORD), ('y', w.DWORD),
                ('mask', w.HBITMAP), ('color', w.HBITMAP)]


def create_arrow():
    from trail import ARROW
    api, gdi = c.windll.user32, c.windll.gdi32
    api.CreateIconIndirect.restype = w.HANDLE
    gdi.CreateBitmap.restype = w.HBITMAP
    # Keep the exact hotspot of the upper-left tip, including the glow margin.
    pixels = ARROW.convert('RGBa').tobytes('raw', 'BGRa')
    color = w.HBITMAP(gdi.CreateBitmap(*ARROW.size, 1, 32, pixels))
    mask = w.HBITMAP(gdi.CreateBitmap(*ARROW.size, 1, 1, None))
    try:
        if color and mask:
            info = IconInfo(False, 12, 12, mask, color)
            return api.CreateIconIndirect(c.byref(info))
    finally:
        gdi.DeleteObject(mask)
        gdi.DeleteObject(color)


def serve():
    api, kernel = c.windll.user32, c.windll.kernel32
    kernel.CreateMutexW.restype = w.HANDLE
    api.LoadCursorW.restype = api.CopyImage.restype = w.HANDLE
    mutex = w.HANDLE(kernel.CreateMutexW(None, False, 'Local\\GestureXArrowOwner'))
    if not mutex:
        return
    try:
        if kernel.WaitForSingleObject(mutex, 500) not in (0, 128):
            return
        current = w.HANDLE(api.LoadCursorW(None, ARROW_ID))
        saved = w.HANDLE(api.CopyImage(current, 2, 0, 0, 0))
        if not saved:
            return
        active = False
        try:
            arrow = create_arrow()
            if arrow:
                active = bool(api.SetSystemCursor(w.HANDLE(arrow), ARROW_ID))
            if active:
                # Only the host has the write end. EOF also covers a host crash.
                sys.stdin.buffer.read(1)
        finally:
            if active:
                if not api.SetSystemCursor(saved, ARROW_ID):
                    api.SystemParametersInfoW(0x0057, 0, None, 0)
            else:
                api.DestroyCursor(saved)
    finally:
        kernel.ReleaseMutex(mutex)
        kernel.CloseHandle(mutex)


def start_session():
    cmd = [sys.executable]
    if not getattr(sys, 'frozen', False):
        cmd.append(__file__)
    try:
        return subprocess.Popen(cmd+['--cursor-session'], stdin=subprocess.PIPE,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                creationflags=subprocess.CREATE_NO_WINDOW)
    except OSError:
        return None


if __name__ == '__main__' and sys.argv[1:] == ['--cursor-session']:
    serve()
