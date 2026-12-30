/**
 * @fileoverview Gesture X Service Worker — main entry point.
 * Responsibilities:
 *   - Initialize storage and keepalive on install/startup
 *   - Route all inter-component messages
 *   - Manage the offscreen document lifecycle
 *   - Orchestrate Chrome API controllers (added in Milestone 5)
 */

import { startKeepAlive, handleKeepAliveAlarm } from './KeepAlive.js';
import { initializeStorage, getSession, updateSession, getSettings, updateSetting, resetSettings } from '../shared/StorageManager.js';
import { onMessage, sendToTab, broadcastToAllTabs } from '../shared/MessageBus.js';
import { validateMessage } from '../shared/CommandSchema.js';
import { installGlobalErrorHandlers, safeAsync } from '../shared/ErrorHandler.js';
import {
  MessageType,
  ComponentId,
  OFFSCREEN_URL,
  OFFSCREEN_REASONS,
  OFFSCREEN_JUSTIFICATION,
  CommandId,
} from '../shared/constants.js';
import { createLogger } from '../shared/Logger.js';

const log = createLogger('ServiceWorker');

// ---------------------------------------------------------------------------
// Native Messaging for Virtual Mouse
// ---------------------------------------------------------------------------

let nativePort = null;
let lastVirtualMouseSettings = '';
let mouseStatus = 'Off';
let nextConnect = 0;

function ensureNativePort(settings) {
  if (!settings.enableVirtualMouse) {
    const port = nativePort;
    nativePort = null;
    nextConnect = 0;
    mouseStatus = 'Off';
    if (port) {
      try { port.postMessage({ landmarks: [] }); } catch { /* already disconnected */ }
      port.disconnect();
    }
    return;
  }
  if (!nativePort) {
    if (Date.now() < nextConnect) return;
    mouseStatus = 'Connecting';
    lastVirtualMouseSettings = '';
    try {
      const port = chrome.runtime.connectNative('com.gesturex.airmouse');
      nativePort = port;
      port.onDisconnect.addListener(() => {
        const reason = chrome.runtime.lastError?.message;
        if (port !== nativePort) return;
        nativePort = null;
        nextConnect = Date.now() + 5000;
        mouseStatus = 'Host unavailable';
        log.warn('Air Mouse disconnected', reason);
        broadcastStatusUpdate();
      });
      port.onMessage.addListener(msg => {
        if (nativePort === port && msg.status === 'ready') {
          mouseStatus = 'Connected';
          broadcastStatusUpdate();
        }
      });
    } catch (error) {
      nextConnect = Date.now() + 5000;
      mouseStatus = 'Host unavailable';
      log.warn('Air Mouse connection failed', error);
      return;
    }
  }
  const config = {
    cursorSpeed: settings.virtualMouseSpeed ?? 1,
    cursorSmoothing: settings.virtualMouseSmoothing ?? 0.5,
    scrollSpeed: settings.virtualMouseScrollSpeed ?? 5,
  };
  const signature = JSON.stringify(config);
  if (signature !== lastVirtualMouseSettings) {
    nativePort.postMessage({ settings: config });
    lastVirtualMouseSettings = signature;
  }
}

// ---------------------------------------------------------------------------
// Lifecycle — Install & Startup
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async (details) => {
  log.info(`Extension installed/updated — reason: ${details.reason}`);
  await safeAsync(() => initializeStorage(), 'onInstalled:initializeStorage');
  await safeAsync(() => startKeepAlive(), 'onInstalled:startKeepAlive');
});

chrome.runtime.onStartup.addListener(async () => {
  log.info('Browser started — Gesture X waking up');
  await safeAsync(() => initializeStorage(), 'onStartup:initializeStorage');
  await safeAsync(() => startKeepAlive(), 'onStartup:startKeepAlive');
});

// ---------------------------------------------------------------------------
// Keepalive alarm
// ---------------------------------------------------------------------------

chrome.alarms.onAlarm.addListener((alarm) => {
  safeAsync(() => handleKeepAliveAlarm(alarm), 'onAlarm:keepAlive');
});

