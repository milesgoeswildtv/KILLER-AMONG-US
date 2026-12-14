import { DEV_KIT } from './kit-tuning.js';

export const RULES = Object.freeze({
  seats:6, step:.04, inputTimeout:.32, reconnect:100, inventory:4,
  walk:2.5, sprint:4, injured:.75, crawl:.25, radius:.29,
  stamina:100, drain:20, refillDelay:1.5, refill:15, exhaustThreshold:12,
  survivorSpeed:1.1, killerSpeed:1.2,
  repair:120, repairContributors:3, extraction:140, extractionContributors:3,
  maintenance:3.0, reach:1.65, equipmentReach:1.8, sabotage:7, sabotageCooldown:50,
  intelligence:12, lootSearch:5, healthPack:6, identify:2.5,
  fieldRevive:8, firstDown:240, secondDown:120, recoveryLock:120, recoveryWindow:240, secondaryRevive:60,
  natural:1200, absolute:1800, grace:300, allowance:{survivor:900,killer:600},
  majority:3, deathTrigger:2, warning:35,
  transition:1.1, gate:2, override:10, lockpick:3,
  trapLimit:4, trapCooldown:30, trapArm:4, trapLife:300, trapDetection:3, trapDisarm:4, trapRadius:.85,
  attackCooldown:30, attackTelegraph:1.35, attackRange:5, attackWidth:.72,
  signatureCooldown:40, signatureWindup:2.1, burnTime:12,
  visibility:9, undergroundVisibility:5.8, blackoutVisibility:3.3, flashRange:13,
  status:{STUNNED:6,CRIPPLED:20,EXHAUSTED:30,TRACKED:45,BLINDED:20,SILENCED:30,PROTECTED:120},
  loot:{tiltJuice:4,healthPack:4,flashlight:6,lockpick:2,walkie:4,notepad:2},
});
export const CIRCUITS={control:['NW','NE'],after:['NW','SW'],kitchen:['NE','SE'],office:['SW','SE']};
export const ITEMS={tiltJuice:'Tilt Juice',healthPack:'Health Pack',flashlight:'Flashlight',lockpick:'Lockpick',walkie:'Walkie',notepad:'Notepad',antidote:'ANTIDØTE Ø'};
export const TRAPS={
  damage:{label:'Damage trap',damage:1},shock:{label:'Shock trap',status:'STUNNED'},
  tripwire:{label:'Tripwire',status:'EXHAUSTED'},pressure:{label:'Pressure trap',status:'CRIPPLED'},
  sensor:{label:'Detection sensor',status:'TRACKED'},flash:{label:'Flash trap',status:'BLINDED'},
  jammer:{label:'Signal jammer',status:'SILENCED'},compromised:{label:'Compromised case',damage:1,container:true},
};
export const ABILITIES={
  firestarter:{passive:{label:'FIRESTARTER'},active:{label:'Burn supply case',action:'ignite',windup:'signatureWindup',cooldown:'signatureCooldown'},killer:{label:'Killer kit pending'}},
};
export const FINISHED_STATES=['DEAD','ESCAPED'];

export const BLACKOUT_RULES=Object.freeze({
  ...RULES,blackout:true,
  killerMinSpawnDistance:18,survivorMinSpawnDistance:3,maxSpawnAttempts:24,validSpawnLocations:null,
  survivorBaseSpeed:1,killerBaseSpeed:.9,chaseStep:30,chaseGrace:5,
  chaseMultipliers:[.9,.9333,.9667,1,1.0333,1.0667],
  flashRange:13,flashConeCos:.925,
  tunnelOpenTime:45,tunnelOverride:5,emergencyRelease:5,afterhoursOverride:12,
  repairRate:1,repairCooperation:[0,1,2,3],
  basicAttack:{id:'basic',delivery:'melee',range:2.15,width:.82,cooldown:8,windup:.45,animation:'strike',fx:'strike',sound:'strike'},
  characterAttacks:{},
  paranoiaRadius:7,paranoiaAudioInterval:8,paranoiaExitBuffer:1,
  preyMinInterval:7,preyMaxInterval:14,
  skillCheckMinInterval:12,skillCheckMaxInterval:22,skillCheckResponseTime:3,skillCheckRadius:1.35,
  skillCheckIndicatorSize:46,staticShockDuration:2,overloadTallyThreshold:3,overloadDamage:1,
  loot:{...RULES.loot,flashlight:0},
});

export const V6_RULES = Object.freeze({...BLACKOUT_RULES, kitVersion:6, kitTuning:DEV_KIT});
