const bindings = ['1','2','3','4','5'];
const labels = ['ITEM','SKILL 1','SKILL 2','FLASHLIGHT','PASSIVE'];
const symbols = ['◇','✦','✧','◉','◆'];
const directions = new Set(['ground','direction']);
const items = {
  tiltJuice:'Refill stamina and end movement exhaustion.',
  healthPack:'Restore 1 HP to yourself or an injured player in reach.',
  flashlight:'Toggle the flashlight.',
  lockpick:'Use through the nearby Lockpick interaction.',
  walkie:'Send a message to Walkie holders.',
  notepad:'Leave an anonymous note here.',
  antidote:'Remove ØVERDØSE and its linked exhaustion.',
};
const immediateItems = ['tiltJuice','healthPack','flashlight','antidote'];
const nearTarget = (targets, aim) => {
  if (!aim) return targets[0];
  return targets.reduce((pick,target) => {
    if (!Number.isFinite(target.x)) return pick ?? target;
    const distance = Math.hypot(target.x-aim.x,target.z-aim.z);
    return !pick || !Number.isFinite(pick.x) || distance<Math.hypot(pick.x-aim.x,pick.z-aim.z) ? target : pick;
  },null);
};
const inactive = me => me.hp<=0||me.carried||['STUNNED','SHOOK','CRIPPLED'].some(key=>me.status?.[key]);
const text = (node, value) => { if(node.textContent!==value)node.textContent=value; };

