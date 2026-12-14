import { asset } from '../../src/assets.js';
import { LOOT } from '../shared/world.js';
import { acousticProfile, BUSES, GENERATOR_SOURCES, PROFILES, scoreLevels, SCORE_LOOP, spatial, STEMS } from './audio-design.js';

const effects={
  loot:['container_open','effects'], fire:['fire_ignite','effects'], gate:['immersion/gate_motor','machinery'],
  hatch:['door_close','effects'], switch:['electrical_discharge','machinery'], hit:['electrical_discharge','character'],
  trap:['electrical_discharge','effects'], exit:['door_open','effects'], telegraph:['electrical_discharge','effects'],
  strike:['container_open','effects'], miss:['door_close','effects'], down:['immersion/breath','character'],
  revive:['heal','character'], heal:['heal','character'], escape:['door_open','effects'],
  staticShock:['electrical_discharge','machinery'],overload:['immersion/overload','machinery'],
  tunnelOverride:['immersion/relay','machinery'],afterOverride:['immersion/gate_motor','machinery'],
  kitNoise:['immersion/breath','character'],kitBreak:['container_open','effects'],kitSensor:['immersion/relay','effects'],
};
const actionCues={loot:'container_search',clue:'container_search',detect:'container_search',repair:'immersion/repair_tap',
  ignite:'immersion/lighter',heal:'heal',field:'immersion/cloth',secondary:'immersion/cloth',identify:'electrical_discharge'};
const roomsWithFans=new Set(['kitchen','control','workshop','after','back']);
const strikeSounds={strike:'container_open',electrical:'electrical_discharge'};
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const generateId=(type,id)=>type+':'+id;

export function audioOptions(value={}){
  return {
    gains:Object.fromEntries(Object.entries(BUSES).map(([id,level])=>[id,Number.isFinite(value?.gains?.[id])?
      clamp(value.gains[id],0,1):level])),
    muted:value?.muted===true,profile:PROFILES.includes(value?.profile)?value.profile:'headphones',
    voices:[8,12,16].includes(value?.voices)?value.voices:12,
  };
}

