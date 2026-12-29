import puppeteer from 'puppeteer';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
await mkdir('dist',{recursive:true});
const dir=fileURLToPath(new URL('../../',import.meta.url));
const browser=await puppeteer.launch({args:['--load-extension='+dir,'--disable-extensions-except='+dir,
  '--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try {
  const worker=await browser.waitForTarget(t=>t.type()==='service_worker',{timeout:10000});
  const root=worker.url().split('/src/')[0];
  const page=await browser.newPage();
  if (process.argv.includes('--low-end')) {
    const cdp=await page.createCDPSession();
    await cdp.send('Emulation.setHardwareConcurrencyOverride',{hardwareConcurrency:2});
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  }
  page.on('pageerror',console.error);
  page.on('console',m=>{if(m.text().includes('static hand')) console.log(m.text());});
  for(const view of ['popup','settings','lab']){
    await page.setViewport({width:view==='popup'?540:1360,height:view==='popup'?560:900});
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}]);
    await page.goto(root+'/src/'+view+'/'+(view==='lab'?'index':view)+'.html');
    const hand=await page.waitForSelector('.hand-scene',{visible:true,timeout:6000});
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForFunction(()=>document.getAnimations().every(a=>a.effect.getTiming().iterations===Infinity || a.playState==='finished'));
    const capture=async()=>{
      await hand.evaluate(el=>{
        el.blur();
        return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      return page.screenshot({clip:await hand.boundingBox()});
    };
    await page.screenshot({path:'dist/'+view+'.png',fullPage:true});
    const readAngle=()=>hand.evaluate(el=>{
      const gl=el.getContext('webgl'), p=gl.getParameter(gl.CURRENT_PROGRAM);
      return gl.getUniform(p,gl.getUniformLocation(p,'angle'))[0];
    });
    await page.mouse.move(10,30,{steps:4});
    const waitAngle=async predicate=>{
      for (let n=0;n<35;n++) {
        const value=await readAngle();
        if (predicate(value)) return;
        await new Promise(resolve=>setTimeout(resolve,60));
      }
      assert.fail('Tracking failed: '+view+' angle '+await readAngle());
    };
    await waitAngle(a=>a>.65);
    await page.mouse.move(page.viewport().width-10,30);
    await waitAngle(a=>a<0);
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await waitAngle(a=>Math.abs(a-.26)<.0001);
    await page.mouse.move(10,30);
    await waitAngle(a=>a>.60);
    await page.mouse.move(page.viewport().width-10,30);
    await waitAngle(a=>a<0);
    const still=await readAngle();
    await new Promise(resolve=>setTimeout(resolve,200));
    assert.equal(await readAngle(),still);
    await hand.focus();
    await page.keyboard.press('Home');
    await waitAngle(a=>Math.abs(a-.26)<.0001);
    await hand.evaluate(el=>el.blur());
    const before=await capture();
    const {x,y,width,height}=await hand.boundingBox();
    await page.mouse.move(x+width*.5,y+height*.5);
    await page.mouse.down();
    await page.mouse.move(x+width*.85,y+height*.55,{steps:4});
    await page.mouse.up();
    await waitAngle(a=>a<-.35);
    let after=await capture();
    for(let i=0; i<4 && before.equals(after);i++) after=await capture();
    if (before.equals(after)) {
      const {writeFile}=await import('node:fs/promises');
      await writeFile('dist/'+view+'-before.png',before);
      await writeFile('dist/'+view+'-after.png',after);
      await page.screenshot({path:'dist/debug.png'});
      console.log(await hand.evaluate(el=>[el.width,el.height,el.getContext('webgl').getError()]));
    }
    assert(!before.equals(after));
    await hand.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await waitAngle(a=>Math.abs(a-.08)<.0001);
    assert(!before.equals(await capture()));
    await hand.focus();
    await page.keyboard.press('Home');
    await waitAngle(a=>Math.abs(a-.26)<.0001);
    assert(before.equals(await capture()));
    if(view==='lab'){
      await page.click('#camera');
      await page.waitForSelector('video.active',{timeout:9000});
      assert.equal(await hand.boundingBox(),null);
      await page.click('#camera');
      await page.waitForSelector('.hand-scene',{visible:true,timeout:3000});
    }
    console.log('PASS WebGL',view,width,height);
  }
} finally {await browser.close();}