// ---------------------------------------------------------------------------
// Offscreen document management
// ---------------------------------------------------------------------------

/**
 * Ensures the offscreen document is created. Idempotent.
 *
 * @returns {Promise<void>}
 */
async function ensureOffscreenDocument() {
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
  });

  if (existingContexts.length > 0) {
    log.debug('Offscreen document already exists');
    return;
  }

  log.info('Creating offscreen document...');
  await chrome.offscreen.createDocument({
    url:         chrome.runtime.getURL(OFFSCREEN_URL),
    reasons:     OFFSCREEN_REASONS,
    justification: OFFSCREEN_JUSTIFICATION,
  });
  log.info('Offscreen document created');
}

/**
 * Closes the offscreen document if it exists.
 *
 * @returns {Promise<void>}
 */
async function closeOffscreenDocument() {
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
  });

  if (existingContexts.length === 0) {
    log.debug('No offscreen document to close');
    return;
  }

  await chrome.offscreen.closeDocument();
  log.info('Offscreen document closed');
}

// ---------------------------------------------------------------------------
// Voice Tab Management
// ---------------------------------------------------------------------------

let voiceFocus;
const VOICE_TAB_URL = chrome.runtime.getURL('src/voice/voice.html');
async function getActionTab() {
  const [active] = await chrome.tabs.query({active:true, lastFocusedWindow:true});
  if (active?.url !== VOICE_TAB_URL) return active;
  // During microphone startup Chrome briefly focuses the pinned speech tab.
  if (voiceFocus?.voice !== active.id || !voiceFocus.previous) return null;
  const tab = await chrome.tabs.get(voiceFocus.previous).catch(() => null);
  if (tab?.windowId !== active.windowId) return null;
  return chrome.tabs.update(tab.id, {active:true});
}

async function requireActionTab() {
  const tab = await getActionTab();
  if (!tab?.id) throw new Error('Open a regular browser tab to use this command.');
  return tab;
}

async function pageAction(tab, type, payload) {
  if (!/^(https?:|file:)/.test(tab.url ?? '')) {
    throw new Error('This command needs a regular web page.');
  }
  const send = () => chrome.tabs.sendMessage(tab.id, {type, payload}, {frameId:0});
  let response;
  try {
    response = await send();
  } catch (error) {
    // An ambiguous failure may have already inserted text. Never replay it.
    if (!error.message?.includes('Receiving end does not exist')) throw error;
    try {
      // Existing tabs may predate the extension load or reload.
      await chrome.scripting.executeScript({
        target:{tabId:tab.id}, files:['src/content/content_loader.js'],
      });
      response = await send();
    } catch {
      throw new Error('Gesture X cannot access this page.');
    }
  }
  if (!response?.ok) throw new Error(response?.reason || 'The page did not complete the command.');
}

async function reportAction(settings, hud, action) {
  try {
    await action();
  } catch (error) {
    log.warn('Command failed', error.message);
    await updateSession('lastActionError', error.message);
    await broadcastStatusUpdate();
    await acknowledge(settings, 'Could not complete the command.');
    return;
  }
  await updateSession('lastActionError', null);
  await broadcastStatusUpdate();
  await acknowledge(settings);
  await sendHUDNotification(hud);
}

/**
 * Ensures the voice tab is created and pinned.
 * @returns {Promise<void>}
 */
async function ensureVoiceTab() {
  const tabs = await chrome.tabs.query({ url: VOICE_TAB_URL });
  if (tabs.length > 0) {
    log.debug('Voice tab already exists');
    return;
  }
  
  log.info('Creating pinned voice tab...');
  const [previous] = await chrome.tabs.query({active:true, currentWindow:true});
  const voice = await chrome.tabs.create({
    url: VOICE_TAB_URL,
    active: true, // Must be true initially so SpeechRecognition doesn't abort
    pinned: true,
  });
  // Return focus after speech starts, unless the user has already switched tabs.
  voiceFocus = { voice:voice.id, previous:previous?.id };
}

/**
 * Closes the voice tab if it exists.
 * @returns {Promise<void>}
 */
