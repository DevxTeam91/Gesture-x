import math
import time

class GestureMapper:
    def __init__(self, mouse_controller):
        self.mouse = mouse_controller
        
        self.pinch_threshold = 0.04
        self.pre_pinch_threshold = 0.08
        
        self.last_gesture = None
        self.dragging = False
        self.last_click_time = -math.inf
        self.click_cooldown = 0.3
        
        self.last_scroll_y = None
        self.scroll_speed = 5.0

    def detect_gesture(self, landmarks, ml_category, ml_score):
        if not landmarks or len(landmarks) < 21:
            return None
            
        # 1. Detect Pinch (Thumb tip = 4, Index tip = 8)
        thumb_tip = landmarks[4]
        index_tip = landmarks[8]
        dist = math.sqrt((thumb_tip['x'] - index_tip['x'])**2 + 
                         (thumb_tip['y'] - index_tip['y'])**2 + 
                         (thumb_tip['z'] - index_tip['z'])**2)
                         
        # A closed fist often puts the two fingertips together.
        if ml_score >= 0.75 and ml_category == 'Closed_Fist':
            return 'Fist'
        if ml_score >= 0.75 and ml_category == 'Thumb_Up':
            return 'ThumbUp'
        width = math.dist([landmarks[5][k] for k in 'xyz'], [landmarks[17][k] for k in 'xyz'])
        # Scale the pinch zone with distance to the camera. Hysteresis prevents
        # a slightly shaky hold from turning into repeated clicks.
        threshold = max(.018, min(.065, width * .25)) if width else self.pinch_threshold
        if dist < threshold * (1.35 if self.last_gesture == 'Pinch' else 1):
            return 'Pinch'
        if dist < threshold * 1.8:
            return 'PrePinch'

        # 2. Detect Three Fingers (Index, Middle, Ring extended; Thumb and Pinky curled/down)
        index_up = landmarks[8]['y'] < landmarks[6]['y']
        middle_up = landmarks[12]['y'] < landmarks[10]['y']
        ring_up = landmarks[16]['y'] < landmarks[14]['y']
        pinky_down = landmarks[20]['y'] > landmarks[18]['y']
        
        if index_up and middle_up and ring_up and pinky_down:
            return 'ThreeFingers'
            
        # 3. Fallback to ML Category
        if ml_score and ml_score > 0.6:
            if ml_category == 'Closed_Fist':
                return 'Fist'
            elif ml_category == 'Victory':
                return 'Peace'
            elif ml_category == 'Thumb_Up':
                return 'ThumbUp'
            elif ml_category == 'Open_Palm':
                return 'OpenPalm'
                
        return 'IndexMove'

    def release(self):
        if self.dragging:
            self.mouse.drag_end()
        self.dragging = False
        self.last_scroll_y = None
        self.last_gesture = None

    def execute_gesture(self, gesture, x, y):
        if not gesture:
            self.release()
            return
        now = time.time()
        if self.dragging and gesture != 'ThreeFingers':
            self.release()
            # A drop is already a mouse action. Do not also click on release.
            self.last_click_time = now

        if gesture == 'Peace':
            if self.last_scroll_y is not None:
                dy = y - self.last_scroll_y
                if abs(dy) > 5:
                    self.mouse.scroll(-dy / 10.0 * self.scroll_speed)
                    self.last_scroll_y = y
            else:
                self.last_scroll_y = y
        else:
            self.last_scroll_y = None

        if gesture == 'ThreeFingers':
            if now - self.last_click_time >= self.click_cooldown:
                if not self.dragging:
                    self.mouse.drag_start()
                    self.dragging = True
                self.mouse.move_to(x, y)
        elif gesture == 'IndexMove':
            if now - self.last_click_time >= self.click_cooldown:
                self.mouse.move_to(x, y)
        elif gesture in ('Pinch', 'Fist', 'ThumbUp') and gesture != self.last_gesture:
            if now - self.last_click_time >= self.click_cooldown:
                if gesture != 'Pinch':
                    self.mouse.move_to(x, y)
                self.mouse.click('right' if gesture == 'Fist' else 'left')
                if gesture == 'ThumbUp':
                    self.mouse.click('left')
                self.last_click_time = now
        self.last_gesture = gesture
