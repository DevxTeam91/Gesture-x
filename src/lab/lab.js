import {assess,guides} from './coach.js';
let feedback, matchedAt=0;
function coach(hand) {
  if (mode!=='Gesture') return;
  const now=performance.now();
  feedback=assess($('expected').value,hand);
  if (feedback.ok) matchedAt=now;
  $('advice').className=feedback.ok?'good':'';
  text('advice',feedback.message);
}
import { GestureEngine } from '../offscreen/gesture/GestureEngine.js';
import { SpeechEngine } from '../offscreen/voice/SpeechEngine.js';
import { VoiceCommandMatcher } from '../offscreen/voice/VoiceCommandMatcher.js';
import { DEFAULT_GESTURE_BINDINGS } from '../shared/constants.js';
import { sendToRuntimeWithResponse as request } from '../shared/MessageBus.js';

const $ = id => document.getElementById(id);
const text = (id, value) => $(id).textContent = value;
const name = value => value?.replaceAll('_', ' ').toLowerCase() || 'â€”';
const percent = value => value == null ? 'â€”' : Math.round(value * 100) + '%';
const call = (type, payload = null) => request(type, payload, 'settings');
const video = document.querySelector('video');
const canvas = document.querySelector('.view > canvas:not(.hand-scene)');
const ctx = canvas.getContext('2d');
const rows = [];
const vocabulary = new VoiceCommandMatcher().getVocabulary();
let mode = 'Gesture', engine, stream, frameId, generation = 0, listening = false;
let round = null, timer, started, target, entered, pointer, lastFrame;
const speech = new SpeechEngine({
  state(state) {
    listening = state === 'ACTIVE';
    text('speech', state);
    if (mode !== 'Voice' || !round) return;
    if (state === 'RESTARTING' || state === 'STARTING') {
      if (round.reconnecting) return;
      clearTimeout(timer);
      started = null;
      round.reconnecting = true;
      text('phase', 'Reconnecting mic… Wait for Go.');
      timer = setTimeout(() => {
        cancel('Mic did not reconnect. Completed attempts kept. Start the mic again.');
        speech.stop();
        text('mic','Start mic');
      }, 12000);
    } else if (listening && round.reconnecting) {
      clearTimeout(timer);
      round.reconnecting = false;
      trial();
    } else if (!listening && state !== 'ERROR') {
      cancel('Mic stopped. Completed attempts kept.');
    }
  },
  error(message) {
    if (mode === 'Voice' && round) cancel(message);
    text('notice', message); text('mic','Start mic'); },
  transcript(value, interim, eligible) {
    text('words', value);
    if (started && mode === 'Voice') {
      if (eligible) round.candidate ??= Math.round(performance.now()-started);
      round.firstText ??= Math.round(performance.now()-started);
      round.voiceNote = interim ? 'Partial speech' : 'Final speech';
    }
  },
  confirm(cmd) {
    if (started && mode === 'Voice') round.voiceNote = cmd.early ? 'Early match' : 'Final speech';
    observe('Voice', cmd.commandId, cmd.confidence || null);
  }
});

