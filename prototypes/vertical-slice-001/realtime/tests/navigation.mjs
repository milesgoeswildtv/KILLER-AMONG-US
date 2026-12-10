import { RULES } from '../shared/config.js';
import { GENERATORS, GATES } from '../shared/world.js';
export { route } from '../server/navigation.js';

export function surveyWorld({power=[],closed=[],contracted=false,outcome=null}={}){
  return {rules:RULES, contracted, outcome, gates:Object.fromEntries(GATES.map(g=>[g.id,{state:closed.includes(g.id)?'closed':'open'}])),
    generators:Object.fromEntries(Object.keys(GENERATORS).map(id=>[id,{progress:power.includes(id)?RULES.repair:0}]))};
}
