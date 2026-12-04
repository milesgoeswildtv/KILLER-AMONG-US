const families = {
  crate: { states: ['intact', 'opened', 'damaged', 'charred'], authored: 'intact', pivot: 'lid_pivot', axis: 'x' },
  generator: { states: ['offline', 'operational', 'sabotaged'], pivot: 'fan_pivot', axis: 'z' },
  door: { states: ['closed', 'opened', 'locked'], authored: 'closed', pivot: 'door_pivot', axis: 'y' },
  panel: { states: ['normal', 'opened', 'fault'], authored: 'normal', pivot: 'cover_pivot', axis: 'y' },
  hatch: { states: ['locked', 'ready', 'opened'], authored: 'ready', pivot: 'hatch_pivot', axis: 'x' },
};

export const objectStates = Object.fromEntries(Object.entries(families).map(([key, value]) => [key, value.states]));

export function objectPose(id, state, seconds, variant) {
  const [family] = id.slice(4).split('_');
  const spec = families[family];
  if (!spec?.states.includes(state)) return { id };
  const target = `p07.${family}_${state}`;
  if (family === 'generator' && state === 'operational') return {
    id: target, pivot: { name: spec.pivot, axis: spec.axis, angle: -seconds * 5.8 },
  };
  if (state !== 'opened') return { id: target };
  const joint = variant(target)?.getObjectByName(spec.pivot);
  if (!joint) return { id: target };
  // Read the endpoint from the supplied open variant. Three's Euler
  // decomposition can wrap a Y rotation past 90°, so extract axis angle.
  const angle = 2 * Math.atan2(joint.quaternion[spec.axis], joint.quaternion.w);
  const progress = Math.min(1, Math.max(0, seconds / .65));
  return { id: `p07.${family}_${spec.authored}`, pivot: {
    name: spec.pivot, axis: spec.axis, angle: angle * progress * progress * (3 - 2 * progress),
  } };
}
