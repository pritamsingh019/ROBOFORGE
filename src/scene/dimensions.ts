import * as THREE from 'three';
import { bodyExtents } from '../sim/kinematics';
import type { RobotConfig } from '../sim/types';

/** Dimension lines around the rover, in the robot's local axes. */
export function buildDimensions(c: RobotConfig): THREE.Group {
  const g = new THREE.Group();
  const { front, rear, halfWidth } = bodyExtents(c);
  const side = halfWidth + 0.09;
  const back = -rear - 0.09;
  const y = 0.004;
  const mm = (v: number) => `${Math.round(v * 1000)} mm`;
  const at = (x: number, z: number, h = y) => new THREE.Vector3(x, h, z);
  dimension(g, at(-rear, side), at(front, side), at(0, -1), `Overall ${mm(front + rear)}`);
  dimension(
    g,
    at(back, -c.wheelbase / 2),
    at(back, c.wheelbase / 2),
    at(1, 0),
    `Wheelbase ${mm(c.wheelbase)}`,
  );
  if (c.sensorFitted) {
    const z = -c.sensorY - 0.09;
    const x = Math.max(front, c.sensorX) + 0.07;
    dimension(
      g,
      at(x, z, 0),
      at(x, z, c.sensorHeight),
      new THREE.Vector3(-1, 0, 0),
      `Sensor ${mm(c.sensorHeight)}`,
    );
  }
  return g;
}

const LINE = new THREE.LineBasicMaterial({ color: 0x7f93ab, transparent: true, opacity: 0.85 });

function dimension(
  g: THREE.Group,
  a: THREE.Vector3,
  b: THREE.Vector3,
  /** Direction from the line back towards the measured part. */
  inward: THREE.Vector3,
  text: string,
): void {
  const tick = inward.clone().multiplyScalar(0.05);
  const over = inward.clone().multiplyScalar(-0.012);
  const points = [
    a,
    b,
    a.clone().add(over),
    a.clone().add(tick),
    b.clone().add(over),
    b.clone().add(tick),
  ];
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), LINE));
  const label = textSprite(text);
  label.position.copy(a).add(b).multiplyScalar(0.5).addScaledVector(inward, -0.035);
  label.position.y += 0.012;
  g.add(label);
}

function textSprite(text: string): THREE.Sprite {
  const scale = 4;
  const canvas = document.createElement('canvas');
  const font = `500 ${13 * scale}px "IBM Plex Sans", sans-serif`;
  let ctx = canvas.getContext('2d')!;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 12 * scale;
  canvas.height = 20 * scale;
  ctx = canvas.getContext('2d')!;
  ctx.font = font;
  ctx.fillStyle = 'rgba(13,18,26,0.82)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#dce6f2';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 6 * scale, canvas.height / 2 + scale);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  // Constant size on screen, whatever the zoom.
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, sizeAttenuation: false, depthTest: false, toneMapped: false }),
  );
  sprite.renderOrder = 5;
  sprite.userData.pixels = { x: canvas.width / scale, y: canvas.height / scale };
  return sprite;
}

/** Keeps labels at a fixed pixel size for the current viewport and lens. */
export function sizeLabels(g: THREE.Group, viewportHeight: number, fovDeg: number): void {
  const unit = (2 * Math.tan((fovDeg * Math.PI) / 360)) / viewportHeight;
  for (const o of g.children) {
    if (!(o instanceof THREE.Sprite)) continue;
    const { x, y } = o.userData.pixels as { x: number; y: number };
    o.scale.set(x * unit, y * unit, 1);
  }
}

export function disposeDimensions(g: THREE.Group): void {
  for (const o of g.children) {
    if (o instanceof THREE.LineSegments) o.geometry.dispose();
    if (o instanceof THREE.Sprite) {
      o.material.map?.dispose();
      o.material.dispose();
    }
  }
  g.clear();
}
