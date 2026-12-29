import puppeteer from 'puppeteer';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';

const dir = fileURLToPath(new URL('../../', import.meta.url));
const browser = await puppeteer.launch({ headless: true, args: [
  '--disable-extensions-except=' + dir, '--load-extension=' + dir,
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
] });
const server = createServer((req, res) => res.end('<body style="height:9000px">Test</body>'));
try {
  const worker = await browser.waitForTarget(t => t.type() === 'service_worker', {timeout: 8000});
  const root = worker.url().split('/src/')[0];
  const panel = await browser.newPage();
  await panel.goto(root + '/src/popup/popup.html');
  await panel.waitForFunction(() => document.querySelector('#voice-toggle').checked);
  await panel.click('[for=voice-toggle]');
  await wait(400);
  await panel.click('#power-btn');
  await panel.waitForFunction(() => document.querySelector('#camera-status').textContent === 'Active', {timeout: 8000});
  await panel.evaluate(async () => {
    const { GestureEngine } = await import('/src/offscreen/gesture/GestureEngine.js');
    const { GestureRecognizer } = await import('/src/assets/mediapipe/tasks-vision/vision_bundle.mjs');
    const bus = await import('/src/shared/MessageBus.js');
    // Replace only MediaPipe output in this isolated test page.
    let result;
    GestureRecognizer.createFromOptions = async () => ({
      recognizeForVideo: () => result, close() {}, setOptions() {},
    });
    const engine = new GestureEngine(document.createElement('canvas'));
    await engine.initialize();
    const frame = document.createElement('canvas');
    const events = [];
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (msg, ...args) => {
      if (msg.type === 'GESTURE_CONFIRMED') events.push(msg.payload.label);
      if (window.replayOnly) return Promise.resolve();
      return send(msg, ...args);
    };
    let time = 0;
    const tick = async () => engine.processFrame(await createImageBitmap(frame), time += 50);
    window.play = async (label, frames, score, sensitivity) => {
      if (sensitivity) engine.updateSettings({sensitivity});
      events.length = 0;
      result = { landmarks: [] };
      time += 1200;
      await tick();
      const categoryName = ({ FIST:'Closed_Fist', PEACE:'Victory', OPEN_PALM:'Open_Palm',
        THUMBS_UP:'Thumb_Up', THUMBS_DOWN:'Thumb_Down' })[label] || 'None';
      for (let i = 0; i < frames; i++) {
        const x = window.testX ?? .5;
        const y = label === 'FIST' ? .6-i*.015 : .6;
        const hand = Array.from({length:21}, () => ({x,y,z:0}));
        hand[5].x -= 0.08;
        hand[17].x += 0.08;
        hand[8].y -= 0.16;
        hand[3].x += .075;
        hand[7].y -= .12;
        if (label === 'PINCH') hand[4] = {...hand[8], x:x+0.01};
        const vector=({POINT_LEFT:[1,0],POINT_RIGHT:[-1,0],POINT_UP:[0,-1],POINT_DOWN:[0,1]})[label];
        if (vector) {
          hand[4].y+=.12;
          for(let j=6;j<=8;j++) hand[j]={x:hand[5].x+vector[0]*(j-5)*.06,y:y+vector[1]*(j-5)*.06,z:0};
        }
        result = {landmarks:[hand], gestures:[[{categoryName, score}]]};
        await tick();
        if (!window.replayOnly && label === 'FIST') await new Promise(resolve => setTimeout(resolve, 40));
      }
      return events.slice();
    };
    window.bind = async bindings => {
      const { settings } = await bus.sendToRuntimeWithResponse('GET_SETTINGS', null, 'popup');
      await bus.sendToRuntime('SETTINGS_CHANGED', {key:'gestureBindings',
        value:{...settings.gestureBindings, ...bindings}}, 'popup');
    };
  });
  if (process.argv.includes('--repeat')) {
    const summary = await panel.evaluate(async () => {
      const { DEFAULT_GESTURE_BINDINGS } = await import('/src/shared/constants.js');
      const { SpeechEngine } = await import('/src/offscreen/voice/SpeechEngine.js');
      const { VoiceCommandMatcher } = await import('/src/offscreen/voice/VoiceCommandMatcher.js');
      const labels = Object.keys(DEFAULT_GESTURE_BINDINGS);
      window.replayOnly = true;
      for (const label of labels) {
        for (let n=0; n<20; n++) {
          window.testX = .3 + .02*n;
          const seen = await window.play(label, 12+n%4, .9+n*.004);
          if (seen.length !== 1 || seen[0] !== label) throw Error(label+' trial '+n+' got '+seen);
        }
      }
      window.replayOnly = false;
      window.testX = undefined;
      let rec;
      window.SpeechRecognition = class {
        start() { rec = this; this.onstart(); }
        abort() {}
      };
      const commands = [];
      const speech = new SpeechEngine({state(){},transcript(){},confirm(c){commands.push(c);}});
      await speech.start();
      const phrases = [...new VoiceCommandMatcher().getVocabulary(),
        ...['type','write','enter'].map(word=>({phrase:word+' Test text', commandId:'TYPE_TEXT'}))];
      let index=0;
      const results=[];
      for (const {phrase,commandId} of phrases) {
        for (let n=0; n<20; n++) {
          const transcript = [phrase,phrase.toUpperCase(), '  '+phrase+'  ',phrase+'.'][n%4];
          const emit = isFinal => {
            results[index] = Object.assign([{transcript,confidence:.8+.01*n}],{isFinal});
            rec.onresult({resultIndex:index,results});
          };
          emit(false); emit(true); emit(true);
          if (commands.length !== index+1 || commands[index].commandId !== commandId)
            throw Error(phrase+' trial '+n+' got '+commands[index]?.commandId);
          index++;
        }
      }
      speech.stop();
      return {gestures:labels.length, gestureTrials:labels.length*20,
        phrases:phrases.length, actions:new Set(phrases.map(p=>p.commandId)).size, voiceTrials:index};
    });
    console.log('PASS repeated inputs',summary);
  }
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const web = await browser.newPage();
  const url = 'http://127.0.0.1:' + server.address().port;
  await web.goto(url + '/a');
  await web.goto(url + '/b');
  await wait(600);
  const failures = [];
  const count = async () => (await browser.pages()).length;
  const scroll = () => web.evaluate(() => scrollY);
  async function check(label, action, frames = 10, score = 0.95, sensitivity, expected = [label]) {
    await web.bringToFront();
    const events = await panel.evaluate((...args) => window.play(...args), label, frames, score, sensitivity);
    await wait(950);
    const ok = JSON.stringify(events) === JSON.stringify(expected) && await action();
    console.log(ok ? 'PASS' : 'FAIL', label, events, web.url(), await scroll(), await count());
    if (!ok) failures.push(label);
  }
  const initial = await count();
  for (const label of ['PINCH']) {
    await check(label, async () => await count() === initial && await scroll() === 0 && web.url() === url + '/b');
  }
  await panel.evaluate(() => window.bind({POINT_LEFT:'NAV_BACK', POINT_RIGHT:'NAV_FORWARD', PINCH:'SCROLL_BOTTOM'}));
  await wait(500);
  await check('POINT_LEFT', () => web.url() === url + '/a');
  await check('POINT_RIGHT', () => web.url() === url + '/b');
  await check('THUMBS_DOWN', () => web.url() === url + '/a');
  await check('THUMBS_UP', () => web.url() === url + '/b');
  await check('POINT_DOWN', async () => await scroll() > 0);
  const down = await scroll();
  await check('POINT_UP', async () => await scroll() < down);
  await check('PINCH', async () => await scroll() > 8000);
  await check('OPEN_PALM', async () => await scroll() === 0);
  await check('FIST', async () => await scroll() > 30);
  await check('PEACE', async () => await count() === initial + 1, 52);
  const tabs = await count();
  await check('PEACE', async () => await count() === tabs, 3, 0.95, undefined, []);
  await check('PEACE', async () => await count() === tabs, 9, 0.5, 0.1, []);
  const beforeHigh = await count();
  await check('PEACE', async () => await count() === beforeHigh + 1, 9, 0.5, 1);
  const position = await scroll();
  await check('FIST', async () => await scroll() === position, 9, 0.2, 0.1, []);
  assert.deepEqual(failures, []);
} finally {
  server.close();
  await browser.close();
}
