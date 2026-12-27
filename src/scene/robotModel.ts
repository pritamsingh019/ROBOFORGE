import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BEAM_ANGLES_DEG, PLATFORM } from '../sim/kinematics';
import { rad } from '../sim/geometry';
import type { RobotConfig } from '../sim/types';
import type { Part } from '../state/store';
import { MODULES, benchPoint, isFitted, mountPoint, type Module } from './assembly';

const metal = (color: number, roughness = 0.45, metalness = 0.7) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

const MAT = {
  hull: metal(0x24405f, 0.38, 0.55),
  deck: metal(0x161c25, 0.6, 0.6),
  trim: metal(0x9fb0c2, 0.3, 0.9),
  tyre: new THREE.MeshStandardMaterial({ color: 0x0c0e11, roughness: 0.92 }),
  accent: new THREE.MeshStandardMaterial({
    color: 0x07222b,
    emissive: 0x1ec8e0,
    emissiveIntensity: 1.6,
  }),
  crate: new THREE.MeshStandardMaterial({ color: 0xb9772b, roughness: 0.7, metalness: 0.1 }),
  strap: metal(0x2a2f37, 0.7, 0.3),
};

/**
 * Builds the rover from its configuration at true scale. Local axes: +X
 * forward, +Y up, −Z left, matching the scene's mapping of the plane frame.
 */
export class RobotModel {
  readonly group = new THREE.Group();
  private readonly parts = new Map<Part, THREE.Group>();
  private wheels: THREE.Object3D[] = [];
  private beams: THREE.Line[] = [];
  private beamDots: THREE.Mesh[] = [];
  private beamGroup: THREE.Group | null = null;
  private explode = 0;
  private readonly modules = new Map<Module, THREE.Group>();
  /** Displacement of each module from its mount; survives rebuilds. */
  private readonly placement: Record<Module, THREE.Vector3> = {
    left: new THREE.Vector3(),
    right: new THREE.Vector3(),
    sensor: new THREE.Vector3(),
    payload: new THREE.Vector3(),
  };
  private drop: Record<Module, number> = { left: 0, right: 0, sensor: 0, payload: 0 };
  private offsets: [THREE.Object3D, THREE.Vector3, THREE.Vector3][] = [];
  private config: RobotConfig | null = null;

