import puppeteer from 'puppeteer';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../../', import.meta.url));
const browser = await puppeteer.launch({
  headless: true,
  args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir,
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const server = createServer((req, res) => res.end('<body style="height:8000px">Gesture test</body>'));
try {
  const worker = await browser.waitForTarget(t => t.type() === 'service_worker', {timeout: 8000});
  const root = worker.url().split('/src/')[0];
  const popup = await browser.newPage();
  const errors = [];
  popup.on('pageerror', e => errors.push(e.message));
  await popup.goto(root + '/src/popup/popup.html');
  const status = async () => popup.evaluate(() => ({
    power: document.querySelector('#system-status').innerText,
    mic: document.querySelector('#mic-status').innerText,
    camera: document.querySelector('#camera-status').innerText,
    voice: document.querySelector('#voice-toggle').checked,
    theme: getComputedStyle(document.body).backgroundColor,
  }));
  const voiceTabs = () => browser.targets().filter(t => t.url().endsWith('/voice/voice.html')).length;
  const click = async selector => {
    await popup.bringToFront();
    await popup.click(selector);
    await wait(1200);
    console.log(selector, await status(), voiceTabs());
  };
  await popup.waitForSelector('#app-version');
  await wait(500);
  assert.equal((await status()).power, 'SYSTEM OFFLINE');
  assert.equal(await popup.$eval('#app-version', e => e.innerText.toLowerCase()), 'gesture x // v' + await popup.evaluate(() => chrome.runtime.getManifest().version));
  assert.equal(await popup.$('.diag-sidebar'), null);
  await click('#power-btn');
  assert.equal(voiceTabs(), 1);
  assert.equal((await status()).power, 'SYSTEM ONLINE');
  async function say(phrase) {
    await popup.evaluate(async transcript => {
      const { VoiceCommandMatcher } = await import('/src/offscreen/voice/VoiceCommandMatcher.js');
      const { commandId } = new VoiceCommandMatcher().match(transcript);
      await chrome.runtime.sendMessage({type:'VOICE_COMMAND', source:'offscreen', timestamp:Date.now(),
        payload:{transcript,command:commandId,confidence:.99}});
    }, phrase);
    await wait(900);
  }
  await say('turn of gesture');
  assert.equal((await status()).camera, 'Inactive');
  await say('turn on gesture');
  await popup.waitForFunction(() => document.querySelector('#camera-status').textContent === 'Active', {timeout:6000});
  await say('turn on voice');
  assert.equal(voiceTabs(), 1);
  await say('turn off voice');
  assert.equal(voiceTabs(), 0);
  assert.equal((await status()).mic, 'Inactive');
  await popup.reload();
  await wait(500);
  assert.equal((await status()).voice, false);
  await click('[for=voice-toggle]');
  assert.equal(voiceTabs(), 1);
  await click('[for=voice-toggle]');
  await click('[for=gesture-toggle]');
  assert.equal((await status()).camera, 'Inactive');
  await click('[for=gesture-toggle]');
  await popup.waitForFunction(() => document.querySelector('#camera-status').textContent === 'Active', {timeout: 6000});
  await popup.click('#open-settings-full');
  const target = await browser.waitForTarget(t => t.url().endsWith('/settings/settings.html'), {timeout: 5000});
  const settings = await target.page();
  await settings.bringToFront();
  await settings.waitForSelector('#binding-PINCH', {timeout: 5000});
  await settings.waitForFunction(() => /FPS/.test(document.querySelector('.telemetry-status').textContent), {timeout:12000});
  console.log('PASS live preview subscription');
  await settings.click('#nav-gestures');
  await settings.select('#binding-PINCH', 'TAB_NEW');
  await wait(600);
  await settings.click('#nav-appearance');
  await settings.click('[for=theme-light]');
  await wait(600);
  await settings.reload();
  await settings.waitForSelector('#binding-PINCH');
  assert.equal(await settings.$eval('#binding-PINCH', e => e.value), 'TAB_NEW');
  await popup.bringToFront();
  await popup.reload();
  await wait(500);
  assert.equal((await status()).theme, 'rgb(237, 245, 250)');
  console.log('PASS theme and Pinch persistence');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const web = await browser.newPage();
  await web.goto('http://127.0.0.1:' + server.address().port);
  await wait(500);
  async function send(label, voice = false) {
    await web.bringToFront();
    await popup.evaluate(async (label, voice) => {
      const bus = await import('/src/shared/MessageBus.js');
      await bus.sendToRuntime(voice ? 'VOICE_COMMAND' : 'GESTURE_CONFIRMED',
        voice ? {command: label, transcript: 'test', confidence: 1}
              : {label, timestamp: Date.now(), hand: 'Right', confidence: 1}, 'offscreen');
    }, label, voice);
    await wait(850);
  }
  const count = async () => (await browser.pages()).length;
  await send('POINT_DOWN');
  assert.ok(await web.evaluate(() => scrollY > 0));
  await send('OPEN_PALM');
  assert.equal(await web.evaluate(() => scrollY), 0);
  const before = await count();
  await send('TAB_NEW', true);
  assert.equal(await count(), before);
  await send('PINCH');
  assert.equal(await count(), before + 1);
  await click('[for=voice-toggle]');
  await send('SCROLL_BOTTOM', true);
  assert.ok(await web.evaluate(() => scrollY > 7000));
  await click('#power-btn');
  assert.equal(voiceTabs(), 0);
  assert.equal((await status()).power, 'SYSTEM OFFLINE');
  const off = await count();
  await send('PEACE');
  await send('TAB_NEW', true);
  assert.equal(await count(), off);
  await settings.bringToFront();
  await settings.click('#nav-appearance');
  await settings.click('[for=theme-system]');
  await wait(500);
  await popup.bringToFront();
  for (const mode of ['dark', 'light']) {
    await popup.emulateMediaFeatures([{name: 'prefers-color-scheme', value: mode}]);
    await popup.waitForFunction(value => document.documentElement.dataset.theme === value, {timeout: 4000}, mode);
  }
  await settings.bringToFront();
  settings.once('dialog', dialog => dialog.accept());
  await settings.click('#reset-btn');
  await settings.waitForFunction(() => document.querySelector('#binding-PINCH')?.value === 'NONE'
    && document.querySelector('#theme-dark')?.checked, {timeout: 5000});
  console.log('PASS system theme and reset');
  assert.deepEqual(errors, []);
  console.log('PASS scrolling, Pinch, voice, power-off guards');
} finally {
  server.close();
  await browser.close();
}
