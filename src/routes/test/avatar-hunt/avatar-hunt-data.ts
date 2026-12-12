/**
 * What the avatar-hunt comparison route puts on stage, and the five IK
 * targets every stage is held to.
 *
 * Pure data and parsing only, so the candidate rules can be tested without a
 * browser. The stage components own everything that touches three.js.
 */
import {
  FIXED_LOCAL_CHARACTERS,
  stagedCandidate,
  type LocalCharacterCandidate,
  type StagedIntakeEntry,
} from "../_lab-kit/local-character-candidates";

export const MAX_STAGES = 8;

export const PRODUCTION_CHARACTER_ID = "ch01";
export const MPFB_REFERENCE_ID = "intake-mpfb-962266499-quality";
export const METAPERSON_ID = "personal-metaperson";
export const HUNT_ID_PREFIX = "intake-hunt-";
/** Used only when the deployed copy of the production character is unreachable. */
export const PRODUCTION_FALLBACK_URL = "/models/avatars/_optimized/ch01.glb";

export type HuntKind = "production" | "reference" | "benchmark" | "hunt";

export interface HuntCandidate {
  /** Character id the viewer resolves: `ch01`, `personal-metaperson`, `intake-*`. */
  id: string;
  kind: HuntKind;
  label: string;
  source: string;
  modelUrl: string;
  /** Tried when `modelUrl` cannot be reached. */
  fallbackUrl: string | null;
  bytes: number | null;
  note: string;
  /** License wording lifted from the manifest note, empty when it has none. */
  license: string;
}

export const HUNT_MODES = ["sequence", "poses"] as const;
export type HuntMode = (typeof HUNT_MODES)[number];

export const STRESS_POSE_IDS = [
  "neutral",
  "overhead",
  "cross-body",
  "depth",
  "low",
] as const;
export type StressPoseId = (typeof STRESS_POSE_IDS)[number];

export const STRESS_POSE_LABELS: Record<StressPoseId, string> = {
  neutral: "Neutral lateral",
  overhead: "Overhead",
  "cross-body": "Crossed",
  depth: "Split depth",
  low: "Low",
};

/** Palm targets in metres for a 1.8 m reference body, as the retired bake-off used. */
export const STRESS_POSE_TARGETS: Record<
  StressPoseId,
  { left: [number, number, number]; right: [number, number, number] }
> = {
  neutral: { left: [0.52, 1.08, 0.08], right: [-0.52, 1.08, 0.08] },
  overhead: { left: [0.3, 1.92, 0.08], right: [-0.3, 1.92, 0.08] },
  "cross-body": { left: [-0.34, 1.3, 0.2], right: [0.34, 1.3, 0.2] },
  depth: { left: [0.48, 1.18, 0.5], right: [-0.48, 1.18, -0.34] },
  low: { left: [0.46, 0.42, 0.14], right: [-0.46, 0.42, 0.14] },
};

export function parseStressPoseId(value: string | null): StressPoseId {
  return (STRESS_POSE_IDS as readonly string[]).includes(value ?? "")
    ? (value as StressPoseId)
    : "neutral";
}

export function parseHuntMode(value: string | null): HuntMode {
  return value === "poses" ? "poses" : "sequence";
}

const LICENSE_PATTERN =
  /licen[cs]e|\bCC0\b|\bCC[ -]BY|public domain|royalty|\bMIT\b|\bCC[ -]?0\b|redistribut|commercial use|terms of use|\bEULA\b/i;

/** Pull the license wording out of a free-text manifest note. */
export function licenseLine(note: string): string {
  const pieces = note
    .split(/\s+[·|]\s+|\r?\n|(?<=[.;])\s+/)
    .map((piece) => piece.trim())
    .filter((piece) => piece.length > 0 && LICENSE_PATTERN.test(piece));
  return pieces.join(" · ");
}

