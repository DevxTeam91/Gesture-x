"""Air Mouse QA. Only the Windows API and clock are simulated."""
import io
import json
import struct
import time
import sys
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src' / 'python_backend'))
import main
from coordinate_mapper import CoordinateMapper, OneEuroFilter

passed, failed = [], []
def check(label, ok):
    (passed if ok else failed).append(label)
    print('PASS' if ok else 'FAIL', label)

def frame(kind='', y=.5, gap=.18, score=.98):
    hand = [dict(x=.5, y=y, z=0) for _ in range(21)]
    hand[4]['x'] += gap
    if kind == 'drag':
        for i in [8,12,16]:
            hand[i]['y'] -= .15
        hand[20]['y'] += .06
    return dict(landmarks=hand, mlCategory=kind, mlScore=score)

def pack(data):
    payload = json.dumps(data).encode()
    return struct.pack('@I', len(payload)) + payload

def replay(*messages):
    api.reset_mock()
    inp = Mock(buffer=io.BytesIO(b''.join(map(pack,messages))))
    out = Mock(buffer=io.BytesIO())
    with patch.object(sys,'stdin',inp), patch.object(sys,'stdout',out):
        main.main()
    assert out.buffer.getvalue() == pack({'status':'ready'})
    return [c.args for c in api.mouse_event.call_args_list]

def flags(*messages):
    return [c[0] for c in replay(*messages)]

api = Mock()
api.GetSystemMetrics.side_effect = lambda i: (1920,1080)[i]
clock = iter(i/30 for i in range(3000,10000))
ticks = iter(i/30 for i in range(10000))
with patch('time.perf_counter', side_effect=lambda: next(ticks)), patch('ctypes.windll', Mock(user32=api), create=True), patch('time.time', side_effect=lambda: next(clock)):
    move, pinch, fist = frame(), frame(gap=.02), frame('Closed_Fist')
    peace, drag, palm = frame('Victory'), frame('drag'), frame('Open_Palm')
    check('Host ready and clean EOF', replay() == [])
    check('Movement', flags(move) == [32769])
    check('Left click and held pinch', flags(*([pinch]*15)) == [2,4])
    check('Right click', flags(fist) == [32769,8,16])
    check('Double click', flags(frame('Thumb_Up')) == [32769,2,4,2,4])
    check('Pause open palm', flags(palm) == [])
    check('Pre-pinch freeze', flags(frame(gap=.06)) == [])
    check('Drag move and release', flags(drag,drag,palm) == [2,32769,32769,4])
    check('Drag released at EOF', flags(drag)[-1] == 4)
    # Keep the input pipe open with no new frames. Verify release before EOF.
    def stalled_pipe():
        yield drag
        time.sleep(.8)
        check('Drag watchdog releases on stalled camera', api.mouse_event.call_args.args[0] == 4)
        yield None
    with patch.object(main, 'get_message', side_effect=stalled_pipe()), patch.object(main, 'send_message'):
        main.main()
    check('Drag released on tracking loss', flags(drag,{'landmarks':[]},drag,palm) == [2,32769,4,2,32769,4])
    check('Drag starts after click cooldown', flags(pinch,*([drag]*20),palm).count(2) == 2)
    check('No duplicate click in cooldown', flags(pinch,move,pinch) == [2,4])
    with patch('time.time', side_effect=iter(range(100,200))):
        check('New pinch after hand leaves', flags(pinch,{'landmarks':[]},pinch).count(2) == 2)
    check('Fist with close fingertips still right-clicks', 8 in flags(frame('Closed_Fist',gap=.02)))
    check('Weak fist rejected', 8 not in flags(frame('Closed_Fist',score=.2)))
    try:
        mapper = main.GestureMapper(Mock())
        for gesture, timestamp in [('Pinch',100), ('Peace',100.1), ('Peace',101)]:
            with patch('time.time', return_value=timestamp):
                mapper.execute_gesture(gesture, 100, 100)
        safe=True
    except TypeError:
        safe=False
    check('Peace scroll after click cooldown',safe)
    check('Scroll dead zone', flags(peace,peace) == [])
    def wheel(speed,y):
        return [c[3] for c in replay({'settings':{'scrollSpeed':speed}},peace,frame('Victory',y)) if c[0]==2048]
    check('Scroll up', sum(wheel(5,.35)) > 0)
    check('Scroll down', sum(wheel(5,.65)) < 0)
    check('Scroll speed slider changes wheel output', sum(wheel(10,.35)) > sum(wheel(.1,.35)))
    def pos(speed,x=.55,y=.55):
        m=CoordinateMapper()
        m.set_speed(speed)
        return m.map_to_screen(x,y)
    check('Screen center', pos(1,.5,.5)==(960,540))
    check('Mirroring and vertical tracking',pos(1)[0]<960 and pos(1)[1]>540)
    check('Edge saturation',pos(1,1,1)==(0,1080) and pos(1,0,0)==(1920,0))
    check('Speed 1x vs 5x',pos(1)[0]>pos(5)[0])
    check('Speed 0.1x vs 0.5x',pos(.1)[0]>pos(.5)[0])
    def smoothing(value):
        return replay({'settings':{'cursorSmoothing':value}},move,frame(y=.6))[-1][2]
    filt = OneEuroFilter(10, .5)
    check('Out-of-order cursor samples ignored', filt(9, .9) == .5 and filt(10, .8) == .5)
    check('Smoothing',smoothing(.99)<smoothing(0))
    try:
        replay({'landmarks':[{}]})
        valid=True
    except (IndexError,KeyError):
        valid=False
    check('Incomplete frame safely ignored',valid)
print(len(passed),'passed,',len(failed),'failed')
sys.exit(bool(failed))
