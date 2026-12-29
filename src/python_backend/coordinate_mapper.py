import ctypes
import math
import time

class OneEuroFilter:
    def __init__(self, t0, x0, dx0=0.0, min_cutoff=1.0, beta=0.0, d_cutoff=1.0):
        self.min_cutoff = min_cutoff
        self.beta = beta
        self.d_cutoff = d_cutoff
        self.x_prev = x0
        self.dx_prev = dx0
        self.t_prev = t0

    def smoothing_factor(self, t_e, cutoff):
        r = 2 * math.pi * cutoff * t_e
        return r / (r + 1)

    def __call__(self, t, x):
        if t <= self.t_prev:
            return self.x_prev
        t_e = t - self.t_prev
        dx = (x - self.x_prev) / t_e
        a_d = self.smoothing_factor(t_e, self.d_cutoff)
        dx_hat = a_d * dx + (1.0 - a_d) * self.dx_prev
        cutoff = self.min_cutoff + self.beta * abs(dx_hat)
        a = self.smoothing_factor(t_e, cutoff)
        x_hat = a * x + (1.0 - a) * self.x_prev
        self.x_prev = x_hat
        self.dx_prev = dx_hat
        self.t_prev = t
        return x_hat

class CoordinateMapper:
    def __init__(self):
        self.user32 = ctypes.windll.user32
        self.screen_width = self.user32.GetSystemMetrics(0)
        self.screen_height = self.user32.GetSystemMetrics(1)
        
        self.speed = 1.0
        self.smoothing = 0.7  # 0.0 to 1.0
        
        self.filter_x = None
        self.filter_y = None
        
    def set_speed(self, speed):
        self.speed = speed
        
    def set_smoothing(self, smoothing):
        self.smoothing = smoothing
        
    def map_to_screen(self, norm_x, norm_y):
        # Mirror x-axis since webcam is mirrored
        norm_x = 1.0 - norm_x
        
        # Apply a scale factor so you don't have to reach the absolute edges of the camera
        # Central area of the camera mapped to full screen. We use 2.0x so a small movement covers the whole screen.
        scale = max(0.2, 2.0 * self.speed)
        
        offset_x = (1.0 - 1.0/scale) / 2.0
        offset_y = (1.0 - 1.0/scale) / 2.0
        
        mapped_x = (norm_x - offset_x) * scale
        mapped_y = (norm_y - offset_y) * scale
        
        mapped_x = max(0.0, min(1.0, mapped_x))
        mapped_y = max(0.0, min(1.0, mapped_y))
        
        if self.smoothing <= 0:
            self.filter_x = self.filter_y = None
            return mapped_x * self.screen_width, mapped_y * self.screen_height

        t_now = time.perf_counter()
        min_cutoff = max(0.01, 1.0 - self.smoothing)
        beta = max(0.0, (1.0 - self.smoothing) * 2.0)
        if self.filter_x is None or self.filter_y is None:
            self.filter_x = OneEuroFilter(t_now, mapped_x, min_cutoff=min_cutoff, beta=beta)
            self.filter_y = OneEuroFilter(t_now, mapped_y, min_cutoff=min_cutoff, beta=beta)

        self.filter_x.min_cutoff = min_cutoff
        self.filter_y.min_cutoff = min_cutoff
        self.filter_x.beta = beta
        self.filter_y.beta = beta
        
        smoothed_x = self.filter_x(t_now, mapped_x)
        smoothed_y = self.filter_y(t_now, mapped_y)
            
        return smoothed_x * self.screen_width, smoothed_y * self.screen_height
