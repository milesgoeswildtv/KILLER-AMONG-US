import { roleKey, rosterById } from '../shared/roster.js';
import { characterPortrait, frontEnd } from './after-dark/front.js';
import { graphicsOptions, normalizePreset, renderClock } from './graphics.js';
import { drawFrameGraph } from './diagnostics.js';
import { enablePackagePreparation } from './package-preparation.js';
import { makeInput } from '../../src/input.js';
import { audioOptions, makeAudio } from './audio.js';
import { BUSES } from './audio-design.js';
import { CAMERA_MAGNIFICATION, CAMERA_COMPARISONS } from './camera.js';
import { blocked, distance, stepSurface } from '../shared/world.js';
import { TRAPS, RULES } from '../shared/config.js';
import './style.css';
import './after-dark/style.css';
import { readyRoom } from './hq-room.js';
import './hq.css';

const $=selector=>document.querySelector(selector);
const base=import.meta.env.BASE_URL;
const api=endpoint=>(import.meta.env.VITE_LOCKDOWN_API_BASE||base+'api/')+endpoint;
const preferenceKey='lockdown-realtime-display-v1';
const tokenKey='lockdown-realtime-seat-v1';
const time=()=>performance.now()/1000;
const wallClock=()=>Date.now()/1000;
const isDev=new URLSearchParams(location.search).get('dev')==='1';
const cameraLab=isDev&&(import.meta.env.DEV||import.meta.env.VITE_LOCKDOWN_CAMERA_LAB==='1');
let token=sessionStorage.getItem(tokenKey),state=null,roster=[],predict=null,view=null,sampleMetrics={};
let account=null,lobbyAvailable=false,serviceConnected=false,joining=false,viewPromise;
let submittedSkill=null;
let queue=[],sending=false,failures=0,seq=0,clockOffset=0,noticeUntil=0;
let predictionWorld,networkMs=null,graphicsState='loading',graphicsStarted=0,clientWorkMs=0;
let lastHud=0,lastPhase=null,lastMatch=null,lastEvent=0,lastFoot=null,lastRoom=null,visiblePanel=null;
let renderedLobby='',roleBannerTimeout,armedKit=null;
const prefs={quality:'auto',brightness:1,side:false,touch:'auto',keyboard:'wasd',deadzone:.13,...readPreferences()};
function readPreferences(){
  try{return JSON.parse(localStorage.getItem(preferenceKey)||'{}')??{};}catch{return {};}
}
prefs.cinema={quality:'auto',animate:true,grain:true,effects:true,distortion:'subtle',motion:true,...prefs.cinema};
prefs.quality=normalizePreset(prefs.quality);
if(sessionStorage.getItem('lockdown-low-graphics-retry')){
  sessionStorage.removeItem('lockdown-low-graphics-retry');
  prefs.quality='low';
}
prefs.audio=audioOptions(prefs.audio);
let framing=CAMERA_MAGNIFICATION;
let graphics=graphicsOptions({preset:prefs.quality,...(prefs.quality==='custom'?prefs.custom:undefined)});
const clock=renderClock();
const save=()=>localStorage.setItem(preferenceKey,JSON.stringify(prefs));
const audio=makeAudio(prefs.audio);
const hq=readyRoom(()=>prefs.cinema.motion!==false);
window.addEventListener('pointerup',()=>{void audio.unlock();},{passive:true});
window.addEventListener('keydown',()=>{void audio.unlock();});
const hudStatus=$('#notification'),codeInput=$('#code');
const button=(label,fn,disabled=false)=>{
  const el=document.createElement('button');el.type='button';el.textContent=label;el.disabled=disabled;el.onclick=fn;return el;
};
const node=(tag,text,className)=>{
  const el=document.createElement(tag);if(text)el.textContent=text;if(className)el.className=className;return el;
};
const itemDetails={
  tiltJuice:'Refill stamina and end movement exhaustion.',
  healthPack:'Restore 1 HP to yourself or an injured player in reach.',
  flashlight:'Toggle your flashlight.',
  lockpick:'Open a closed service gate through its nearby Lockpick interaction.',
  walkie:'Send a message to other Walkie holders through the item panel.',
  notepad:'Leave an anonymous note here through the item panel.',
  antidote:'Remove ØVERDØSE and its linked exhaustion.',
};
const hudSlots=[
  {label:'ITEM',activate:()=>dispatch('utility')},
  {label:'ABILITY 1',id:'ability',activate:()=>state?.me?.kit?.length?kitPanel(1):dispatch('ability')},
  {label:'ABILITY 2',activate:()=>kitPanel(2)},
  {label:'PASSIVE',activate:control=>{
    const skill=state?.me?.kit?.[0];
    if(skill&&skill.target!=='passive')kitPanel(0);
    else{
      control.focus({preventScroll:true});
      if(matchMedia('(hover: none)').matches)control.parentElement.toggleAttribute('data-tooltip');
    }
  }},
].map(({label,id,activate},index)=>{
  const entry=node('div',null,'hud-slot');
  const control=button('',()=>activate(control));
  if(id)control.id=id;
  control.setAttribute('aria-label',label);
  const name=node('span',null,'hud-slot-name');
  control.append(node('span',label,'hud-slot-label'),name);
  const tooltip=node('div',null,'hud-tooltip');
  tooltip.id='loadout-tooltip-'+index;
  tooltip.setAttribute('role','tooltip');
  control.setAttribute('aria-describedby',tooltip.id);
  const title=node('strong'), description=node('span'), cooldown=node('small');
  tooltip.append(title,description,cooldown);
  entry.append(control,tooltip);
  $('#hud-loadout').append(entry);
  return {entry,control,name,title,description,cooldown};
});
document.addEventListener('pointerdown',event=>{
  const shown=$('#hud-loadout [data-tooltip]');
  if(shown&&!shown.contains(event.target))shown.removeAttribute('data-tooltip');
});
const roleLabel=value=>value==='Survivor'?'Degen':value==='Survivors'?'Degens':value;
const authored=text=>text?.replace(/\bSurvivor(s?)\b/g,'Degen$1');
const subject=id=>rosterById.get(id)??{name:'Unknown archetype',id};
const labelText=(element,value)=>{if(element.textContent!==value)element.textContent=value;};
const phaseTitle=node('strong'),phaseDetail=node('small');
$('#phase').append(phaseTitle,phaseDetail);
const fmt=t=>{const sec=Math.max(0,Math.ceil(t||0));return [Math.floor(sec/60),sec%60].map(x=>String(x).padStart(2,'0')).join(':');};
function note(text){
  if(state?.phase==='active'){hudStatus.textContent=text;noticeUntil=time()+3.2;}
  else $('#lobby-message').textContent=text;
}
function packageNote(text){
  $('#prepare-status').textContent=text;
}
function send(c){
  if(queue.length>=9)return;
  queue.push(c);
  if(state?.phase==='lobby')wakeSync();
}
function touchLayout(){
  const touch=prefs.touch==='on'||prefs.touch==='auto'&&matchMedia('(pointer:coarse)').matches;
  $('#app').classList.toggle('touch',touch);$('#app').classList.toggle('left',prefs.side);
}
function showPanel(title){
  const area=$('#panel-content');area.replaceChildren();
  $('#panel-title').textContent=title;$('#panel').hidden=false;
  input.clear();visiblePanel=title;return area;
}
function closePanel(){$('#panel').hidden=true;visiblePanel=null;input.clear();}
$('#close-panel').onclick=closePanel;
function modes(area=showPanel('Settings'),section='all'){
  area.replaceChildren();
  function select(label,values,current,change){
    const field=node('label',label),list=node('select');
    for(const [value,text] of values){const option=node('option',text);option.value=value;list.append(option);}
    list.value=current;list.onchange=()=>{change(list.value);save();};field.append(list);area.append(field);
  }
  const apply=next=>{graphics=graphicsOptions(next);view?.settings(graphics);clock.reset();};
  if(section==='all'||section==='display'){
    if(state?.phase!=='active'){
      const benchmark=node('a','Device benchmark','settings-link');
      benchmark.href=base+'benchmark.html';area.append(benchmark);
    }
    select('Gameplay graphics',[['auto','Auto'],['low','Low'],['performance','Performance'],['medium','Medium'],['high','High'],['ultra','Ultra'],['custom','Custom']],prefs.quality,v=>{
      if(v==='custom'&&!prefs.custom){
        const {preset,...choices}=graphics;prefs.custom=choices;
      }
      prefs.quality=v;
      apply({...((v==='custom')?prefs.custom:undefined),preset:v});
      modes(area,section);
      area.querySelector('select')?.focus();
    });
    if(prefs.quality==='custom'){
      const choice=(title,key,values,numeric=false)=>{
        if(!values.includes(graphics[key]))values=[graphics[key],...values];
        select(title,values.map(value=>[String(value),String(value)]),String(graphics[key]),v=>{
          prefs.custom={...prefs.custom,[key]:numeric?Number(v):v};
          apply({...prefs.custom,preset:'custom'});
        });
      };
      select('Frame cap',[[0,'Display refresh'],...[30,45,60,90,120,144,165,240].map(n=>[n,n+' FPS'])],
        graphics.fps,v=>{prefs.custom={...prefs.custom,fps:Number(v)};apply({...prefs.custom,preset:'custom'});});
      choice('Render scale','scale',[.5,.6,.7,.8,.9,1,1.15,1.25],true);
      choice('Device pixel ratio cap','dpr',[.75,1,1.25,1.5,2,2.5,3],true);
      select('Adaptive resolution',[['true','On'],['false','Off']],String(graphics.adaptive),v=>{
        prefs.custom={...prefs.custom,adaptive:v==='true'};
        apply({...prefs.custom,preset:'custom'});
      });
      choice('Shadows','shadow',['off','standard','high']);
      choice('Reflections','reflections',['matte','standard','high']);
      choice('Particle density','particles',['low','standard','high']);
      choice('Environmental detail','detail',['reduced','high']);
      choice('Textures','textures',['reduced','standard','compressed']);
      choice('Workshop materials','surfaces',['low','medium','high','ultra']);
      choice('Atmospheric flashlight','haze',['off','light','full']);
      choice('Cinematic grade','grade',['off','cinema']);
    }
    const light=node('label','Display brightness');
    const level=node('input');Object.assign(level,{type:'range',min:'.75',max:'1.25',step:'.05',value:prefs.brightness});
    level.oninput=()=>{prefs.brightness=Number(level.value);view?.brightness(prefs.brightness);save();};light.append(level);area.append(light);
  }
  if(section==='all'||section==='controls'){
    select('Touch controls',[['auto','Automatic'],['on','Always show'],['off','Always hide']],prefs.touch,v=>{prefs.touch=v;touchLayout();});
    select('Keyboard layout',[['wasd','WASD and arrows'],['zqsd','ZQSD and arrows']],prefs.keyboard,v=>{prefs.keyboard=v;input.setLayout(v);});
    select('Joystick side',[['right','Right'],['left','Left']],prefs.side?'right':'left',v=>{prefs.side=v==='right';touchLayout();});
    select('Joystick dead zone',[['0.08','Small'],['0.13','Standard'],['0.2','Large']],String(prefs.deadzone),v=>{input.analog.deadzone=Number(v);prefs.deadzone=Number(v);});
  }
  if(section==='all')area.append(button('Audio settings',()=>audioSettings()));
  if(section==='display'){
    const change=(key,value)=>{prefs.cinema[key]=value;save();front.configure();};
    select('Cinematic quality',[['auto','Automatic'],['light','Lightweight'],['full','Full']],prefs.cinema.quality,v=>change('quality',v));
    select('Distortion intensity',[['off','Off'],['subtle','Subtle'],['full','Full']],prefs.cinema.distortion,v=>change('distortion',v));
    for(const [id,title,negative] of [['animate','Background animation'],['grain','Film grain'],['effects','Reduced visual effects',true],['motion','Reduced motion',true]]){
      const field=node('label',title),control=node('input');
      control.type='checkbox';control.checked=negative?prefs.cinema[id]===false:prefs.cinema[id]!==false;
      control.onchange=()=>change(id,negative?!control.checked:control.checked);
      field.append(control);area.append(field);
    }
  }
  if(cameraLab&&section!=='controls')select('Camera comparison',CAMERA_COMPARISONS.map(value=>[value,value===1?'Baseline':'+'+Math.round((value-1)*100)+'%']),framing,
    value=>setFraming(Number(value)));
  if(isDev&&section==='all')area.append(button('Performance overlay',toggleMetrics));
}
function setFraming(value){
  if(!cameraLab||!CAMERA_COMPARISONS.includes(value))return framing;
  framing=value;view?.framing(value);
  return framing;
}
function audioSettings(area=showPanel('Audio'),menu=false){
  area.replaceChildren();
  const change=(next)=>{
    prefs.audio=audioOptions({...prefs.audio,...next});
    audio.apply(prefs.audio);save();
  };
  const profile=node('label','Listening profile'),profiles=node('select');
  for(const [name,label] of [['headphones','Headphones'],['speakers','Speakers'],['night','Reduced dynamic range']]){
    const option=node('option',label);option.value=name;profiles.append(option);
  }
  profiles.value=prefs.audio.profile;
  profiles.onchange=()=>change({profile:profiles.value});
  profile.append(profiles);area.append(profile);
  const mute=node('label','Mute all audio'),muted=node('input');
  muted.type='checkbox';muted.checked=prefs.audio.muted;
  muted.onchange=()=>change({muted:muted.checked});mute.append(muted);area.append(mute);
  const labels={master:'Master',music:'Music',ambience:'Environmental ambience',machinery:'Machinery',
    effects:'Spatial effects',character:'Character sounds',interface:'Interface',communication:'Communication'};
  for(const id of Object.keys(BUSES)){
    const field=node('label',labels[id]),slider=node('input');
    Object.assign(slider,{type:'range',min:0,max:1,step:.01,value:prefs.audio.gains[id]});
    slider.oninput=()=>change({gains:{...prefs.audio.gains,[id]:Number(slider.value)}});
    field.append(slider);area.append(field);
  }
  const voices=node('label','Concurrent effects'),limit=node('select');
  for(const count of [8,12,16]){
    const option=node('option',String(count));option.value=count;limit.append(option);
  }
  limit.value=prefs.audio.voices;limit.onchange=()=>change({voices:Number(limit.value)});voices.append(limit);
  area.append(voices);
  if(!menu)area.append(button('Back to settings',()=>modes()));
}
function objectives(){
  const me=state?.me;if(!me?.inventory)return;
  const area=showPanel(state.blackout?'Objectives':'Objectives & intelligence');
  area.append(node('p',state.blackout?'Restore all four generators to trigger LØCKDØWN and unlock Escape A.':
    'Power all four generators and open Escape A. Identification can unlock Escape B.'));
  if(state.blackout&&state.killer)area.append(node('p',`Killer · ${subject(state.killer.character).name}`));
  const circuits=Object.entries(state.circuits??{}).map(([id,yes])=>({control:'North',after:'West',kitchen:'East',office:'South'}[id]+(yes?' online':' offline')));
  area.append(node('p',circuits.join(' · ')));
  if(state.graceAt)area.append(node('p',`Identification deadline in ${fmt(state.graceAt-state.now)}`));
  for(const clue of me.intelligence)area.append(node('p',`${clue.room==='after'?'Access record':'Staff log'} · ${clue.candidates.map(id=>subject(id).name).join(', ')}`));
  if(!state.blackout&&!me.intelligence.length)area.append(node('p','No intelligence in your records.'));
  for(const rec of state.tracked??[]){
    const character=state.roster.find(p=>p.id===rec.id)?.character;
    const dx=rec.x-me.x,dz=rec.z-me.z;
    const heading=(dz<-2?'north':dz>2?'south':'')+(dx<-2?'west':dx>2?'east':'');
    area.append(node('p',`Tracking · ${subject(character).name} · ${heading||'nearby'} · ${Math.round(Math.hypot(dx,dz))} m`));
  }
  for(const item of state.notes??[])area.append(node('p',`Anonymous note · ${item.text}`));
  for(const item of me.messages.slice(-7))area.append(node('p',authored(item.text)));
}
function identification(){
  const area=showPanel('Confidential terminal');
  area.append(node('p','Select one suspect. Your submission is permanent.'));
  const select=node('select');select.setAttribute('aria-label','Suspect');
  for(const seat of state.roster??[]){const option=node('option',subject(seat.character).name);option.value=seat.character;select.append(option);}
  area.append(select,button('Submit selected suspect',()=>{send({act:'submit',suspect:select.value});closePanel();}));
}
function equipment(){
  const me=state?.me;if(!me?.inventory)return;
  const area=showPanel('Equipment & communication');
  const selected=me.inventory[me.selected];
  if(selected){
    area.append(node('p',selected.label),node('p',itemDetails[selected.type]));
    if(['tiltJuice','healthPack','flashlight','antidote'].includes(selected.type)){
      area.append(button('Use held item',()=>{send({act:'use'});closePanel();}));
    }
    area.append(button('Drop held item',()=>{send({act:'drop'});closePanel();}));
    for(const other of state.actors.filter(v=>distance(v,me)<1.85)){
      area.append(button(`Give item to ${subject(other.character).name}`,()=>{send({act:'transfer',target:other.id});closePanel();}));
    }
  }else area.append(node('p','No item held.'));
  for(const c of state.contacts??[])area.append(button(c.label,()=>applyContact(c)));
  const allowed=!me.status.SILENCED;
  for(const [type,action,hint] of [['walkie','walkie','Send to Walkie holders'],['notepad','note','Leave an anonymous note here']]){
    if(!allowed||!me.inventory.some(i=>i?.type===type))continue;
    const field=node('textarea');field.placeholder=hint;field.maxLength=180;field.rows=2;
    area.append(field,button(hint,()=>{send({act:action,text:field.value});closePanel();}));
  }
}
function killer(){
  const me=state?.me;if(me?.role!=='Killer')return;
  const area=showPanel('Killer toolkit');
  if(state.outcome||state.blackout)area.append(button(me.kit?.find(s=>s.id==='attack')?.label??'Commit basic attack',()=>{send({act:'attack'});closePanel();},(me.cooldowns.attack??0)>state.now));
  const box=state.contacts.find(c=>c.canCompromise);
  for(const [trap,data] of Object.entries(TRAPS)){
    area.append(button(data.label,()=>{send({act:'trap',trap,id:box?.id});closePanel();},
      (me.cooldowns.trap??0)>state.now||data.container&&!box));
  }
}
function kitPanel(focusedSlot){
  const me=state?.me;
  if(!me?.kit?.length)return;
  clearKitAim();
  const area=showPanel(subject(me.character).name+' · '+roleLabel(me.role));
  if(me.kitStock)area.append(node('p',`GLØWSTICKS · ${me.kitStock.count}`));
  if(me.compound)area.append(node('p','CØMPØUND Ø · 1'));
  const cast=command=>{send(command);closePanel();};
  const aim=skill=>{
    closePanel();armedKit=skill;
    $('#kit-aim').hidden=false;
    $('#kit-aim span').textContent='Aim '+skill.label+' on the floor';
  };
  for(const skill of me.kit){
    const cooling=skill.until>state.now;
    const card=node('details',null,'kit-card');card.name='role-skill';
    card.open=skill.slot===focusedSlot;
    const summary=node('summary',skill.label+(cooling?' · '+fmt(skill.until-state.now):''),'kit-skill');
    const controls=node('div',null,'kit-controls');
    card.append(summary,node('p',skill.text),controls);area.append(card);
    if(skill.target==='passive')continue;
    if(skill.id==='attack'){
      controls.append(button('Strike in facing direction',()=>cast({act:'attack'}),cooling));
    }else if(skill.target==='ground'||skill.target==='direction'){
      const prepare=skill.id==='bunnyHop'&&!me.crouch;
      controls.append(button(prepare?'Crouch':'Choose aim point',()=>prepare?cast({act:'kit',id:skill.id}):aim(skill),cooling));
    }else if(skill.target==='self'){
      controls.append(button(me.fakeDown?'Get up':me.crouch?'Release':'Activate',()=>cast({act:'kit',id:skill.id}),cooling));
    }else{
      const targets=(state.kitTargets??[]).filter(t=>t.type===skill.target||skill.target==='room-or-tunnel'&&['room','tunnel'].includes(t.type));
      if(!targets.length)controls.append(node('small','No eligible target in reach.'));
      for(const target of targets)controls.append(button(target.label,()=>cast({act:'kit',id:skill.id,target:target.id}),cooling));
    }
  }
  if(me.health==='DOWN'&&!me.fakeDown)area.append(button('YELL',()=>cast({act:'yell'}),me.muffled));
  if(me.carrying)area.append(button('Put Degen down',()=>cast({act:'cancel'})));
  for(const contact of state.contacts.filter(c=>c.act==='kitCounter'))area.append(button(contact.label,()=>cast(contact)));
  if(me.kitMarkers?.length){
    const reports=node('details',null,'kit-card');reports.append(node('summary','Reports'));
    for(const marker of me.kitMarkers)reports.append(node('p',marker.label));
    area.append(reports);
  }
}
function clearKitAim(){armedKit=null;$('#kit-aim').hidden=true;}
$('#kit-aim button').onclick=clearKitAim;
$('#world').addEventListener('pointerup',event=>{
  if(!armedKit||!predict)return;
  const position=view?.groundPosition(event);
  if(!position)return;
  send({act:'kit',id:armedKit.id,position});clearKitAim();
});
function applyContact(contact){
  if(!contact)return;
  if(contact.act==='submit'){identification();return;}
  send(contact);closePanel();
}
function primary(){
  if(state?.me?.action){send({act:'cancel'});return;}
  applyContact(state?.contacts?.find(c=>!c.alternate));
}
function dispatch(action){
  void audio.unlock();
  if(action==='settings'){if(armedKit){clearKitAim();return;}if(state?.phase==='active'){if(visiblePanel)closePanel();else modes();}return;}
  if(action==='diagnostics'&&isDev){toggleMetrics();return;}
  if(action==='objectives'){if(visiblePanel)closePanel();else objectives();return;}
  if(action==='utility'){if(visiblePanel)closePanel();else equipment();return;}
  if(action==='moveIntent')return;
  if(visiblePanel||state?.phase!=='active'||!state.me?.inventory)return;
  if(action==='left'||action==='right'){view?.rotate(action==='left'?-1:1);return;}
  if(action==='interact'){primary();return;}
  if(action==='ability'){
    if(state.me.kit?.length){kitPanel();return;}
    const ability=state.contacts.find(c=>c.act==='ability');
    if(ability)applyContact(ability);
    return;
  }
  if(action==='killer'){killer();return;}
  if(action.startsWith('slot')){hudSlots[Number(action.at(-1))]?.control.click();return;}
  send({act:action});
}
const input=makeInput(dispatch);
input.setLayout(prefs.keyboard);input.analog.deadzone=prefs.deadzone;touchLayout();
window.addEventListener('keydown',e=>{
  if(e.code==='Tab'&&state?.phase==='active'&&!visiblePanel&&!['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)){
    e.preventDefault();objectives();
  }
  if(e.code==='KeyV'&&state?.me?.role==='Killer'&&(state?.blackout||state?.outcome)&&!visiblePanel&&!['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)){
    e.preventDefault();send({act:'attack'});
  }
});
$('#interact').onclick=primary;
$('#skill-check').onclick=()=>{
  const skill=state?.me?.skillCheck;
  if(!skill||submittedSkill===skill.id)return;
  submittedSkill=skill.id;
  queue.unshift({act:'skillCheck',id:skill.id});
};
$('#ready').onclick=()=>send({act:'ready',ready:!state.seats.find(p=>p.id===state.meId)?.ready});
$('#start').onclick=()=>send({act:'start'});
$('#fill-bots').onclick=()=>send({act:'fillBots'});
$('#remove-bots').onclick=()=>send({act:'removeBots'});
$('#return').onclick=()=>send({act:'return'});
for(const exit of document.querySelectorAll('[data-leave]'))exit.onclick=async()=>{
  try{
    await request('leave',{});
    stopLobbyEvents();hq.release();clearTimeout(syncTimer);token=null;state=null;predict=null;queue=[];renderedLobby='';
    sessionStorage.removeItem(tokenKey);front.sync(null);scheduleDisplay(false);$('#lobby-message').textContent='';
  }catch(error){note(error.message);}
};
$('#copy-code').onclick=async()=>{try{await navigator.clipboard.writeText(state.code);note('Lobby code copied');}catch{note(state.code);}};
async function request(endpoint,data){
  const reply=await fetch(api(endpoint),{
    method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    cache:'no-store',body:JSON.stringify(data),signal:AbortSignal.timeout(3500),
  });
  const json=await reply.json();
  if(!reply.ok)throw Object.assign(new Error(json.error),{status:reply.status});
  return json;
}
async function join(event,create){
  event.preventDefault();
  if(token||joining||!lobbyAvailable)return;
  const code=codeInput.value.trim().toUpperCase();
  if(!create&&!/^[A-HJ-NP-Z2-9]{6}$/.test(code)){
    note('Enter a six-character lobby code.');codeInput.focus();return;
  }
  joining=true;front.access(lobbyAvailable,serviceConnected,joining);
  note(create?'Creating private lobby…':'Connecting to private lobby…');
  void audio.unlock();
  try{
    const next=await request(create?'create':'join',create?{}:{code});
    token=next.token;sessionStorage.setItem(tokenKey,token);$('#lobby-message').textContent='';applyState(next.state);sync();
  }catch(error){note(error.message||'Could not connect to the lobby. Try again.');}
  finally{joining=false;front.access(lobbyAvailable,serviceConnected,joining);}
}
$('#join-form').onsubmit=e=>join(e,false);
$('#create').onclick=e=>join(e,true);
const params=new URLSearchParams(location.search);
if(params.has('code'))codeInput.value=params.get('code').slice(0,6).toUpperCase();
const front=frontEnd({
  preferences:()=>prefs.cinema,
  audioPreferences:()=>prefs.audio,
  openSettings:(tab,area)=>tab==='audio'?audioSettings(area,true):modes(area,tab),
  menuAudio:(active,scene)=>audio.setMenu(active,scene?.audio),
  menuCue:()=>{void audio.unlock().then(()=>audio.menuCue());},
  deepLink:params.has('code'),
});
async function loadRoster(){
  $('#connection').textContent='Connecting to the match service…';
  try{
    const reply=await fetch(api('roster'),{cache:'no-store'});
    if(!reply.ok)throw new Error('Match service unavailable');
    const result=await reply.json();
    roster=result.roster;account=result.auth??null;serviceConnected=true;
    renderedLobby='';
    if(state)renderLobby();
    lobbyAvailable=result.localPreview===true||!!account?.player;
    const signIn=$('#sign-in');
    signIn.textContent=account?.local?'Enter local playtest':'Sign in with CrashØut NetwØrk';
    signIn.disabled=!!account&&!account.local&&!account.networkAvailable;
    $('#connection').textContent=result.preview?'Local playtest · accelerated timing':result.localPreview?'Local playtest · standard timing':lobbyAvailable?'CrashØut NetwØrk · connected':'CrashØut NetwØrk · sign-in required';
    front.access(lobbyAvailable,serviceConnected);
  }catch{
    serviceConnected=false;lobbyAvailable=false;front.access(false,false);
    $('#connection').textContent='Match service unavailable';note('Could not connect to the match service. Try again.');
  }
}
$('#ad-retry').onclick=()=>{void loadRoster();};
$('#sign-in').onclick=async()=>{
  if(account?.local){
    try{
      const reply=await fetch('/api/auth/local',{method:'POST'});
      if(!reply.ok)throw new Error('Local sign-in unavailable');
      await loadRoster();
    }catch(error){note(error.message);}
    return;
  }
  const signIn=new URL('/api/auth/network/start',location.origin);
  signIn.searchParams.set('game','realtime');
  const code=codeInput.value.trim().toUpperCase();
  if(/^[A-HJ-NP-Z2-9]{6}$/.test(code))signIn.searchParams.set('lobby',code);
  location.assign(signIn);
};
void loadRoster().then(()=>{
  if(params.has('network'))note(params.get('network')==='cancelled'?'Sign-in cancelled.':'Sign-in could not finish. Please try again.');
});
function toggleMetrics(){
  const display=$('#metrics');display.hidden=!display.hidden;
  view?.diagnostics(!display.hidden);
}
enablePackagePreparation($('#prepare-files'),base,()=>state?.phase==='active',packageNote,()=>view?.prepare?.());
const graphicsMessage=$('#graphics-message');
const graphicsRetry=graphicsMessage.querySelector('button');
graphicsRetry.onclick=()=>{
  sessionStorage.setItem('lockdown-low-graphics-retry','1');
  location.reload();
};
function showGraphicsStatus(){
  const visible=state?.phase==='active'&&!!state.me?.inventory&&graphicsState!=='ready';
  graphicsMessage.hidden=!visible;
  if(!visible)return;
  const delayed=graphicsStarted&&performance.now()-graphicsStarted>12000;
  graphicsRetry.hidden=graphicsState==='loading'&&!delayed;
  labelText(graphicsMessage.querySelector('p'),graphicsState==='lost'?'Graphics paused. Your match connection is still active.':
    graphicsState==='failed'?'The 3D scene could not render. Retry here or open the game in Safari or Chrome.':
      delayed?'The 3D scene is taking longer to load.':'Loading the 3D scene…');
}
function graphicsFailed(error){
  graphicsState='failed';
  input.clear();
  console.error(error);
  showGraphicsStatus();
}
function initView(){
  if(viewPromise||graphicsState==='failed')return;
  graphicsState='loading';graphicsStarted=performance.now();
  viewPromise=import('./render.js').then(({renderer})=>renderer($('#world'),{initial:graphics,onContextChange:status=>{
    graphicsState=status==='lost'?'lost':'loading';
    if(graphicsState==='loading')graphicsStarted=performance.now();
    input.clear();clock.reset();
    showGraphicsStatus();
  }})).then(result=>{
    view=result;view.settings(graphics);view.framing(framing);view.brightness(prefs.brightness);
    view.diagnostics(isDev&&!$('#metrics').hidden);clock.reset();
  }).catch(error=>{
    viewPromise=null;
    graphicsFailed(error);
  });
}
function applyState(next,notice){
  if(!next)return;
  const before=state;
  if(before?.phase==='active'&&next.phase!=='active')view?.releaseMatch();
  if(next.matchId!==lastMatch){
    lastMatch=next.matchId;queue=[];seq=next.me?.ack??0;predict=null;lastEvent=0;lastPhase=null;lastFoot=null;submittedSkill=null;closePanel();clearKitAim();
  }
  if(next.outcome&&(!lastPhase||lastPhase!==next.outcome)&&next.phase==='active'){
    const banner=$('#transition');banner.hidden=false;
    banner.textContent=next.blackout?'LØCKDØWN · ESCAPE A IS AVAILABLE':next.outcome==='survivor'?'DEGEN LØCKDØWN':'KILLER LØCKDØWN';
    setTimeout(()=>{banner.hidden=true;},3300);
  }
  if(next.outcome)lastPhase=next.outcome;

  if(next.phase==='active'&&before?.phase!=='active'){
    view?.resetTiming();
    if(next.blackout&&next.me?.role){
      const reveal=$('#match-role');
      const identity=subject(next.me.character).name+' · '+roleLabel(next.me.role).toUpperCase();
      reveal.textContent=next.me.role==='Survivor'&&next.killer
        ?identity+'\nKILLER · '+subject(next.killer.character).name:identity;
      reveal.hidden=false;
      clearTimeout(roleBannerTimeout);
      roleBannerTimeout=setTimeout(()=>{reveal.hidden=true;},4200);
    }
  }
  state=next;clockOffset=next.now-wallClock();
  front.sync(next.phase);
  if(next.phase!=='lobby'){stopLobbyEvents();hq.release();}
  if(next.phase!=='active')renderLobby();
  scheduleDisplay(next.phase==='active');
  if(next.phase==='loading'||next.phase==='active'&&before?.phase!=='active')initView();
  if(next.phase!==before?.phase)showGraphicsStatus();
  predictionWorld=next.phase==='active'&&next.generators?{
    rules:{radius:RULES.radius,repair:1,blackout:next.blackout},gates:Object.fromEntries(next.gates.map(g=>[g.id,g])),
    generators:Object.fromEntries(Object.entries(next.generators).map(([id,g])=>[id,{progress:g.online?1:0}])),
    contracted:next.contracted,outcome:next.outcome,afterOpen:next.afterOpen,kitWorld:next.worldLocks,
  }:null;
  if(next.me?.ack!=null)seq=Math.max(seq,next.me.ack);
  const me=next.me;
  if(Number.isFinite(me?.x)){
    if(!predict||predict.floor!==me.floor||distance(predict,me)>1.1)predict={x:me.x,z:me.z,floor:me.floor};
    else {predict.x+=(me.x-predict.x)*.31;predict.z+=(me.z-predict.z)*.31;}
    const messages=me.messages??[];
    if(messages.at(-1)?.id!==before?.me?.messages?.at(-1)?.id&&messages.length)note(authored(messages.at(-1).text));
    if(lastRoom!==me.area){
      lastRoom=me.area;
      $('#room-banner').animate([{opacity:0,transform:'translateY(-4px)'},{opacity:1,transform:'translateY(0)'}],{duration:380});
    }
    if(next.blackout&&next.tunnel?.state==='locked'&&before?.tunnel?.state==='open')note('TUNNEL LØCKØUT');
  }else predict=null;
  if(notice)note(notice);
  audio.own(next,before);
  for(const e of next.events??[]){
    if(e.id<=lastEvent)continue;
    lastEvent=e.id;
    audio.event(e);
  }
}
function sampleInput(){
  const i=input.sample();
  const enable=graphicsState==='ready'&&!visiblePanel&&!document.hidden&&state?.phase==='active'&&!!state.me?.inventory;
  return {x:enable?Math.max(-1,Math.min(1,i.x)):0,z:enable?Math.max(-1,Math.min(1,i.y)):0,yaw:view?.yaw??.48,sprint:enable&&i.sprint,aim:enable?(view?.aim(input.aim,predict)??null):null};
}
let lobbySocket, reconnectTimer, syncTimer, pendingSync=false, retryCount=0;
function stopLobbyEvents(){
  clearTimeout(reconnectTimer);reconnectTimer=null;
  const old=lobbySocket;lobbySocket=null;
  if(old){old.onclose=null;old.onmessage=null;old.close();}
}
function wakeSync(){
  if(!token)return;
  if(sending){pendingSync=true;return;}
  clearTimeout(syncTimer);syncTimer=setTimeout(sync,0);
}
function watchLobby(){
  if(lobbySocket||reconnectTimer||!state?.lobbyEvents||state.phase!=='lobby')return;
  const url=new URL(api('events'),location.href);
  url.protocol=url.protocol==='https:'?'wss:':'ws:';
  const socket=new WebSocket(url,['hq-v1',token]);
  lobbySocket=socket;
  socket.onmessage=event=>{
    if(socket!==lobbySocket||event.data!=='refresh')return;
    retryCount=0;wakeSync();
  };
  socket.onclose=()=>{
    if(socket!==lobbySocket)return;
    lobbySocket=null;
    note('Reconnecting to HQ…');
    const delay=Math.min(30000,1000*2**Math.min(retryCount++,5))*(.8+Math.random()*.4);
    reconnectTimer=setTimeout(()=>{reconnectTimer=null;wakeSync();},delay);
  };
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state?.phase==='lobby')wakeSync();});
window.addEventListener('pagehide',stopLobbyEvents);
window.addEventListener('pageshow',()=>{if(state?.phase==='lobby')wakeSync();});
async function sync(){
  if(!token||sending)return;
  sending=true;pendingSync=false;clearTimeout(syncTimer);
  const seatToken=token;
  const started=time(),moving=sampleInput();
  const next=queue.shift();
  const payload={matchId:state?.matchId,command:next};
  if(state?.phase==='active'&&state.me?.inventory)payload.input={...moving,seq:++seq};
  try{
    const result=await request('sync',payload);
    if(token===seatToken){networkMs=(time()-started)*1000;failures=0;applyState(result.state,result.notice);}
  }catch(error){
    if(token!==seatToken)return;
    failures++;
    if(error.status===401||error.status===404){
      view?.releaseMatch();
      stopLobbyEvents();hq.release();token=null;sessionStorage.removeItem(tokenKey);state=null;predict=null;queue=[];front.sync(null);scheduleDisplay(false);
      note('Match session ended. Join a new lobby.');
      if(account)void loadRoster();
    }
    if(next){note('Connection interrupted. Check the current state before retrying.');}
  }finally{
    sending=false;
    if(token){
      const waiting=state?.phase==='lobby';
      if(waiting&&state.lobbyEvents)watchLobby();
      if(pendingSync||queue.length)wakeSync();
      else if(failures)syncTimer=setTimeout(sync,Math.min(30000,1000*2**Math.min(failures,5)));
      else if(!waiting||!state.lobbyEvents){
        const interval=waiting?3000:state?.phase==='active'?80:290;
        syncTimer=setTimeout(sync,Math.max(12,interval-(time()-started)*1000));
      }
    }
  }
}
if(token)sync();

