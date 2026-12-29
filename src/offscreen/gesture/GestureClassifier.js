/** Static hand poses and deliberate index pointing. */
import { GestureLabel } from '../../shared/constants.js';
import { getPalmCenter, pinchGeometry, pointingDirection } from './GestureUtils.js';
import { createLogger } from '../../shared/Logger.js';
const log = createLogger('GestureClassifier');

class RuleBasedStrategy {
  /** @type {number} Minimum confidence to report a gesture. */
  #confidenceThreshold;
  #pinchAnchor = null;

  /** @param {number} [confidenceThreshold=0.5] */
  constructor(confidenceThreshold = 0.5) {
    this.#confidenceThreshold = confidenceThreshold;
  }

  /**
   * Classifies a single set of landmarks using ML output and heuristics.
   *
   * @param {Array<{x:number,y:number,z:number}>} landmarks
   * @param {'Left'|'Right'} handedness
   * @param {number} timestamp - performance.now().
   * @param {number} sensitivity - 0.1–1.0 from user settings.
   * @param {string} mlCategory - ML predicted category.
   * @param {number} mlScore - ML predicted confidence.
   * @returns {ClassifierResult}
   */
  classify(landmarks, handedness, timestamp, sensitivity, mlCategory, mlScore) {
    const palm = getPalmCenter(landmarks);
    const point = pointingDirection(landmarks);
    if (point) {
      this.#pinchAnchor = null;
      return point;
    }

    // Opposed tips distinguish a pinch from two parallel fingers.
    // A wider release threshold tolerates noise while holding the pose.
    const { gap, opposed, scale } = pinchGeometry(landmarks);
    const anchor = this.#pinchAnchor;
    const drifting = anchor && Math.hypot(palm.x-anchor.x, palm.y-anchor.y) > scale * .36;
    const conflicting = mlScore >= .65 && ['Closed_Fist','Victory','Thumb_Up','Thumb_Down'].includes(mlCategory);
    if (!conflicting && !drifting && opposed && gap < (anchor ? .36 : .275)) {
      this.#pinchAnchor ??= palm;
      return { label: GestureLabel.PINCH, confidence: 1 - gap };
    }
    this.#pinchAnchor = null;

    // No point detected. Use ML category for static gestures.
    // Apply sensitivity modifier to threshold
    const threshold = this.#confidenceThreshold * (1.5 - sensitivity);
    
    if (mlScore >= threshold) {
      switch (mlCategory) {
        case 'Closed_Fist': return { label: GestureLabel.FIST,        confidence: mlScore };
        case 'Open_Palm':   return { label: GestureLabel.OPEN_PALM,   confidence: mlScore };
        case 'Victory':     return { label: GestureLabel.PEACE,       confidence: mlScore };
        case 'Thumb_Up':    return { label: GestureLabel.THUMBS_UP,   confidence: mlScore };
        case 'Thumb_Down':  return { label: GestureLabel.THUMBS_DOWN, confidence: mlScore };

        default: break;
      }
    }

    return { label: null, confidence: 0 };
  }

  /** Resets pose tracking (call when no hand is detected). */
  reset() {
    this.#pinchAnchor = null;

  }
}

// ---------------------------------------------------------------------------
// TFLiteStrategy — V2 stub
// ---------------------------------------------------------------------------

/**
 * Stub strategy — replace body with TFLite inference when ready for V2.
 * The GestureClassifier does not need to change when this is activated.
 */
export class TFLiteStrategy {
  /**
   * @param {Array<{x:number,y:number,z:number}>} _landmarks
   * @param {string} _handedness
   * @param {number} _timestamp
   * @param {number} _sensitivity
   * @returns {ClassifierResult}
   */
  // eslint-disable-next-line no-unused-vars
  classify(_landmarks, _handedness, _timestamp, _sensitivity) {
    // V2: load tflite model, run inference, return label + confidence
    throw new Error('TFLiteStrategy is not implemented in V1. Use RuleBasedStrategy.');
  }

  reset() {}
}

// ---------------------------------------------------------------------------
// GestureClassifier — composition root
// ---------------------------------------------------------------------------

export class GestureClassifier {
  /** @type {RuleBasedStrategy | TFLiteStrategy} */
  #strategy;

  /**
   * @param {RuleBasedStrategy | TFLiteStrategy} [strategy]
   *   Defaults to RuleBasedStrategy. Pass TFLiteStrategy() to use V2 model.
   */
  constructor(strategy) {
    this.#strategy = strategy ?? new RuleBasedStrategy();
    log.info(`GestureClassifier using: ${this.#strategy.constructor.name}`);
  }

  /**
   * Classifies landmarks using the active strategy.
   *
   * @param {Array<{x:number,y:number,z:number}>} landmarks
   * @param {'Left'|'Right'} handedness
   * @param {number} timestamp - performance.now().
   * @param {number} sensitivity - 0.1–1.0.
   * @returns {ClassifierResult}
   */
  classify(landmarks, handedness, timestamp, sensitivity, mlCategory, mlScore) {
    if (!landmarks || landmarks.length !== 21) {
      return { label: null, confidence: 0 };
    }
    return this.#strategy.classify(landmarks, handedness, timestamp, sensitivity, mlCategory, mlScore);
  }

  /**
   * Resets the strategy's internal state (velocity buffer, etc.).
   * Call when no hand is detected for a frame.
   */
  reset() {
    this.#strategy.reset();
  }

  /**
   * Swaps the classification strategy at runtime.
   * Enables hot-switching between rule-based and TFLite without reloading.
   *
   * @param {RuleBasedStrategy | TFLiteStrategy} strategy
   */
  setStrategy(strategy) {
    this.#strategy = strategy;
    log.info(`Strategy switched to: ${strategy.constructor.name}`);
  }
}
