export function chooseDestination(view, board, targets, random) {
  if (!targets.length) return null;
  const distance = board.distancesToRooms(targets, view.routing, view.passageOpen);
  let bestDistance = distance.get(view.me.position) ?? Infinity;
  const choices = [];
  for (const to of Object.keys(view.me.routes)) {
    const cost = distance.get(to) ?? Infinity;
    if (cost > bestDistance || !Number.isFinite(cost)) continue;
    if (cost < bestDistance) {
      bestDistance = cost;
      choices.length = 0;
    }
    choices.push(to);
  }
  return choices.length ? choices[random(choices.length)] : null;
}
