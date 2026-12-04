export function clipFrame(asset, seconds, loop = asset.loop) {
  const frame = Math.max(0, Math.floor((seconds + 1e-8) * asset.fps));
  return loop ? frame % asset.frameCount : Math.min(asset.frameCount - 1, frame);
}

export function atlasUV(size, rect) {
  const [width, height] = size;
  const [x, y, w, h] = rect;
  return [(x + .5) / width, 1 - (y + h - .5) / height, (w - 1) / width, (h - 1) / height];
}

// Time describes presentation only. A charred object's persistent state is
// always supplied by the caller's authorized snapshot.
export function sequenceFrame(sequence, seconds, assets, { charred = false, tracks = {} } = {}) {
  const active = [];
  let object = charred ? sequence.tracks.find(track => track.kind === 'object_swap')?.asset ?? sequence.initial : sequence.initial;
  for (const [index, track] of sequence.tracks.entries()) {
    const options = tracks[index] ?? {};
    const start = options.time ?? track.time;
    if (track.kind === 'object_swap') {
      if (charred && options.enabled !== false && seconds < start) object = sequence.initial;
      continue;
    }
    if (options.enabled === false || (track.requires === 'authoritative_charred_state' && !charred)) continue;
    const length = (track.duration ?? assets.get(track.asset)?.duration ?? 0) * (options.settings?.duration ?? 1);
    const age = seconds - start;
    if (age >= 0 && age < length) {
      active.push({ ...track, index, age, length,
        ...(options.settings && { settings: options.settings }) });
    }
  }
  return { object, active };
}
