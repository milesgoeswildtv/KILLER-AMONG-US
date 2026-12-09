const keyActions = {
  KeyE:'interact', KeyF:'flash', KeyQ:'ability', KeyR:'killer', KeyZ:'left', KeyC:'right',
  Digit1:'slot0', Digit2:'slot1', Digit3:'slot2', Digit4:'slot3', Escape:'settings', F3:'diagnostics',
};
const movement = new Set(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
export function makeInput(dispatch) {
  const held = new Set(), analog = { x:0, y:0, sprint:false, deadzone:.13 };
  const joystick=document.querySelector('#joystick'), stick=document.querySelector('#stick'), sprint=document.querySelector('#touch-sprint');
  let pointer = null, sprintPointer = null;
  function clear() {
    held.clear(); analog.x=analog.y=0; analog.sprint=false;
    pointer=null; sprintPointer=null;
    stick.style.transform=''; sprint.classList.remove('on');
  }
  window.addEventListener('keydown',e=>{
    if (e.target.matches('select,input,textarea') && e.code!=='Escape') return;
    if(movement.has(e.code)||e.code in keyActions)e.preventDefault();
    if(movement.has(e.code)){
      held.add(e.code);
      if(!e.repeat&&!e.code.startsWith('Shift'))dispatch('moveIntent');
    }
    if(!e.repeat&&keyActions[e.code])dispatch(keyActions[e.code]);
  });
  window.addEventListener('keyup',e=>held.delete(e.code));
  window.addEventListener('blur',clear);
  document.addEventListener('visibilitychange',clear);
  function move(e) {
    if(e.pointerId!==pointer)return;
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
  joystick.addEventListener('pointerdown',e=>{
    if(pointer!==null)return;
    e.preventDefault(); pointer=e.pointerId; joystick.setPointerCapture(pointer); move(e);
  });
  joystick.addEventListener('pointermove',move);
  for(const event of ['pointerup','pointercancel','lostpointercapture']){
    joystick.addEventListener(event,e=>{
      if(e.pointerId!==pointer)return;
      pointer=null; analog.x=analog.y=0; stick.style.transform='';
    });
    sprint.addEventListener(event,e=>{
      if(e.pointerId!==sprintPointer)return;
      sprintPointer=null; analog.sprint=false; sprint.classList.remove('on');
    });
  }
  sprint.addEventListener('pointerdown',e=>{
    if(sprintPointer!==null)return;
    e.preventDefault(); sprintPointer=e.pointerId; sprint.setPointerCapture(sprintPointer);
    analog.sprint=true; sprint.classList.add('on');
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
    clear, analog,
    sample(){
      sample.x=analog.x+active('KeyD','ArrowRight')-active('KeyA','ArrowLeft');
      sample.y=analog.y+active('KeyW','ArrowUp')-active('KeyS','ArrowDown');
      sample.sprint=analog.sprint||!!active('ShiftLeft','ShiftRight');
      return sample;
    },
  };
}
