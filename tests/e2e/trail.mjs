import puppeteer from 'puppeteer';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const dir=fileURLToPath(new URL('../../',import.meta.url));
const browser=await puppeteer.launch({args:['--load-extension='+dir,'--disable-extensions-except='+dir]});
const hotspot=()=>execFileSync('python',['-B','tests/trail_qa.py','--hotspot'],{encoding:'utf8'}).trim();
try {
  const target=await browser.waitForTarget(t=>t.type()==='service_worker');
  const worker=await target.worker();
  const original=hotspot();
  const run=async crash=>{
    await worker.evaluate(()=>new Promise((resolve,reject)=>{
      const port=globalThis.trailPort=chrome.runtime.connectNative('com.gesturex.airmouse');
      port.onMessage.addListener(m=>{if(m.status==='ready')resolve(true);});
      port.onDisconnect.addListener(()=>reject(Error(chrome.runtime.lastError?.message)));
    }));
    await wait(1200);
    const active=hotspot();
    if (crash) await browser.close();
    else await worker.evaluate(()=>globalThis.trailPort.disconnect());
    await wait(1400);
    const restored=hotspot();
    console.log({original,active,restored});
    assert.equal(restored,original);
    assert.equal(active,'(12, 12)');
  };
  await run(false);
  await run(true);
} finally { await browser.close(); }