export function makeAudio(initial){
  let options=audioOptions(initial),ctx,master,limiter,wet,echo,dampener,monitor,duckGain,scoreAt,duckUntil=0;
  let listener=null,yaw=0,geometry=null,state,previous,nextTexture=0,lastFootSurface='',foot=0,generation=0,pending=0,lastMixMs=0;
  let nextParanoia=0,menuActive=false,menuLayer=null,nextMenuAccent=0;
  let pcmBytes=0,peakBytes=0,mixTotal=0,mixes=0,voicesPeak=0,loads=0,loadMs=0;
  const buses={},buffers=new Map(),loops=new Map(),voices=[],watched=new Map();
  const supported=document.createElement('audio');
  const extensions=supported.canPlayType('audio/ogg; codecs="vorbis"')?['ogg','m4a']:['m4a','ogg'];
  function smooth(param,value,t=.2){
    const now=ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value,now,t);
  }
  function apply(next){
    options=audioOptions(next);
    if(!ctx)return;
    smooth(master.gain,options.muted?0:options.gains.master,.065);
    for(const [id,bus] of Object.entries(buses))smooth(bus.gain,options.gains[id],.13);
    smooth(limiter.threshold,options.profile==='night'?-24:-11,.1);
    smooth(limiter.ratio,options.profile==='night'?9:5,.1);
    smooth(limiter.knee,options.profile==='night'?20:12,.1);
  }
  async function unlock(){
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio||document.hidden)return;
    if(!ctx){
      try{ctx=new Audio({sampleRate:24000,latencyHint:'interactive'});}
      catch{ctx=new Audio();}
      scoreAt=ctx.currentTime;
      master=ctx.createGain();master.gain.value=0;
      limiter=ctx.createDynamicsCompressor();
      limiter.attack.value=.006;limiter.release.value=.24;
      master.connect(limiter);limiter.connect(ctx.destination);
      duckGain=ctx.createGain();
      for(const id of Object.keys(BUSES).filter(key=>key!=='master')){
        const bus=ctx.createGain();
        bus.connect(id==='music'?duckGain:master);
        buses[id]=bus;
      }
      duckGain.connect(master);
      wet=ctx.createGain();wet.gain.value=0;
      echo=ctx.createDelay(.5);echo.delayTime.value=.13;
      dampener=ctx.createBiquadFilter();dampener.type='lowpass';dampener.frequency.value=1550;
      wet.connect(echo);echo.connect(dampener);dampener.connect(master);
      apply(options);
    }
    if(ctx.state!=='running'&&ctx.state!=='closed')await ctx.resume().catch(()=>{});
  }
  function buffer(name){
    async function load(){
      const started=performance.now();
      for(const extension of extensions){
        try{
          const response=await fetch(asset(`audio/${name}.${extension}`));
          if(!response.ok)continue;
          const data=await ctx.decodeAudioData(await response.arrayBuffer());
          pcmBytes+=data.length*data.numberOfChannels*4;
          peakBytes=Math.max(peakBytes,pcmBytes);
          loads++;loadMs+=performance.now()-started;
          return data;
        }catch{}
      }
      return null;
    }
    if(!buffers.has(name))buffers.set(name,load());
    return buffers.get(name);
  }
  function trimBuffers(){
    if(pcmBytes<10*1024*1024)return;
    for(const [name,data] of buffers){
      if([...loops.values()].some(entry=>entry.name===name)||voices.some(voice=>voice.source&&voice.name===name))continue;
      buffers.delete(name);
      void data.then(buf=>{if(buf)pcmBytes-=buf.length*buf.numberOfChannels*4;});
      if(buffers.size<=12)break;
    }
  }
  function strip(){
    const input=ctx.createGain(),filter=ctx.createBiquadFilter(),pan=ctx.createStereoPanner?.();
    filter.type='lowpass';filter.Q.value=.15;
    input.connect(filter);
    if(pan)filter.connect(pan);
    return {input,filter,pan,output:pan??filter};
  }
  function setStrip(nodes,level,at,fade=.18){
    smooth(nodes.input.gain,level*(at?.gain??1),fade);
    smooth(nodes.filter.frequency,Math.min(at?.cutoff??17000,nodes.filter.frequency.maxValue),fade);
    const width=options.profile==='speakers'?.64:options.profile==='night'?.73:1;
    if(nodes.pan)smooth(nodes.pan.pan,(at?.pan??0)*width,fade);
  }
  function position(source,range=15){return source?spatial(listener,source,yaw,geometry,range):null;}
  function stopVoice(voice){
    const source=voice.source;
    if(!source)return;
    voice.source=null;source.onended=null;
    try{source.stop();}catch{}
    source.disconnect();
  }
  async function play(name,bus,level,at=null,rate=1,priority=false,room=true){
    if(ctx?.state!=='running'||options.muted||document.hidden||pending>=options.voices)return;
    if(level*(at?.gain??1)<.004)return;
    const version=generation;
    pending++;
    const data=await buffer(name);
    pending--;
    if(!data||version!==generation||ctx.state!=='running'||document.hidden)return;
    let voice=voices.slice(0,options.voices).find(item=>!item.source);
    if(!voice&&voices.length<options.voices){voice=strip();voices.push(voice);}
    if(!voice&&priority)voice=voices.slice(0,options.voices).find(item=>!item.priority);
    if(!voice)return;
    stopVoice(voice);
    voice.output.disconnect();
    voice.output.connect(buses[bus]);
    if(room)voice.output.connect(wet);
    const source=ctx.createBufferSource();
    Object.assign(voice,{source,priority,name});
    source.buffer=data;source.playbackRate.value=rate;
    voice.input.gain.value=level*(at?.gain??1);
    voice.filter.frequency.value=Math.min(at?.cutoff??17000,voice.filter.frequency.maxValue);
    if(voice.pan)voice.pan.pan.value=(at?.pan??0)*(options.profile==='speakers'?.64:options.profile==='night'?.73:1);
    source.connect(voice.input);
    source.onended=()=>{if(voice.source===source){source.disconnect();voice.source=null;}};
    source.start();
    voicesPeak=Math.max(voicesPeak,voices.filter(item=>item.source).length);
  }
  function dispose(entry){
    try{entry.source?.stop();}catch{}
    entry.source?.disconnect();
    entry.nodes?.output.disconnect();
  }
  function loop(id,name,bus,level,at=null,phase=false){
    const exists=loops.get(id);
    if(level*(at?.gain??1)<.003){
      if(exists&&exists.off===null){
        exists.off=ctx.currentTime+1.5;
        if(exists.nodes)setStrip(exists.nodes,0,null,.26);
      }
      return;
    }
    const entry=exists??{name,off:null,level,at};
    Object.assign(entry,{level,at,off:null});
    if(exists){
      if(entry.nodes)setStrip(entry.nodes,level,at,phase?.9:.27);
      return;
    }
    loops.set(id,entry);
    void buffer(name).then(data=>{
      if(loops.get(id)!==entry||!data||entry.off!==null||ctx.state==='closed'){
        if(loops.get(id)===entry)loops.delete(id);
        return;
      }
      const source=ctx.createBufferSource(),nodes=strip();
      Object.assign(entry,{source,nodes});
      source.buffer=data;source.loop=true;
      if(phase)source.loopEnd=Math.min(SCORE_LOOP,data.duration);
      nodes.input.gain.value=0;
      nodes.output.connect(buses[bus]);
      source.connect(nodes.input);
      source.start(0,phase?(ctx.currentTime-scoreAt)%SCORE_LOOP:0);
      setStrip(nodes,entry.level,entry.at,phase?.9:.27);
    });
  }
  function duck(){
    if(ctx?.state!=='running')return;
    duckUntil=ctx.currentTime+1.55;
    smooth(duckGain.gain,.36,.06);
  }
  function footstep(surface,pace='walk',event=null){
    if(surface!==lastFootSurface){lastFootSurface=surface;foot=0;}
    const variant=event?event.id%2+1:(++foot%2+1);
    const file=surface==='concrete'?`immersion/step_concrete_0${variant}`:`step_${surface??'metal'}_0${variant}`;
    const at=event?(event.place?position(event.place,17):{gain:1,pan:0,cutoff:720}):null;
    const rate=event?event.pitch:({sprint:1.15,injured:.88,crawl:.72}[pace]??1);
    void play(file,'character',event?event.strength*(event.clear?.40:.085):pace==='sprint'?.46:pace==='crawl'?.17:.34,at,
      rate*(variant===1?.98:1.025));
  }
  function event(e){
    if(e.type==='power')return; // The nearby machine handles its own authoritative edge.
    if(e.type==='step'){footstep(e.surface,'walk',e);return;}
    if(e.type==='prey'){
      const at=e.place?position(e.place,10):e.clear?null:{gain:1,pan:0,cutoff:690};
      void play('immersion/prey_'+([1,2,3].includes(e.variant)?e.variant:1),'character',e.strength*.42,at);
      return;
    }
    if(e.type==='flash'&&e.clear){void play('immersion/flash_click','character',.36,position(e.place));return;}
    const effect=e.type==='strike'&&Object.hasOwn(strikeSounds,e.sound)?[strikeSounds[e.sound],'effects']:effects[e.type];
    if(!effect)return;
    const at=e.place?position(e.place):{gain:1,pan:0,cutoff:720};
    const important=['gate','trap','down','revive','staticShock','overload'].includes(e.type);
    if(important&&e.clear&&e.strength>.48)duck();
    void play(...effect,e.strength*(e.clear?.68:.15),at,1,important);
  }
  function own(next,before){
    if(next?.phase!==before?.phase&&['loading','finished'].includes(next?.phase)){
      generation++;
      for(const voice of voices)stopVoice(voice);
      for(const [id,entry] of loops)if(!id.startsWith('score:')){dispose(entry);loops.delete(id);}
      watched.clear();previous=null;
    }
    if(next?.phase==='finished'&&before?.phase==='active')void play('immersion/power_decay','interface',.48,null,.72,true,false);
    if(next?.blackout&&next.tunnel?.state==='locked'&&before?.tunnel?.state==='open')
      void play('door_close','interface',.30,null,.72,true,false);
    if(next?.outcome&&next.outcome!==before?.outcome){
      duck();
      const survivor=next.outcome==='survivor';
      void play(survivor?'immersion/lockdown_green':'lockdown_alarm','interface',.58,null,survivor?1:.91,true,false);
    }
    if(next?.phase!=='active'||before?.phase!=='active')return;
    const me=next.me,prior=before.me;
    if(!me||!prior)return;
    if(me.flash!==prior.flash&&me.inventory&&prior.inventory)void play('immersion/flash_click','character',.35);
    if(me.hp<prior.hp){duck();void play('immersion/breath','character',.48,null,me.hp===0?.74:1,true);}
    if(me.lastChance&&!prior.lastChance||me.hp>prior.hp)void play('heal','character',.38);
    if(me.inventory?.filter(Boolean).length>prior.inventory?.filter(Boolean).length)void play('item_pickup','interface',.35);
    if(me.messages?.at(-1)?.id!==prior.messages?.at(-1)?.id&&me.messages?.at(-1)?.text.startsWith('Walkie ·')){
      void play('immersion/flash_click','communication',.40,null,.79,true,false);
    }
    if(me.action?.start!==prior.action?.start&&actionCues[me.action?.kind]){
      void play(actionCues[me.action.kind],'character',.42);
    }
  }
  function machine(id,source,generator,blackout,now){
    const at=position(source,15);
    const before=watched.get(id);
    const repairing=generator.progress>0&&!generator.online&&(generator.progress>(before?.progress??generator.progress)+.00001||
      now<(before?.repairUntil??0));
    let repairUntil=before?.repairUntil??0;
    if(!generator.online&&generator.progress>(before?.progress??generator.progress)+.00001)repairUntil=now+.5;
    watched.set(id,{...generator,repairUntil});
    if(before&&at.gain>.015){
      if(generator.online&&!before.online){
        duck();void play('generator_start','machinery',.9,at,1,true);
        void play('electrical_discharge','machinery',.36,at,1.1,true);
      }else if(before.online&&!generator.online){
        duck();void play('immersion/power_decay','machinery',.85,at,.93,true);
      }else if(!before.protected&&generator.protected)void play('immersion/relay','machinery',.50,at);
    }
    loop(generateId('motor',id),'generator_motor','machinery',generator.online?(blackout?.27:.73):0,at);
    loop(generateId('repair',id),'immersion/repair_loop','machinery',repairing?.40:0,at);
  }
  function setMenu(active, layer){
    if(menuActive===active&&menuLayer===layer)return;
    menuActive=active;menuLayer=layer;
    if(active)nextMenuAccent=(ctx?.currentTime??0)+12;
  }
  function menuCue(){
    if(menuActive)void play('immersion/relay','interface',.095,null,1.22,false,false);
  }
  function menuMix(now){
    loop('menu:air','ventilation','ambience',menuActive?.14:0);
    loop('menu:electric','electrical_hum','ambience',menuActive?.07:0);
    loop('menu:surveillance','ventilation','ambience',menuActive&&menuLayer==='ventilation'?.055:0);
    loop('menu:blackout','electrical_hum','machinery',menuActive&&menuLayer==='electrical_hum'?.055:0);
    if(menuActive&&now>=nextMenuAccent){
      nextMenuAccent=now+17+Math.random()*25;
      const accent=Math.random()<.5?'distant_metal_clank':'immersion/relay';
      void play(accent,'ambience',.07,null,.83+Math.random()*.22,false,false);
    }
  }
  function update(next,heading,world,panel){
    state=next;listener=next?.me?.inventory?next.me:null;yaw=heading;geometry=world;
    if(ctx?.state!=='running'||document.hidden)return;
    const began=performance.now(),now=ctx.currentTime;
    if(!state?.me?.paranoia)nextParanoia=0;
    else if(now>=nextParanoia){
      nextParanoia=now+(state.me.paranoiaInterval??8);
      void play('immersion/paranoia','interface',.37,null,1,true,false);
    }
    if(duckUntil&&now>=duckUntil){duckUntil=0;smooth(duckGain.gain,1,.55);}
    menuMix(now);
    const mix=scoreLevels(state,panel);
    STEMS.forEach((id,i)=>loop(generateId('score',id),'immersion/stem_'+id,'music',mix[i],null,true));
    const profile=acousticProfile(listener,state);
    if(profile){
      const {room,level,wet:send,delay,energized}=profile;
      smooth(wet.gain,send*(options.profile==='night'?.28:.52),.38);
      smooth(echo.delayTime,delay,.44);
      loop('room:'+room,'immersion/room_'+room,'ambience',level*((state.blackout?!listener.illuminated:state.lighting===3)?.53:1));
      if(previous?.room&&previous.room!==room)loop('room:'+previous.room,'','ambience',0);
      const motor=room==='workshop'?'workshop_machinery':room==='underbelly'?'ventilation':'electrical_hum';
      loop('room-machinery:'+room,motor,'machinery',energized?(roomsWithFans.has(room)?.21:.10):0);
      if(previous?.room&&previous.room!==room)loop('room-machinery:'+previous.room,'','machinery',0);
      if(previous?.room===room&&previous.energized!==energized)void play(energized?'immersion/relay':'immersion/power_decay','machinery',.20,null,1);
      if(room==='underbelly'&&now>nextTexture){
        nextTexture=now+24;
        if(previous?.room===room)void play('distant_metal_clank','ambience',.20,{gain:1,pan:-.18,cutoff:920},.83);
      }
      for(const [id,source] of GENERATOR_SOURCES){
        if(state.generators?.[id])machine(id,source,state.generators[id],!state.blackout&&state.lighting===3,state.now);
      }
      const burning=state.loot?.find(c=>c.burn&&state.now-c.burn<12&&c.id);
      const box=burning&&LOOT.find(item=>item.id===burning.id);
      loop('fire','fire_combustion','effects',box ? .37:0,box?position(box,10):null);
      loop('breathing','immersion/strain_loop','character',listener.hp===1?.16:listener.health==='DOWN'?.24:0);
    }
    for(const [id,entry] of loops){
      if(!profile&&!id.startsWith('score:')&&!id.startsWith('menu:')&&entry.off===null)loop(id,'','ambience',0);
      if(entry.off!==null&&entry.off<=now){dispose(entry);loops.delete(id);}
    }
    previous=profile;
    trimBuffers();
    lastMixMs=performance.now()-began;mixTotal+=lastMixMs;mixes++;
  }
  document.addEventListener('visibilitychange',()=>{
    if(!ctx)return;
    if(document.hidden){
      generation++;
      for(const voice of voices)stopVoice(voice);
      void ctx.suspend().catch(()=>{});
    }else void unlock();
  });
  return {unlock,apply,update,event,own,footstep,setMenu,menuCue,
    get options(){return options;},
    stats(){return {context:ctx?.state??'locked',menuActive,menuLoops:[...loops.keys()].filter(id=>id.startsWith('menu:')).length,loops:loops.size,voices:voices.filter(voice=>voice.source).length,voicesPeak,
      pending,decodedBytes:pcmBytes,peakDecodedBytes:peakBytes,decodedBuffers:loads,meanLoadAndDecodeMs:loadMs/Math.max(1,loads),
      mixSamples:mixes,meanMixMs:mixTotal/Math.max(1,mixes),lastMixMs};},
    captureAudio(){
      if(!ctx||!ctx.createMediaStreamDestination)return null;
      monitor??=ctx.createMediaStreamDestination();
      limiter.connect(monitor);
      return monitor.stream;
    },
    stopCapture(){if(monitor){limiter.disconnect(monitor);monitor=null;}},
  };
}
