import { AnimationMixer, LoopOnce, LoopRepeat } from 'three';

export class CharacterAnimation {
  constructor(root, clips) {
    this.mixer = new AnimationMixer(root);
    this.root = root;
    this.clips = new Map(clips.map(clip => [clip.name, clip]));
    this.mixer.addEventListener('finished', ({ action }) => this.finished?.(action.getClip().name));
  }

  play(name, { loop, fade = .15, speed = 1, finished } = {}) {
    const clip = this.clips.get(name);
    if (!clip) throw new Error(`Missing animation clip ${name}`);
    const next = this.mixer.clipAction(clip);
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(speed)
      .setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.play();
    if (this.action && this.action !== next) {
      if (fade) next.crossFadeFrom(this.action, fade, false);
      else this.action.stop();
    }
    this.action = next;
    this.finished = finished;
  }

  pose(seconds, loop) {
    if (!this.action) return;
    const length = this.action.getClip().duration;
    this.action.time = loop ? seconds % length : Math.max(0, Math.min(length - .0001, seconds));
    this.action.enabled = true;
    this.mixer.update(0);
  }

  update(delta) { this.mixer.update(delta); }

  blendPose(tracks) {
    const names = new Set(tracks.map(track => track.name));
    for (const [name, clip] of this.clips) if (!names.has(name)) this.mixer.existingAction(clip)?.stop();
    for (const { name, time, weight, loop } of tracks) {
      const clip = this.clips.get(name);
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      action.paused = true;
      action.play().setEffectiveWeight(weight);
      action.time = loop ? time % clip.duration : Math.max(0, Math.min(clip.duration - .0001, time));
    }
    this.mixer.update(0);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}