async function closeVoiceTab() {
  const tabs = await chrome.tabs.query({ url: VOICE_TAB_URL });
  if (tabs.length > 0) {
    log.info('Closing pinned voice tab...');
    await chrome.tabs.remove(tabs.map(t => t.id));
  }
}

// ---------------------------------------------------------------------------
// Message router
// ---------------------------------------------------------------------------

// Serialize lifecycle transitions so a late startup cannot undo a stop.
let controls = Promise.resolve();
function queueControl(task, name) {
  controls = controls.then(() => safeAsync(task, name));
}

/**
 * Central message handler. Validates all incoming messages,
 * then dispatches to the appropriate handler.
 *
 * @param {import('../shared/MessageBus.js').Message} message
 * @param {chrome.runtime.MessageSender} sender
 * @param {function} sendResponse
 * @returns {boolean}
 */
function handleMessage(message, sender, sendResponse) {
  const { valid, reason } = validateMessage(message);
  if (!valid) {
    log.warn('Rejected invalid message', { reason, from: sender.id });
    return false;
  }

  log.debug(`← ${message.type} from ${message.source}`);

  switch (message.type) {
    // ------------------------------------------------------------------
    // Session control
    // ------------------------------------------------------------------
    case MessageType.TOGGLE_ACTIVE:
      queueControl(() => handleToggleActive(message.payload, sendResponse), 'handleToggleActive');
      return true; // async response

    case MessageType.TOGGLE_GESTURE:
      queueControl(() => handleToggleGesture(message.payload, sendResponse), 'handleToggleGesture');
      return true;

    case MessageType.TOGGLE_VOICE:
      queueControl(() => handleToggleVoice(message.payload, sendResponse), 'handleToggleVoice');
      return true;

    case MessageType.GET_STATUS:
      handleGetStatus(sendResponse);
      return true;

    // ------------------------------------------------------------------
    // Offscreen document events
    // ------------------------------------------------------------------
    case MessageType.OFFSCREEN_READY:
      queueControl(() => handleOffscreenReady(), 'handleOffscreenReady');
      return false;

    case MessageType.SENSOR_STATE:
      queueControl(() => handleSensorState(message.payload), 'sensorState');
      return false;

    case MessageType.OFFSCREEN_ERROR:
      queueControl(() => handleOffscreenError(message.payload), 'handleOffscreenError');
      return false;

    // ------------------------------------------------------------------
    // Gesture & voice events (forwarded to command router in Milestone 5)
    // ------------------------------------------------------------------
    case MessageType.GESTURE_CONFIRMED:
      safeAsync(() => handleGestureConfirmed(message.payload, sender), 'handleGestureConfirmed');
      return false;

    case MessageType.VOICE_COMMAND:
      queueControl(() => handleVoiceCommand(message.payload), 'handleVoiceCommand');
      return false;

    case MessageType.HAND_TRACKING:
      handleHandTracking(message.payload);
      return false;

    case MessageType.TELEMETRY_DATA:
      // Settings page consumes this directly; Service Worker safely ignores it.
      return false;


    // ------------------------------------------------------------------
    // Settings
    // ------------------------------------------------------------------
    case MessageType.GET_SETTINGS:
      safeAsync(() => handleGetSettings(sendResponse), 'handleGetSettings');
      return true;

    case MessageType.SETTINGS_CHANGED:
      queueControl(async () => {
        try {
          await handleSettingsChanged(message.payload);
          sendResponse({ success: true });
        } catch (error) {
          sendResponse({ success: false, error: error.message });
        }
      }, 'handleSettingsChanged');
      return true;

    default:
      log.warn(`Unhandled message type: ${message.type}`);
      return false;
  }
}

onMessage(handleMessage);
chrome.commands?.onCommand.addListener(command => {
  if (command !== 'toggle-voice') return;
  queueControl(async () => {
    if (!(await getSession()).isActive) return;
    await handleSettingsChanged({key:'enableVoice',value:!(await getSettings()).enableVoice});
  }, 'keyboard:voice');
});



// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

/**
 * Toggles the global active state of Gesture X.
 * @param {{ active: boolean }} payload
 * @param {function} sendResponse
 */
