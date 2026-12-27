import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { PLATFORM } from '../sim/kinematics';
import { rad } from '../sim/geometry';
import type { Part } from '../sim/params';
import { batterySpec, chassisSpec, motorSpec, sensorSpec } from '../sim/registry';
import type { RobotConfig, Vec2 } from '../sim/types';
import {
  MODULES,
  batteryX,
  benchPoint,
  bodyLevels,
  isFitted,
  mountPoint,
  type Module,
} from './assembly';

const metal = (color: number, roughness = 0.45, metalness = 0.7) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });
const plastic = (color: number, roughness = 0.6) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 });

const MAT = {
  paint: new THREE.MeshPhysicalMaterial({
    color: 0x174f9e,
    roughness: 0.42,
    metalness: 0.25,
    clearcoat: 0.6,
    clearcoatRoughness: 0.3,
  }),
  deck: metal(0x3a4350, 0.55, 0.65),
  dark: metal(0x1b2028, 0.55, 0.5),
  steel: metal(0xb4c0cc, 0.32, 0.95),
  brass: metal(0xc79a4b, 0.35, 0.9),
  tyre: plastic(0x15171a, 0.95),
  hub: metal(0xc9d2dc, 0.3, 0.85),
  board: plastic(0x0f5a43, 0.5),
  chip: plastic(0x0d0f12, 0.4),
  cell: plastic(0x23272f, 0.55),
  label: plastic(0xe0992f, 0.55),
  wireRed: plastic(0xb8312c, 0.6),
  wireBlack: plastic(0x121417, 0.6),
  glass: new THREE.MeshPhysicalMaterial({
    color: 0x06141c,
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1,
  }),
  light: new THREE.MeshStandardMaterial({
    color: 0x07222b,
    emissive: 0x35d0e6,
    emissiveIntensity: 1.6,
  }),
  crate: plastic(0x94632f, 0.8),
  strap: plastic(0x262b33, 0.8),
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
  private readonly placement = Object.fromEntries(
    MODULES.map((m) => [m, new THREE.Vector3()]),
  ) as Record<Module, THREE.Vector3>;
  private drop: Record<Module, number> = { left: 0, right: 0, battery: 0, sensor: 0, payload: 0 };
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
    const { base, deck } = bodyLevels(c);

    this.buildChassis(c, base, deck);
    this.buildDrives(c);
    this.module('battery', this.part('battery')).add(this.buildBattery(c, deck));
    const sensorDrop = this.buildSensor(c, base, deck);
    this.module('payload', this.part('payload')).add(this.buildPayload(c, base, deck));
    // Vertical drop that puts each removed part on the floor.
    this.drop = {
      left: 0,
      right: 0,
      battery: -(deck + 0.002),
      sensor: -sensorDrop,
      payload: -(c.payloadMount === 'front' ? base - 0.006 : deck + 0.002),
    };
    this.buildBeams(c);
    this.applyExplode();
  }

  private buildChassis(c: RobotConfig, base: number, top: number): void {
    const g = this.part('chassis');
    const spec = chassisSpec(c.chassis);
    const outline = spec.outline(c.chassisLength, c.chassisWidth);
    const tubHeight = 0.044;
    const tub = mesh(prism(outline, tubHeight, 0.004), MAT.paint);
    tub.position.y = base;
    const plate = mesh(prism(scaled(outline, 0.985), 0.005, 0.0015, slots(c)), MAT.deck);
    plate.position.y = top - 0.005;
    g.add(tub, plate);

    // Standoffs carry the deck plate above the painted tub.
    const posts = c.chassis === 'plate' ? 0.41 : 0.3;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = sx * c.chassisLength * (sx > 0 ? posts * 0.9 : posts);
        const z = sz * c.chassisWidth * (c.chassis === 'plate' ? 0.41 : 0.3);
        const gap = top - 0.005 - base - tubHeight;
        const post = mesh(new THREE.CylinderGeometry(0.005, 0.005, gap, 6), MAT.brass);
        post.position.set(x, base + tubHeight + gap / 2, z);
        const bolt = mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.004, 6), MAT.steel);
        bolt.position.set(x, top + 0.002, z);
        g.add(post, bolt);
      }
    }
    // Controller board between tub and deck, visible from the side.
    const board = mesh(
      new THREE.BoxGeometry(c.chassisLength * 0.42, 0.003, c.chassisWidth * 0.56),
      MAT.board,
    );
    board.position.set(c.chassisLength * 0.06, base + tubHeight + 0.007, 0);
    g.add(board);
    for (const [x, z, s] of [
      [0, 0, 0.026],
      [0.05, 0.04, 0.014],
      [-0.045, -0.035, 0.016],
    ] as const) {
      const chip = mesh(new THREE.BoxGeometry(s, 0.006, s), MAT.chip);
      chip.position.set(board.position.x + x, base + tubHeight + 0.011, z);
      g.add(chip);
    }

    const front = Math.max(...outline.map((p) => p.x));
    const nose = 2 * Math.max(...outline.filter((p) => p.x > front - 1e-6).map((p) => p.y));
    const faceWidth = c.chassis === 'round' ? 0.06 : nose * 0.86;
    if (c.chassis !== 'round') {
      const bumper = mesh(new RoundedBoxGeometry(0.014, 0.018, faceWidth, 3, 0.006), MAT.dark);
      bumper.position.set(front - 0.004, base + 0.013, 0);
      g.add(bumper);
    }
    for (const side of [-1, 1]) {
      const lamp = mesh(new RoundedBoxGeometry(0.006, 0.008, 0.026, 2, 0.002), MAT.light);
      lamp.position.set(front - 0.001, base + 0.032, side * faceWidth * 0.36);
      g.add(lamp);
      // Passive casters fore and aft; modelled as frictionless.
      const x = side * (c.chassisLength / 2 - 0.05);
      const ball = mesh(new THREE.SphereGeometry(0.018, 24, 16), MAT.steel);
      ball.position.set(x, 0.018, 0);
      const cup = mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.016, 24), MAT.dark);
      cup.position.set(x, 0.03, 0);
      const stem = mesh(
        new THREE.CylinderGeometry(0.011, 0.011, Math.max(0.004, base - 0.036), 16),
        MAT.steel,
      );
      stem.position.set(x, 0.036 + (base - 0.036) / 2, 0);
      g.add(ball, cup, stem);
    }
    this.explodable(plate, new THREE.Vector3(0, 0.07, 0));
  }

  private buildDrives(c: RobotConfig): void {
    const drive = this.part('drivetrain');
    const r = c.wheelDiameter / 2;
    const half = c.wheelbase / 2;
    // Bigger motors are drawn bigger; the footprint is not affected.
    const size = 0.013 + 0.018 * Math.min(1, motorSpec(c.motor).mass / 0.6);
    for (const [module, side] of [
      ['left', -1],
      ['right', 1],
    ] as const) {
      const unit = this.module(module, drive);
      const wheel = buildWheel(r);
      wheel.position.set(0, r, side * half);
      this.wheels.push(wheel);
      this.explodable(wheel, new THREE.Vector3(0, 0, side * 0.15));

      const assembly = new THREE.Group();
      const inner = half - PLATFORM.wheelWidth / 2;
      const along = (z: number, o: THREE.Mesh) => {
        o.rotation.x = Math.PI / 2;
        o.position.set(0, r, side * z);
        return o;
      };
      const length = Math.min(0.062, inner * 0.6);
      const gearbox = 0.02;
      const face = inner - 0.012;
      assembly.add(
        along(half - 0.02, mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 16), MAT.steel)),
        along(
          face - gearbox / 2,
          mesh(new THREE.CylinderGeometry(size, size, gearbox, 32), MAT.brass),
        ),
        along(
          face - gearbox - length / 2,
          mesh(new THREE.CylinderGeometry(size * 0.94, size * 0.94, length, 32), MAT.steel),
        ),
        along(
          face - gearbox - length - 0.005,
          mesh(new THREE.CylinderGeometry(size * 0.8, size * 0.8, 0.01, 32), MAT.dark),
        ),
      );
      const { base } = bodyLevels(c);
      const tall = Math.max(0.012, base - r + size * 0.6);
      const bracket = mesh(new RoundedBoxGeometry(size * 2.3, tall, 0.005, 2, 0.002), MAT.deck);
      bracket.position.set(0, base - tall / 2 + 0.006, side * face);
      assembly.add(bracket);
      this.explodable(assembly, new THREE.Vector3(0, -0.01, side * 0.07));
      unit.add(wheel, assembly);
    }
  }

  private buildBattery(c: RobotConfig, deck: number): THREE.Group {
    const g = new THREE.Group();
    const scale = Math.cbrt(batterySpec(c.battery).mass / 0.6);
    const l = Math.min(0.062 * scale, c.chassisLength * 0.2);
    const w = Math.min(0.13 * scale, c.chassisWidth * 0.62);
    const h = 0.036 * scale;
    const x = batteryX(c);
    const pack = mesh(new RoundedBoxGeometry(l, h, w, 4, 0.006), MAT.cell);
    pack.position.set(x, deck + 0.002 + h / 2, 0);
    const label = mesh(new RoundedBoxGeometry(l + 0.0015, h * 0.55, w * 0.5, 2, 0.002), MAT.label);
    label.position.copy(pack.position);
    g.add(pack, label);
    for (const [k, m] of [
      [-0.006, MAT.wireRed],
      [0.006, MAT.wireBlack],
    ] as const) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, deck + h * 0.7, w / 2 - 0.004 + k * 0.1),
        new THREE.Vector3(x + 0.012 + k, deck + h * 0.75, w / 2 + 0.014),
        new THREE.Vector3(x + 0.03 + k, deck + 0.012, w / 2 + 0.012),
        new THREE.Vector3(x + 0.04 + k, deck - 0.006, w / 2 + 0.002),
      ]);
      g.add(mesh(new THREE.TubeGeometry(curve, 20, 0.0022, 8), m));
    }
    this.explodable(g, new THREE.Vector3(-0.1, 0.16, 0));
    return g;
  }

  /** Returns how far the assembly drops to rest on the floor when removed. */
  private buildSensor(c: RobotConfig, base: number, top: number): number {
    const y = c.sensorHeight;
    const mast = new THREE.Group();
    mast.position.set(c.sensorX, 0, -c.sensorY);
    mast.rotation.y = rad(c.sensorYawDeg);
    const add = (o: THREE.Mesh, x: number, dy: number) => {
      o.position.set(x, y + dy, 0);
      mast.add(o);
    };
    let half = 0.014;
    if (c.sensor === 'scanner') {
      half = 0.022;
      add(mesh(new THREE.CylinderGeometry(0.03, 0.032, 0.014, 40), MAT.dark), 0, -0.015);
      add(mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.018, 40), MAT.glass), 0, 0);
      add(mesh(new THREE.CylinderGeometry(0.028, 0.029, 0.01, 40), MAT.dark), 0, 0.014);
      add(
        mesh(new THREE.TorusGeometry(0.0285, 0.0012, 8, 40).rotateX(Math.PI / 2), MAT.light),
        0,
        0.01,
      );
    } else if (c.sensor === 'laser') {
      add(mesh(new RoundedBoxGeometry(0.05, 0.028, 0.032, 3, 0.006), MAT.dark), 0, 0);
      const barrel = mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.012, 28).rotateZ(Math.PI / 2),
        MAT.steel,
      );
      add(barrel, 0.028, 0);
      add(
        mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.002, 24).rotateZ(Math.PI / 2), MAT.light),
        0.0345,
        0,
      );
    } else {
      const wide = c.sensor === 'wide';
      const w = wide ? 0.09 : 0.066;
      const n = wide ? 5 : 3;
      add(mesh(new RoundedBoxGeometry(0.026, 0.028, w, 3, 0.006), MAT.dark), 0, 0);
      const window = mesh(new RoundedBoxGeometry(0.004, 0.016, w * 0.88, 2, 0.0015), MAT.glass);
      add(window, 0.013, 0);
      for (let i = 0; i < n; i++) {
        const eye = mesh(
          new THREE.CylinderGeometry(0.0042, 0.0042, 0.002, 20).rotateZ(Math.PI / 2),
          MAT.light,
        );
        eye.position.set(0.0155, y, (i / (n - 1) - 0.5) * w * 0.66);
        mast.add(eye);
      }
    }
    // The mast bridges between the head and the body, above or below it.
    const anchor = y > top ? top : Math.min(base, y);
    const span = Math.abs(y - anchor);
    if (span > half) {
      const post = mesh(new THREE.CylinderGeometry(0.0055, 0.0055, span, 16), MAT.steel);
      post.position.y = (y + anchor) / 2;
      mast.add(post);
      if (y > top) {
        const foot = mesh(new RoundedBoxGeometry(0.036, 0.005, 0.036, 2, 0.002), MAT.dark);
        foot.position.y = top + 0.0025;
        mast.add(foot);
      }
    }
    this.module('sensor', this.part('sensor')).add(mast);
    this.explodable(mast, new THREE.Vector3(0.14, 0.12, 0));
    return span > half ? Math.min(anchor, y) : y - half;
  }

  private buildPayload(c: RobotConfig, base: number, top: number): THREE.Group {
    const g = new THREE.Group();
    // Crate volume follows payload mass at constant density.
    const side = 0.085 * Math.cbrt(c.payloadMass);
    const front = c.payloadMount === 'front';
    const w = Math.min(side * 1.25, c.chassisWidth * 0.74);
    const l = front
      ? PLATFORM.frontRackDepth - 0.015
      : Math.min(side * 1.2, c.chassisLength * 0.42);
    const h = Math.min(0.2, (side ** 3 * 1.2) / (w * l));
    const y = (front ? base : top + 0.002) + h / 2;
    const x = front ? c.chassisLength / 2 + PLATFORM.frontRackDepth / 2 : 0.01;
    const crate = mesh(new RoundedBoxGeometry(l, h, w, 3, 0.004), MAT.crate);
    crate.position.set(x, y, 0);
    g.add(crate);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const corner = mesh(new RoundedBoxGeometry(0.014, h + 0.004, 0.014, 2, 0.003), MAT.dark);
        corner.position.set(x + sx * (l / 2 - 0.005), y, sz * (w / 2 - 0.005));
        g.add(corner);
      }
    }
    for (const k of [-0.22, 0.22]) {
      const strap = mesh(new RoundedBoxGeometry(l + 0.004, h + 0.004, 0.016, 2, 0.003), MAT.strap);
      strap.position.set(x, y, k * w);
      const buckle = mesh(new RoundedBoxGeometry(0.018, 0.005, 0.021, 2, 0.002), MAT.steel);
      buckle.position.set(x, y + h / 2 + 0.003, k * w);
      g.add(strap, buckle);
    }
    if (front) {
      const tray = mesh(
        new RoundedBoxGeometry(PLATFORM.frontRackDepth, 0.006, c.chassisWidth * 0.84, 2, 0.002),
        MAT.deck,
      );
      tray.position.set(x, base - 0.003, 0);
      g.add(tray);
    }
    this.explodable(g, new THREE.Vector3(front ? 0.12 : 0, 0.24, 0));
    return g;
  }

  private buildBeams(c: RobotConfig): void {
    this.beams = [];
    this.beamDots = [];
    const g = new THREE.Group();
    g.position.set(c.sensorX, c.sensorHeight, -c.sensorY);
    for (const a of sensorSpec(c.sensor).beams) {
      const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(1, 0, 0),
      ]);
      const beam = new THREE.Line(
        geometry,
        new THREE.LineBasicMaterial({ color: 0x35d0e6, transparent: true, opacity: 0.5 }),
      );
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.018, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0xffb340 }),
      );
      const holder = new THREE.Group();
      holder.rotation.y = rad(c.sensorYawDeg + a);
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
   * Returns whether anything is still moving.
   */
  placeModules(
    bench: boolean,
    held: { module: Module; at: THREE.Vector3 } | null,
    dt: number,
  ): boolean {
    const c = this.config!;
    let moving = false;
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
      if (p.distanceTo(goal) > 1e-4) moving = true;
      else p.copy(goal);
      group.position.copy(p);
      group.visible = fitted || bench;
    }
    return moving;
  }

  spinWheels(leftAngle: number, rightAngle: number): void {
    // Built in order −Z (left), +Z (right).
    this.wheels[0]!.rotation.z = -leftAngle;
    this.wheels[1]!.rotation.z = -rightAngle;
  }

  /** Eases towards an exploded (1) or assembled (0) view; true while moving. */
  animateExplode(target: number, dt: number): boolean {
    if (target === this.explode) return false;
    this.explode += (target - this.explode) * Math.min(1, dt * 7);
    if (Math.abs(target - this.explode) < 1e-3) this.explode = target;
    this.applyExplode();
    return true;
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

const scaled = (poly: Vec2[], k: number): Vec2[] => poly.map((p) => ({ x: p.x * k, y: p.y * k }));

/** Upright prism on a plan outline, resting on y = 0, with a small bevel. */
function prism(outline: Vec2[], height: number, bevel: number, holes: THREE.Path[] = []) {
  const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x, p.y)));
  shape.holes.push(...holes);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: height - 2 * bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
  });
  return g.translate(0, 0, bevel).rotateX(-Math.PI / 2);
}

