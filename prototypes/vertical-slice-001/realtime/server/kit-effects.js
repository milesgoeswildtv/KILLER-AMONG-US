import { perkValue } from '../shared/perk-effects.js';
import { emitPerkEvent } from './perks.js';

// Source-tagged effects preserve existing status readers while allowing
// independent expiration and removal. Legacy single-source saves stay readable.
export function effectSources(entry){
  if(!entry)return {};
  return entry.sources??{legacy:{until:entry.until,owner:entry.owner}};
}
function retain(target,key,sources){
  const latest=Object.values(sources).reduce((best,e)=>!best||e.until>best.until?e:best,null);
  if(latest)target.status[key]={...latest,sources};
  else delete target.status[key];
}
export function setEffect(s,target,key,seconds,owner,source=key){
  const duration=Number.isFinite(seconds)?perkValue(s,target,'statusDuration',seconds,{status:key}):seconds;
  if(duration<=0)return false;
  const sources={...effectSources(target.status[key])};
  const until=s.now+duration;
  if((sources[source]?.until??-Infinity)>until)return true;
  sources[source]={until,owner:owner?.id??null};
  retain(target,key,sources);
  emitPerkEvent(s,target,'status',{status:key});
  return true;
}
export function removeEffect(target,key,source){
  if(!target.status[key]?.sources?.[source])return;
  const sources={...target.status[key].sources};
  delete sources[source];retain(target,key,sources);
}
export function expireEffects(s,target){
  for(const [key,value] of Object.entries(target.status)){
    if(!value.sources){
      if(value.until<=s.now)delete target.status[key];
      continue;
    }
    const sources=Object.fromEntries(Object.entries(value.sources).filter(([,item])=>item.until>s.now));
    retain(target,key,sources);
  }
}