export function combatHud(root,{ getState,getAim,dragAim,preview,command,notify,openItems,enabled }) {
  function el(tag,role,value) {
    const child=document.createElement(tag);
    child.className=role;
    if(value)child.textContent=value;
    return child;
  }

  function slots(state) {
    const me=state?.me;
    if(!me?.inventory)return [];
    const killer=me.role==='Killer';
    const [passive,first,second]=me.kit??[];
    const held=me.inventory[me.selected];
    const item=held?{id:'item',label:held.label,text:items[held.type],held,charges:held.uses??1}:null;
    const attack=killer&&(me.basicAttack||state.outcome)?{
      id:'attack',label:first?.label??me.basicAttack?.label??'Killer attack',
      target:'direction',text:first?.text??'Strike in your aim direction.',
      icon:first?.icon,until:me.cooldowns.attack??0,cooldownSeconds:me.basicAttack?.cooldown,active:Boolean(me.attack),
    }:null;
    const flash=me.flashlightEquipped||me.inventory.some(item=>item?.type==='flashlight')?
      {id:'flash',label:me.flash?'On':me.flashOn?'On · blocked':'Off',text:'Toggle your flashlight. Blindness can interrupt the beam.',active:me.flash}:null;
    return [item,killer?second:first,killer?attack:second,flash,passive];
  }

  function condition(card,me,now) {
    if(!card)return 'Unavailable';
    if(card.target==='passive')return card.active?'Passive active':'Passive · always equipped';
    if((card.until??0)>now)return 'Cooling down';
    if(inactive(me))return 'Unavailable in your current state';
    if(card.charges===0)return 'No charges available';
    if(me.fakeDown&&card.id!=='playDead')return 'Get up before casting';
    if(me.crouch&&!['bunnyHop','hareTrigger'].includes(card.id))return 'Release crouch first';
    if(card.hold&&!me.crouch.stacks)return 'Build a crouch stack first';
    if(card.reason)return card.reason;
    if(card.targets&&!card.targets.length)return 'No eligible target';
    if(card.active&&card.id==='attack')return 'Attack in progress';
    if(!['item','flash','attack'].includes(card.id)&&(me.attack||me.action))return 'Finish or cancel the current action';
    return '';
  }

  function activate(index,aim=getAim(index),touch=false) {
    if(!enabled())return;
    const state=getState(),me=state?.me,card=slots(state)[index];
    if(!me)return;
    if(card?.target==='passive')return;
    const blocked=condition(card,me,state.now);
    if(blocked){ notify(blocked); return; }
    if(card.id==='item'){
      if(!immediateItems.includes(card.held.type)){openItems();return;}
      if(card.held.type==='healthPack'&&me.hp!==1){
        const eligible=(state.contacts??[]).filter(contact=>contact.act==='use'&&contact.slot===me.selected);
        if(!eligible.length){notify('No injured player in reach');return;}
        const target=nearTarget(eligible.map(contact=>({...state.actors.find(actor=>actor.id===contact.target),...contact})),aim);
        command(target);
      }else command({act:'use'});
    }else if(card.id==='flash')command({act:'flash'});
    else if(card.id==='attack')command({act:'attack',yaw:aim?.yaw});
    else{
      const request={act:'kit',id:card.id};
      if(card.targets){
        // The projected target list contains only candidates visible or known to this player.
        const target=aim?.target ? card.targets.find(t=>t.id===aim.target):nearTarget(card.targets,aim);
        if(!target){notify('No eligible target');return;}
        request.target=target.id;
      }else if(directions.has(card.target)&&!(card.id==='bunnyHop'&&!card.hold)){
        const direction=aim?.yaw??me.aim??me.facing;
        const range=card.range;
        if(Number.isFinite(range)&&Number.isFinite(direction)){
          const aimedDistance=aim?.point?Math.hypot(aim.x-me.x,aim.z-me.z):Infinity;
          const usePoint=card.target==='ground'&&aim?.point&&!aim.dragged;
          if(usePoint&&aimedDistance>range+.05&&!touch){notify('Aim within range');return;}
          const reach=usePoint?Math.min(range,aimedDistance):range*(card.target==='ground'?(aim?.reach??.99):.99);
          const yaw=usePoint?Math.atan2(aim.x-me.x,aim.z-me.z):direction;
          request.position={x:me.x+Math.sin(yaw)*reach,z:me.z+Math.cos(yaw)*reach};
        }
      }
      command(request);
    }
    controls[index].button.animate([{filter:'brightness(1.42)'},{filter:'brightness(1)'}],{duration:220});
  }

  const controls=labels.map((label,index)=>{
    const slot=el('div','hud-slot'),button=el('button','hud-control');
    button.type='button';button.setAttribute('aria-keyshortcuts',bindings[index]);
    const icon=el('span','hud-slot-icon',symbols[index]);icon.setAttribute('aria-hidden','true');
    const title=el('span','hud-slot-label',label),name=el('span','hud-slot-name');
    const key=el('kbd','hud-binding',bindings[index]),badge=el('span','hud-count'),sweep=el('span','hud-sweep');
    const tooltip=el('div','hud-tooltip'),tipName=el('strong',''),tipText=el('span',''),tipState=el('small','');
    tooltip.id='combat-tip-'+index;tooltip.setAttribute('role','tooltip');button.setAttribute('aria-describedby',tooltip.id);
    tooltip.append(tipName,tipText,tipState);
    button.append(sweep,icon,title,name,key,badge);
    slot.append(button,tooltip);root.append(slot);
    let touch, suppressUntil=0;
    button.onclick=()=>{if(performance.now()>suppressUntil)activate(index);};
    function finish(event,cast) {
      if(!touch||touch.id!==event.pointerId)return;
      const {timer,x,y,dragged,held}=touch;
      touch=null;clearTimeout(timer);preview(null);
      suppressUntil=performance.now()+500;
      if(cast&&!held)activate(index,dragged?dragAim(event.clientX-x,event.clientY-y):getAim(index),true);
    }
    button.addEventListener('pointerdown',event=>{
      if(event.pointerType!=='touch'||touch)return;
      event.preventDefault();button.setPointerCapture(event.pointerId);
      touch={id:event.pointerId,x:event.clientX,y:event.clientY,held:false,dragged:false,timer:setTimeout(()=>{
        if(!touch)return;
        touch.held=true;slot.dataset.tooltip='';button.focus({preventScroll:true});
      },450)};
    });
    button.addEventListener('pointermove',event=>{
      if(!touch||event.pointerId!==touch.id||touch.held)return;
      const dx=event.clientX-touch.x,dy=event.clientY-touch.y;
      if(!touch.dragged&&Math.hypot(dx,dy)<12)return;
      clearTimeout(touch.timer);touch.dragged=true;
      if(directions.has(slots(getState())[index]?.target))preview({x:touch.x,y:touch.y,dx,dy});
    });
    button.addEventListener('pointerup',event=>{
      if(touch?.dragged&&!directions.has(slots(getState())[index]?.target))finish(event,false);
      else finish(event,true);
    });
    for(const type of ['pointercancel','lostpointercapture'])button.addEventListener(type,event=>finish(event,false));
    return {slot,button,icon,title,name,badge,sweep,tipName,tipText,tipState};
  });
  document.addEventListener('pointerdown',e=>{
    for(const {slot} of controls)if(!slot.contains(e.target))delete slot.dataset.tooltip;
  });
  return { activate,targets(index){return slots(getState())[index]?.targets??[];},render(state,now,color){
    const cards=slots(state);
    root.style.setProperty('--degen-accent',color);
    controls.forEach((control,index)=>{
      const card=cards[index],me=state.me;
      const label=index===2&&me.role==='Killer'?'KILLER ATTACK':labels[index];
      const remaining=Math.max(0,(card?.until??0)-now);
      const unavailable=condition(card,me,now);
      const name=card?.label??(index===0?'Empty':'Unavailable');
      text(control.title,label);text(control.name,name);
      text(control.tipName,name);
      text(control.tipText,card?.text??(index===0?'Pick up an item in HQ.':'No ability assigned.'));
      text(control.badge,remaining?String(Math.ceil(remaining)):card?.charges!=null?'×'+card.charges:'');
      const targetHint=card?.targets?'Requires an eligible '+card.target.replaceAll('-',' '):
        directions.has(card?.target)?'Aim before casting':'';
      text(control.tipState,[remaining?'Ready in '+Math.ceil(remaining)+'s':unavailable||targetHint,
        card?.cooldownSeconds?'Cooldown '+Math.round(card.cooldownSeconds)+'s':''].filter(Boolean).join(' · '));
      if(card?.icon){
        const iconURL='url("'+new URL(import.meta.env.BASE_URL+'assets/'+card.icon,location.origin)+'")';
        control.icon.style.backgroundImage=iconURL;text(control.icon,'');
      }else{
        if(control.icon.style.backgroundImage)control.icon.style.backgroundImage='';
        text(control.icon,index===2&&me.role==='Killer'?'⚔':symbols[index]);
      }
      control.sweep.style.setProperty('--remaining',String(Math.min(1,remaining/Math.max(1,card?.cooldownSeconds??remaining))));
      control.button.setAttribute('aria-label',label+' · '+name);
      control.button.setAttribute('aria-disabled',String(Boolean(unavailable)));
      if(index===3)control.button.setAttribute('aria-pressed',String(Boolean(me.flashOn??me.flash)));
      control.slot.classList.toggle('cooling',remaining>0);
      control.slot.classList.toggle('active',Boolean(card?.active));
      control.slot.classList.toggle('ready',!unavailable);
    });
  }};
}
