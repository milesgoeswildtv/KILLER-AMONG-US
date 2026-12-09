export function makeAudio() {
  const buffers=new Map(), loops=new Map();
  let ctx, volume, muted=false, listenerX=0, listenerZ=0;
  async function unlock() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if(!Audio)return;
    if(!ctx){ctx=new Audio(); volume=ctx.createGain(); volume.gain.value=muted?0:.47; volume.connect(ctx.destination);}
    if(ctx.state==='suspended')await ctx.resume().catch(()=>{});
  }
  function buffer(name){
    async function load(extension){
      const response=await fetch(`/assets/audio/${name}.${extension}`);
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
    amp.gain.value=gain/(1+distance*.31);
    source.connect(amp);
    if(place&&ctx.createStereoPanner){
      const pan=ctx.createStereoPanner();
      pan.pan.value=Math.max(-.8,Math.min(.8,(place.x-listenerX)/7));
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
  function update(state) {
    listenerX=state.x;listenerZ=state.z;
    loop('workshop_machinery',state.x<2?.115:.012);
    loop('corridor_air',state.x>=2?.10:.013);
    loop('generator_motor',state.generator?.21/(1+Math.hypot(state.x+4.4,state.z+3.8)*.5):0);
    loop('fire_combustion',state.crate==='burning'?.18/(1+Math.hypot(state.x+2.83,state.z-2.38)*.5):0);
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
