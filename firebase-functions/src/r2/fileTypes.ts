/**
 * File-name extensions that agree with each upload type assertContentType
 * allows. The first one is the type's own extension.
 */
export const EXTENSIONS_BY_TYPE: Record<string, readonly string[]> = {
  "video/mp4": ["mp4", "m4v"],
  "video/webm": ["webm"],
  "video/quicktime": ["mov", "qt"],
  "video/x-matroska": ["mkv"],
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
};

/**
 * A file name whose extension agrees with the declared type. A name that
 * already agrees (any case) is returned unchanged; otherwise the extension is
 * replaced (or added) with the type's own, so a stored object's name never
 * claims a different type than the one it is served with.
 *
 * Replacing rather than refusing: the recorder's fallback path declares
 * video/webm while naming the file .mp4 (video-recorder.ts falls back to
 * "video/webm"; r2-video-uploader.ts names every Blob .mp4), and refusing it
 * would break those uploads. Returns null for a type with no entry.
 */
export function fileNameForType(fileName: string, contentType: string): string | null {
  const allowed = EXTENSIONS_BY_TYPE[contentType];
  if (!allowed) return null;
  const dot = fileName.lastIndexOf(".");
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const extension = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  if (allowed.includes(extension)) return fileName;
  return `${base}.${allowed[0]}`;
}
