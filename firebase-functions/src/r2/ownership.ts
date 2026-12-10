/**
 * R2 key shape checks, for keys a client sends and keys the server builds.
 *
 * The prefix test alone let a key such as `users/<me>/../<them>/clip.mp4`
 * through. R2 stores keys literally today, but a key that only looks like it
 * climbs out is never one this app should write or accept, so a `.` or `..`
 * segment, an empty segment, a backslash or a leading slash is refused outright
 * rather than trusted to stay literal. Dots inside a name (`clip..v2.mp4`) are
 * fine.
 */

/** True when the key has a backslash or a `.`, `..` or empty segment. */
export function hasUnsafeSegment(key: string): boolean {
  if (key.includes("\\")) return true;
  return key.split("/").some((s) => s === "" || s === "." || s === "..");
}

/** Does a client-supplied key sit inside the caller's own folder? */
export function isOwnedKey(callerUid: string, key: string): boolean {
  if (typeof key !== "string" || key.length === 0) return false;
  if (hasUnsafeSegment(key)) return false;
  return key.startsWith(`users/${callerUid}/`);
}

/**
 * The object key for an upload, from structured inputs (the client never sends
 * the key itself). Characters outside letters, digits, `_`, `-` and `.` are
 * dropped; null when what is left would make an unsafe key (an id of `..`, or
 * one made only of dropped characters, which leaves an empty segment).
 */
export function buildR2Key(
  userId: string,
  category: string,
  sequenceId: string,
  fileName: string
): string | null {
  const safe = (s: string) => String(s).replace(/[^a-zA-Z0-9_\-.]/g, "");
  const key = `users/${safe(userId)}/${safe(category)}/${safe(sequenceId)}/${safe(fileName)}`;
  return hasUnsafeSegment(key) ? null : key;
}
