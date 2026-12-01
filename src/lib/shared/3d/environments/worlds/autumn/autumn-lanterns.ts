import {
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from "three";

import { sampleAutumnLanternFlicker } from "../../scenes/autumn/runtime/lighting/autumn-lantern-flicker";
import {
  AUTUMN_CLEARING_LAYOUT,
  autumnLanternPosts,
} from "./autumn-clearing-layout";

/**
 * A string of small paper lanterns between two wooden posts at the back-left
 * of the floor, over the start of the path to the cabin. They sway a little,
 * flicker like candles, and give the performer a soft warm fill on the side
 * away from the sun. The posts keep their distance from the floor's rim and
 * the string keeps its length, so it moves out whole as the floor grows.
 */
export interface AutumnLanterns {
  object: Group;
  update(deltaSeconds: number): number;
  setGroundY(groundY: number): void;
  setRim(rimRadius: number): void;
  setMotionScale(scale: number): void;
  dispose(): void;
}

const COUNT = 9;
const SAG = 0.75;
const LANTERN_COLOURS = ["#ffb15a", "#ff8a4a", "#ffd27a"];

const { span: SPAN, postHeight: POST_HEIGHT } = AUTUMN_CLEARING_LAYOUT.edge.lanterns;

export function createAutumnLanterns(options: {
  groundY: number;
  rimRadius: number;
  motionScale: number;
}): AutumnLanterns {
  const object = new Group();
  object.name = "autumn-lanterns";
  object.position.y = options.groundY;
  let motionScale = options.motionScale;
  let elapsed = 0;

  // Built in the string's own frame: x along the string, z away from the floor.
  const start = new Vector3(-SPAN / 2, POST_HEIGHT - 0.12, 0);
  const end = new Vector3(SPAN / 2, POST_HEIGHT - 0.12, 0);
  const postGeometry = new CylinderGeometry(0.05, 0.07, POST_HEIGHT + 0.08, 8);
  postGeometry.translate(0, (POST_HEIGHT + 0.08) / 2 - 0.08, 0);
  const postMaterial = new MeshStandardMaterial({
    name: "Autumn Lantern Post",
    color: new Color("#3b2a1c"),
    roughness: 0.92,
  });
  for (const x of [-SPAN / 2, SPAN / 2]) {
    const post = new Mesh(postGeometry, postMaterial);
    post.name = "autumn-lantern-post";
    post.position.set(x, 0, 0);
    post.rotation.z = x < 0 ? 0.03 : -0.025;
    post.castShadow = true;
    post.receiveShadow = true;
    object.add(post);
  }

  const pointAt = (t: number) =>
    new Vector3()
      .lerpVectors(start, end, t)
      .add(new Vector3(0, -SAG * 4 * t * (1 - t), 0));
  const wirePoints = Array.from({ length: 17 }, (_, i) => pointAt(i / 16));
  const wireGeometry = new TubeGeometry(
    new CatmullRomCurve3(wirePoints),
    48,
    0.009,
    5,
    false
  );
  const wireMaterial = new MeshStandardMaterial({
    name: "Autumn Lantern Wire",
    color: new Color("#1d1611"),
    roughness: 0.7,
  });
  const wire = new Mesh(wireGeometry, wireMaterial);
  wire.name = "autumn-lantern-wire";
  object.add(wire);

  const paper = new SphereGeometry(0.1, 14, 10);
  paper.scale(1, 1.25, 1);
  const cap = new CylinderGeometry(0.045, 0.06, 0.035, 10);
  const stringGeometry = new CylinderGeometry(0.003, 0.003, 1, 4);
  const capMaterial = new MeshStandardMaterial({
    name: "Autumn Lantern Cap",
    color: new Color("#2a1d12"),
    roughness: 0.6,
  });
  const paperMaterials = LANTERN_COLOURS.map(
    (hex, index) =>
      new MeshStandardMaterial({
        name: `Autumn Lantern Paper ${index}`,
        color: new Color(hex).multiplyScalar(0.6),
        emissive: new Color(hex),
        emissiveIntensity: 1.6,
        roughness: 0.9,
      })
  );

  const hangers: { group: Group; phase: number }[] = [];
  for (let index = 0; index < COUNT; index += 1) {
    const t = (index + 0.5) / COUNT;
    const hook = pointAt(t);
    const drop = 0.18 + ((index * 0.37) % 1) * 0.16;
    const group = new Group();
    group.name = `autumn-lantern-${index}`;
    group.position.copy(hook);
    const string = new Mesh(stringGeometry, capMaterial);
    string.scale.y = drop;
    string.position.y = -drop / 2;
    const top = new Mesh(cap, capMaterial);
    top.position.y = -drop;
    const lantern = new Mesh(
      paper,
      paperMaterials[index % paperMaterials.length]!
    );
    lantern.position.y = -drop - 0.13;
    group.add(string, top, lantern);
    object.add(group);
    hangers.push({ group, phase: index * 1.37 });
  }

  // The fill hangs a little below the middle of the string, toward the floor.
  const fill = new PointLight(new Color("#ffad62"), 26, 0, 2);
  fill.name = "autumn-lantern-fill";
  fill.position.copy(pointAt(0.5)).add(new Vector3(0, -0.6, -1.6));
  object.add(fill);

  function place(rimRadius: number): void {
    const { centre } = autumnLanternPosts(rimRadius);
    object.position.x = centre.x;
    object.position.z = centre.z;
    object.rotation.y = centre.yaw;
  }
  place(options.rimRadius);

  return {
    object,
    update(deltaSeconds) {
      elapsed += deltaSeconds * motionScale;
      const flicker = sampleAutumnLanternFlicker(elapsed * 1.3);
      for (const hanger of hangers) {
        hanger.group.rotation.z = Math.sin(elapsed * 0.9 + hanger.phase) * 0.06;
        hanger.group.rotation.x = Math.sin(elapsed * 0.7 + hanger.phase * 1.3) * 0.045;
      }
      for (const material of paperMaterials) {
        material.emissiveIntensity = 1.6 * flicker;
      }
      fill.intensity = 26 * flicker;
      return flicker;
    },
    setGroundY(groundY) {
      object.position.y = groundY;
    },
    setRim(rimRadius) {
      place(rimRadius);
    },
    setMotionScale(scale) {
      motionScale = Math.max(0, scale);
    },
    dispose() {
      wireGeometry.dispose();
      wireMaterial.dispose();
      postGeometry.dispose();
      postMaterial.dispose();
      paper.dispose();
      cap.dispose();
      stringGeometry.dispose();
      capMaterial.dispose();
      for (const material of paperMaterials) material.dispose();
      fill.dispose();
      object.clear();
    },
  };
}