async function isolate() {
  const result = await call('TOGGLE_ACTIVE', {active:false});
  if (!result?.success || result.session.isActive) throw Error('Turn off Gesture X before testing.');
  text('notice','Test mode â€¢ Normal controls are off. Speech may use online processing.');
}
chrome.runtime.onMessage.addListener(message => {
  if (message.type === 'STATUS_UPDATE' && message.payload.session.isActive) {
    stop();
    text('notice','Normal controls resumed. Test sensors stopped.');
  }
});
function stop() {
  generation++;
  cancelAnimationFrame(frameId);
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  video.classList.remove('active');
  engine?.destroy();
  engine = null;
  speech.stop();
  cancel('Sensors stopped.');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  for (const id of ['pose','score','fps','latency']) text(id,'â€”');
  coach(null);
  text('camera','Start camera');
  $('camera').disabled = false;
  text('mic','Start mic');
  text('speech','Mic off');
  text('status','Camera off');
  $('cursor').hidden = true;
  pointer = null;
}
$('stop').onclick = stop;
window.addEventListener('pagehide',stop);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && round) cancel('Round paused. Start again when ready.');
});
$('mic').onclick = async () => {
  if (speech.isActive || speech.state === 'RESTARTING') {
    speech.stop(); text('mic','Start mic'); return;
  }
  const id = generation;
  try {
    await isolate();
    if (id !== generation) return;
    text('mic','Stop mic');
    await speech.start();
  } catch (e) { text('notice', e.message); }
};
$('camera').onclick = async () => {
  if (stream) { stop(); return; }
  const id = ++generation;
  $('camera').disabled = true;
  text('status','Loading modelâ€¦');
  const model = new GestureEngine(document.createElement('canvas'), {
    frame: draw, confirm: e => observe('Gesture', e.label, e.confidence)
  });
  try {
    await isolate();
    if (id !== generation) return;
    await model.initialize();
    if (id !== generation) return model.destroy();
    engine = model;
    text('status','Waiting for cameraâ€¦');
    const input = await navigator.mediaDevices.getUserMedia({video:{width:640,height:360},audio:false});
    if (id !== generation) { input.getTracks().forEach(t=>t.stop()); return; }
    stream = input;
    stream.getVideoTracks()[0].onended = stop;
    video.srcObject = input;
    await video.play();
    if (id !== generation) return;
    video.classList.add('active');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    video.parentElement.style.aspectRatio = canvas.width + '/' + canvas.height;
    $('camera').disabled = false;
    text('camera','Stop sensors');
    let frames=0, since=performance.now(), previous=-1;
    async function loop(now) {
      if (id !== generation) return;
      try {
        if (video.readyState >= 2 && previous !== video.currentTime) {
          previous = video.currentTime;
          const bitmap = await createImageBitmap(video);
          if (id !== generation) { bitmap.close(); return; }
          const begin = performance.now();
          await model.processFrame(bitmap,now);
          text('latency',Math.round(performance.now()-begin)+' ms');
          frames++;
          if (now-since >= 1000) {
            text('fps',Math.round(frames*1000/(now-since)));
            frames=0; since=now;
          }
        }
        if (id === generation) frameId=requestAnimationFrame(loop);
      } catch (error) { if (id === generation) { stop(); text('notice',error.message); } }
    }
    frameId=requestAnimationFrame(loop);
  } catch (error) {
    if (id === generation) { stop(); text('notice','Camera unavailable. '+error.message); }
  }
};

