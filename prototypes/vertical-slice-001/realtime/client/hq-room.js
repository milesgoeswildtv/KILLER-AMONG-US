import { appearanceFor, rosterById } from '../shared/roster.js';
import { mediaURL } from './after-dark/archive.js';

const $=id=>document.getElementById(id);
function el(name,text,className){
  const item=document.createElement(name);
  if(text)item.textContent=text;
  if(className)item.className=className;
  return item;
}

export function readyRoom(motion){
  let lineup,pending,revision=0;
  const stage=$('hq-stage');
  stage.style.setProperty('--hq-backdrop','url('+mediaURL('after-dark/hq-high-roller.webp')+')');
  function render(state){
    const occupied=state.occupied??state.seats.length;
    const ready=state.readyCount??state.seats.filter(p=>p.ready&&p.connected).length;
    const killer=state.lobbyRole==='Killer';
    $('hq-role').textContent=killer?'Killer · private view':'Degen assembly';
    $('hq-count').textContent=ready+' / 6 ready';
    $('hq-wait').textContent=occupied<6?(6-occupied)+' open '+(occupied===5?'seat':'seats'):ready<6?'Waiting for '+(6-ready)+' to ready up':state.host?'Ready to start':'Waiting for the host';
    $('start').hidden=!state.host;$('start').disabled=occupied!==6||ready!==6;
    $('fill-bots').hidden=!state.host||occupied===6;
    $('remove-bots').hidden=!state.host||!(state.hasBots??state.seats.some(p=>p.bot));
    const seats=$('seats');
    const visible=[...state.seats].sort((a,b)=>Number(b.id===state.meId)-Number(a.id===state.meId));
    const slots=state.lobbyRole&&!killer?5:6;
    const columns=[];
    for(let i=0;i<slots;i++){
      const p=visible[i],mine=p?.id===state.meId,variant=killer&&mine?'killer':'survivor';
      const person=rosterById.get(p?.character);
      const column=el('div',null,'hq-seat'),figure=el('div',null,'hq-figure');
      if(person){
        figure.dataset.character=person.id;figure.dataset.variant=variant;figure.dataset.skin=p.skin??'standard';
        const img=el('img');img.alt='';img.src=mediaURL(appearanceFor(person.id,variant,p.skin).art);figure.append(img);
      }
      const status=!p?'Open':!p.connected?'Reconnecting':!person?'Rejoin from the Degen List':p.ready?'Ready':'Not ready';
      column.dataset.ready=String(!!p?.ready&&p.connected);column.dataset.mine=String(!!mine);
      column.append(figure,el('strong',person?.name??(p?'Loadout required':'Open slot')),
        el('small',p?[p.name,mine?'You':'',p.host?'Host':'',p.bot?'Bot':''].filter(Boolean).join(' · '):'Awaiting player'),el('em',status));
      columns.push(column);
    }
    seats.replaceChildren(...columns);
    if(lineup)lineup.update();
    else if(!pending){
      const current=revision;
      pending=import('./hq-lineup.js').then(({createLineup})=>{
        if(current!==revision)return;
        lineup=createLineup(stage,motion);lineup.update();
      }).catch(()=>{/* Every occupied slot retains its matching role art without WebGL. */});
    }
  }
  return {render,release(){
    if(lineup||pending)revision++;
    lineup?.dispose();lineup=null;pending=null;
  }};
}
