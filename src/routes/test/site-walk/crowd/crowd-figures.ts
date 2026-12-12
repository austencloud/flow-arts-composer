/**
 * The drawn crowd. Everyone who looks the same shares one set of points and
 * pictures; each guest is one row in a picture of poses, filled in every frame.
 *
 * Three levels of detail by distance, and only guests in view are drawn. Their
 * shadows are a coarser copy that only the sun sees.
 */

import {
  BufferAttribute,
  CompressedTexture,
  DataTexture,
  DynamicDrawUsage,
  FloatType,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  DoubleSide,
  NearestFilter,
  NoColorSpace,
  RED_GREEN_RGTC2_Format,
  RGBA_BPTC_Format,
  RGBAFormat,
  Sphere,
  SRGBColorSpace,
  Vector3,
  type Camera,
  type CompressedPixelFormat,
  type Material,
  type Texture,
  type WebGLRenderer,
} from "three";
import type { AudienceFigure } from "./audience-plan";
import { bodyMaterial, hairMaterial, poseWidth, shadowMaterial, type PersonShape } from "./crowd-material";
import { bodyOf, poseGuest, type CrowdBody, type CrowdClip, type GuestMoment } from "./crowd-motion";
import { GARMENTS, redress } from "./crowd-outfits";
import { copyOf, mipsOf, readPerson, type MeshHead, type PersonFile, type PictureHead } from "./crowd-person-file";

/** Nearer than the first, the finest level; nearer than the second, the middle one (metres, at a 65 degree view). */
const NEAR = 7;
const MIDDLE = 19;
/** How far past a line a guest goes before changing level, so nobody flickers between two. */
const STICKY = 0.6;
const LEVELS = 3;
/** Room for every bone a file may carry: the clips' 22 and the six the page turns itself. */
const BONES = 28;
/** A blink, seconds: the lids coming down, staying shut, and the whole of it. */
const BLINK_DOWN = 0.07;
const BLINK_SHUT = 0.04;
const BLINK = 0.24;
const WIDTH = poseWidth(BONES);

/** Whether this graphics card can read the crowd's pictures. */
export function canDrawCrowd(renderer: WebGLRenderer): boolean {
  return renderer.extensions.has("EXT_texture_compression_bptc") && renderer.extensions.has("EXT_texture_compression_rgtc");
}