const lobbyCards=new Map();
function renderLobby(){
  if(!state||state.phase==='active'){renderedLobby='';return;}
  if(state.phase==='loading'){
    const begins=fmt(state.startAt-(wallClock()+clockOffset));
    labelText($('#lobby-message'),`Starting in ${begins}`);
    return;
  }
  if(!state)return;
  const key=JSON.stringify([state.phase,state.seats,state.results,state.host,state.meId,state.occupied,state.readyCount,state.hasBots,state.lobbyRole]);
  if(renderedLobby===key)return;
  renderedLobby=key;
  if(state.phase==='finished'){
    const results=$('#results-list');results.replaceChildren();
    if(state.winner)results.append(node('strong',`${roleLabel(state.winner).toUpperCase()} WIN · ${authored(state.endReason)}`));
    for(const p of state.results)results.append(node('p',`${p.name} · ${subject(p.character).name} · ${roleLabel(p.role)} · ${p.health}`));
    $('#return').hidden=!state.host;
    $('#lobby-message').textContent=state.host?'':'Waiting for the host to reopen the lobby.';
    return;
  }
  $('#current-code').textContent=state.code;
  const own=state.seats.find(p=>p.id===state.meId);
  $('#ready').disabled=!own?.character;$('#ready').textContent=own?.ready?'Unready':'Ready';
  $('#ready').setAttribute('aria-pressed',String(!!own?.ready));
  hq.render(state);
  const killer=state.lobbyRole==='Killer';
  const cards=$('#roster');
  const claimed=new Set(state.seats.filter(p=>!killer&&!p.bot&&p.id!==state.meId).map(p=>p.character));
  for(const person of roster){
    let card=lobbyCards.get(person.id);
    if(!card){
      card=button('',()=>send({act:'choose',character:person.id}));
      const image=node('img');image.src=characterPortrait(person.id,killer?'killer':'survivor');image.alt='';image.loading='lazy';image.decoding='async';
      card.append(image,node('span',person.name));card.title=person.name;
      lobbyCards.set(person.id,card);
      cards.append(card);
    }
    const portrait=characterPortrait(person.id,killer?'killer':'survivor');
    if(card.firstChild.getAttribute('src')!==portrait)card.firstChild.src=portrait;
    card.setAttribute('aria-pressed',String(own?.character===person.id));
    card.disabled=claimed.has(person.id);
    card.classList.toggle('active',own?.character===person.id);
  }
}
let drawnGenerators='';
function drawLoadout(me,at){
  const item=me.inventory[me.selected];
  const [passive,first,second]=me.kit??[];
  const cards=[
    {label:item?item.label+(item.uses>1?' ×'+item.uses:''):'Empty',
      text:item?itemDetails[item.type]:'Pick up one item. Use, drop, or give it away to pick up another.'},
    first,second,passive,
  ];
  for(const [index,slot] of hudSlots.entries()){
    const card=cards[index], label=card?.label??'Unavailable';
    const remaining=Math.max(0,(card?.until??0)-at);
    labelText(slot.name,label);
    labelText(slot.title,label);
    labelText(slot.description,card?.text??'No ability assigned.');
    labelText(slot.cooldown,remaining>0?'Cooldown · '+fmt(remaining):'');
    slot.entry.classList.toggle('cooling',remaining>0);
  }
}
const healthLabel=health=>health==='DOWN'?'DØWNED':health==='KNOCKED OUT'?'INCAPACITATED':health;
function blackoutStatus(me,t){
  const paranoia=$('#paranoia'),chase=$('#chase'),tunnel=$('#tunnel-status');
  paranoia.hidden=!me.paranoia;
  chase.hidden=!me.chase||!me.chase.visible&&me.chase.grace===null;
  if(!chase.hidden){
    const momentum=Math.round(me.speedMultiplier*100);
    chase.textContent=me.chase.grace!==null?`CHASE · LOST IN ${Math.ceil(me.chase.grace)}s · ${momentum}%`:
      me.chase.progress>=1?'CHASE · MAXIMUM SPEED':`CHASE · ${fmt(me.chase.elapsed)} · ${momentum}%`;
  }
  tunnel.hidden=!state.tunnel||!state.tunnel.abilityLocked&&state.tunnel.state==='available'&&me.floor!=='B1';
  if(!tunnel.hidden)tunnel.textContent=state.tunnel.abilityLocked?'TUNNELS SEALED · MANUAL ØVERRIDE':state.tunnel.state==='open'?`TUNNELS OPEN · ${fmt(state.tunnel.until-t)}`:
    state.tunnel.state==='locked'?'TUNNEL LØCKØUT':state.tunnel.state==='overridden'?'ØVERRIDDEN · USE CØNTRØL SWITCH':'TUNNELS CLOSED';
}
function renderSkill(){
  const indicator=$('#skill-check'),skill=state?.me?.skillCheck;
  const visible=skill&&view&&!visiblePanel&&state.phase==='active'&&submittedSkill!==skill.id&&skill.expires>wallClock()+clockOffset;
  indicator.hidden=!visible;
  if(!visible)return;
  const at=view.screenPosition(skill);
  indicator.style.left=Math.min(innerWidth*.85,Math.max(innerWidth*.15,at.x))+'px';
  indicator.style.top=Math.min(innerHeight*.70,Math.max(innerHeight*.23,at.y))+'px';
  indicator.style.setProperty('--check-size',skill.size+'px');
}
function renderGame(){
  const me=state?.me;if(!me||state.phase!=='active')return;
  $('#disconnect').hidden=failures<3;
  if(graphicsState!=='ready')showGraphicsStatus();
  if(noticeUntil<time())hudStatus.textContent='';
  const t=wallClock()+clockOffset;
  const phase=$('#phase');
  const objectivesButton=$('#match-header [data-act="objectives"]');
  labelText(objectivesButton,state.blackout?'Goals':'Intel');
  objectivesButton.setAttribute('aria-label',state.blackout?'Objectives':'Objectives and intelligence');
  const label=state.blackout?(state.outcome?'LØCKDØWN':'BLACKØUT'):
    state.outcome==='survivor'?'DEGEN ADVANTAGE':state.outcome==='killer'?'KILLER ADVANTAGE':'PRE-LØCKDØWN';
  const phaseClass=state.outcome?`adv-${state.outcome}`:'';
  if(phase.className!==phaseClass)phase.className=phaseClass;
  labelText(phaseTitle,`${label} · ${state.outcome?fmt(state.deadline-t):fmt(t-state.startedAt)}`);
  labelText(phaseDetail,state.blackout?'':state.graceAt?`IDENTIFICATION ${fmt(state.graceAt-t)}`:state.contractionAt-t<35&&!state.contracted?'EVACUATION IMMINENT':'');
  blackoutStatus(me,t);
  const restricted=['DEAD','ESCAPED','KNOCKED OUT','INCAPACITATED','REVIVABLE','REVIVING'].includes(me.health);
  $('#waiting').hidden=!restricted;
  if(restricted){
    $('#health-wait').textContent=healthLabel(me.health);
    const recovery=me.afterhours;
    $('#waiting-copy').textContent=recovery?(recovery.locked?'AFTERHØURS locked · external Øverride required':
      recovery.paused?'AFTERHØURS unpowered · revival paused':me.health==='REVIVING'?'Degen reviving you':
      `${fmt(recovery.remaining)} · ${me.health==='REVIVABLE'?'eligible for revival':'until revival eligibility'}`):
      me.until?`${fmt(me.until-t)} · Afterhours`:'Waiting for the remaining players.';
  }
  $('#hud').hidden=restricted;
  $('#touch-actions').hidden=restricted;
  $('#joystick').hidden=restricted;
  if(!me.inventory){$('#context').hidden=true;return;}
  $('#floor').textContent=me.floor+' · '+(me.role==='Killer'?(state.blackout?'YOU ARE THE KILLER':
    state.outcome?'REVEALED KILLER':'PRIVATE · KILLER'):'DEGEN');
  labelText($('#area'),me.area);
  $('#room-goal').textContent=state.blackout?(me.afterhoursLocked?'AFTERHØURS sealed · external Øverride required':
    state.contracted?'Escape A online':me.illuminated?'Quadrant powered':me.flash?'Restore quadrant power':
      $('#app').classList.contains('touch')?'Tap LIGHT to see ahead':'Press F to see ahead'):
    state.contracted?'Evacuate closed sectors':state.exits?.A.eligible?'Extraction available':'Restore power · investigate · survive';
  const profile=$('#portrait');
  const portraitKey=me.character+':'+me.role;
  if(profile.dataset.id!==portraitKey){profile.src=characterPortrait(me.character,roleKey(me.role));profile.dataset.id=portraitKey;}
  labelText($('#character'),subject(me.character).name);
  $('#life').textContent=`${'♥'.repeat(Math.max(0,me.hp))}${'♡'.repeat(2-Math.max(0,me.hp))} ${healthLabel(me.health)}`;
  const statuses=Object.entries(me.status).map(([key,until])=>key==='OVERDOSE'?`ØVERDØSE ${fmt(until-t)}`:key);
  $('#statuses').textContent=[me.lastChance?'LAST CHANCE':'',...statuses,me.health==='DOWN'?fmt(me.until-t):''].filter(Boolean).join(' · ');
  $('#app').classList.toggle('static-box',Boolean(me.kitMarkers?.some(item=>item.label==='STATIC BØX'&&item.until>t)));
  const rigStatus=$('#rig-status');
  rigStatus.hidden=!isDev||!me.kit;
  if(!rigStatus.hidden)labelText(rigStatus,view?.characterRig(me.id)?'Roster rig · review':'Development rig');
  const stamina=$('#stamina');stamina.hidden=me.stamina>=me.staminaMax-.5;stamina.style.width=Math.max(0,me.stamina/me.staminaMax*100)+'%';
  $('#killer').hidden=me.role!=='Killer';$('#touch-killer').hidden=me.role!=='Killer';
  const touchAttack=$('#touch-attack');
  touchAttack.hidden=me.role!=='Killer'||!state.blackout&&!state.outcome;
  touchAttack.disabled=(me.cooldowns.attack??0)>state.now;
  for(const control of document.querySelectorAll('[data-act="flash"]')){
    control.classList.toggle('on',me.flash);
    control.classList.toggle('needed',state.blackout&&!me.illuminated&&!me.flash);
    control.setAttribute('aria-pressed',String(me.flash));
  }
  drawLoadout(me,t);
  if(state.generators){
    const stages=Object.entries(state.generators).map(([id,g])=>[id,g.online,g.online?100:Math.round(g.progress*100)]);
    const key=JSON.stringify(stages);
    if(key!==drawnGenerators){
      drawnGenerators=key;
      $('#generators').replaceChildren(...stages.map(([id,on,value])=>node('span',id+(on?' ✓':value?' '+value+'%':''),on?'online':'')));
    }
  }
  const ctx=state.contacts?.find(c=>!c.alternate);
  const tallies=$('#repair-tallies');
  tallies.hidden=!state.blackout||me.action?.kind!=='repair'||restricted;
  if(!tallies.hidden)tallies.textContent=`${me.action.tallies}/${me.action.tallyLimit} TALLIES`+
    (me.action.shockUntil>state.now?' · STATIC SHØCK':'');
  $('#context').hidden=restricted||!ctx&&!me.action;
  if(!$('#context').hidden){
    $('#interact').textContent=me.action?(me.action.kind==='identify'?'Submitting…':me.action.kind.replace(/([A-Z])/g,' $1').replace(/^./,s=>s.toUpperCase())+'…'):(ctx?.label??'Interact');
    const elapsed=me.action?.end?Math.max(0,Math.min(1,(t-me.action.start)/(me.action.end-me.action.start))):0;
    $('#progress').style.transform=`scaleX(${me.action?.progress??elapsed})`;
  }
}
let previous=performance.now(),frameId=0,menuTimer;
function maintainMenu(){
  if(state?.phase==='loading')renderLobby();
  if(!document.hidden)audio.update(state,0,null,visiblePanel);
}
function scheduleDisplay(active){
  if(active){
    clearInterval(menuTimer);menuTimer=undefined;
    if(!frameId){
      previous=performance.now();
      frameId=requestAnimationFrame(loop);
    }
  }else{
    if(frameId)cancelAnimationFrame(frameId);
    frameId=0;
    if(!menuTimer)menuTimer=setInterval(maintainMenu,135);
  }
}
function loop(ms){
  const started=performance.now();
  const dt=Math.min(.12,(ms-previous)/1000);previous=ms;
  const me=state?.me;
  if(predict&&me?.inventory&&predictionWorld&&dt>0){
    const i=sampleInput();
    const statuses=me.status;
    const valid=me.hp>0||me.health==='DOWN';
    let pace=i.sprint&&me.hp>0&&!me.exhausted&&me.stamina>0?RULES.sprint:RULES.walk;
    if(me.health==='DOWN')pace=RULES.walk*RULES.crawl;
    else pace*=(me.hp===1?RULES.injured:1)*(me.speedMultiplier??(state.outcome==='survivor'?1.1:state.outcome==='killer'&&me.role==='Killer'?1.2:1));
    pace*=me.kitSpeed??1;
    if(!valid||statuses.STUNNED||statuses.SHOOK||me.carried||me.fakeDown||me.crouch)pace=0;
    const n=Math.max(1,Math.hypot(i.x,i.z)),cos=Math.cos(i.yaw),sin=Math.sin(i.yaw);
    const dx=(i.x*cos-i.z*sin)*pace*dt/n,dz=(-i.x*sin-i.z*cos)*pace*dt/n;
    if(dx&&!blocked(predictionWorld,predict,predict.x+dx,predict.z))predict.x+=dx;
    if(dz&&!blocked(predictionWorld,predict,predict.x,predict.z+dz))predict.z+=dz;
    if(Math.abs(dx)+Math.abs(dz)>.002){
      predict.facing=Math.atan2(dx,dz);predict.vx=dx/dt;predict.vz=dz/dt;
      if(!lastFoot||distance(predict,lastFoot)>.71){
        lastFoot={...predict};
        const surface=stepSurface(me.floor,predict.x,predict.z);
        if(!me.quiet)audio.footstep(surface,me.health==='DOWN'?'crawl':i.sprint?'sprint':me.health==='INJURED'?'injured':'walk');
      }
    }else{delete predict.facing;delete predict.vx;delete predict.vz;}
    if(i.aim!=null)predict.aim=i.aim;else delete predict.aim;
  }
  const predictedAt=performance.now();
  const elapsed=clock.next(ms,graphics.fps);
  let renderMs=0;
  if(view&&graphicsState!=='lost'&&graphicsState!=='failed'&&state?.phase==='active'&&!document.hidden&&elapsed!==null){
    const began=performance.now();
    try{
      sampleMetrics=view.render(state,predict,Math.min(.12,elapsed/1000),Math.min(.5,elapsed/1000));
      if(graphicsState==='loading'&&sampleMetrics.calls>0){graphicsState='ready';showGraphicsStatus();}
      renderSkill();
    }catch(error){graphicsFailed(error);}
    renderMs=performance.now()-began;
  }
  if(ms-lastHud>135){
    lastHud=ms;renderLobby();renderGame();
    if(isDev&&!$('#metrics').hidden&&sampleMetrics.history){
      const m=sampleMetrics;
      const show=value=>Number.isFinite(value)?value.toFixed(1):'—';
      $('#perf-values').textContent=
        `${m.api} · ${m.quality.toUpperCase()} · ${m.width} × ${m.height} · DPR ${show(m.dpr)}
`+
        `${show(m.fps)} FPS · avg ${show(m.average)} · 1% low ${show(m.low)}
`+
        `CPU ${show(m.cpu+clientWorkMs)} ms · GPU ${show(m.gpu)} ms · RTT ${show(networkMs)} ms
`+
        `${m.calls} draws · ${m.triangles} tris · ${m.regions} regions
`+
        `${m.actors} actors · ${m.activeLights} lights · ${m.effects} FX · ${m.programs} programs`;
      drawFrameGraph($('#perf-graph'),m.history,1000/(graphics.fps||60));
    }
    audio.update(state,view?.yaw??0,predictionWorld,visiblePanel);
  }
  const remaining=performance.now()-predictedAt-renderMs;
  clientWorkMs=clientWorkMs*.92+((predictedAt-started)+remaining)*.08;
  frameId=requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange',()=>{previous=performance.now();clock.reset();view?.resetTiming();});
scheduleDisplay(false);
if(isDev){
  const report=()=>({measuredAt:new Date().toISOString(),browser:navigator.userAgent,
    displayMode:matchMedia('(display-mode: standalone)').matches?'standalone':'browser',
    frame:sampleMetrics,networkMs,clientWorkMs,graphics,framing,audio:audio.stats(),resources:view?.resourceBudget()});
  $('#perf-export').onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(report(),null,2)],{type:'application/json'}));
    const link=node('a');link.href=url;link.download='lockdown-performance.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  window.realtime={get state(){return structuredClone(state);},get stats(){return {...sampleMetrics};},report};
  if(cameraLab)Object.assign(window.realtime,{setFraming,capture(fps=24){
    const frames=view?.captureFrames(fps),stream=audio.captureAudio();
    if(!frames||!stream)return null;
    return new MediaStream([...frames.getVideoTracks(),...stream.getAudioTracks()]);
  },stopCapture(){audio.stopCapture();}});
}
