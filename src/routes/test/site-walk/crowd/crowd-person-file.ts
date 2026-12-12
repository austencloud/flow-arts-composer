/**
 * Reads one `.person` file: a finished figure with its clothes, three levels of
 * detail, pictures the graphics card takes as they are, a 22-bone skeleton and
 * the clips it lives in.
 *
 * The files are made and kept on this PC only and are never part of the repo or
 * a build; the dev server hands them to the site walk (see
 * `vite-plugin-site-walk-sites.ts`). Layout: "CRWD", the header's length, a JSON
 * header, then the arrays it points into, each on a 16-byte step.
 */

/** Where an array lies after the header: byte offset, byte length. */
type Span = [at: number, length: number];

export interface PictureHead {
  width: number;
  height: number;
  mips: [width: number, height: number, at: number, length: number][];
}

export interface MeshHead {
  count: number;
  index32: boolean;
  position: Span;
  normal: Span;
  uv: Span;
  bones: Span;
  weights: Span;
  /** Nearest first: how many indices, and where they are. */
  levels: [indices: number, at: number, length: number][];
}

export interface ClipHead {
  name: string;
  frames: number;
  turns: Span;
  hips?: Span;
}

export interface PersonHead {
  version: 1;
  id: string;
  sex: "f" | "m";
  child: boolean;
  height: number;
  seat: "chair" | "ground" | null;
  seatHeight: number;
  fps: number;
  bones: string[];
  parents: number[];
  offsets: [number, number, number][];
  bindTurns: [number, number, number, number][];
  bindPlaces: [number, number, number][];
  eyes: [number, number, number];
  low: [number, number, number];
  high: [number, number, number];
  body: MeshHead;
  hair: MeshHead;
  colour: PictureHead;
  bumps: PictureHead;
  cards: PictureHead;
  rest: ClipHead;
  react: ClipHead[];
  /** The garments' own colours (linear), for giving a second copy of someone other clothes. */
  dress: DressColours;
}

export interface DressColours {
  top: [number, number, number];
  bottom: [number, number, number];
  hat: [number, number, number] | null;
  scarf: [number, number, number] | null;
  /** A checked, striped or printed top keeps its pattern: its hue turns instead. */
  pattern: boolean;
  denim: boolean;
  /** Set by the page from the person's own head: children's coats stay bright. */
  child?: boolean;
}

export interface PersonFile {
  head: PersonHead;
  bytes: ArrayBuffer;
  /** Where the arrays start. */
  start: number;
}

const MAGIC = 0x44575243; // "CRWD", little endian

export function readPerson(bytes: ArrayBuffer): PersonFile {
  const view = new DataView(bytes);
  if (bytes.byteLength < 8 || view.getUint32(0, true) !== MAGIC) throw new Error("not a person file");
  const length = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 8, length))) as PersonHead;
  if (head.version !== 1) throw new Error(`person file version ${String(head.version)}`);
  return { head, bytes, start: 8 + length };
}

type Numbers = Float32Array | Int16Array | Int8Array | Uint16Array | Uint32Array | Uint8Array;
type Of<T extends Numbers> = { new (length: number): T; readonly BYTES_PER_ELEMENT: number };

/** A copy of one array, so the file itself can be let go once its pictures are on the card. */
export function copyOf<T extends Numbers>(file: PersonFile, at: number, length: number, Kind: Of<T>): T {
  const out = new Kind(length / Kind.BYTES_PER_ELEMENT);
  new Uint8Array(out.buffer).set(new Uint8Array(file.bytes, file.start + at, length));
  return out;
}

export interface Mip {
  data: Uint8Array;
  width: number;
  height: number;
}

/** A picture's levels, as views into the file. */
export function mipsOf(file: PersonFile, picture: PictureHead): Mip[] {
  return picture.mips.map(([width, height, at, length]) => ({ data: new Uint8Array(file.bytes, file.start + at, length), width, height }));
}
