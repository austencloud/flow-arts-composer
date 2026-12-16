/**
 * Where the prop picker's live tiles get their motion: the app's main
 * animation player (the module singleton the viewer and Create's player share).
 *
 * While that player is playing, the tiles copy its two hands each frame, so
 * they move in time with it. While it is paused, the tiles keep going on
 * their own clock from where it stopped, at its speed, so the picker still
 * shows every prop in motion. With no sequence loaded there is no motion and
 * the tiles keep their still pictures.
 */
import type { LiveMotion } from "./live-prop-tiles.js";

/** The parts of the playback controller the tiles read; nothing here drives it. */
export interface MirroredPlayback {
  getMirror(): {
    playing: boolean;
    speed: number;
    totalBeats: number;
    step: number;
  } | null;
  getCurrentPropStates(): LiveMotion;
  samplePropStateAt(step: number): LiveMotion;
}

export interface LiveMotionSource {
  motion(): LiveMotion | null;
  /** Poses across the whole sequence, the same list until the sequence changes. */
  samples(): readonly LiveMotion[] | null;
}

/** Samples a beat; enough that a fast turn's widest reach is caught. */
const SAMPLES_PER_BEAT = 24;

export function mirrorPlayback(
  playback: MirroredPlayback,
  now: () => number = () => performance.now()
): LiveMotionSource {
  let samples: LiveMotion[] | null = null;
  let sampledBeats = 0;
  // The tiles' own clock while the player is paused: where it started, when.
  let clock: { from: number; at: number } | null = null;

  return {
    motion() {
      const mirror = playback.getMirror();
      if (!mirror) {
        clock = null;
        return null;
      }
      if (mirror.playing) {
        clock = null;
        return playback.getCurrentPropStates();
      }
      const t = now();
      clock ??= { from: Math.max(1, mirror.step), at: t };
      const beats = mirror.totalBeats;
      const speed = mirror.speed > 0 ? mirror.speed : 1;
      const travelled = ((t - clock.at) / 1000) * speed;
      const step = 1 + ((clock.from - 1 + travelled) % beats);
      return playback.samplePropStateAt(step);
    },
    samples() {
      const mirror = playback.getMirror();
      if (!mirror) {
        samples = null;
        sampledBeats = 0;
        return null;
      }
      if (samples === null || sampledBeats !== mirror.totalBeats) {
        const poses: LiveMotion[] = [];
        const end = mirror.totalBeats + 1;
        for (let i = SAMPLES_PER_BEAT; i <= end * SAMPLES_PER_BEAT; i += 1) {
          poses.push(playback.samplePropStateAt(i / SAMPLES_PER_BEAT));
        }
        samples = poses;
        sampledBeats = mirror.totalBeats;
      }
      return samples;
    },
  };
}
