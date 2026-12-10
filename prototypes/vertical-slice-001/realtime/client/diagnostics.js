export function frameMeter(){
  const capacity=240;
  const interval=new Float32Array(capacity),cpu=new Float32Array(capacity);
  let samples=0,write=0,last=0;
  return {
    sample(delta,work){
      if(delta<1)return;
      interval[write]=Math.min(delta,1500);
      cpu[write]=work;
      samples=Math.min(samples+1,capacity);
      write=(write+1)%capacity;
      last=delta;
    },
    recent(limit=capacity){
      const n=Math.min(samples,limit);
      return Array.from({length:n},(_,i)=>interval[(write-n+i+capacity)%capacity]);
    },
    summary(){
      const history=this.recent();
      if(!history.length)return {average:0,low:0,cpu:0,fps:0,history};
      const sorted=[...history].sort((a,b)=>a-b);
      const worst=sorted.slice(-Math.max(1,Math.ceil(sorted.length*.01)));
      const mean=source=>source.reduce((a,b)=>a+b,0)/source.length;
      return {average:1000/mean(history),low:1000/mean(worst),cpu:mean(cpu.subarray(0,samples)),
        fps:1000/last,history};
    },
    reset(){samples=0;write=0;last=0;},
  };
}

export function webglTimers(gl){
  const extension=gl?.getExtension('EXT_disjoint_timer_query_webgl2');
  let current,last=null,frame=0;
  const pending=[];
  function clear(){
    if(!extension)return;
    if(current){gl.endQuery(extension.TIME_ELAPSED_EXT);gl.deleteQuery(current);current=undefined;}
    for(const query of pending)gl.deleteQuery(query);
    pending.length=0;last=null;
  }
  return {
    begin(){
      if(!extension||gl.isContextLost())return;
      if(gl.getParameter(extension.GPU_DISJOINT_EXT)){clear();return;}
      while(pending.length&&gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){
        const query=pending.shift();
        last=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
        gl.deleteQuery(query);
      }
      if(++frame%8===0&&pending.length<4){
        current=gl.createQuery();
        if(current)gl.beginQuery(extension.TIME_ELAPSED_EXT,current);
      }
    },
    end(){if(current){gl.endQuery(extension.TIME_ELAPSED_EXT);pending.push(current);current=undefined;}},
    clear,
    get value(){return last;},
  };
}

export function drawFrameGraph(canvas,history,target){
  const ctx=canvas.getContext('2d');
  const {width,height}=canvas;
  ctx.clearRect(0,0,width,height);
  if(history.length<2)return;
  const values=history.slice(-96);
  const ceiling=Math.max(target*2,Math.min(200,Math.max(...values)));
  const y=v=>height-1-Math.min(v,ceiling)/ceiling*(height-2);
  ctx.strokeStyle='#976f44';ctx.beginPath();ctx.moveTo(0,y(target));ctx.lineTo(width,y(target));ctx.stroke();
  ctx.strokeStyle='#d9c5a0';ctx.beginPath();
  values.forEach((v,i)=>{const x=i*(width-1)/(values.length-1);if(i)ctx.lineTo(x,y(v));else ctx.moveTo(x,y(v));});
  ctx.stroke();
}
