/**
 * @fileoverview Gesture X — Content Script
 *
 * Injected into every page (document_idle). Responsible for:
 *  1. Executing scroll commands from the service worker
 *  2. Rendering the HUD toast overlay (via HUDManager / Shadow DOM)
 *  3. Providing GESTURE_X_PING health-check response
 *
 * Uses raw chrome.runtime.onMessage (not the shared MessageBus ES module)
 * because content scripts with type:module still use the Chrome APIs directly.
 * The HUD modules use ES imports (supported since Chrome 92 via type:module).
 */

import { HUDManager }               from './hud/HUDManager.js';
import { installGlobalErrorHandlers } from '../shared/ErrorHandler.js';
import { ComponentId }               from '../shared/constants.js';
import { createLogger }              from '../shared/Logger.js';

const log = createLogger('Content');

// ---------------------------------------------------------------------------
// Message listener
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message?.type) return false;

  switch (message.type) {
    // -----------------------------------------------------------------------
    // Scroll — executed directly in page context
    // -----------------------------------------------------------------------
    case 'EXECUTE_SCROLL':
      sendResponse(handleScroll(message.direction ?? message.payload?.direction));
      break;

    // -----------------------------------------------------------------------
    // HUD — show animated toast notification
    // -----------------------------------------------------------------------
    case 'SHOW_HUD':
      handleShowHUD(message.payload);
      sendResponse({ ok: true });
      break;

    case 'EXECUTE_DRAG':
      handleExecuteDrag(message.payload);
      sendResponse({ ok: true });
      break;

    // -----------------------------------------------------------------------
    // HUD — hide all toasts immediately
    // -----------------------------------------------------------------------
    case 'HIDE_HUD':
      HUDManager.hide();
      sendResponse({ ok: true });
      break;



    // -----------------------------------------------------------------------
    // Voice Dictation
    // -----------------------------------------------------------------------
    case 'TYPE_TEXT':
      sendResponse(handleTypeText(message.payload));
      break;

    // -----------------------------------------------------------------------
    // Health check — used by SW to verify content script is loaded
    // -----------------------------------------------------------------------
    case 'GESTURE_X_PING':
      sendResponse({ ok: true, source: 'CONTENT' });
      break;

    default:
      break;
  }

  // Return false: no async response needed after this point.
  return false;
});

// ---------------------------------------------------------------------------
// HUD handler
// ---------------------------------------------------------------------------

/**
 * Shows a gesture or voice toast in the HUD overlay.
 * @param {object} payload - See HUDManager.show() for payload shape.
 */
function handleShowHUD(payload) {
  if (!payload) return;

  try {
    HUDManager.show(payload);
  } catch (err) {
    log.warn('HUDManager.show() failed:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Continuous Drag Scroll implementation
// ---------------------------------------------------------------------------

let lastDragY = null;

/**
 * Handles continuous 1-to-1 sticky drag scrolling.
 * @param {{ y?: number, stop?: boolean }} payload
 */
function handleExecuteDrag(payload) {
  if (payload.stop) {
    lastDragY = null;
    return;
  }

  const { y } = payload;
  if (lastDragY === null) {
    lastDragY = y;
    return;
  }

  // Invert dy: moving hand UP (y decreases) should move content UP (scroll view DOWN)
  const dy = lastDragY - y;
  lastDragY = y;

  const target = getBestScrollTarget(dy > 0);
  if (!target) return;
  
  // y is normalized 0-1 (e.g. 0 is top of camera frame, 1 is bottom)
  // Scale the movement proportionally to the viewport size.
  const sensitivity = window.innerHeight * 2.0; 
  const scrollPx = dy * sensitivity;

  target.scrollBy({top:scrollPx, behavior:'instant'});
}

// ---------------------------------------------------------------------------
// Scroll implementation
// ---------------------------------------------------------------------------

function handleScroll(direction) {
  const down = direction === 'SCROLL_DOWN' || direction === 'SCROLL_BOTTOM';
  const target = getBestScrollTarget(down);
  if (!target) return {ok:false, reason:down ? 'No more content below.' : 'No more content above.'};
  const before = target.scrollTop;
  const position = {
    SCROLL_UP:before - 500,
    SCROLL_DOWN:before + 500,
    SCROLL_TOP:0,
    SCROLL_BOTTOM:target.scrollHeight,
  }[direction];
  if (position === undefined) return {ok:false, reason:'Unknown scroll direction.'};
  target.scrollTo({top:position, behavior:'instant'});
  return target.scrollTop !== before ? {ok:true} : {ok:false, reason:'The page did not scroll.'};
}

function getBestScrollTarget(down) {
  const root = document.scrollingElement;
  const canMove = element => {
    if (!element?.clientHeight || element.scrollHeight <= element.clientHeight) return false;
    if (element !== root && !/auto|scroll|overlay/.test(getComputedStyle(element).overflowY)) return false;
    if (element !== root && !element.getClientRects().length) return false;
    return down ? element.scrollTop < element.scrollHeight - element.clientHeight - 1 : element.scrollTop > 0;
  };
  for (let element = document.activeElement; element && element !== document.body; element = element.parentElement) {
    if (element !== root && canMove(element)) return element;
  }
  if (canMove(root)) return root;
  let best = null;
  let area = 0;
  for (const element of document.querySelectorAll('body *')) {
    if (!canMove(element)) continue;
    const box = element.getBoundingClientRect();
    const width = Math.min(box.right, innerWidth) - Math.max(0, box.left);
    const height = Math.min(box.bottom, innerHeight) - Math.max(0, box.top);
    if (width > 0 && height > 0 && width * height > area) {
      best = element;
      area = width * height;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Text insertion
// ---------------------------------------------------------------------------

/**
 * Inserts dictated text into the currently active element (input/textarea).
 * @param {{ text: string }} payload 
 */
function handleTypeText(payload) {
  const { text } = payload ?? {};
  let field = document.activeElement;
  while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement;
  const isInput = field?.tagName === 'TEXTAREA' ||
    (field?.tagName === 'INPUT' && ['text','search','url','tel'].includes(field.type));
  if (!text || field?.readOnly || field?.disabled || (!isInput && !field?.isContentEditable)) {
    return {ok:false, reason:'Click an editable text field before dictating.'};
  }
  const insert = text + ' ';
  if (field.isContentEditable) {
    return document.execCommand('insertText', false, insert)
      ? {ok:true} : {ok:false, reason:'The editor did not accept dictated text.'};
  }
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  const value = field.value.slice(0, start) + insert + field.value.slice(end);
  // Use the native setter so controlled inputs observe the subsequent input event.
  const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(field,value);
  field.setSelectionRange(start + insert.length,start + insert.length);
  field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:insert}));
  field.dispatchEvent(new Event('change',{bubbles:true}));
  return {ok:true};
}

// ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------

installGlobalErrorHandlers(ComponentId.CONTENT);

log.debug('Gesture X content script initialized');