interface ManifestRecord {
  entry: StagedIntakeEntry;
  candidateId: string;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

/**
 * Read every well-formed manifest record, finger rig or not. The hunt shows a
 * candidate whose fingers failed so the failure is visible on the page, which
 * the playground's shared parser deliberately hides.
 */
export function readManifestRecords(value: unknown): ManifestRecord[] {
  if (value === null || typeof value !== "object") return [];
  const raw = (value as { candidates?: unknown }).candidates;
  if (!Array.isArray(raw)) return [];
  const records: ManifestRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (item === null || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = text(record.id);
    const file = text(record.file);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) continue;
    if (!/^[A-Za-z0-9._-]+\.glb$/.test(file)) continue;
    const candidateId = text(record.candidateId, `intake-${id}`);
    if (seen.has(candidateId)) continue;
    seen.add(candidateId);
    const sha = text(record.sha256);
    records.push({
      candidateId,
      entry: {
        id,
        label: text(record.label, id),
        source: text(record.source, "Local character intake pipeline"),
        file,
        bytes: typeof record.bytes === "number" ? record.bytes : null,
        note: text(record.note),
        stagedAt: text(record.stagedAt),
        sha256: /^[a-f0-9]{64}$/i.test(sha) ? sha : "",
      },
    });
  }
  return records;
}

function fromLocal(
  local: LocalCharacterCandidate,
  kind: HuntKind,
  label?: string
): HuntCandidate {
  return {
    id: local.id,
    kind,
    label: label ?? local.label,
    source: local.source,
    modelUrl: local.modelUrl,
    fallbackUrl: null,
    bytes: local.bytes,
    note: local.note,
    license: licenseLine(local.note),
  };
}

/**
 * Production first, then the MPFB reference, the MetaPerson benchmark, and
 * every manifest entry staged as `intake-hunt-*`. A missing or broken manifest
 * leaves the two entries that do not depend on it.
 */
export function buildHuntCandidates(
  manifest: unknown,
  productionModelUrl: string
): HuntCandidate[] {
  const records = readManifestRecords(manifest);
  const out: HuntCandidate[] = [
    {
      id: PRODUCTION_CHARACTER_ID,
      kind: "production",
      label: "Current: Marcus (ch01)",
      source: "Production roster",
      modelUrl: productionModelUrl,
      fallbackUrl:
        productionModelUrl === PRODUCTION_FALLBACK_URL
          ? null
          : PRODUCTION_FALLBACK_URL,
      bytes: null,
      note: "The avatar every visitor sees today.",
      license: "",
    },
  ];

  const mpfb = records.find(
    ({ candidateId }) => candidateId === MPFB_REFERENCE_ID
  );
  if (mpfb) {
    out.push(
      fromLocal(stagedCandidate(mpfb.entry), "reference", "MPFB reference")
    );
  }

  out.push(
    fromLocal(
      FIXED_LOCAL_CHARACTERS[METAPERSON_ID],
      "benchmark",
      "MetaPerson (benchmark, eval-only)"
    )
  );

  for (const { entry, candidateId } of records) {
    if (!candidateId.startsWith(HUNT_ID_PREFIX)) continue;
    out.push(fromLocal(stagedCandidate(entry), "hunt"));
  }
  return out;
}

/** Ids from `?candidates=a,b,c`; the `intake-` prefix is optional. */
export function parseCandidateParam(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Which candidates start on stage. A named list keeps its order and drops
 * unknown names; no list means the first `MAX_STAGES` candidates.
 */
export function selectStageIds(
  available: readonly HuntCandidate[],
  requested: readonly string[]
): string[] {
  if (requested.length === 0)
    return available.slice(0, MAX_STAGES).map(({ id }) => id);
  const ids: string[] = [];
  for (const name of requested) {
    const match = available.find(
      ({ id }) => id === name || id === `intake-${name}`
    );
    if (match && !ids.includes(match.id)) ids.push(match.id);
    if (ids.length === MAX_STAGES) break;
  }
  return ids;
}

export function formatSize(bytes: number | null): string {
  if (bytes === null) return "size unknown";
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/**
 * The one camera every stage shares: a medium shot of the 1.905 m performer
 * (the production default height) with the staffs' reach inside the frame.
 */
export const FRAME = {
  performerHeightMeters: 1.905,
  fov: 32,
  cameraDistance: 4.9,
  cameraHeight: 1.15,
  targetHeight: 0.98,
  /** The production viewer puts the performer’s origin at the body centre, not the floor. */
  sequenceCameraHeight: 0.2,
  sequenceTargetHeight: 0.05,
} as const;
