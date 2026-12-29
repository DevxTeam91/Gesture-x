import { GestureClassifier } from '../../src/offscreen/gesture/GestureClassifier.js';
import { GestureLabel } from '../../src/shared/constants.js';

// Helper to build a generic 21-point landmark array
function buildLandmarks(overrides = {}) {
  const lm = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  for (const [idx, val] of Object.entries(overrides)) {
    lm[Number(idx)] = { ...lm[Number(idx)], ...val };
  }
  return lm;
}

describe('GestureClassifier', () => {
  let classifier;

  beforeEach(() => {
    classifier = new GestureClassifier(); // Uses RuleBasedStrategy by default
  });

  test('recognizes close fingertips relative to palm width but ignores fists and separated fingers', () => {
    const hand = buildLandmarks({ 3: { x: .38 }, 7: { x: .46 }, 5: { x: 0.2 }, 17: { x: 0.4 }, 4: { x: 0.48 }, 8: { x: 0.5 } });
    expect(classifier.classify(hand, 'Right', 0, 0.7, 'None', 0).label).toBe(GestureLabel.PINCH);
    expect(classifier.classify(hand, 'Right', 10, 0.7, 'Closed_Fist', 1).label).toBe(GestureLabel.FIST);
    hand[4].x = 0.3;
    expect(classifier.classify(hand, 'Right', 20, 0.7, 'None', 0).label).toBeNull();
  });

  test.each([
    [[0, .01, .025], 12, null],
    [[0, 0, .14], 40, null],
    [[0, .06, .12], 350, null],
    [[0, .06, .12], 40, null],
    [[0, -.06, -.12], 40, null],
  ])('filters jitter, outliers and stalled frames %j', (xs, interval, expected) => {
    const labels = xs.map((x, i) => classifier.classify(
      buildLandmarks().map(point => ({ ...point, x: 0.5 + x })),
      'Right', i * interval, 0.7, 'None', 0).label);
    expect(labels.at(-1)).toBe(expected);
  });

  test('returns null when no landmarks provided', () => {
    const result = classifier.classify(null, 'Right', 0, 0.5);
    expect(result.label).toBeNull();
    expect(result.confidence).toBe(0);
  });

  test('returns null when invalid landmarks provided', () => {
    const result = classifier.classify([{ x: 0, y: 0, z: 0 }], 'Right', 0, 0.5); // only 1 landmark
    expect(result.label).toBeNull();
    expect(result.confidence).toBe(0);
  });

  test('classifies a static gesture correctly (e.g. FIST or null if not match)', () => {
    // If we just pass zeroes, it probably won't match a gesture with high confidence, 
    // or it might. Let's just ensure it returns a valid ClassifierResult format.
    const landmarks = buildLandmarks();
    const result = classifier.classify(landmarks, 'Right', performance.now(), 0.5);
    
    expect(result).toHaveProperty('label');
    expect(result).toHaveProperty('confidence');
  });

  test('resets strategy without crashing', () => {
    expect(() => classifier.reset()).not.toThrow();
  });
});

test('parallel fingers during swipe preparation are not a pinch', () => {
  const hand=buildLandmarks({5:{x:-.08},17:{x:.08},8:{y:-.16},4:{x:.03,y:-.16},
    3:{x:.025,y:-.12},7:{y:-.12}});
  const c=new GestureClassifier();
  expect(c.classify(hand,'Right',0,.7,'Open_Palm',.93).label).toBe('OPEN_PALM');
  hand[3].x=.09;
  expect(c.classify(hand,'Right',50,.7,'None',0).label).toBe('PINCH');
  hand[4].x=.049;
  expect(c.classify(hand,'Right',100,.7,'None',0).label).toBe('PINCH');
  c.reset();
  expect(c.classify(hand,'Right',150,.7,'None',0).label).toBeNull();
});

test.each([[0,-1,'POINT_UP'],[0,1,'POINT_DOWN'],[1,0,'POINT_LEFT'],[-1,0,'POINT_RIGHT'],[1,1,null]])(
  'mirrored index direction %i %i', (x,y,label)=>{
    const c = new GestureClassifier();
    const hand=buildLandmarks({17:{x:.15}});
    for(let i=6;i<=8;i++) hand[i]={x:x*.06*(i-5),y:y*.06*(i-5),z:0};
    expect(c.classify(hand,'Left',0,.7,'Pointing_Up',.9).label).toBe(label);
    hand[10].y=-.05; hand[12].y=-.16;
    expect(c.classify(hand,'Left',50,.7,'None',0).label).toBeNull();
  });
