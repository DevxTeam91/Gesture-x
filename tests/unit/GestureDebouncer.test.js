import { GestureDebouncer } from '../../src/offscreen/gesture/GestureDebouncer.js';

describe('Gesture hold and release', () => {
  test.each(['PEACE', 'FIST', 'THUMBS_UP', 'THUMBS_DOWN', 'OPEN_PALM', 'PINCH'])(
    '%s requires a release before it can repeat', label => {
      const confirmed = [];
      const gate = new GestureDebouncer({onConfirmed: event => confirmed.push(event.label)});
      const pose = {label, confidence: 0.95};
      for (let t = 0; t <= 3000; t += 50) {
        gate.update(t === 1400 ? null : pose, 'Right', t);
      }
      expect(confirmed).toEqual([label]);
      gate.update(null, 'Right', 3200);
      gate.update(pose, 'Right', 3300);
      gate.update(pose, 'Right', 3600);
      gate.update(pose, 'Right', 3700);
      expect(confirmed).toEqual([label, label]);
    }
  );

  test('rejects interrupted holds and swipes during cooldown', () => {
    const confirmed = [];
    const gate = new GestureDebouncer({onConfirmed: event => confirmed.push(event.label)});
    const pose = {label: 'PEACE', confidence: 1};
    const swipe = {label: 'POINT_UP', confidence: 1};
    gate.update(pose, 'Left', 0);
    gate.update(null, 'Left', 150);
    gate.update(pose, 'Left', 300);
    expect(confirmed).toEqual([]);
    gate.update(pose, 'Left', 600);
    gate.update(swipe, 'Left', 1000);
    expect(confirmed).toEqual(['PEACE']);
    gate.update(swipe, 'Left', 1400);
    gate.update(swipe, 'Left', 1700);
    expect(confirmed).toEqual(['PEACE', 'POINT_UP']);
  });
});

test.each(['PINCH','THUMBS_UP'])('%s does not steal a swipe during setup', label => {
  const events=[];
  const gate=new GestureDebouncer({onConfirmed:e=>events.push(e.label)});
  const pose={label,confidence:.8};
  for(let t=0;t<=300;t+=50) gate.update(pose,'Right',t,{x:.5,y:.5});
  gate.update(pose,'Right',400,{x:.56,y:.5});
  gate.update({label:'POINT_RIGHT',confidence:.9},'Right',450);
  expect(events).toEqual([]);
  gate.update({label:'POINT_RIGHT',confidence:.9},'Right',750);
  expect(events).toEqual(['POINT_RIGHT']);
  gate.reset();
  for(let t=0;t<=400;t+=50) gate.update(pose,'Right',t,{x:.5,y:.5});
  expect(events).toEqual(['POINT_RIGHT',label]);
});
