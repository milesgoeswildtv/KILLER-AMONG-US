const keyActions = {
  KeyE:'interact', KeyF:'flash', KeyQ:'ability', KeyR:'killer', KeyZ:'left', KeyC:'right',
  Digit1:'slot0', Digit2:'slot1', Digit3:'slot2', Digit4:'slot3', Escape:'settings', F3:'diagnostics',
};
const arrows=['ArrowUp','ArrowLeft','ArrowDown','ArrowRight'];
const layouts={wasd:['KeyW','KeyA','KeyS','KeyD'],zqsd:['KeyZ','KeyQ','KeyS','KeyD']};

function bindHold(control,update,reset) {
  let pointerId=null,touchId=null;
  const nativeTouch='ontouchstart' in window;
  function release() {
    const captured=pointerId;
    pointerId=touchId=null;
    if(captured!==null&&control.hasPointerCapture(captured))control.releasePointerCapture(captured);
    reset();
  }

  control.addEventListener('pointerdown',event=>{
    if(event.pointerType==='touch'&&nativeTouch)return;
    if(event.button!==0||pointerId!==null||touchId!==null)return;
    event.preventDefault();
    pointerId=event.pointerId;
    control.setPointerCapture(pointerId);
    update(event);
  });
  control.addEventListener('pointermove',event=>{if(event.pointerId===pointerId)update(event);});
  for(const type of ['pointerup','pointercancel','lostpointercapture']){
    control.addEventListener(type,event=>{if(event.pointerId===pointerId)release();});
  }

  // Cancel scrolling on the native touch event as well as declaring touch-action in CSS.
  // Touch events keep their original target when the finger leaves the control.
  const trackedTouch=event=>Array.from(event.changedTouches).find(touch=>touch.identifier===touchId);
  control.addEventListener('touchstart',event=>{
    if(event.cancelable)event.preventDefault();
    const touch=event.changedTouches[0];
    if(!touch||touchId!==null||pointerId!==null)return;
    touchId=touch.identifier;
    update(touch);
  },{passive:false});
  control.addEventListener('touchmove',event=>{
    const touch=trackedTouch(event);
    if(!touch)return;
    if(event.cancelable)event.preventDefault();
    update(touch);
  },{passive:false});
  for(const type of ['touchend','touchcancel']){
    control.addEventListener(type,event=>{if(trackedTouch(event))release();});
  }
  return release;
}

export function makeInput(dispatch) {
  const held = new Set(), analog = { x:0, y:0, sprint:false, deadzone:.13 };
  const joystick=document.querySelector('#joystick'), stick=document.querySelector('#stick'), sprint=document.querySelector('#touch-sprint');
  let aimId=null,aim=null,layout='wasd';
  const field=document.querySelector('#world');
  const setAim=e=>{aim={x:e.clientX,y:e.clientY};};
  field.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch'&&e.button!==2)return;
    if(aimId!==null)return;
    e.preventDefault();aimId=e.pointerId;field.setPointerCapture(aimId);setAim(e);
  });
  field.addEventListener('pointermove',e=>{if(e.pointerId===aimId)setAim(e);});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])field.addEventListener(type,e=>{
    if(e.pointerId===aimId){aimId=null;aim=null;}
  });
  function clear() {
    held.clear();
    releaseStick();
    releaseSprint();
    aimId=null;aim=null;
  }
  window.addEventListener('keydown',e=>{
    if (e.target.matches('select,input,textarea') && e.code!=='Escape') return;
    const sprintKey=e.code==='ShiftLeft'||e.code==='ShiftRight';
    const moves=sprintKey||arrows.includes(e.code)||layouts[layout].includes(e.code);
    let action=keyActions[e.code];
    if(layout==='zqsd'){
      if(e.code==='KeyQ'||e.code==='KeyZ')action=null;
      if(e.code==='KeyX')action='ability';
      if(e.code==='KeyA')action='left';
    }
    if(moves||action)e.preventDefault();
    if(moves){
      held.add(e.code);
      if(!e.repeat&&!sprintKey)dispatch('moveIntent');
    }
    if(!e.repeat&&action)dispatch(action);
  });
  window.addEventListener('keyup',e=>held.delete(e.code));
  window.addEventListener('blur',clear);
  document.addEventListener('visibilitychange',clear);
  function move(e) {
    const bounds=joystick.getBoundingClientRect(), range=bounds.width*.32;
    let x=(e.clientX-bounds.left-bounds.width/2)/range, y=(bounds.top+bounds.height/2-e.clientY)/range;
    const length=Math.hypot(x,y), capped=Math.min(length,1);
    if(length>1){x/=length;y/=length;}
    stick.style.transform=`translate(${x*range}px,${-y*range}px)`;
    const post=Math.max(0,(capped-analog.deadzone)/(1-analog.deadzone));
    analog.x=capped?x/capped*post:0;
    analog.y=capped?y/capped*post:0;
    if(post>.1)dispatch('moveIntent');
  }
  const releaseStick=bindHold(joystick,move,()=>{
    analog.x=analog.y=0;
    stick.style.transform='';
  });
  const releaseSprint=bindHold(sprint,()=>{
    analog.sprint=true; sprint.classList.add('on');
  },()=>{
    analog.sprint=false; sprint.classList.remove('on');
  });
  document.addEventListener('pointerdown',e=>{
    const button=e.target.closest('[data-act]');
    if(button&&e.pointerType==='touch'){
      e.preventDefault();
      dispatch(button.dataset.act);
    }
  });
  document.addEventListener('click',e=>{
    const button=e.target.closest('[data-act]');
    if(button&&e.pointerType!=='touch')dispatch(button.dataset.act);
  });
  document.addEventListener('contextmenu',e=>{if(e.target.closest('#app'))e.preventDefault();});
  document.addEventListener('gesturestart',e=>e.preventDefault(),{passive:false});
  const active=(...keys)=>keys.some(key=>held.has(key))?1:0;
  const sample={x:0,y:0,sprint:false};
  return {
    clear, analog, get aim(){return aim;},
    setLayout(next){layout=Object.hasOwn(layouts,next)?next:'wasd';clear();},
    sample(){
      const [front,left,back,right]=layouts[layout];
      sample.x=analog.x+active(right,'ArrowRight')-active(left,'ArrowLeft');
      sample.y=analog.y+active(front,'ArrowUp')-active(back,'ArrowDown');
      sample.sprint=analog.sprint||!!active('ShiftLeft','ShiftRight');
      return sample;
    },
  };
}
