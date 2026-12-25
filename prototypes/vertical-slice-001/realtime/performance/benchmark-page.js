import { renderer } from '../client/render.js';
import { fixture } from './frame-fixtures.js';

const settings=new URLSearchParams(location.search);
const api=settings.get('api')||'webgl';
const quality=settings.get('quality')||'standard';
const started=performance.now();
const adapterPath='./webgpu-adapter.js';
const createEngine=api==='webgpu'?(await import(/* @vite-ignore */ adapterPath)).createEngine:undefined;
const rosterModels=settings.get('rigs')==='roster';
const view=await renderer(document.querySelector('#world'),{createEngine,benchmark:true,rosterModels,artStudio:settings.get('art')!=='0',
  initial:{preset:settings.get('portable')==='1'?'low':quality},characterLod:settings.get('lod')||'lod2',flashBudget:Number(settings.get('flashBudget')||1)});
const initializationMs=performance.now()-started;
view.preset(quality);
view.settings?.({preset:quality,fixed:true,scale:Number(settings.get('scale')||1),dpr:1,fps:0,...(settings.has('shadow')?{shadow:settings.get('shadow')}:{}),particles:quality==='low'?'low':quality==='high'?'high':'standard'});
const canvas=document.querySelector('canvas');
const gl=api==='webgl'?canvas.getContext('webgl2'):null;
const info=gl?.getExtension('WEBGL_debug_renderer_info');
const gpuTimer=gl?.getExtension('EXT_disjoint_timer_query_webgl2');
const adapter=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):view.adapter??null;
const webgpuProbe=async()=>{
  try{
    const a=await navigator.gpu?.requestAdapter();
    return a?{available:true,info:a.info?.architecture,description:a.info?.description,fallback:a.info?.isFallbackAdapter}:{available:false,hasApi:!!navigator.gpu};
  }catch(error){return {available:false,error:error.message};}
};
function summarize(values){
  const ordered=[...values].sort((a,b)=>a-b);
  if(!ordered.length)return null;
  const pick=p=>ordered[Math.min(ordered.length-1,Math.ceil(p*ordered.length)-1)];
  const worst=ordered.slice(-Math.max(1,Math.ceil(ordered.length*.01)));
  return {samples:ordered.length,mean:ordered.reduce((sum,n)=>sum+n,0)/ordered.length,
    p50:pick(.5),p95:pick(.95),p99:pick(.99),max:ordered.at(-1),worstOnePercent:worst.reduce((sum,n)=>sum+n,0)/worst.length};
}
const wait=()=>new Promise(resolve=>requestAnimationFrame(resolve));
window.bench={
  adapter,api,initializationMs,probe:webgpuProbe,resourceBudget:()=>view.resourceBudget?.(),
  async capture(scenario,tick=0){
    const state=fixture(scenario,4)(tick);
    const start=performance.now();
    const step=scenario.startsWith('hq-room-')?1:1/30;
    let current;
    do{
      await wait();
      current=view.render(state,null,step,1/30);
    }while(performance.now()-start<2500||rosterModels&&current.actorRigs<Math.min(4,(state.me?1:0)+state.actors.length)&&performance.now()-start<15000);
    if(view.materialReadiness){
      await view.materialReadiness();
      await wait();
      current=view.render(state,null,step,1/30);
    }
    return current;
  },
  async recycle(count=3){
    const sample=fixture('casino-6');
    const cycles=[];
    for(let cycle=0;cycle<count;cycle++){
      const started=performance.now(),state=sample(0);
      let active;
      do{
        await wait();
        active=view.render(state,null,1/60);
      }while(rosterModels&&active.actorRigs!==6&&performance.now()-started<60000);
      const resident=view.resourceBudget();
      view.releaseMatch?.();
      await wait();
      const cleared=view.render(null,null,1/60);
      cycles.push({actors:active.actors,rigs:active.actorRigs,geometryBytes:resident.geometryBytes,
        releasedActors:cleared.actors,releasedGeometryBytes:view.resourceBudget().geometryBytes,
        gpuTextures:cleared.textures,gpuGeometries:cleared.geometries});
    }
    return cycles;
  },
  async run(scenario,measureMs=2750,warmMs=3200){
    const requested=scenario==='empty'?0:Number(scenario.match(/^casino-(\d+)$/)?.[1]||6);
    const sample=fixture(scenario,requested);
    const initial=sample(0),count=(initial.me?1:0)+initial.actors.length;
    const frames=[],cpu=[],gpu=[],pending=[],calls=[],triangles=[],regions=[],sections={},memory=[];
    const start=await wait();
    let previous=start,metrics,memoryAt=start;
    while(previous-start<measureMs+warmMs){
      const frame=await wait();
      const delta=frame-previous;
      previous=frame;
      if(delta<=0)continue;
      const measured=frame-start>warmMs;
      let q;
      if(gl&&gpuTimer&&measured&&pending.length<5){
        q=gl.createQuery();gl.beginQuery(gpuTimer.TIME_ELAPSED_EXT,q);
      }
      const began=performance.now();
      metrics=view.render(sample((frame-start)/1000),null,Math.min(.12,delta/1000));
      const cost=performance.now()-began;
      if(q){gl.endQuery(gpuTimer.TIME_ELAPSED_EXT);pending.push(q);}
      if(gl&&gpuTimer){
        while(pending.length&&gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){
          const entry=pending.shift();
          if(!gl.getParameter(gpuTimer.GPU_DISJOINT_EXT))gpu.push(gl.getQueryParameter(entry,gl.QUERY_RESULT)/1e6);
          gl.deleteQuery(entry);
        }
      }
      if(measured){
        frames.push(delta);cpu.push(cost);calls.push(metrics.calls);triangles.push(metrics.triangles);
        if(Number.isFinite(metrics.regions))regions.push(metrics.regions);
        if(frame-memoryAt>15000){
          memoryAt=frame;
          memory.push({elapsedSeconds:(frame-start)/1000,heapBytes:performance.memory?.usedJSHeapSize,
            gpuTextureObjects:metrics.textures,gpuGeometryObjects:metrics.geometries,shaderPrograms:metrics.programs});
        }
        for(const [key,ms] of Object.entries(metrics.sections??{}))(sections[key]??=[]).push(ms);
      }
    }
    pending.forEach(query=>gl.deleteQuery(query));
    const intervals=summarize(frames);
    const riggedActors=metrics.actorRigs??Array.from({length:count},(_,i)=>view.characterRig('actor-'+i)).filter(Boolean).length;
    return {scenario,count,riggedActors,intervals,fps:1000/intervals.mean,onePercentLow:1000/intervals.worstOnePercent,
      renderCpuMs:summarize(cpu),gpuMs:summarize(gpu),regions:summarize(regions),
      calls:summarize(calls),triangles:summarize(triangles),memory,
      sections:Object.fromEntries(Object.entries(sections).map(([k,v])=>[k,summarize(v)])),
      details:metrics,heapBytes:performance.memory?.usedJSHeapSize};
  },
};