function draw(hand, result) {
  coach(hand,result?.label);
  ctx.clearRect(0,0,canvas.width,canvas.height);
  text('status',hand ? '21 landmarks' : 'Looking for hand');
  text('pose',name(result?.label));
  text('score',result?.label ? percent(result.confidence) : 'â€”');
  $('cursor').hidden = !hand;
  if (!hand) { pointer = null; entered = null; return; }
  const points=hand.map(p=>[p.x*canvas.width,p.y*canvas.height]);
  ctx.strokeStyle='#45e8fc'; ctx.lineWidth=3;
  for (const chain of [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]]) {
    ctx.beginPath();
    for(const i of chain) ctx.lineTo(...points[i]);
    ctx.stroke();
  }
  for (const [x,y] of points) {
    ctx.beginPath(); ctx.arc(x,y,4,0,Math.PI*2); ctx.fillStyle='#ff9b40'; ctx.fill();
  }
  if (mode !== 'Mouse') return;
  const now = performance.now();
  const dt = Math.max(.001,(now-lastFrame)/1000);
  lastFrame = now;
  const smoothing = +$('smooth').value/100;
  pointer = [1-hand[5].x,hand[5].y].map((v,i)=>{
    const raw=Math.min(1,Math.max(0,.5+(v-.5)*$('speed').value/5));
    const prev=pointer?.[i];
    if (!prev || !smoothing) return {value:raw,velocity:0};
    const gain = f => 1-1/(1+2*Math.PI*f*dt);
    const velocity=prev.velocity+gain(1)*((raw-prev.value)/dt-prev.velocity);
    const cutoff=(1-smoothing)*(1+2*Math.abs(velocity));
    return {value:prev.value+gain(cutoff)*(raw-prev.value),velocity};
  });
  const [x,y]=pointer.map(p=>p.value);
  place('cursor',x,y);
  if (started && target) {
    const distance=Math.hypot((x-target[0])*$('pad').clientWidth,(y-target[1])*$('pad').clientHeight);
    if (distance>26) entered=null;
    else if (!entered) entered=now;
    else if (now-entered>=350) observe('Mouse',round.expected,null);
  }
}
function place(id,x,y) {
  $(id).style.left=x*100+'%';
  $(id).style.top=y*100+'%';
}
const targets=[[.18,.2],[.82,.8],[.82,.2],[.18,.8],[.5,.5]];
function selectMode(value) {
  mode=value;
  pointer=null;
  for (const btn of document.querySelectorAll('nav button')) btn.classList.toggle('chosen',btn.dataset.mode===mode);
  $('choice').hidden=mode==='Mouse';
  $('pad').hidden=$('calibration').hidden=mode!=='Mouse';
  $('cursor').hidden=true;
  $('expected').replaceChildren();
  const entries=mode==='Voice' ? vocabulary.map(v=>[v.phrase,v.commandId]) :
    Object.keys(DEFAULT_GESTURE_BINDINGS).map(key=>[name(key),key]);
  for (const [label,key] of entries) $('expected').add(new Option(label,key));
  ready();
}
function ready() {
  feedback=null; matchedAt=0;
  $('coach').hidden=mode!=='Gesture';
  text('advice',guides[$('expected').value] || '');
  text('task',mode==='Mouse'?'Target practice':$('expected').selectedOptions[0].text);
  text('progress','0 / '+$('count').value);
  text('hint',mode==='Mouse'?'Point with your index finger. Hold the blue dot inside each target for 350 ms. This is a cursor simulation.':
    mode==='Voice'?'Say the selected phrase after Go. Equivalent commands count.':guides[$('expected').value]+' Go ke baad perform karo. Beech mein relax karo.');
}
for(const button of document.querySelectorAll('nav button')) button.onclick=()=>selectMode(button.dataset.mode);
$('count').onchange=$('expected').onchange=ready;
function lock(value) {
  for (const el of document.querySelectorAll('nav button,select,input,#save,#reset')) el.disabled=value;
  text('run',value?'Cancel round':'Start round');
}
function cancel(message) {
  clearTimeout(timer);
  started=round=target=entered=null;
  $('target').hidden=true;
  lock(false);
  text('phase','Ready');
  text('last',message);
}
function trial() {
  text('phase','Get ready Â· '+(round.done+1)+' / '+round.total);
  $('target').hidden=true;
  entered=null;
  timer=setTimeout(beginAttempt,1500);
}
function beginAttempt() {
    if (mode==='Voice') {
      round.candidate = null;
      round.firstText = null;
      round.voiceNote = 'No transcript';
      text('words','Listening…');
    }
    if (mode==='Gesture') engine.resetTrial();
    text('phase','GO â€¢ 6 seconds');
    if (mode==='Mouse') {
      const index=round.done%targets.length;
      target=targets[index];
      round.expected='Target '+(index+1);
      place('target',...target);
      $('target').hidden=false;
    }
    matchedAt=0; feedback=null;
    started=performance.now();
    timer=setTimeout(()=>observe(mode,'Timeout',null),6000);
}
$('run').onclick=()=>{
  if(round) return cancel('Round cancelled. Completed attempts kept.');
  if(mode==='Voice'?!listening:!video.classList.contains('active')) {
    text('last',mode==='Voice'?'Start the mic and wait for ACTIVE.':'Start the camera first.');
    return;
  }
  round={expected:$('expected').value,total:+$('count').value,done:0};
  lock(true);
  text('progress','0 / '+round.total);
  text('last','Wait for Go.');
  trial();
};
function observe(source, actual, confidence) {
  if (!started || source!==mode) return;
  clearTimeout(timer);
  const ms=Math.round(performance.now()-started);
  started=null;
  const ok=actual===round.expected;
  const expected=mode==='Voice'?$('expected').selectedOptions[0].text:round.expected;
  let note='â€”';
  if(mode==='Gesture') {
    const aligned=matchedAt && performance.now()-matchedAt<650;
    note=aligned ? (ok?'Pose matched':'Pose matched / detector mismatch') :
      actual.startsWith('POINT_') && !expected.startsWith('POINT_') ?
        'Index point detect hua. Pose check karo.' :
        feedback?.message || 'Insufficient tracking';
  }
  if (mode==='Voice') {
    note = round.voiceNote;
    if (round.candidate != null) note += ' | full phrase ' + round.candidate + ' ms';
    if (round.firstText != null) note += ' | first text ' + round.firstText + ' ms';
  }
  rows.push({mode,expected,actual,confidence,ms,ok,note});
  text('last',(ok?'Pass':'Miss')+' Â· '+name(actual)+' Â· '+ms+' ms'+(mode==='Gesture'?' Â· '+note:''));
  text('progress',++round.done+' / '+round.total);
  report();
  if(round.done<round.total) trial();
  else {
    cancel($('last').textContent);
    text('phase','Round complete');
  }
}
function fields(r) {
  return [r.mode,name(r.expected),name(r.actual),percent(r.confidence),r.ms+' ms',r.ok?'Pass':'Fail',r.note];
}
function report() {
  const hits=rows.filter(r=>r.ok);
  text('pass',hits.length);
  text('fail',rows.length-hits.length);
  text('rate',rows.length?percent(hits.length/rows.length):'â€”');
  text('avg',hits.length?Math.round(hits.reduce((sum,r)=>sum+r.ms,0)/hits.length)+' ms':'â€”');
  $('download').disabled=!rows.length;
  const body=document.querySelector('tbody');
  if (!rows.length) return body.replaceChildren();
  const row=body.insertRow(0);
  for (const value of fields(rows.at(-1))) row.insertCell().textContent=value;
  row.cells[5].className=rows.at(-1).ok?'good':'bad';
}
$('reset').onclick=()=>{
  if(rows.length && !confirm('Clear this session report?')) return;
  rows.length=0; report(); ready(); text('words','No transcript'); text('phase','Ready'); text('last','Session cleared.');
};
$('download').onclick=()=>{
  const csv=['Test,Expected,Observed,Confidence,Response,Result,Coach',...rows.map(r=>fields(r).join(','))].join('\r\n');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
  link.download='Gesture-X-'+Date.now()+'.csv';
  link.click(); setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
function sliders() {
  text('speedVal',($('speed').value/10).toFixed(1)+'Ã—');
  text('smoothVal',$('smooth').value+'%');
}
$('speed').oninput=$('smooth').oninput=sliders;
$('save').onclick=async()=>{
  try {
    for (const [key,value] of [['virtualMouseSpeed',$('speed').value/10],['virtualMouseSmoothing',$('smooth').value/100]]) {
      if (!(await call('SETTINGS_CHANGED',{key,value}))?.success) throw Error('Could not save settings.');
    }
    text('last','Air Mouse settings saved.');
  } catch(error) { text('last',error.message); }
};
selectMode('Gesture');
const initialGesture = new URLSearchParams(location.search).get('gesture');
$('expected').value=Object.hasOwn(guides,initialGesture)?initialGesture:'PEACE';
ready();
if (new URLSearchParams(location.search).get('mode') === 'Voice') {
  selectMode('Voice');
  $('expected').value = new URLSearchParams(location.search).get('command') === 'TAB_NEW' ? 'TAB_NEW' : 'NAV_BACK';
  ready();
}
$('target').hidden=true;
const {settings}=await call('GET_SETTINGS');
$('speed').value=settings.virtualMouseSpeed*10;
$('smooth').value=settings.virtualMouseSmoothing*100;
sliders();