async function handleToggleActive({ active }, sendResponse) {
  await updateSession('isActive', active);
  log.info(`Gesture X ${active ? 'activated' : 'deactivated'}`);

  if (active) {
    await safeAsync(() => ensureOffscreenDocument(), 'handleToggleActive:ensureOffscreen');
    const settings = await getSettings();
    ensureNativePort(settings);
    if (settings.enableVoice) await syncVoice(true);
  } else {
    await safeAsync(() => closeOffscreenDocument(), 'handleToggleActive:closeOffscreen');
    await syncVoice(false);
    await updateSession('cameraError', null);
    ensureNativePort({ enableVirtualMouse: false });
    await updateSession('cameraActive', false);
    await updateSession('micActive', false);
    await updateSession('offscreenReady', false);
  }

  const session = await getSession();
  sendResponse({ success: true, session });

  // Notify all open popups of the new status.
  await broadcastStatusUpdate();
}

/**
 * Toggles gesture recognition independently of voice.
 * @param {{ enabled: boolean }} payload
 * @param {function} sendResponse
 */
async function handleToggleGesture({ enabled }, sendResponse) {
  await handleSettingsChanged({ key: 'enableGesture', value: enabled });
  sendResponse({ success: true });
}

async function handleToggleVoice({ enabled }, sendResponse) {
  await handleSettingsChanged({ key: 'enableVoice', value: enabled });
  sendResponse({ success: true });
}

async function syncVoice(enabled) {
  await updateSession('micError', null);
  await updateSession('micActive', false);
  await updateSession('micState', enabled ? 'STARTING' : 'IDLE');
  if (enabled) {
    await ensureVoiceTab();
    await broadcastToExtensionContexts(MessageType.START_SPEECH, null);
  } else {
    await broadcastToExtensionContexts(MessageType.STOP_SPEECH, null);
    await closeVoiceTab();
  }
}

async function handleSensorState(payload) {
  const session = await getSession();
  if (!session.isActive) return;
  const settings = await getSettings();
  if (payload.sensor === 'speech' && settings.enableVoice) {
    await updateSession('micState', payload.state);
    await updateSession('micActive', payload.state === 'ACTIVE');
    if (payload.state === 'ACTIVE') {
      await updateSession('micError', null);
      const focus = voiceFocus;
      voiceFocus = null;
      if (focus?.previous && (await chrome.tabs.get(focus.voice).catch(()=>null))?.active) {
        await chrome.tabs.update(focus.previous,{active:true}).catch(()=>{});
      }
    }
  } else if (payload.sensor === 'camera' && (settings.enableGesture || settings.enableVirtualMouse)) {
    await updateSession('cameraActive', payload.active);
    await updateSession('cameraError', null);
  } else return;
  await broadcastStatusUpdate();
}

/**
 * Returns the current session state to the popup.
 * @param {function} sendResponse
 */
async function handleGetStatus(sendResponse) {
  const session  = await getSession();
  const settings = await getSettings();
  sendResponse({ session: { ...session, mouseStatus }, settings });
}

/**
 * Marks the offscreen document as ready in session state,
 * then starts the camera and/or speech pipelines based on current settings.
 */
async function handleOffscreenReady() {
  await updateSession('offscreenReady', true);
  log.info('Offscreen document reported ready');

  const settings = await getSettings();
  const session  = await getSession();

  // Only start pipelines if Gesture X is actually active
  if (!session.isActive) {
    log.debug('Gesture X is not active — skipping pipeline start');
    return;
  }

  if (settings.enableGesture || settings.enableVirtualMouse) {
    await broadcastToExtensionContexts(MessageType.START_CAMERA, null);
  }

  await broadcastStatusUpdate();
}

/**
 * Handles errors reported by the offscreen document.
 * Uses the optional `context` field to scope the reset:
 *  - 'speech'  → only resets mic state (preserves camera pipeline)
 *  - 'camera'  → only resets camera state (preserves speech pipeline)
 *  - undefined → full reset (offscreen document is unrecoverable)
 *
 * @param {{ error: string | Error, context?: 'speech' | 'camera' }} payload
 */
