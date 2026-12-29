// One source of canonical IDs, visual variant URLs and role kit metadata.
const slot = (id, label, target, text, options = {}) => Object.freeze({ id, label, target, text, ...options });
const passive = (id, label, text, target = 'passive') => slot(id, label, target, text);
const strike = (label, text, delivery = 'melee') => slot('attack', label, 'direction', text, { delivery, damage:1 });
const shared = { cooldown:120, group:'shared' };

const entries = [
  ['occultist','ØCCULTIST',0x9c554f,[
    passive('senseSigils','ØCCULTIST','Sense sigils throughout HQ. Nearby sigils glow.'),
    slot('distortion','DISTØRTIØN','sigil','Bond with a sigil. Brief apparitions appear in its aura until you leave or the Killer breaks the bond.'),
    slot('bloodBond','BLØØD BØND','sigil','Bond nearby allies to a sigil. It breaks to absorb one damaging hit to a bonded ally.'),
  ],[
    passive('senseSigils','ØCCULTIST','Sense sigils throughout HQ. Nearby sigils glow.'),
    strike('PENANCE','Strike with the ritual dagger for 1 DMG.'),
    slot('unholyGround','UNHØLY GRØUND','sigil','Bind nearby Degens to a sigil and exhaust them. They cannot leave its radius until it is destroyed.'),
  ]],
  ['queenpin','QUEENPIN',0xa99a70,[
    passive('doorSense','QUEENPIN','Read HQ door states and tunnel availability.'),
    slot('myHouse','MY HØUSE','room','Operate a selected room’s doors without power. Ability locks still apply.',shared),
    slot('ceo','CEØ','hatch','Enter the tunnels without power and start the normal TUNNEL LØCKØUT window.',shared),
  ],[
    passive('doorAlerts','QUEENPIN','Receive a notice when Degens override a locked door or enter the tunnels.'),
    strike('ATTACK','Strike with the retractable blade gloves for 1 DMG.'),
    slot('lockIn','LØCK-IN','room-or-tunnel','Lock one room or the tunnels until Degens complete a manual override.'),
  ]],
  ['hellbunny','HELLBUNNY',0xa66f81,[
    passive('rabbitFoot','RABBITS FØØT','Move faster than other Degens.'),
    slot('problemChild','PRØBLEM CHILD','self','Drop a concealed trap that briefly binds the Killer.'),
    slot('hareTrigger','HARE TRIGGER','self','Crouch to build up to three stacks at five-second intervals. Reactivate for one second of speed per stack.'),
  ],[
    passive('bunnyTrap','BUNNY TRAP','Trap a crate. A Degen who searches it is bound until they remove the trap.','crate'),
    strike('CUTE AGGRESSIØN','Strike with the paw gauntlets for 1 DMG.'),
    slot('bunnyHop','BUNNY HOP','ground','Build up to three crouch stacks. Leap and deal 1 DMG on a hit. Hits keep your stacks and allow another leap.'),
  ]],
  ['raven','RAVEN',0x786d83,[
    passive('neonAddict','NEØN ADDICT','Search crates to replenish exclusive, randomly colored GLØWSTICKS.'),
    slot('lightNight','LIGHT UP THE NIGHT','ground','Throw a GLØWSTICK that illuminates the area. Destruction leaves a brief pool of its light.'),
    slot('afterglow','AFTERGLØW','self','Place an enhanced GLØWSTICK. Allies in its radius move faster and resist blindness.'),
  ],[
    passive('ultraviolet','ULTRAVIØLET','Follow temporary fluorescent footprints left by Degens passing through your neon light.'),
    strike('NEØN STRIKE','Strike with the neon baton for 1 DMG and mark the Degen with NEØN.'),
    slot('blacklight','BLACKLIGHT','ground','Throw a UV light. Degens inside are tracked for as long as they stay in its coverage.'),
  ]],
  ['wildcard','WILDCARD',0x89966d,[
    passive('jackOfAll','JACK ØF ALL TRADES','Repair, revive, override, search and disarm slightly faster.'),
    slot('gotYou','I GØT YØU','ally','Carry a DØWNED Degen at reduced speed. Their DØWNED timer continues.'),
    slot('fiveFingers','FIVE FINGER DISCØUNT','crate','Recover a one-charge upgrade of a searched crate’s original item. Each crate supports one upgrade.'),
  ],[
    passive('masterOfNone','MASTER ØF NØNE','Sabotage, destroy and override faster. Basic attacks recover slightly faster.'),
    strike('DIRTY WØRK','Hit with the knuckle weapon for 1 DMG and make the Degen drop their held item.'),
    slot('shutUp','SHUT UP','ally','Muffle a DØWNED Degen’s YELL without affecting revival or their DØWNED timer.'),
  ]],
  ['opportunist','ØPPØRTUNIST',0x728cb0,[
    passive('opportunist','ØPPØRTUNIST','Successful DØNT SLIP checks build up to two repair-speed stacks. Stopping repair clears them.'),
    slot('onTime','ØN TIME','self','Place a timer. After 10 seconds, its flash blinds anyone nearby for 3 seconds.',shared),
    slot('borrowedTime','BØRRØWED TIME','generator','Add 3 seconds to checks on this generator until completion, sabotage or a missed check.',shared),
  ],[
    passive('failedCheck','ØPPØRTUNIST','See the room where a Degen missed a DØNT SLIP check.'),
    strike('CLØCK ØUT','Strike at short range with the pocket watch for 1 DMG.'),
    slot('tickTock','TICK TØCK, BITCH','door','Trap a room entrance. Degens have 15 seconds to override its lock before taking 1 DMG.'),
  ]],
  ['remnant','REMNANT',0x66819f,[
    passive('keepingTabs','KEEPING TABS','Briefly retain the Killer’s last seen location after losing sight.'),
    slot('motionSensor','MINDING YØUR BUSINESS','ground','Place a motion sensor. A player entering its radius makes it chime and notifies you.'),
    slot('locationServices','LØCATIØN SERVICES','direction','Prepare and fire a tracking dart. A hit tracks its target for 30 seconds.'),
  ],[
    passive('paperTrail','PAPER TRAIL','See indicators on recently used crates, doors and generators.'),
    strike('PERSØN ØF INTEREST','Fire a launcher projectile for 1 DMG on impact.','projectile'),
    slot('panopticon','PANØPTICØN','ground','Place a concealed device that tracks moving Degens in range. Degens can destroy it.'),
  ]],
  ['toxicologist','TØXICØLØGIST',0x977e68,[
    passive('compound','TØXICØLØGIST','Find CØMPØUND Ø in crates. Hold at most one vial.'),
    slot('doubleDose','DØUBLE DØSE','ally','Mix and throw a vial. A hit restores 1 HP to an injured ally.',shared),
    slot('inhibitor','INHIBITØR','ground','Mix and throw a vial that creates an EXHAUSTED field.',shared),
  ],[
    passive('crossContamination','CRØSS CØNTAMINATIØN','Ordinary cleansing cannot remove EXHAUSTED from a Degen with ØVERDØSE.'),
    strike('PØISØN DARTS','Prepare and fire a straight dart that deals 1 DMG and applies ØVERDØSE.','projectile'),
    slot('molotoxic','MØLØTØXIC','ground','Mix and throw a 30-second toxin pool. It causes EXHAUSTED and inflicts ØVERDØSE after more than four seconds of exposure.'),
  ]],
  ['delinquent','DELINQUENT',0x89604e,[
    passive('recklessSurvivor','RECKLESS','Act faster while injured. Missing DØNT SLIP costs extra generator progress.'),
    slot('vandalize','VANDALIZE','door','Barricade a door once per match. Either side can destroy the barricade.'),
    slot('playDead','PLAY DEAD','self','Mimic DØWNED. Getting up traps a visible Killer or briefly slows you if nobody is in sight.'),
  ],[
    passive('recklessKiller','RECKLESS','Build speed faster in chase. Losing a chase briefly slows you.'),
    strike('AGGRAVATED BATTERY','Strike with the baseball bat for 1 DMG.'),
    slot('publicDisturbance','PUBLIC DISTURBANCE','self','Players close to the cue become SHOOK. Degens farther out in its radius become EXHAUSTED.'),
  ]],
  ['ghost','GHØST',0x598a76,[
    passive('deadSilent','DEAD SILENT','Footsteps and injured breathing go silent in complete darkness.'),
    slot('phantom','PHANTØM','self','Move silently at reduced speed for a short time.'),
    slot('echo','ECHØ','self','Place a decoy that mimics the cues of an injured Degen until destroyed or 30 seconds pass.'),
  ],[
    passive('silentDeadly','SILENT AND DEADLY','Reduce the PARANØIA radius. It falls to zero in complete darkness.'),
    strike('MUTE PØINT','Throw a card in a straight line for 1 DMG on impact.','projectile'),
    slot('quadrantBlackout','BLACKØUT','generator','Cut a completed generator. A trapped Degen must pass one DØNT SLIP to restore access.'),
  ]],
  ['firestarter','FIRESTARTER',0xb55854,[
    passive('crateIgnite','FIRESTARTER','Ignite a crate once, destroying its contents and creating an extinguishable light.','crate'),
    slot('burnItDown','BURN IT DØWN','self','Leave a fire that lights the area for 30 seconds or until extinguished.',shared),
    slot('firework','FIREWØRK','ground','Launch a firework. A player caught at impact is stunned for 3 seconds.',shared),
  ],[
    passive('crateFireTrap','FIRESTARTER','Trap a crate. Searching it deals 1 DMG once and ignites the crate.','crate'),
    strike('CATCH THESE FLAMES','Sweep a short directional flame for 1 DMG on a hit.'),
    slot('burningBridges','BURNING BRIDGES','door','Set fire to an entryway. The doorway remains physically passable.'),
  ]],
  ['disruptor','DISRUPTØR',0x5f9a92,[
    passive('staticRepair','STATIC BØX','Occasionally disturb the Killer’s screen while repairing with the Killer nearby.'),
    slot('crossedWires','CRØSSED WIRES','generator','Rig a generator to briefly stun the Killer if they sabotage it.'),
    slot('hotBox','HØT BØX','room','Fill a room with smoke that hides allies moving inside it.'),
  ],[
    passive('staticChecks','STATIC BØX','Nearby repairing Degens get more frequent DØNT SLIP checks.'),
    strike('SHØRT CIRCUIT','Strike with the electrical tool for 1 DMG.'),
    slot('noiseComplaint','NØISE CØMPLAINT','room','Arm a room for 30 seconds. An entering Degen is briefly stunned, then exhausted until leaving.'),
  ]],
  ['prismite','PRISMITE',0x9d8cb4,[],[]],
];

