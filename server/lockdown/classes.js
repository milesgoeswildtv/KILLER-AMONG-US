import { suspects } from '../../public/characters.js';

const concepts = {
  kass: ['Follow My Lead', 'Rally nearby players for +2 movement next turn.',
    'Royal Decree', 'Compromise an interaction so the next eligible Survivor takes one damage.'],
  sam: ['Light It Up', 'Place temporary shared illumination in an unpowered area.',
    'Burn It Down', 'Arm a one-damage trap that temporarily extinguishes the victim’s personal light.'],
  greatlegs: ['Party’s Not Over', 'Restore an adjacent Downed Survivor to 1 HP without a Health Pack or ordinary rescue.',
    'Party Crasher', 'Arm a one-damage trap that prevents movement next turn.'],
  wescoastin: ['I’ll Go First', 'Temporarily mark detected nearby traps for approaching teammates.',
    'Wrong Turn', 'Place a false trap marker at a harmless location.'],
  andu: ['Perfect Timing', 'Use two eligible ordinary interactions in one turn.',
    'Never Waste an Opportunity', 'Combine an eligible room interaction with trap placement.'],
  leda: ['Word Gets Around', 'Make a short local broadcast without a Walkie.',
    'False Alarm', 'Send a deceptive directional distress signal.'],
  highsmokezz: ['Still Here', 'Leave a concealed marker that privately reports its first detection.',
    'Haunted Ground', 'Arm a one-damage trap that privately tracks the victim for their next two turns.'],
  squeaky: ['Rest Assured', 'Spend the entire turn healing yourself or an adjacent injured teammate by one HP.',
    'Sweet Dreams', 'Arm a one-damage trap that forces a choice between movement and an interaction next turn.'],
  taytrash: ['Five Finger Discount', 'Gain a search advantage within the fixed item supply. The two-container rule is a proposal.',
    'Sticky Fingers', 'Arm a one-damage trap that makes the victim drop a random carried item.'],
  '3eys': ['No Permission Needed', 'Temporarily unlock an eligible door without a Lockpick.',
    'Access Denied', 'Temporarily jam an eligible door while preserving alternate routes.'],
  'noah-buddy': ['Ghost Walk', 'Temporarily move without triggering standard traps.',
    'Without a Trace', 'Arm a signature trap that is harder to detect.'],
};

export const classRegistry = Object.fromEntries(suspects.filter(suspect => Object.hasOwn(concepts, suspect.id))
  .map(suspect => {
    const [signature, effect, exclusive, exclusiveEffect] = concepts[suspect.id];
    return [suspect.name, { id: suspect.id, title: suspect.title,
      signature: { name: signature, description: effect }, exclusive: { name: exclusive, description: exclusiveEffect } }];
  }));

export function presentClass(player, config) {
  const variation = classRegistry[player.character];
  if (!config.revision || !variation) return null;
  const signatureReady = variation.id === 'highsmokezz' ? Boolean(config.remnant) :
    Boolean(config.healingSignatures && ['greatlegs', 'squeaky'].includes(variation.id));
  return { title: variation.title, signature: variation.signature, signatureReady,
    ...(player.role === 'Killer' && { exclusive: variation.exclusive }) };
}
