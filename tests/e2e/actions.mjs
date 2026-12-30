import puppeteer from 'puppeteer';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const dir = fileURLToPath(new URL('../../',import.meta.url));
const browser = await puppeteer.launch({headless:false,args:[
  '--disable-extensions-except='+dir, '--load-extension='+dir,
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'
]});
const server = createServer((req,res) => {
  res.setHeader('Content-Type','text/html');
  res.end('<!doctype html><title>Gesture X test</title><style>body{height:5000px}html{scroll-behavior:smooth}</style><input><div id="panel" style="height:150px;overflow:auto"><div style="height:1600px"><textarea></textarea></div></div>');
});
try {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const target=await browser.waitForTarget(t=>t.type()==='service_worker');
  const root=target.url().split('/src/')[0];
  const panel=await browser.newPage();
  await panel.goto(root+'/src/popup/popup.html');
  await panel.waitForFunction(()=>document.querySelector('#voice-toggle').checked);
  await panel.click('#power-btn');
  const web=await browser.newPage();
  await web.goto(base+'/a');
  await web.goto(base+'/b');
  await web.bringToFront();
  const status=()=>panel.evaluate(()=>chrome.runtime.sendMessage({type:'GET_STATUS',source:'popup',timestamp:Date.now(),payload:null}));
  const until=async (label,check)=>{
    for(let n=0;n<60;n++){
      if(await check()){console.log('PASS',label);return;}
      await wait(150);
    }
    throw Error(label+' failed '+JSON.stringify((await status()).session));
  };
  await until('mic active',async()=> (await status()).session.micActive);
  await panel.evaluate(async()=>{
    const {SpeechEngine}=await import('/src/offscreen/voice/SpeechEngine.js');
    window.SpeechRecognition=class {start(){window.rec=this;this.onstart();}abort(){}};
    await new SpeechEngine().start();
    window.results=[];
  });
  const say=async (phrase,check)=>{
    await panel.evaluate(transcript=>{
      const resultIndex=results.length;
      results.push(Object.assign([{transcript,confidence:.96}],{isFinal:true}));
      rec.onresult({resultIndex,results});
    },phrase);
    await until(phrase,check);
    await wait(350);
  };
  const scroll=()=>web.evaluate(()=>scrollY);
  const state=()=>panel.evaluate(async()=> (await chrome.windows.getCurrent()).state);
  const active=()=>panel.evaluate(async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0]);
  await say('scroll down',async()=>await scroll()>300);
  await say('scroll up',async()=>await scroll()===0);
  await say('scroll to bottom',async()=>await scroll()>3000);
  await say('scroll to top',async()=>await scroll()===0);
  await web.focus('textarea');
  await say('type hello',()=>web.$eval('textarea',el=>el.value==='hello '));
  await say('scroll down',()=>web.$eval('#panel',el=>el.scrollTop>0));
  await web.focus('input');
  await say('type hello',()=>web.$eval('input',el=>el.value==='hello '));
  await say('bookmark this',()=>panel.evaluate(async url=>(await chrome.bookmarks.search({url})).length===1,base+'/b'));
  await say('fullscreen',async()=>await state()==='fullscreen');
  await say('fullscreen',async()=>await state()==='normal');
  await say('minimize',async()=>await state()==='minimized');
  await panel.evaluate(async()=>chrome.windows.update((await chrome.windows.getCurrent()).id,{state:'normal',focused:true}));
  await web.bringToFront();
  for(const noun of ['gesture','gestures']){
    await say('turn off '+noun,async()=>{const s=await status();return !s.settings.enableGesture&&!s.session.cameraActive;});
    await say('turn on '+noun,async()=>{const s=await status();return s.settings.enableGesture&&s.session.cameraActive;});
  }
  await say('turn on air mouse',async()=> (await status()).session.mouseStatus==='Connected');
  await say('turn off air mouse',async()=> (await status()).session.mouseStatus==='Off');
  async function gestureAction(command,check) {
    await panel.evaluate(async command=>{
      const {sendToRuntimeWithResponse,sendToRuntime}=await import('/src/shared/MessageBus.js');
      const {settings}=await sendToRuntimeWithResponse('GET_SETTINGS',null,'popup');
      await sendToRuntimeWithResponse('SETTINGS_CHANGED',{
        key:'gestureBindings',value:{...settings.gestureBindings,PINCH:command}
      },'popup');
      await sendToRuntime('GESTURE_CONFIRMED',{
        label:'PINCH',timestamp:Date.now(),hand:'Right',confidence:1
      },'offscreen');
    },command);
    await until('Pinch '+command,check);
    await wait(400);
  }
  await gestureAction('WINDOW_FULLSCREEN',async()=>await state()==='fullscreen');
  await gestureAction('WINDOW_FULLSCREEN',async()=>await state()==='normal');
  await gestureAction('BOOKMARK_ADD',()=>panel.evaluate(async url=>(await chrome.bookmarks.search({url})).length===2,base+'/b'));
  await gestureAction('WINDOW_MINIMIZE',async()=>await state()==='minimized');
  await panel.evaluate(async()=>chrome.windows.update((await chrome.windows.getCurrent()).id,{state:'normal',focused:true}));
  await web.bringToFront();
  await say('go back',()=>web.url()===base+'/a');
  await say('go forward',()=>web.url()===base+'/b');
  await web.evaluate(()=>window.testReload=true);
  await say('reload',async()=>!await web.evaluate(()=>window.testReload).catch(()=>true));
  const zoom=()=>panel.evaluate(()=>chrome.tabs.getZoom());
  await say('zoom in',async()=>await zoom()>1);
  await say('zoom out',async()=>Math.abs(await zoom()-1)<.01);
  await say('zoom out',async()=>await zoom()<1);
  await say('reset zoom',async()=>Math.abs(await zoom()-1)<.01);
  const current=await active();
  await say('open new tab',async()=> (await active()).id!==current.id);
  const extra=await active();
  await say('previous tab',async()=> (await active()).id===current.id);
  await say('next tab',async()=> (await active()).id===extra.id);
  await panel.evaluate((id,url)=>chrome.tabs.update(id,{url}),extra.id,base+'/restore');
  await wait(600);
  await say('close tab',async()=> (await active()).id===current.id);
  await say('reopen tab',async()=> (await active()).url===base+'/restore');
  await say('home',async()=> (await active()).url.startsWith('chrome://newtab'));
  await say('scroll down',async()=> (await status()).session.lastActionError?.includes('web page'));
  await web.bringToFront();
  await say('type hello',async()=> (await status()).session.lastActionError?.includes('editable'));
  await say('turn on voice',async()=>{const s=await status();return s.session.micActive && !s.session.lastActionError && s.session.lastVoiceCmd==='SYSTEM_VOICE_ON';});
  await say('turn off voice',async()=>!(await status()).settings.enableVoice && !browser.targets().some(t=>t.url().endsWith('voice/voice.html')));
  assert.equal((await status()).session.micActive,false);
} finally {
  server.close();
  await browser.close();
}
