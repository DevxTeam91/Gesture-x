"""A click-through Windows layer scoped to the Air Mouse native connection."""
import ctypes as c
from ctypes import wintypes as w
from collections import deque
import math
import time

from PIL import Image, ImageDraw, ImageFilter

LIFE = .44
PAD = 70


def make_arrow():
    # Two glass facets meet at the centre ridge. Draw once at 4x for smooth edges.
    scale = 4
    art = Image.new('RGBA', (PAD*scale, PAD*scale))
    pen = ImageDraw.Draw(art)
    tip, wing, fold, tail = [(x*scale,y*scale) for x,y in
                            [(12,12),(57,28),(38,36),(31,56)]]
    for i in range(181):
        t = i / 180
        for a,b,end in [(wing,fold,(66,132,255)),(fold,tail,(80,48,216))]:
            p = tuple(round(x+(y-x)*t) for x,y in zip(a,b))
            color = tuple(round(x+(y-x)*(.36+.64*t)) for x,y in zip((53,255,255),end))
            pen.line((tip,p),color+(250,),2)
    pen.line((fold,tip),(200,255,255,220),scale)
    pen.line((tip,wing,fold,tail,tip),(95,231,255,255),2*scale,joint='curve')
    pen.line((wing,tip),(149,255,255,255),scale)
    return art.resize((PAD,PAD),Image.Resampling.LANCZOS)


ARROW = make_arrow()


def render(points, now):
    """Leave the tip at the OS hotspot. Keep older light ribbons behind the fold."""
    left = min(x for x,y,t in points)-36
    top = min(y for x,y,t in points)-36
    size = (max(x for x,y,t in points)-left+PAD, max(y for x,y,t in points)-top+PAD)
    layer = Image.new('RGBA', size)
    ink = ImageDraw.Draw(layer)
    path = []
    for x,y,t in points:
        strength = max(0, min(1, 1-(now-t)/LIFE))
        path.append((x-left+26,y-top+24,strength))
    # Place translucent copies by distance, independent of frame rate.
    last = path[-1][:2]
    for x,y,s in reversed(path[:-1]):
        if math.dist(last,(x,y)) >= 46:
            ghost = ARROW.copy()
            ghost.putalpha(ghost.getchannel('A').point(lambda v: v*.38*s))
            layer.alpha_composite(ghost,(x-38,y-36))
            last = (x,y)
    previous = {}
    for i,(x,y,s) in enumerate(path):
        a,b = path[max(0,i-1)],path[min(i+1,len(path)-1)]
        vx,vy = b[0]-a[0],b[1]-a[1]
        length = max(1,math.hypot(vx,vy))
        spread = 13*math.sin(math.pi*i/max(1,len(path)-1))
        for k,color in [(-1,(147,97,255)),(1,(44,190,255)),(0,(121,249,255))]:
            pos = (x-k*spread*vy/length,y+k*spread*vx/length)
            if i:
                ink.line((previous[k],pos),color+(round(s*(255 if not k else 165)),),
                         max(1,round(s*(5 if not k else 2))))
            previous[k]=pos
        if i and i%2:
            phase = (x*31+y*13)%37
            px,py=x+phase-18,y+(phase*7)%37-18
            ink.ellipse((px-1,py-1,px+1,py+1),(186,218,255,round(205*s)))
    # The live arrow belongs to Windows. Only render fading copies here.
    halo = Image.new('RGBA',size,(32,183,255,0))
    halo.putalpha(layer.getchannel('A').filter(ImageFilter.GaussianBlur(5)))
    return Image.alpha_composite(halo,layer), (left,top)


def follow(stop):
    user, gdi = c.windll.user32, c.windll.gdi32
    user.CreateWindowExW.restype=w.HWND
    gdi.CreateCompatibleDC.restype=w.HDC
    gdi.CreateBitmap.restype=w.HBITMAP
    gdi.SelectObject.restype=w.HANDLE
    if hasattr(user,'SetThreadDpiAwarenessContext'):
        user.SetThreadDpiAwarenessContext(c.c_void_p(-4))
    # Layered, transparent to input, no activation, tool window, topmost.
    hwnd=w.HWND(user.CreateWindowExW(0x080800A8,'STATIC','Gesture X Trail',
        0x80000000,0,0,1,1,None,None,None,None))
    if not hwnd:
        return
    dc=w.HDC(gdi.CreateCompatibleDC(None))
    history=deque(maxlen=32)
    origin=w.POINT(0,0)
    blend=(c.c_ubyte*4)(0,0,255,1)
    msg=w.MSG()
    shown=False
    try:
        while not stop.wait(.016):
            while user.PeekMessageW(c.byref(msg),None,0,0,1):
                user.DispatchMessageW(c.byref(msg))
            p=w.POINT()
            if not user.GetCursorPos(c.byref(p)):
                user.ShowWindow(hwnd,0)
                history.clear()
                shown=False
                continue
            now=time.monotonic()
            pos=p.x,p.y
            if len(history)==1 and history[-1][:2]==pos and shown:
                continue
            while history and (now-history[0][2]>LIFE or math.dist(history[0][:2],pos)>400):
                history.popleft()
            if history and history[-1][:2]==pos:
                history.pop()
            history.append((*pos,now))
            image, offset=render(history,now)
            dest=w.POINT(*offset)
            size=w.SIZE(*image.size)
            # UpdateLayeredWindow requires premultiplied BGRA.
            data=image.convert('RGBa').tobytes('raw','BGRa')
            bitmap=w.HBITMAP(gdi.CreateBitmap(*image.size,1,32,data))
            if not bitmap:
                break
            old=w.HANDLE(gdi.SelectObject(dc,bitmap))
            try:
                if not user.UpdateLayeredWindow(hwnd,None,c.byref(dest),c.byref(size),
                        dc,c.byref(origin),0,c.byref(blend),2):
                    break
                if not shown:
                    user.ShowWindow(hwnd,4)
                    shown=True
            finally:
                gdi.SelectObject(dc,old)
                gdi.DeleteObject(bitmap)
    finally:
        gdi.DeleteDC(dc)
        user.DestroyWindow(hwnd)