const variant = (id,role) => {
  const model=`${id}-${role}`;
  const master=role==='survivor'&&id==='delinquent'?null:`${role}-rigs/${model}`;
  if (id === 'prismite') return Object.freeze({
    art:'behind-the-degens/prismite.webp',portrait:'behind-the-degens/prismite.webp',
    rig:Object.freeze({review:true,flashlightMount:'flashlight_mount',master:`${role}-rigs/${model}.glb`,
      masterMobile:null,lods:Object.freeze({high:`${role}-rigs/${model}.glb`,lod2:`${role}-rigs/${model}.glb`})}),
  });
  return Object.freeze({
    art:`archetypes/${model}.webp`,portrait:`archetypes/${model}-thumb.webp`,
    rig:Object.freeze({review:true,flashlightMount:'flashlight_mount',
      master:master&&`${master}.glb`,
      masterMobile:master&&role==='survivor'?`${master}-mobile.glb`:null,
      lods:Object.freeze({high:`roster-rigs/${model}.glb`,lod2:`roster-rigs/${model}-mobile.glb`})}),
  });
};
export const roster = Object.freeze(entries.map(([id,name,tint,survivor,killer]) => Object.freeze({
  id,name,tint,
  variants:Object.freeze({
    survivor:variant(id,'survivor'),killer:variant(id,'killer'),
  }),
  kits:Object.freeze({survivor:Object.freeze(survivor),killer:Object.freeze(killer)}),
})));
export const rosterById = new Map(roster.map(entry => [entry.id, entry]));
export const roleKey = role => role === 'Killer' ? 'killer' : 'survivor';
export const kitFor = (character, role) => rosterById.get(character)?.kits[roleKey(role)] ?? [];

export function appearanceFor(character,role,skin='standard'){
  const variant=rosterById.get(character)?.variants[role];
  if(!variant||skin==='standard')return variant;
  const alternate=variant.skins?.find(entry=>entry.id===skin);
  return alternate?{...variant,...alternate}:variant;
}