async function handleOffscreenError({ error, context }) {
  // Convert DOMException or Error objects to strings before storing,
  // as chrome.storage cannot serialize Error objects.
  if (!(await getSession()).isActive) return;
  const settings = await getSettings();
  if (context === 'speech' && !settings.enableVoice) return;
  if (context === 'camera' && !settings.enableGesture && !settings.enableVirtualMouse) return;
  const errorMessage = error?.message || String(error);
  log.error(`Offscreen error [${context ?? 'global'}]:`, errorMessage);

  if (context === 'speech') {
    await updateSession('micActive',  false);
    await updateSession('micError',   errorMessage);
  } else if (context === 'camera') {
    await updateSession('cameraActive', false);
    await updateSession('cameraError',  errorMessage);
  } else {
    // Full reset — entire offscreen document is in a bad state
    await updateSession('offscreenReady', false);
    await updateSession('cameraActive',   false);
    await updateSession('micActive',      false);
  }

  await broadcastStatusUpdate();
}


/**
 * Handles a confirmed gesture event.
 * Looks up the user's gesture binding and dispatches the mapped command.
 *
 * @param {{ label: string, confidence: number, hand: string, timestamp: number }} payload
 */
async function acknowledge(settings, text = 'Okay.') {
  if (!settings.feedbackAudio && !settings.voiceFeedback) return;
  // Report the outcome after the action.
  await Promise.race([
    chrome.runtime.sendMessage({
      type: MessageType.PLAY_BEEP, source: ComponentId.SERVICE_WORKER,
      timestamp: Date.now(), payload: { beep: settings.feedbackAudio, speak: settings.voiceFeedback, text }
    }).catch(()=>{}),
    new Promise(resolve => setTimeout(resolve, 250))
  ]);
}

async function handleGestureConfirmed(payload) {
  const { label, confidence, hand } = payload;
  
  const settings = await getSettings();

  if (!(await getSession()).isActive || !settings.enableGesture || settings.enableVirtualMouse) {
    log.debug(`Gesture ${label} ignored — gestures disabled in settings`);
    return;
  }

  // Prevent discrete gestures (like Swipes) from firing while the user is actively
  // holding a continuous drag gesture (e.g. Fist).
  if (isDragging) {
    log.info(`Gesture: ${label} (${(confidence * 100).toFixed(0)}%) — Ignored (Drag Active)`);
    return;
  }
  
  log.info(`Gesture: ${label} (${(confidence * 100).toFixed(0)}%) — ${hand} hand`);

  await updateSession('lastGesture', label);
  await updateSession('lastGestureTs', Date.now());
  await broadcastStatusUpdate();

  const commandId = settings.gestureBindings[label];

  if (!commandId || commandId === CommandId.NONE) return;

  log.info(`Gesture: ${label} (${(confidence * 100).toFixed(0)}%) — ${hand} hand`);
  if (!(await getSession()).isActive || commandId === CommandId.DRAG_SCROLL) return;
  await reportAction(settings, {label, commandId, hand, confidence, source:'gesture'},
    () => executeCommand(commandId));
}

// ---------------------------------------------------------------------------
// Continuous drag tracking
// ---------------------------------------------------------------------------

let isDragging = false;
let dragTimeout = null;

/**
 * Handles high-frequency HAND_TRACKING messages from GestureEngine.
 * If the current gesture maps to DRAG_SCROLL, it forwards the drag state to the active tab.
 * Also forwards tracking data to Native Messaging if Virtual Mouse Mode is on.
 * @param {{ label: string, x: number, y: number, landmarks?: any, mlCategory?: string, mlScore?: number }} payload
 */
