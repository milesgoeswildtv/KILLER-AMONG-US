import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const executablePath=process.env.CHROMIUM||'/usr/bin/chromium';
const root=process.env.SLICE_URL||'http://127.0.0.1:3000/v0.2/';
const browser=await chromium.launch({ executablePath,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const clips=['idle','walk','run','injured_walk','crawl','repair','flashlight_walk','sam_burn_container'];
await mkdir('evidence/animation',{recursive:true});
try {
  const page=await browser.newPage({viewport:{width:720,height:640}});
  for(const clip of clips){
    await page.goto(root+`?dev=1&inspect=three_front&quality=low&clip=${clip}`);
    await page.waitForFunction(name=>window.lockdown?.snapshot.clips===name,clip,{timeout:30000});
    const video=await page.evaluate(async()=>{
      const stream=document.querySelector('#world canvas').captureStream(24);
      const recorder=new MediaRecorder(stream,{mimeType:'video/webm'});
      const chunks=[];
      recorder.ondataavailable=e=>chunks.push(e.data);
      const output=new Promise((resolve,reject)=>{
        recorder.onerror=reject;
        recorder.onstop=()=>{
          const file=new FileReader();
          file.onerror=reject;file.onload=()=>resolve(file.result.split(',')[1]);
          file.readAsDataURL(new Blob(chunks,{type:'video/webm'}));
        };
      });
      recorder.start();
      await new Promise(resolve=>setTimeout(resolve,4200));
      recorder.stop();
      for(const track of stream.getTracks())track.stop();
      return output;
    });
    await writeFile(`evidence/animation/${clip}.webm`,Buffer.from(video,'base64'));
    console.log(clip);
  }
} finally {
  await browser.close();
}