  build(c: RobotConfig): void {
    if (c === this.config) return;
    this.config = c;
    disposeChildren(this.group);
    this.parts.clear();
    this.modules.clear();
    this.wheels = [];
    this.offsets = [];
    const r = c.wheelDiameter / 2;
    const deckY = Math.max(r + 0.02, 0.06);
    const hullH = 0.075;
    const top = deckY + hullH;

    const chassis = this.part('chassis');
    const hull = mesh(
      new RoundedBoxGeometry(c.chassisLength, hullH, c.chassisWidth, 4, 0.016),
      MAT.hull,
    );
    hull.position.y = deckY + hullH / 2;
    const deck = mesh(
      new RoundedBoxGeometry(c.chassisLength * 0.86, 0.008, c.chassisWidth * 0.84, 2, 0.003),
      MAT.deck,
    );
    deck.position.y = top + 0.004;
    const bumper = mesh(
      new RoundedBoxGeometry(0.016, 0.03, c.chassisWidth * 0.92, 3, 0.006),
      MAT.trim,
    );
    bumper.position.set(c.chassisLength / 2 - 0.006, deckY + 0.022, 0);
    const strip = mesh(new THREE.BoxGeometry(0.004, 0.006, c.chassisWidth * 0.6), MAT.accent);
    strip.position.set(c.chassisLength / 2 + 0.001, deckY + 0.055, 0);
    chassis.add(hull, deck, bumper, strip);
    for (const side of [-1, 1]) {
      const rail = mesh(new THREE.BoxGeometry(c.chassisLength * 0.8, 0.005, 0.003), MAT.accent);
      rail.position.set(0, deckY + 0.055, (side * c.chassisWidth) / 2);
      chassis.add(rail);
      // Passive casters fore and aft; modelled as frictionless.
      const caster = mesh(new THREE.SphereGeometry(0.02, 20, 14), MAT.trim);
      caster.position.set(side * (c.chassisLength / 2 - 0.045), 0.02, 0);
      const stem = mesh(
        new THREE.CylinderGeometry(0.009, 0.012, Math.max(0.01, deckY - 0.03)),
        MAT.deck,
      );
      stem.position.set(caster.position.x, (deckY + 0.03) / 2, 0);
      chassis.add(caster, stem);
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bolt = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.004, 6), MAT.trim);
        bolt.position.set(sx * c.chassisLength * 0.39, top + 0.009, sz * c.chassisWidth * 0.37);
        chassis.add(bolt);
      }
    }

    const drive = this.part('drivetrain');
    for (const [module, side] of [
      ['left', -1],
      ['right', 1],
    ] as const) {
      const unit = this.module(module, drive);
      const half = c.wheelbase / 2;
      const axle = mesh(new THREE.CylinderGeometry(0.008, 0.008, half, 12), MAT.trim);
      axle.rotation.x = Math.PI / 2;
      axle.position.set(0, r, (side * half) / 2);
      const wheel = buildWheel(r);
      wheel.position.set(0, r, side * half);
      this.wheels.push(wheel);
      this.explodable(wheel, new THREE.Vector3(0, 0, side * 0.16));
      const motor = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.07, 20), MAT.deck);
      motor.rotation.x = Math.PI / 2;
      motor.position.set(0, r, side * Math.max(0.04, half - 0.06));
      this.explodable(motor, new THREE.Vector3(0, 0, side * 0.07));
      unit.add(axle, wheel, motor);
    }

    const sensor = this.part('sensor');
    const mast = new THREE.Group();
    mast.position.set(c.sensorX, 0, -c.sensorY);
    mast.rotation.y = rad(c.sensorYawDeg);
    const head = mesh(new RoundedBoxGeometry(0.03, 0.026, 0.066, 3, 0.006), MAT.deck);
    head.position.y = c.sensorHeight;
    const lens = mesh(new THREE.BoxGeometry(0.004, 0.012, 0.052), MAT.accent);
    lens.position.set(0.016, c.sensorHeight, 0);
    mast.add(head, lens);
    // The mast bridges between the head and the hull, above or below it.
    const anchor = c.sensorHeight > top ? top : Math.min(deckY, c.sensorHeight);
    const span = Math.abs(c.sensorHeight - anchor);
    if (span > 0.02) {
      const post = mesh(new THREE.CylinderGeometry(0.006, 0.006, span, 12), MAT.trim);
      post.position.y = (c.sensorHeight + anchor) / 2;
      mast.add(post);
    }
    this.module('sensor', sensor).add(mast);
    this.explodable(mast, new THREE.Vector3(0.14, 0.1, 0));

    const payload = this.part('payload');
    this.module('payload', payload).add(this.buildPayload(c, top, deckY));
    // Vertical drop that puts each removed part on the floor.
    this.drop = {
      left: 0,
      right: 0,
      sensor: -(span > 0.02 ? Math.min(anchor, c.sensorHeight) : c.sensorHeight - 0.013),
      payload: -(c.payloadMount === 'front' ? deckY - 0.006 : top + 0.008),
    };

    this.buildBeams(c);
    this.applyExplode();
  }

  private buildPayload(c: RobotConfig, top: number, deckY: number): THREE.Group {
    const g = new THREE.Group();
    // Crate volume follows payload mass at constant density.
    const side = 0.085 * Math.cbrt(c.payloadMass);
    const front = c.payloadMount === 'front';
    const w = Math.min(side * 1.25, c.chassisWidth * 0.8);
    const l = front ? PLATFORM.frontRackDepth - 0.015 : Math.min(side * 1.2, c.chassisLength * 0.5);
    const h = Math.min(0.22, (side ** 3 * 1.2) / (w * l));
    const crate = mesh(new RoundedBoxGeometry(l, h, w, 3, 0.006), MAT.crate);
    const base = front ? deckY : top + 0.008;
    const x = front ? c.chassisLength / 2 + PLATFORM.frontRackDepth / 2 : -c.chassisLength * 0.12;
    crate.position.set(x, base + h / 2, 0);
    g.add(crate);
    for (const k of [-0.28, 0.28]) {
      const strap = mesh(new THREE.BoxGeometry(l + 0.004, h + 0.004, 0.014), MAT.strap);
      strap.position.set(x, base + h / 2, k * w);
      g.add(strap);
    }
    if (front) {
      const tray = mesh(
        new THREE.BoxGeometry(PLATFORM.frontRackDepth, 0.006, c.chassisWidth * 0.85),
        MAT.trim,
      );
      tray.position.set(x, deckY - 0.003, 0);
      g.add(tray);
    }
    this.explodable(g, new THREE.Vector3(front ? 0.12 : 0, 0.18, 0));
    return g;
  }

  private buildBeams(c: RobotConfig): void {
    this.beams = [];
    this.beamDots = [];
    const g = new THREE.Group();
    g.position.set(c.sensorX, c.sensorHeight, -c.sensorY);
    for (const a of BEAM_ANGLES_DEG) {
      const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(1, 0, 0),
      ]);
      const beam = new THREE.Line(
        geometry,
        new THREE.LineBasicMaterial({ color: 0x35d0e6, transparent: true, opacity: 0.5 }),
      );
      beam.rotation.y = rad(c.sensorYawDeg + a);
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0xffb340 }),
      );
      dot.position.x = 1;
      const holder = new THREE.Group();
      holder.rotation.y = beam.rotation.y;
      beam.rotation.y = 0;
      holder.add(beam, dot);
      g.add(holder);
      this.beams.push(beam);
      this.beamDots.push(dot);
    }
    this.group.add(g);
    this.beamGroup = g;
  }

  showBeams(visible: boolean): void {
    if (this.beamGroup) this.beamGroup.visible = visible;
  }

  /** `readings` in metres per beam; null draws the beam at full range. */
  setBeams(readings: (number | null)[], range: number): void {
    this.beams.forEach((beam, i) => {
      const d = readings[i] ?? null;
      beam.scale.x = d ?? range;
      const material = beam.material as THREE.LineBasicMaterial;
      material.color.set(d === null ? 0x35d0e6 : 0xffb340);
      material.opacity = d === null ? 0.3 : 0.95;
      const dot = this.beamDots[i]!;
      dot.visible = d !== null;
      dot.position.x = d ?? 0;
    });
  }

  /**
   * Positions every module: on its mount, on the bench, or under the pointer.
   * Moves are eased so that a part visibly travels when it snaps on or off.
   */
  placeModules(
    bench: boolean,
    held: { module: Module; at: THREE.Vector3 } | null,
    dt: number,
  ): void {
    const c = this.config!;
    for (const module of MODULES) {
      const group = this.modules.get(module)!;
      const fitted = isFitted(c, module);
      const dragged = held?.module === module && !fitted;
      const goal = new THREE.Vector3();
      if (!fitted) {
        goal.copy(dragged ? held.at : benchPoint(module)).sub(mountPoint(c, module));
        goal.y = dragged ? 0.03 : this.drop[module];
      }
      const p = this.placement[module];
      p.lerp(goal, dragged || !bench ? 1 : 1 - Math.exp(-dt * 14));
      group.position.copy(p);
      group.visible = fitted || bench;
    }
  }

  spinWheels(leftAngle: number, rightAngle: number): void {
    // Built in order −Z (left), +Z (right).
    this.wheels[0]!.rotation.z = -leftAngle;
    this.wheels[1]!.rotation.z = -rightAngle;
  }

  /** Eases towards an exploded (1) or assembled (0) view. */
  animateExplode(target: number, dt: number): void {
    if (Math.abs(target - this.explode) < 1e-3) return;
    this.explode += (target - this.explode) * Math.min(1, dt * 7);
    this.applyExplode();
  }

  highlight(part: Part | null): void {
    for (const [name, g] of this.parts) {
      g.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const base = o.userData.base as THREE.Material;
        o.material = name === part ? highlighted(base) : base;
      });
    }
  }

  partAt(ray: THREE.Raycaster): Part | null {
    return hitName(ray, this.parts)?.name ?? null;
  }

  moduleAt(ray: THREE.Raycaster): { name: Module; point: THREE.Vector3 } | null {
    // The chassis is included so that parts behind it cannot be grabbed through it.
    const hit = hitName(
      ray,
      new Map<Part | Module, THREE.Group>([
        ...this.modules,
        ['chassis', this.parts.get('chassis')!],
      ]),
    );
    return hit && hit.name !== 'chassis' ? { name: hit.name as Module, point: hit.point } : null;
  }

  private part(name: Part): THREE.Group {
    const g = new THREE.Group();
    this.parts.set(name, g);
    this.group.add(g);
    return g;
  }

  private module(name: Module, parent: THREE.Group): THREE.Group {
    const g = new THREE.Group();
    this.modules.set(name, g);
    parent.add(g);
    return g;
  }

  private explodable(o: THREE.Object3D, by: THREE.Vector3): void {
    this.offsets.push([o, o.position.clone(), by]);
  }

  private applyExplode(): void {
    for (const [o, home, by] of this.offsets) {
      o.position.copy(home).addScaledVector(by, this.explode);
    }
  }
}

