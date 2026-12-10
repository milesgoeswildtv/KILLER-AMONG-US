import { asset } from './assets.js';
export function makeAudio() {
  const buffers=new Map(), loops=new Map();
  let ctx, volume, roomSend, muted=false, listenerX=0, listenerZ=0, heading=0, nextMetal=0;
  async function unlock() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if(!Audio)return;
    if(!ctx){
      ctx=new Audio();volume=ctx.createGain();volume.gain.value=muted?0:.47;volume.connect(ctx.destination);
      const echo=ctx.createDelay(.30), low=ctx.createBiquadFilter();
      roomSend=ctx.createGain();roomSend.gain.value=0;
      echo.delayTime.value=.095;low.type='lowpass';low.frequency.value=1750;
      roomSend.connect(echo);echo.connect(low);low.connect(volume);
    }
    if(ctx.state==='suspended')await ctx.resume().catch(()=>{});
  }
  function buffer(name){
    async function load(extension){
      const response=await fetch(asset(`audio/${name}.${extension}`));
      if(!response.ok)throw Error(name);
      return ctx.decodeAudioData(await response.arrayBuffer());
    }
    if(!buffers.has(name))buffers.set(name,load('ogg').catch(()=>load('m4a')).catch(()=>null));
    return buffers.get(name);
  }
  async function play(name, gain=.65, place=null, speed=1) {
    if(!ctx||muted)return;
    const data=await buffer(name); if(!data||muted)return;
    const source=ctx.createBufferSource(), amp=ctx.createGain();
    source.buffer=data;source.playbackRate.value=speed;
    const distance=place?Math.hypot(place.x-listenerX,place.z-listenerZ):0;
    amp.gain.value=gain*(place?.gain??1)/(1+distance*.16);
    amp.connect(roomSend);
    source.connect(amp);
    if(place&&ctx.createStereoPanner){
      const pan=ctx.createStereoPanner();
      pan.pan.value=Math.max(-.8,Math.min(.8,((place.x-listenerX)*Math.cos(heading)-(place.z-listenerZ)*Math.sin(heading))/6));
      amp.connect(pan); pan.connect(volume);
    }else amp.connect(volume);
    source.start();
  }
  function loop(name, target){
    if(!ctx)return;
    if(!loops.has(name)){
      const entry={target,source:null,amp:null}; loops.set(name,entry);
      buffer(name).then(data=>{
        if(!data)return;
        entry.source=ctx.createBufferSource(); entry.amp=ctx.createGain();
        entry.amp.gain.value=entry.target;
        entry.source.buffer=data;entry.source.loop=true;
        entry.source.connect(entry.amp);entry.amp.connect(volume);entry.source.start();
      });
    }
    const entry=loops.get(name); entry.target=target;
    if(entry.amp)entry.amp.gain.setTargetAtTime(target,ctx.currentTime,.25);
  }
  function update(state,yaw) {
    listenerX=state.x;listenerZ=state.z;heading=yaw;
    if(!ctx)return;
    const below=state.floor==='underbelly';
    if(below&&state.elapsed>nextMetal){
      nextMetal=state.elapsed+15.2+Math.sin(state.elapsed)*3;
      void play('distant_metal_clank',.20,{x:4.75,z:-18.85,gain:.56},.84);
    }
    roomSend.gain.setTargetAtTime(below?.23:.045,ctx.currentTime,.27);
    loop('workshop_machinery',(state.ambience?state.ambience==='workshop':!below&&state.x<2)?.115:.004);
    loop('corridor_air',(state.ambience?state.ambience==='corridor':!below&&state.x>=2)?.085:.004);
    loop('ventilation',below?.17:0);
    loop('electrical_hum',state.lighting!==3?(below?.042:.025):0);
    loop('generator_motor',state.generatorGain??(!below&&state.generator?.21/(1+Math.hypot(state.x+4.4,state.z+3.8)*.5):0));
    loop('fire_combustion',state.fireGain??(!below&&state.crate==='burning'?.18/(1+Math.hypot(state.x+2.83,state.z-2.38)*.5):0));
  }
  function tick() {
    if(!ctx||muted)return;
    const oscillator=ctx.createOscillator(), amp=ctx.createGain(), now=ctx.currentTime;
    oscillator.type='triangle'; oscillator.frequency.setValueAtTime(950,now);
    oscillator.frequency.exponentialRampToValueAtTime(130,now+.05);
    amp.gain.setValueAtTime(.055,now); amp.gain.exponentialRampToValueAtTime(.001,now+.061);
    oscillator.connect(amp);amp.connect(volume);oscillator.start();oscillator.stop(now+.07);
  }
  function mute(){
    muted=!muted;
    if(ctx)volume.gain.setTargetAtTime(muted?0:.47,ctx.currentTime,.04);
    return muted;
  }
  return {unlock,play,update,mute,tick};
}