/** Mounting slots along both edges of the deck plate. */
function slots(c: RobotConfig): THREE.Path[] {
  const count = Math.max(2, Math.round(c.chassisLength / 0.07));
  const pitch = (c.chassisLength * 0.56) / count;
  const [l, w] = [pitch * 0.55, 0.007];
  return [-1, 1].flatMap((side) =>
    Array.from({ length: count }, (_, i) => {
      const x = (i - (count - 1) / 2) * pitch - c.chassisLength * 0.03;
      const y = side * c.chassisWidth * 0.36;
      const path = new THREE.Path();
      path.absarc(x + l / 2, y, w / 2, -Math.PI / 2, Math.PI / 2, false);
      path.absarc(x - l / 2, y, w / 2, Math.PI / 2, Math.PI * 1.5, false);
      path.closePath();
      return path;
    }),
  );
}

function buildWheel(r: number): THREE.Group {
  const g = new THREE.Group();
  const w = PLATFORM.wheelWidth / 2;
  // Tyre cross-section revolved about the axle, with rounded shoulders.
  const profile = [
    [r * 0.66, -w],
    [r * 0.9, -w],
    [r * 0.965, -w * 0.82],
    [r * 0.985, -w * 0.5],
    [r * 0.985, w * 0.5],
    [r * 0.965, w * 0.82],
    [r * 0.9, w],
    [r * 0.66, w],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const axial = (geometry: THREE.BufferGeometry) => geometry.rotateX(Math.PI / 2);
  g.add(mesh(axial(new THREE.LatheGeometry(profile, 56)), MAT.tyre));
  const rim = [
    [r * 0.56, -w * 0.92],
    [r * 0.68, -w * 0.96],
    [r * 0.68, w * 0.96],
    [r * 0.56, w * 0.92],
    [r * 0.54, w * 0.5],
    [r * 0.54, -w * 0.5],
    [r * 0.56, -w * 0.92],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(axial(new THREE.LatheGeometry(rim, 48)), MAT.hub));
  g.add(mesh(axial(new THREE.CylinderGeometry(r * 0.17, r * 0.17, w * 1.7, 28)), MAT.hub));
  g.add(mesh(axial(new THREE.CylinderGeometry(r * 0.07, r * 0.07, w * 1.95, 6)), MAT.dark));
  const spokes = 6;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const spoke = mesh(new RoundedBoxGeometry(r * 0.44, r * 0.1, w * 1.1, 2, r * 0.02), MAT.hub);
    spoke.position.set(Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.36, 0);
    spoke.rotation.z = a;
    g.add(spoke);
  }
  // Chevron tread, instanced: two rows of slanted lugs.
  const lugs = 26;
  const lug = new THREE.InstancedMesh(
    new THREE.BoxGeometry(r * 0.05, r * 0.09, w * 0.98),
    MAT.tyre,
    lugs * 2,
  );
  const o = new THREE.Object3D();
  for (let i = 0; i < lugs * 2; i++) {
    const row = i % 2 === 0 ? -1 : 1;
    const a = ((i + (row > 0 ? 0 : 0.35)) / (lugs * 2)) * Math.PI * 2;
    o.position.set(Math.cos(a) * r * 0.975, Math.sin(a) * r * 0.975, row * w * 0.48);
    o.rotation.set(0, 0, a);
    o.rotateX(row * 0.4);
    o.updateMatrix();
    lug.setMatrixAt(i, o.matrix);
  }
  lug.castShadow = true;
  lug.userData.base = MAT.tyre;
  g.add(lug);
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
      // Brighten the part's own colour, so the material stays recognisable.
      copy.emissive.copy(copy.color).lerp(new THREE.Color(0x35d0e6), 0.12);
      copy.emissiveIntensity = 0.4;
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
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
  group.clear();
}
