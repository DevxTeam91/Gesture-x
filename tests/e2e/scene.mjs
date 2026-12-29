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
  page.on('pageerror',console.error);
  page.on('console',m=>{if(m.text().includes('static hand')) console.log(m.text());});
  for(const view of ['popup','settings','lab']){
    await page.setViewport({width:view==='popup'?540:1360,height:view==='popup'?560:900});
    await page.goto(root+'/src/'+view+'/'+(view==='lab'?'index':view)+'.html');
    const hand=await page.waitForSelector('.hand-scene',{visible:true,timeout:6000});
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForFunction(()=>document.getAnimations().every(a=>a.effect.getTiming().iterations===Infinity || a.playState==='finished'));
    const capture=async()=>{await hand.evaluate(el=>el.blur());return hand.screenshot();};
    await page.screenshot({path:'dist/'+view+'.png',fullPage:true});
    const before=await hand.screenshot();
    const {x,y,width,height}=await hand.boundingBox();
    await page.mouse.move(x+width*.5,y+height*.5);
    await page.mouse.down();
    await page.mouse.move(x+width*.85,y+height*.55,{steps:4});
    await page.mouse.up();
    assert(!before.equals(await capture()));
    await hand.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    assert(!before.equals(await capture()));
    await hand.focus();
    await page.keyboard.press('Home');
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