async function handleHandTracking(payload) {
  const { label, y, landmarks, mlCategory, mlScore } = payload;
  const settings = await getSettings();
  
  if (!(await getSession()).isActive) return;
  // 1. Virtual Mouse Routing
  if (settings.enableVirtualMouse) {
    ensureNativePort(settings);
    if (nativePort && Array.isArray(landmarks)) {
      nativePort.postMessage({
        landmarks,
        mlCategory,
        mlScore
      });
    }
  }
  if (!settings.enableGesture || settings.enableVirtualMouse) return;
  // 2. Original DRAG_SCROLL Routing
  const commandId = settings.gestureBindings[label];

  if (commandId === CommandId.DRAG_SCROLL) {
    if (!isDragging) isDragging = true;
    
    // Always refresh the timeout. If we stop receiving DRAG_SCROLL frames for >150ms
    // (e.g. hand leaves camera, or ML model flickers), the drag stops automatically.
    if (dragTimeout) clearTimeout(dragTimeout);
    
    dragTimeout = setTimeout(async () => {
      isDragging = false;
      dragTimeout = null;
      
      const tab = await getActionTab();
      if (!tab?.id) return;
      
      chrome.tabs.sendMessage(tab.id, {
        type: MessageType.EXECUTE_DRAG,
        payload: { stop: true },
        source: ComponentId.SERVICE_WORKER
      }).catch(() => {});
    }, 150);
    
    // Forward EXECUTE_DRAG to active tab
    const tab = await getActionTab();
    if (!tab?.id) return;
    
    chrome.tabs.sendMessage(tab.id, {
      type: MessageType.EXECUTE_DRAG,
      payload: { y, stop: false },
      source: ComponentId.SERVICE_WORKER
    }).catch(() => {});
  }
}


/**
 * Handles a recognized voice command from SpeechEngine.
 * Translates transcript to CommandId via settings, executes it, and shows HUD.* @param {{ command: string, transcript: string, confidence: number, text?: string }} payload
 */
