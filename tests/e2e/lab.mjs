import puppeteer from 'puppeteer';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
const dir=process.cwd();
const b=await puppeteer.launch({headless:true,args:['--disable-extensions-except='+dir,'--load-extension='+dir,'--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
const t=await b.waitForTarget(t=>t.type()==='service_worker',{timeout:8000});
const root=t.url().split('/src/')[0];
const p=await b.newPage();
p.on('pageerror',e=>console.log('ERROR',e.message));
p.on('console',m=>{if(m.type()==='error') console.log(m.text().slice(0,200))});
await p.setViewport({width:1320,height:990,deviceScaleFactor:.75});
await p.goto(root+'/src/lab/index.html');
await wait(700);
await p.screenshot({path:'dist/dashboard.png',fullPage:true});
const get=id=>p.$eval('#'+id,e=>e.textContent);
await p.click('#camera');
await wait(3800);
console.log(await get('notice'),await get('status'),await get('fps'));
await p.waitForSelector('video.active',{timeout:5000});
await p.select('#count','1');
await p.click('#run');
await wait(8000);
assert.equal(await get('fail'),'1');
await p.click('#stop');
await p.evaluate(async()=>{
  window.SpeechRecognition=class {start(){window.rec=this;this.onstart()} abort(){}};
  const {GestureRecognizer}=await import('/src/assets/mediapipe/tasks-vision/vision_bundle.mjs');
  GestureRecognizer.createFromOptions=async()=>({close(){},recognizeForVideo(){
    if(!window.point)return {landmarks:[]};
    const hand=Array.from({length:21},()=>({x:point[0],y:point[1],z:0}));
    if (window.down) {
      hand[17].x+=.16;
      for(let j=6;j<=8;j++) hand[j].y+=(j-5)*.06;
    }
    return {landmarks:[hand],gestures:[[{categoryName:window.simulatedCategory || 'Victory',score:.96}]]};
  }});
});
await p.click('[data-mode=Voice]');
await p.select('#expected','NAV_BACK');
await p.click('#mic');await wait(650);
await p.click('#run');await wait(1800);
await p.evaluate(()=>{ rec.onerror({error:'no-speech'}); rec.onend(); });
await p.waitForFunction(()=>document.querySelector('#phase').textContent.startsWith('GO'),{timeout:4000});
assert.equal(await get('run'),'Cancel round');
await p.evaluate(()=>{
  window.sayBack = isFinal => rec.onresult({resultIndex:0,results:[
    Object.assign([{transcript:'Go back',confidence:.93}],{isFinal})]});
  sayBack(false);
  setTimeout(()=>sayBack(false),80);
});
await p.waitForFunction(()=>document.querySelector('#pass').textContent==='1',{timeout:1000});
await p.evaluate(()=>sayBack(true));
assert.equal(await get('pass'),'1');
await p.click('[data-mode=Gesture]');
await p.select('#expected','PEACE');
await p.click('#camera');await p.waitForSelector('video.active',{timeout:5000});
await p.click('#run');await wait(1750);
await p.evaluate(()=>window.point=[.5,.5]);await wait(950);
assert.equal(await get('pass'),'2');
await p.click('[data-mode=Mouse]');
await p.click('#save');await wait(450);console.log(await get('last'));
await p.click('#run');await wait(1750);
await p.evaluate(()=>window.point=[.66,.35]);await wait(1500);
console.log(await get('last'),await get('rate'));
assert.equal(await get('pass'),'3');
assert.equal((await b.pages()).length,2);
await p.evaluate(()=>{HTMLAnchorElement.prototype.click=function(){window.csv=fetch(this.href).then(r=>r.text())}});
await p.click('#download');
console.log(await p.evaluate(()=>window.csv));
assert.equal((await p.evaluate(()=>window.csv)).split('\n').length,5);
await p.click('[data-mode=Gesture]');
await p.evaluate(()=>window.point=[.5,.72]);
await p.select('#expected','POINT_DOWN');
await p.evaluate(()=>window.pose='None');
await p.click('#run');
await wait(1800);
await p.evaluate(()=>window.down=true);
await wait(900);
console.log(await get('last'));
assert.equal(await get('pass'),'4');
await p.click('#stop');
assert.equal(await p.evaluate(()=>document.querySelector('video').srcObject),null);
console.log('PASS lab');
}finally{await b.close()}
