export const PRESETS={
  low:{scale:.72,dpr:1,fps:30,shadow:'off',reflections:'matte',particles:'low',detail:'reduced',textures:'reduced',surfaces:'low',haze:'off',grade:'off',adaptive:true},
  performance:{scale:.82,dpr:1,fps:0,shadow:'off',reflections:'matte',particles:'low',detail:'reduced',textures:'standard',surfaces:'medium',haze:'off',grade:'off',adaptive:true},
  medium:{scale:.90,dpr:1,fps:0,shadow:'standard',reflections:'standard',particles:'standard',detail:'high',textures:'standard',surfaces:'medium',haze:'off',grade:'off'},
  high:{scale:1,dpr:1.25,fps:0,shadow:'standard',reflections:'standard',particles:'standard',detail:'high',textures:'standard',surfaces:'high',haze:'light',grade:'off'},
  ultra:{scale:1,dpr:2,fps:0,shadow:'high',reflections:'high',particles:'high',detail:'high',textures:'compressed',surfaces:'ultra',haze:'full',grade:'cinema'},
  auto:{scale:.86,dpr:1.25,fps:0,shadow:'standard',reflections:'standard',particles:'standard',detail:'high',textures:'standard',surfaces:'medium',haze:'off',grade:'off',adaptive:true},
};
const legacy={compatibility:'low',standard:'medium',balanced:'medium'};
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const finite=(value,fallback)=>Number.isFinite(value)?value:fallback;
const permits=(value,options,fallback)=>options.includes(value)?value:fallback;
export const normalizePreset=name=>Object.hasOwn(legacy,name)?legacy[name]:Object.hasOwn(PRESETS,name)||name==='custom'?name:'auto';
export function graphicsOptions({preset='auto',...overrides}={}){
  preset=normalizePreset(preset);
  const base=PRESETS[preset]??PRESETS.medium;
  const options={preset,...base,...overrides};
  options.scale=clamp(finite(options.scale,base.scale),.5,1.25);
  options.dpr=clamp(finite(options.dpr,base.dpr),.75,3);
  options.fps=permits(options.fps,[0,30,45,60,90,120,144,165,240],base.fps);
  options.shadow=permits(options.shadow,['off','standard','high'],base.shadow);
  options.reflections=permits(options.reflections,['matte','standard','high'],base.reflections);
  options.particles=permits(options.particles,['low','standard','high'],base.particles);
  options.detail=permits(options.detail,['reduced','high'],base.detail);
  options.textures=permits(options.textures,['reduced','standard','compressed'],base.textures);
  options.surfaces=permits(options.surfaces,['low','medium','high','ultra'],base.surfaces);
  options.haze=permits(options.haze,['off','light','full'],base.haze);
  options.grade=permits(options.grade,['off','cinema'],base.grade);
  options.adaptive=typeof options.adaptive==='boolean'?options.adaptive:!!base.adaptive;
  return options;
}

export function adaptiveResolution(){
  let scale=PRESETS.auto.scale, stable=0,lastCheck=0;
  function reset(at,value){
    scale=value;stable=0;lastCheck=at;
    return scale;
  }
  function update(at,intervals,cap=0,maxScale=1){
    if(at-lastCheck<2500||intervals.length<8)return scale;
    lastCheck=at;
    const sorted=intervals.slice().sort((a,b)=>a-b);
    const upper=sorted[Math.ceil(sorted.length*.85)-1];
    const target=1000/Math.min(cap||60,120);
    if(upper>target*1.24){
      stable=0;
      scale=clamp(scale-(upper>target*1.9?.105:.05),.50,maxScale);
    }else if(upper<target*1.08&&intervals.length>=24){
      if(++stable===4){scale=clamp(scale+.05,.50,maxScale);stable=0;}
    }else stable=0;
    return scale;
  }
  return {reset,update};
}

// Keep a requested cap aligned to available display frames without letting catch-up bursts render twice.
export function renderClock(){
  let previous,target,cap;
  function next(now,fps=0){
    if(cap!==fps){cap=fps;target=now;previous=undefined;}
    const interval=fps?1000/fps:0;
    if(interval&&now+.2<target)return null;
    const elapsed=previous===undefined?0:now-previous;
    previous=now;
    target=interval?Math.max(target+interval,now+Math.min(interval*.28,2)):now;
    return elapsed;
  }
  return {next,reset(){previous=undefined;target=0;}};
}

// Allow for display cadence and timestamp jitter around the nominal 33.3 ms frame.
export const PLAYABLE_30={targetMs:1000/30,minFps:29.5,maxP95Ms:35,maxP99Ms:50};
export function playable30({fps,p95Ms,p99Ms}){
  return Number.isFinite(fps)&&Number.isFinite(p95Ms)&&Number.isFinite(p99Ms)&&
    fps>=PLAYABLE_30.minFps&&p95Ms<=PLAYABLE_30.maxP95Ms&&p99Ms<=PLAYABLE_30.maxP99Ms;
}
