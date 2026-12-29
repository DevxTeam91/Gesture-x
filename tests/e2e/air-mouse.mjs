import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
const dir = fileURLToPath(new URL('../../',import.meta.url));
const b = await puppeteer.launch({headless:true,args:['--disable-extensions-except='+dir,'--load-extension='+dir,'--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try {
  const t = await b.waitForTarget(t=>t.type()==='service_worker',{timeout:8000});
  const root = t.url().split('/src/')[0];
  const worker = await t.worker();
  const ready=await worker.evaluate(()=>new Promise(resolve=>{
    const port=chrome.runtime.connectNative('com.gesturex.airmouse');
    port.onDisconnect.addListener(()=>resolve(chrome.runtime.lastError?.message || 'disconnect'));
    port.onMessage.addListener(msg=>{resolve(msg);port.disconnect()});
    setTimeout(()=>resolve('timeout'),3000);
  }));
  assert.equal(ready.status,'ready');
  console.log(root,ready);
  // Capture all subsequent native messages in memory, never send landmarks to the OS.
  await worker.evaluate(()=>{
    globalThis.record={opens:0,closes:0,frames:0,settings:[]};
    const capture=()=>{
      record.opens++;
      return {onDisconnect:{addListener(){}},onMessage:{addListener(){}},
        postMessage(m){if(m.settings) record.settings.push(m.settings);else if(m.landmarks?.length) record.frames++},
        disconnect(){record.closes++}};
    };
    chrome.runtime.connectNative=capture;
    if (chrome.runtime.connectNative !== capture) throw Error('Native capture not installed');
  });
  const p=await b.newPage();
  await p.goto(root+'/src/popup/popup.html');
  await p.waitForFunction(()=>document.querySelector('#voice-toggle').checked);
  const click=async selector=>{await p.click(selector);await wait(650)};
  await click('[for=voice-toggle]');
  await click('[for=mouse-toggle]');
  console.log('power off',await worker.evaluate(()=>record));
  await click('#power-btn');
  await wait(1200);
  console.log('power on',await worker.evaluate(()=>record));
  const s=await b.newPage();
  await s.goto(root+'/src/settings/settings.html');
  await s.waitForSelector('#binding-PEACE');
  await s.click('#nav-mouse');
  for(const id of ['speed','smooth','scroll']){
    await s.focus('#mouse-'+id+'-slider');
    await s.keyboard.press('End');
    await wait(700);
  }
  await s.reload();
  await s.waitForSelector('#binding-PEACE');
  console.log('reload',await s.evaluate(()=>['speed','smooth','scroll'].map(id=>document.querySelector('#mouse-'+id+'-slider').value)),await s.$eval('#s-virtual-mouse-toggle',e=>e.checked));
  await wait(1000);
  console.log('Saved scroll speed after reload',await s.evaluate(async ()=>
    (await chrome.storage.local.get('gesture_x_settings')).gesture_x_settings.virtualMouseScrollSpeed));
  const send=async type=>p.evaluate(async type=>{
    const {sendToRuntime}=await import('/src/shared/MessageBus.js');
    const payload=type==='HAND_TRACKING'?{label:'PEACE',x:.5,y:.5,landmarks:Array(21).fill({x:.5,y:.5,z:0}),mlCategory:'Victory',mlScore:.95}:{label:'PEACE',confidence:.95,timestamp:Date.now(),hand:'Right'};
    await sendToRuntime(type,payload,'offscreen');
  },type);
  for(let i=0;i<3;i++) await send('HAND_TRACKING');
  await wait(500);
  const before=(await b.pages()).length;
  await send('GESTURE_CONFIRMED');
  await wait(800);
  assert.equal((await b.pages()).length,before);
  const trace=await worker.evaluate(()=>record);
  assert.equal(trace.frames,3);
  assert.deepEqual(trace.settings.at(-1),{cursorSpeed:5,cursorSmoothing:0.99,scrollSpeed:10});
  console.log('Peace extra tabs',(await b.pages()).length-before,await worker.evaluate(()=>record));
  await p.bringToFront();
  await click('[for=gesture-toggle]');
  const n=(await b.pages()).length;
  await send('HAND_TRACKING');
  await send('GESTURE_CONFIRMED');
  await wait(600);
  assert.equal((await b.pages()).length,n);
  console.log('Air Mouse alone: extra tabs, frames', (await b.pages()).length-n, await worker.evaluate(()=>record.frames));
  await click('[for=mouse-toggle]');
  await send('HAND_TRACKING');
  await wait(400);
  console.log('mouse off',await worker.evaluate(()=>[record.closes,record.frames]));
  await click('[for=mouse-toggle]');
  await click('#power-btn');
  await send('HAND_TRACKING');
  await wait(400);
  assert.deepEqual(await worker.evaluate(()=>[record.opens,record.closes,record.frames]),[2,2,4]);
  console.log('power off',await worker.evaluate(()=>[record.opens,record.closes,record.frames]));
} finally {await b.close()}