/** Nearest hit among named groups. */
function hitName<K>(
  ray: THREE.Raycaster,
  groups: Map<K, THREE.Group>,
): { name: K; point: THREE.Vector3 } | null {
  const visible = [...groups.values()].filter((g) => g.visible);
  for (const hit of ray.intersectObjects(visible, true)) {
    for (const [name, g] of groups) {
      let o: THREE.Object3D | null = hit.object;
      while (o && o !== g) o = o.parent;
      if (o) return { name, point: hit.point };
    }
  }
  return null;
}

function buildWheel(r: number): THREE.Group {
  const g = new THREE.Group();
  const w = PLATFORM.wheelWidth;
  const tyre = mesh(new THREE.CylinderGeometry(r, r, w, 40), MAT.tyre);
  tyre.rotation.x = Math.PI / 2;
  const rim = mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.004, 32), MAT.trim);
  rim.rotation.x = Math.PI / 2;
  const hub = mesh(new THREE.CylinderGeometry(r * 0.2, r * 0.2, w + 0.012, 6), MAT.accent);
  hub.rotation.x = Math.PI / 2;
  g.add(tyre, rim, hub);
  for (let i = 0; i < 5; i++) {
    const spoke = mesh(new THREE.BoxGeometry(r * 1.1, r * 0.1, w + 0.008), MAT.deck);
    spoke.rotation.z = (i / 5) * Math.PI;
    g.add(spoke);
  }
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const lug = mesh(new THREE.BoxGeometry(0.004, r * 0.14, w * 1.02), MAT.tyre);
    lug.position.set(Math.cos(a) * r * 0.985, Math.sin(a) * r * 0.985, 0);
    lug.rotation.z = a;
    g.add(lug);
  }
  return g;
}

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.base = material;
  return m;
}

const highlightCache = new Map<THREE.Material, THREE.Material>();
function highlighted(base: THREE.Material): THREE.Material {
  let h = highlightCache.get(base);
  if (!h) {
    const copy = (base as THREE.MeshStandardMaterial).clone();
    if (copy.emissiveIntensity <= 1) {
      copy.emissive.set(0x2a6fe8);
      copy.emissiveIntensity = 0.45;
    }
    h = copy;
    highlightCache.set(base, h);
  }
  return h;
}

/** Frees per-instance geometry; materials here are shared and kept. */
export function disposeChildren(group: THREE.Object3D): void {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Line) o.geometry.dispose();
  });
  group.clear();
}