function pictureOf(file: PersonFile, picture: PictureHead, format: CompressedPixelFormat, colour: boolean, sharp: number): CompressedTexture {
  const texture = new CompressedTexture(mipsOf(file, picture) as unknown as ImageData[], picture.width, picture.height, format);
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = sharp;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

interface Shared {
  attributes: Record<string, BufferAttribute | InterleavedBufferAttribute>;
  levels: BufferAttribute[];
}

function shapeOf(file: PersonFile, mesh: MeshHead): Shared {
  const places = new InterleavedBuffer(copyOf(file, ...mesh.position, Int16Array), 4);
  const normals = new InterleavedBuffer(copyOf(file, ...mesh.normal, Int8Array), 4);
  return {
    attributes: {
      position: new InterleavedBufferAttribute(places, 3, 0, true),
      aPart: new InterleavedBufferAttribute(places, 1, 3, false),
      normal: new InterleavedBufferAttribute(normals, 3, 0, true),
      aSky: new InterleavedBufferAttribute(normals, 1, 3, true),
      uv: new BufferAttribute(copyOf(file, ...mesh.uv, Uint16Array), 2, true),
      aBones: new BufferAttribute(copyOf(file, ...mesh.bones, Uint8Array), 4, false),
      aWeights: new BufferAttribute(copyOf(file, ...mesh.weights, Uint8Array), 4, true),
    },
    levels: mesh.levels.map(([, at, length]) => new BufferAttribute(mesh.index32 ? copyOf(file, at, length, Uint32Array) : copyOf(file, at, length, Uint16Array), 1)),
  };
}

/** Which guests one drawing shows: their rows in the pose picture. */
class GuestList {
  readonly attribute: InstancedBufferAttribute;
  count = 0;
  private filled = 0;
  private changed = false;

  constructor(size: number) {
    this.attribute = new InstancedBufferAttribute(new Float32Array(size), 1);
    this.attribute.setUsage(DynamicDrawUsage);
  }
  begin(): void {
    this.filled = 0;
  }
  add(row: number): void {
    const list = this.attribute.array as Float32Array;
    if (this.filled >= list.length) return;
    if (list[this.filled] !== row) {
      list[this.filled] = row;
      this.changed = true;
    }
    this.filled += 1;
  }
  end(): void {
    this.count = this.filled;
    if (this.changed) this.attribute.needsUpdate = true;
    this.changed = false;
  }
}

class Person {
  readonly group = new Group();
  readonly lists: GuestList[];
  readonly everyone: GuestList;
  readonly body: CrowdBody;
  private readonly drawn: { mesh: Mesh; list: GuestList }[] = [];
  private readonly materials: Material[];
  readonly pictures: Texture[];

  constructor(file: PersonFile, pose: DataTexture, nudge: { value: Vector3 }, size: number, sharp: number) {
    const { head } = file;
    this.body = bodyOf(file);
    this.lists = Array.from({ length: LEVELS }, () => new GuestList(size));
    this.everyone = new GuestList(size);
    const shape: PersonShape = { pose, bones: BONES, low: new Vector3(...head.low), high: new Vector3(...head.high) };
    const colour = pictureOf(file, head.colour, RGBA_BPTC_Format, true, sharp);
    const bumps = pictureOf(file, head.bumps, RED_GREEN_RGTC2_Format, false, Math.min(sharp, 4));
    const cards = pictureOf(file, head.cards, RGBA_BPTC_Format, true, Math.min(sharp, 4));
    this.pictures = [colour, bumps, cards];
    const body = bodyMaterial(shape, colour, bumps);
    const hair = hairMaterial(shape, cards);
    const bodyShadow = shadowMaterial(shape, nudge, null);
    const hairShadow = shadowMaterial(shape, nudge, cards);
    const unseen = new MeshBasicMaterial({ side: DoubleSide });
    this.materials = [body, hair, bodyShadow, hairShadow, unseen];
    const bodyShape = shapeOf(file, head.body);
    const hairShape = shapeOf(file, head.hair);

    for (const [k, list] of this.lists.entries()) {
      this.add(bodyShape, k, list, body).receiveShadow = true;
      this.add(hairShape, k, list, hair).receiveShadow = true;
    }
    this.addShadow(bodyShape, 1, unseen, bodyShadow);
    this.addShadow(hairShape, 2, hair, hairShadow);
  }

  private add(shape: Shared, level: number, list: GuestList, material: Material): Mesh {
    const geometry = new InstancedBufferGeometry();
    for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
    geometry.setAttribute("aGuest", list.attribute);
    geometry.setIndex(shape.levels[level]!);
    geometry.boundingSphere = new Sphere(new Vector3(), Infinity);
    geometry.instanceCount = 0;
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.drawn.push({ mesh, list });
    this.group.add(mesh);
    return mesh;
  }

  /** Only the sun draws this one: its count is nothing except while a shadow map is being filled. */
  private addShadow(shape: Shared, level: number, material: Material, depth: ReturnType<typeof shadowMaterial>): void {
    const mesh = this.add(shape, level, this.everyone, material);
    const geometry = mesh.geometry as InstancedBufferGeometry;
    mesh.castShadow = true;
    mesh.customDepthMaterial = depth;
    mesh.onBeforeShadow = () => {
      geometry.instanceCount = this.everyone.count;
    };
    mesh.onBeforeRender = () => {
      geometry.instanceCount = 0;
    };
  }

  finish(): void {
    for (const list of [...this.lists, this.everyone]) list.end();
    for (const { mesh, list } of this.drawn) {
      mesh.visible = list.count > 0;
      (mesh.geometry as InstancedBufferGeometry).instanceCount = list.count;
    }
  }

  dispose(): void {
    for (const { mesh } of this.drawn) mesh.geometry.dispose();
    for (const item of [...this.materials, ...this.pictures]) item.dispose();
    this.group.removeFromParent();
  }
}

interface Guest {
  figure: AudienceFigure;
  row: number;
  moment: GuestMoment;
  level: number;
  /** The reaction under way: which clip, when it starts and how long it lasts, in crowd seconds. */
  clip: CrowdClip | null;
  from: number;
  until: number;
  attention: number;
  /** When the next blink starts, how many so far, and where the eyes are headed and when they move on. */
  blinkAt: number;
  blinks: number;
  glanceAt: number;
  glances: number;
  across: number;
  down: number;
}

export type Fetched = (person: string) => Promise<ArrayBuffer>;

/** A settled number in 0..1 for guest `i`, the same every time. */
function dice(i: number, salt: number): number {
  const v = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

const FADE = 0.45;
const ease = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export class WalkCrowd {
  readonly group = new Group();
  /** What they watch, or nothing in particular. */
  watch: { x: number; y: number; z: number } | null = null;
  private readonly nudge = { value: new Vector3() };
  private readonly people = new Map<string, Person>();
  private readonly coming = new Map<string, Promise<void>>();
  private readonly dressOf = new Map<string, PersonFile["head"]["dress"]>();
  private guests: Guest[] = [];
  private pose: DataTexture;
  private numbers: Float32Array;
  private time = 0;
  private nextCheer = 5;
  private round = 0;
  private gone = false;
  private readonly frustum = new Frustum();
  private readonly seen = new Matrix4();
  private readonly ball = new Sphere(new Vector3(), 1.25);

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly fetchPerson: Fetched,
    private readonly size = 256,
  ) {
    this.group.name = "SiteWalk_Crowd";
    this.group.userData.describe = () => this.describe();
    this.numbers = new Float32Array(WIDTH * size * 4);
    this.pose = new DataTexture(this.numbers, WIDTH, size, RGBAFormat, FloatType);
    this.pose.minFilter = NearestFilter;
    this.pose.magFilter = NearestFilter;
    this.pose.generateMipmaps = false;
    this.pose.needsUpdate = true;
  }

  /** Toward the light that throws their shadows. */
  setSun(toward: Vector3): void {
    this.nudge.value.copy(toward).normalize().multiplyScalar(-0.05);
  }

  /** Shows these guests; resolves when the last of them has arrived (or failed to). */
  async show(figures: readonly AudienceFigure[]): Promise<void> {
    this.guests = figures.slice(0, this.size).map((figure, row) => ({
      figure,
      row,
      level: 2,
      clip: null,
      from: 0,
      until: 0,
      attention: figure.talking ? 0 : 0.35 + 0.6 * dice(row, 3),
      blinkAt: 4 * dice(row, 4),
      blinks: 0,
      glanceAt: 2 * dice(row, 5),
      glances: 0,
      across: 0,
      down: 0,
      moment: {
        x: figure.x,
        y: figure.y ?? 0,
        z: figure.z,
        yaw: figure.yaw,
        // Chairs and blankets fit the person as they are.
        scale: figure.seat ? 1 : 0.975 + 0.05 * dice(row, 1),
        time: dice(row, 2) * 60,
        react: null,
        reactTime: 0,
        reactWeight: 0,
        watch: null,
        watchWeight: 0,
      },
    }));
    for (const guest of this.guests) this.dress(guest);
    const needed = [...new Set(this.guests.map((guest) => guest.figure.person))];
    // A few at a time, nearest the front first: the files are large and the pictures go to the card one person a frame.
    const queue = [...needed];
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined && !this.gone; id = queue.shift()) await this.load(id);
    };
    await Promise.all(Array.from({ length: 4 }, worker));
  }

  private load(id: string): Promise<void> {
    const waiting = this.coming.get(id);
    if (waiting) return waiting;
    const job = (async () => {
      try {
        const file = readPerson(await this.fetchPerson(id));
        if (this.gone) return;
        const person = new Person(file, this.pose, this.nudge, this.size, this.renderer.capabilities.getMaxAnisotropy());
        for (const picture of person.pictures) {
          this.renderer.initTexture(picture);
          // The card has it now; let the file go.
          (picture as CompressedTexture).mipmaps = [];
          await new Promise(requestAnimationFrame);
          if (this.gone) {
            person.dispose();
            return;
          }
        }
        this.people.set(id, person);
        for (const guest of this.guests) if (guest.figure.person === id) this.dress(guest, file);
        this.group.add(person.group);
      } catch (error) {
        console.warn(`[site walk] ${id} could not join the crowd`, error);
      }
    })();
    this.coming.set(id, job);
    return job;
  }

  private dress(guest: Guest, file?: PersonFile): void {
    const id = guest.figure.person;
    if (file) this.dressOf.set(id, { ...file.head.dress, child: file.head.child });
    const dress = this.dressOf.get(id);
    if (!dress) return;
    redress(dress, guest.figure.outfit, guest.row).forEach((colour, k) => {
      this.numbers.set(colour, (guest.row * WIDTH + WIDTH - GARMENTS + k) * 4);
    });
  }

  /** Everyone claps and cheers, each in their own time. */
  applaud(share = 0.85): void {
    this.round += 1;
    for (const guest of this.guests) {
      const person = this.people.get(guest.figure.person);
      if (!person || this.time < guest.until) continue;
      if (dice(guest.row, this.round + 10) > share) continue;
      const clips = person.body.react;
      const clip = clips[dice(guest.row, this.round + 20) < 0.68 ? 0 : 1] ?? clips[0];
      if (!clip) continue;
      guest.clip = clip;
      guest.from = this.time + dice(guest.row, this.round + 30) * 1.8;
      // A short clip goes round again; a long one is watched to its end.
      const length = 3.2 + dice(guest.row, this.round + 40) * 3.5;
      guest.until = guest.from + (clip.seconds > length ? Math.min(clip.seconds, 9) : length);
    }
    this.nextCheer = this.time + 15 + dice(this.round, 50) * 14;
  }

  update(delta: number, camera: Camera): void {
    this.time += Math.min(delta, 0.1);
    if (this.time >= this.nextCheer) this.applaud(0.45 + 0.4 * dice(this.round, 60));
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = camera.matrixWorld.elements;
    for (const person of this.people.values()) {
      for (const list of person.lists) list.begin();
      person.everyone.begin();
    }
    for (const guest of this.guests) {
      const person = this.people.get(guest.figure.person);
      if (!person) continue;
      const { moment } = guest;
      moment.time += Math.min(delta, 0.1);
      this.react(guest);
      this.face(guest, delta);
      moment.watch = this.watch;
      moment.watchWeight = this.watch ? guest.attention * (1 - 0.35 * moment.reactWeight) : 0;
      poseGuest(person.body, moment, this.numbers, guest.row * WIDTH * 4);
      person.everyone.add(guest.row);
      this.ball.center.set(moment.x, moment.y + 0.9, moment.z);
      if (!this.frustum.intersectsSphere(this.ball)) continue;
      const far = Math.hypot(moment.x - eye[12]!, moment.y + 1.2 - eye[13]!, moment.z - eye[14]!);
      const nearLine = NEAR + (guest.level === 0 ? STICKY : 0);
      const middleLine = MIDDLE + (guest.level <= 1 ? STICKY : 0);
      guest.level = far < nearLine ? 0 : far < middleLine ? 1 : 2;
      person.lists[guest.level]!.add(guest.row);
    }
    for (const person of this.people.values()) person.finish();
    this.pose.needsUpdate = true;
  }

  /** Blinks, glances, a mouth that moves while talking or cheering, and a coat stirring in the air. */
  private face(guest: Guest, delta: number): void {
    const { moment, row } = guest;
    const t = this.time;
    // A blink every two to six seconds: down fast, a moment shut, up a little slower.
    if (t > guest.blinkAt + BLINK) guest.blinkAt = t + 1.8 + 4.4 * dice(row, 100 + (guest.blinks++ % 4000));
    const since = t - guest.blinkAt;
    moment.blink = since < 0 ? 0 : since < BLINK_DOWN ? since / BLINK_DOWN : since < BLINK_DOWN + BLINK_SHUT ? 1 : Math.max(0, 1 - (since - BLINK_DOWN - BLINK_SHUT) / (BLINK - BLINK_DOWN - BLINK_SHUT));
    // The eyes jump to a new spot near where they were looking every second or three.
    if (t > guest.glanceAt) {
      const k = 9000 + (guest.glances++ % 4000) * 2;
      guest.across = (dice(row, k) * 2 - 1) * 0.16;
      guest.down = (dice(row, k + 1) * 2 - 1) * 0.07 + 0.02;
      guest.glanceAt = t + 0.7 + 2.6 * dice(row, k + 7);
    }
    const jump = Math.min(1, delta * 30);
    moment.glanceAcross = (moment.glanceAcross ?? 0) + (guest.across - (moment.glanceAcross ?? 0)) * jump;
    moment.glanceDown = (moment.glanceDown ?? 0) + (guest.down - (moment.glanceDown ?? 0)) * jump;
    // Talking moves the mouth in syllables; a cheer opens it wide, in breaths; a clap parts the lips.
    const phase = row * 1.37;
    const talk = guest.figure.talking ? 0.28 * Math.abs(Math.sin(t * 9.1 + phase)) * (0.4 + 0.6 * Math.abs(Math.sin(t * 2.3 + phase))) : 0;
    const cheering = moment.react && /cheer|excited|victory|laugh/i.test(moment.react.name);
    const cheer = moment.react ? moment.reactWeight * (cheering ? 0.55 + 0.45 * Math.abs(Math.sin(moment.reactTime * 3.7 + phase)) : 0.12) : 0;
    moment.jaw = Math.max(talk * (1 - moment.reactWeight), cheer);
    // A breeze in a long coat's skirt.
    moment.swayForward = 0.04 * (0.6 * Math.sin(t * 1.3 + phase) + 0.4 * Math.sin(t * 2.3 + 0.7 * phase));
    moment.swaySide = 0.03 * Math.sin(t * 1.05 + 1.9 * phase);
  }

  private react(guest: Guest): void {
    const { moment } = guest;
    if (!guest.clip || this.time < guest.from) {
      moment.reactWeight = 0;
      return;
    }
    if (this.time > guest.until + FADE) {
      guest.clip = null;
      moment.react = null;
      moment.reactWeight = 0;
      return;
    }
    moment.react = guest.clip;
    moment.reactTime = this.time - guest.from;
    moment.reactWeight = ease(moment.reactTime / FADE) * (1 - ease((this.time - guest.until) / FADE));
  }

  /** For checking the crowd from outside: who stands where, and how finely each is drawn. */
  describe() {
    const here = this.guests.filter((guest) => this.people.has(guest.figure.person));
    return {
      asked: this.guests.length,
      arrived: this.people.size,
      guests: here.map(({ figure, level, moment }) => ({ person: figure.person, outfit: figure.outfit, seat: figure.seat, level, x: moment.x, y: moment.y, z: moment.z, yaw: moment.yaw })),
    };
  }

  dispose(): void {
    this.gone = true;
    for (const person of this.people.values()) person.dispose();
    this.people.clear();
    this.pose.dispose();
    this.group.removeFromParent();
  }
}
