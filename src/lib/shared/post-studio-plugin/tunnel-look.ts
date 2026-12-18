import type { PostProject } from "@austencloud/video-editor/core";
import type { PostAnimationItem } from "./item-kinds";

type Appearance = NonNullable<PostAnimationItem["animationAppearance"]>;

/** An animation clip that draws a tunnel: people behind it, or part of the cast. */
function drawsTunnel(item: { kind: string }): item is PostAnimationItem {
  if (item.kind !== "animation") return false;
  const clip = item as PostAnimationItem;
  return Boolean(clip.followers?.length) || clip.part != null;
}

/**
 * The clips one tunnel is drawn with, the given clip among them. A tunnel
 * built the older way is many clips: the whole cast on one, then a clip per
 * person and per hand as it splits (each with `part`). They all draw the
 * post's one sequence, so every animation clip that draws a tunnel belongs to
 * it. Empty when the clip draws no tunnel or is the tunnel's only clip, so a
 * look change there has no one else to reach.
 */
export function tunnelLookClips(
  project: PostProject,
  itemId: string
): PostAnimationItem[] {
  const clips = project.tracks.flatMap((track) =>
    track.items.filter(drawsTunnel)
  );
  if (clips.length < 2 || !clips.some((clip) => clip.id === itemId)) return [];
  return clips;
}

/**
 * Another tunnel clip's look after a change made on one of them: only the
 * settings that change moved, so whatever else that clip has of its own
 * stays. A clip with no look of its own was drawing the app's look, so it
 * takes the whole new one and the tunnel matches.
 */
export function tunnelLookFor(
  own: Appearance | undefined,
  changed: Appearance,
  keys: readonly (keyof Appearance)[]
): Appearance {
  if (!own) return changed;
  const next: Record<string, unknown> = { ...own };
  for (const key of keys) {
    if (changed[key] === undefined) delete next[key];
    else next[key] = changed[key];
  }
  return next as Appearance;
}