async function handleVoiceCommand(payload) {
  if (!(await getSession()).isActive || !(await getSettings()).enableVoice) return;
  const { command, transcript, confidence, text } = payload;
  log.info(`Voice: ${command} (${(confidence * 100).toFixed(0)}%)`);

  await updateSession('lastVoiceCmd', command);
  await updateSession('lastVoiceTs', Date.now());
  await broadcastStatusUpdate();

  if (!command || command === 'NONE') return;

  log.info(`→ Executing command: ${command}`);

  const settings = await getSettings();
  if (!(await getSession()).isActive || !settings.enableVoice) return;
  await reportAction(settings, {
    label:command === 'TYPE_TEXT' ? 'Dictation' : transcript,
    commandId:command, hand:'voice', confidence, source:'voice',
  }, async () => {
    switch (command) {
      case CommandId.TYPE_TEXT:
        await pageAction(await requireActionTab(), 'TYPE_TEXT', {text});
        break;
      case CommandId.SYSTEM_VOICE_OFF:
        await handleSettingsChanged({key:'enableVoice', value:false});
        break;
      case CommandId.SYSTEM_VOICE_ON:
        if (!(await getSession()).micActive) throw new Error('The microphone is not currently listening.');
        break;
      case CommandId.SYSTEM_GESTURES_ON:
        if (settings.enableVirtualMouse) await handleSettingsChanged({key:'enableVirtualMouse', value:false});
        await handleSettingsChanged({key:'enableGesture', value:true});
        break;
      case CommandId.SYSTEM_GESTURES_OFF:
        await handleSettingsChanged({key:'enableGesture', value:false});
        break;
      case CommandId.SYSTEM_MOUSE_ON:
        await handleSettingsChanged({key:'enableVirtualMouse', value:true});
        for (let attempt = 0; attempt < 50 && mouseStatus === 'Connecting'; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        if (mouseStatus !== 'Connected') {
          await handleSettingsChanged({key:'enableVirtualMouse', value:false});
          throw new Error('Air Mouse helper did not connect. Run Setup_AirMouse.bat.');
        }
        break;
      case CommandId.SYSTEM_MOUSE_OFF:
        await handleSettingsChanged({key:'enableVirtualMouse', value:false});
        break;
      default:
        await executeCommand(command);
    }
  });
}

// ---------------------------------------------------------------------------
// HUD notification helper
// ---------------------------------------------------------------------------

/**
 * Sends a SHOW_HUD message to the active tab's content script.
 * First pings with GESTURE_X_PING to verify the content script is loaded.
 * Silently no-ops if the tab has no content script (e.g. chrome:// pages).
 *
 * @param {object} payload - Toast payload for HUDManager.show().
 * @returns {Promise<void>}
 */
async function sendHUDNotification(payload) {
  // Retrieve HUD preferences from settings
  const settings     = await getSettings();
  const hudEnabled   = settings.feedbackHUD !== false; // default enabled
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id) return;

  // Verify content script is present before sending HUD message
  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: 'GESTURE_X_PING',
      source: 'SERVICE_WORKER',
      timestamp: Date.now(),
    });
  } catch {
    // Content script not loaded on this tab (e.g. chrome://, file://, PDF, etc.)
    return;
  }

  await chrome.tabs.sendMessage(tab.id, {
    type: 'SHOW_HUD',
    payload: { ...payload, hudEnabled, theme: settings.theme },
    source: 'SERVICE_WORKER',
    timestamp: Date.now(),
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Command executor — maps CommandId enum to Chrome API calls
// ---------------------------------------------------------------------------

/**
 * Executes a browser command given its CommandId string.
 * Each command uses the appropriate Chrome API.
 *
 * @param {string} commandId - A value from the CommandId enum.
 * @returns {Promise<void>}
 */
async function executeCommand(commandId) {

  switch (commandId) {
    // --- Navigation ---
    case CommandId.NAV_BACK:
      await chrome.tabs.goBack((await requireActionTab()).id);
      break;

    case CommandId.NAV_FORWARD:
      await chrome.tabs.goForward((await requireActionTab()).id);
      break;

    case CommandId.NAV_RELOAD: {
      const tab = await requireActionTab();
      await chrome.tabs.reload(tab.id);
      break;
    }

    case CommandId.NAV_HOME: {
      const tab = await requireActionTab();
      await chrome.tabs.update(tab.id, { url: 'chrome://newtab' });
      break;
    }

    // --- Tabs ---
    case CommandId.TAB_NEW:
      await chrome.tabs.create({ active: true });
      break;

    case CommandId.TAB_CLOSE: {
      const tab = await requireActionTab();
      await chrome.tabs.remove(tab.id);
      break;
    }

    case CommandId.TAB_NEXT: {
      const tab = await requireActionTab();
      const allTabs = (await chrome.tabs.query({ windowId: tab.windowId })).filter(t => t.url !== VOICE_TAB_URL);
      const idx     = allTabs.findIndex((t) => t.id === tab.id);
      const next    = allTabs[(idx + 1) % allTabs.length];
      if (next?.id) await chrome.tabs.update(next.id, { active: true });
      break;
    }

    case CommandId.TAB_PREV: {
      const tab = await requireActionTab();
      const allTabs = (await chrome.tabs.query({ windowId: tab.windowId })).filter(t => t.url !== VOICE_TAB_URL);
      const idx     = allTabs.findIndex((t) => t.id === tab.id);
      const prev    = allTabs[(idx - 1 + allTabs.length) % allTabs.length];
      if (prev?.id) await chrome.tabs.update(prev.id, { active: true });
      break;
    }

    case CommandId.TAB_REOPEN:
      await chrome.sessions.restore();
      break;

    // --- Scrolling (injected into active tab content script) ---
    case CommandId.SCROLL_UP:
    case CommandId.SCROLL_DOWN:
    case CommandId.SCROLL_TOP:
    case CommandId.SCROLL_BOTTOM: {
      await pageAction(await requireActionTab(), 'EXECUTE_SCROLL', {direction:commandId});
      break;
    }

    // --- Zoom ---
    case CommandId.ZOOM_IN: {
      const tab = await requireActionTab();
      const current = await chrome.tabs.getZoom(tab.id);
      await chrome.tabs.setZoom(tab.id, Math.min(3, current + 0.1));
      break;
    }

    case CommandId.ZOOM_OUT: {
      const tab = await requireActionTab();
      const current = await chrome.tabs.getZoom(tab.id);
      await chrome.tabs.setZoom(tab.id, Math.max(0.25, current - 0.1));
      break;
    }

    case CommandId.ZOOM_RESET: {
      const tab = await requireActionTab();
      await chrome.tabs.setZoom(tab.id, 0);
      break;
    }

    // --- Window ---
    case CommandId.WINDOW_FULLSCREEN: {
      const win = await chrome.windows.getLastFocused({windowTypes:['normal']});
      const next = win.state === 'fullscreen' ? 'normal' : 'fullscreen';
      const updated = await chrome.windows.update(win.id, {state:next});
      if (updated.state !== next) throw new Error('Fullscreen could not be changed.');
      break;
    }

    case CommandId.WINDOW_MINIMIZE: {
      const win = await chrome.windows.getLastFocused({windowTypes:['normal']});
      const updated = await chrome.windows.update(win.id, {state:'minimized'});
      if (updated.state !== 'minimized') throw new Error('Window could not be minimized.');
      break;
    }

    // --- Bookmarks ---
    case CommandId.BOOKMARK_ADD: {
      const tab = await requireActionTab();
      if (!tab.url || !/^(https?:|file:)/.test(tab.url)) throw new Error('Open a web page to bookmark it.');
      await chrome.bookmarks.create({title:tab.title || tab.url, url:tab.url});
      break;
    }

    case CommandId.NONE:
    default:
      log.debug(`executeCommand: no-op for ${commandId}`);
      break;
  }
}

/**
 * Returns the current settings to the settings page.
 * @param {function} sendResponse
 */
async function handleGetSettings(sendResponse) {
  const settings = await getSettings();
  sendResponse({ settings });
}

/**
 * Applies a single settings change.
 * Special key '__RESET__' triggers a full settings reset.
 * @param {{ key: string, value: unknown }} payload
 */
async function handleSettingsChanged({ key, value }) {
  const reset = key === '__RESET__';
  if (reset) await resetSettings();
  else await updateSetting(key, value);

  const settings = await getSettings();
  const session = await getSession();
  if (session.isActive) {
    if (reset || key === 'enableVoice') await syncVoice(settings.enableVoice);
    if (reset || key.startsWith('virtualMouse') || key === 'enableVirtualMouse') {
      ensureNativePort(settings);
    }
    if (session.offscreenReady && (reset || key === 'enableGesture' || key === 'enableVirtualMouse')) {
      const enabled = settings.enableGesture || settings.enableVirtualMouse;
      await updateSession('cameraError', null);
      if (!enabled) await updateSession('cameraActive', false);
      await broadcastToExtensionContexts(enabled ? MessageType.START_CAMERA : MessageType.STOP_CAMERA, null);
    }
  }
  await broadcastStatusUpdate();
}

// ---------------------------------------------------------------------------
// Status broadcast
// ---------------------------------------------------------------------------

/**
 * Sends a message to all non-tab extension contexts (popup, settings, offscreen).
 * Uses chrome.runtime.sendMessage which broadcasts to all extension listeners.
 * Content scripts are excluded (they use chrome.tabs.sendMessage).
 *
 * @param {string} type
 * @param {unknown} payload
 * @returns {Promise<void>}
 */
async function broadcastToExtensionContexts(type, payload) {
  const message = {
    type,
    payload:   payload ?? null,
    source:    ComponentId.SERVICE_WORKER,
    timestamp: Date.now(),
  };
  try {
    await chrome.runtime.sendMessage(message);
  } catch (err) {
    // Suppress "no receiver" — expected when no other contexts are open
    if (!err.message?.includes('Could not establish connection')) {
      log.warn(`broadcastToExtensionContexts failed for ${type}:`, err.message);
    }
  }
}

/**
 * Broadcasts the current session state to any open popup windows.
 *
 * @returns {Promise<void>}
 */
async function broadcastStatusUpdate() {
  const session  = await getSession();
  const settings = await getSettings();
  await broadcastToExtensionContexts(MessageType.STATUS_UPDATE, { session: { ...session, mouseStatus }, settings });
}

// ---------------------------------------------------------------------------
// Global error handling
// ---------------------------------------------------------------------------

installGlobalErrorHandlers(ComponentId.SERVICE_WORKER);

log.info('Gesture X Service Worker started');
