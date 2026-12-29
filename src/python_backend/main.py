import sys
import math
import threading
import time
import json
import struct
from mouse_controller import MouseController
from coordinate_mapper import CoordinateMapper
from gesture_mapper import GestureMapper

def get_message():
    raw_length = sys.stdin.buffer.read(4)
    if not raw_length:
        return None
    if len(raw_length) != 4:
        return None
    message_length = struct.unpack('@I', raw_length)[0]
    if not 0 < message_length <= 1024 * 1024:
        return None
    message = sys.stdin.buffer.read(message_length).decode('utf-8')
    return json.loads(message)

def send_message(message_content):
    encoded_content = json.dumps(message_content).encode('utf-8')
    sys.stdout.buffer.write(struct.pack('@I', len(encoded_content)))
    sys.stdout.buffer.write(encoded_content)
    sys.stdout.buffer.flush()

def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def main():
    mouse = MouseController()
    coords = CoordinateMapper()
    gestures = GestureMapper(mouse)
    lock = threading.Lock()
    stop = threading.Event()
    last_frame = 0

    def release():
        gestures.release()
        coords.filter_x = coords.filter_y = None

    def watchdog():
        # Chrome can stop sending frames without closing the native pipe.
        while not stop.wait(0.1):
            with lock:
                if gestures.last_gesture and time.monotonic() - last_frame > 0.5:
                    release()

    monitor = threading.Thread(target=watchdog, daemon=True)
    monitor.start()
    try:
        send_message({'status': 'ready'})
        while True:
            try:
                msg = get_message()
            except (ValueError, UnicodeError):
                with lock:
                    release()
                continue
            if msg is None:
                break
            if not isinstance(msg, dict):
                continue
            with lock:
                settings = msg.get('settings')
                if isinstance(settings, dict):
                    for key, low, high, obj, field in (
                        ('cursorSpeed', .1, 5, coords, 'speed'),
                        ('cursorSmoothing', 0, .99, coords, 'smoothing'),
                        ('scrollSpeed', .1, 10, gestures, 'scroll_speed'),
                    ):
                        value = settings.get(key)
                        if finite(value):
                            setattr(obj, field, max(low, min(value, high)))
                if 'landmarks' not in msg:
                    continue
                hand = msg['landmarks']
                if not (isinstance(hand, list) and len(hand) == 21 and all(
                    isinstance(p, dict) and all(finite(p.get(k)) for k in 'xyz') for p in hand
                )):
                    release()
                    continue
                last_frame = time.monotonic()
                score = msg.get('mlScore', 0)
                gesture = gestures.detect_gesture(hand, msg.get('mlCategory'), score if finite(score) else 0)
                x, y = coords.map_to_screen(hand[5]['x'], hand[5]['y'])
                gestures.execute_gesture(gesture, x, y)
    finally:
        stop.set()
        monitor.join()
        release()


if __name__ == '__main__':
    if sys.argv[1:] == ['--register']:
        from install_host import install
        install()
    elif sys.argv[1:] == ['--cursor-session']:
        from cursor_session import serve
        serve()
    elif len(sys.argv)>1 and sys.argv[1].startswith('chrome-extension://'):
        # The visual layer must never block the native message loop.
        def overlay():
            from trail import follow
            follow(done)

        from cursor_session import start_session
        session = start_session()
        done = threading.Event()
        thread = threading.Thread(target=overlay, daemon=True)
        thread.start()
        try:
            main()
        finally:
            done.set()
            if session:
                session.stdin.close()
                session.wait(timeout=3)
            thread.join(timeout=1)
    else:
        main()
