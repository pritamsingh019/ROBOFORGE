import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { bodyExtents, derive, effectiveRange } from '../sim/kinematics';
import { sensorSpec } from '../sim/registry';
import { rad } from '../sim/geometry';
import { sense } from '../sim/simulation';
import type { Frame, Mission, Recording, RobotConfig, Vec2 } from '../sim/types';
import { frameAt } from '../state/frames';
import { isReviewStage, useLab } from '../state/store';
import {
  MODULES,
  MODULE_PART,
  benchPoint,
  isFitted,
  mountHeight,
  mountPoint,
  placeModule,
  type Module,
} from './assembly';
import { buildDimensions, disposeDimensions, sizeLabels } from './dimensions';
import { Environment } from './environment';
import { RobotModel, disposeChildren } from './robotModel';

const FLOOR = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

type LabState = ReturnType<typeof useLab.getState>;

const v3 = (p: Vec2, h = 0) => new THREE.Vector3(p.x, h, -p.y);

/** Renders lab state. Reads the simulation's output and never feeds back into it. */
export class LabScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
  private readonly controls: OrbitControls;
  private readonly robot = new RobotModel();
  private readonly key = new THREE.DirectionalLight(0xfff3e2, 2.3);
  private environment: Environment | null = null;
  private mission: Mission | null = null;
  private readonly overlays = new THREE.Group();
  private readonly preview = new THREE.Group();
  private previewFor: RobotConfig | null = null;
  private previewMission: Mission | null = null;
  private readonly dimensions = new THREE.Group();
  private dimensionsFor: RobotConfig | null = null;
  private lastState: LabState | null = null;
  private stale = true;
  /** Arena item being dragged. */
  private carried: string | null = null;
  private trail: Trail;
  private ghost: Trail;
  private readonly impacts = new THREE.Group();
  private marksFor: Recording | null = null;
  private marksCount = -1;
  private ghostFor: Recording | null = null;
  private viewKey = '';
  private flight: { eye: THREE.Vector3; look: THREE.Vector3; age: number } | null = null;
  private readonly observer: ResizeObserver;
  private down: { x: number; y: number } | null = null;
  /** Module under the pointer: where it is, and the grab offset, in robot axes. */
  private held: {
    module: Module;
    at: THREE.Vector3;
    grab: THREE.Vector3;
    plane: THREE.Plane;
  } | null = null;
  private readonly mounts = new THREE.Group();

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    host.append(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x12171f);
    this.scene.fog = new THREE.Fog(0x12171f, 14, 32);
    this.lightEnvironment();
    // Sleep or a switch of graphics card empties the view, and only changes are drawn.
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.lightEnvironment();
      this.stale = true;
    });

    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.01;
    this.key.shadow.radius = 4;
    const rim = new THREE.DirectionalLight(0x86b4ff, 1.1);
    rim.position.set(-4, 3, -8);
    const grid = new THREE.GridHelper(60, 60, 0x222b37, 0x1a212b);
    grid.position.y = -0.17;
    this.scene.add(this.key, this.key.target, rim, grid);
    this.scene.add(new THREE.HemisphereLight(0xbcd3f0, 0x1a1f27, 0.35));
    this.scene.add(this.robot.group, this.overlays, this.preview, this.impacts);
    this.scene.add(this.dimensions);

    this.trail = new Trail(0x35d0e6, 0.02, 0.95);
    this.ghost = new Trail(0x9fb0c6, 0.014, 0.6);
    this.scene.add(this.trail.mesh, this.ghost.mesh);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.controls.minDistance = 0.35;
    this.controls.maxDistance = 16;
    this.controls.addEventListener('start', () => (this.flight = null));
    this.controls.addEventListener('change', () => (this.stale = true));

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();

    this.scene.add(this.mounts);
    for (const module of MODULES) {
      const marker = new THREE.Mesh(
        new THREE.RingGeometry(0.03, 0.038, 32),
        overlay(0x35d0e6, 0.9),
      );
      marker.rotation.x = -Math.PI / 2;
      marker.renderOrder = 2;
      (marker.material as THREE.MeshBasicMaterial).depthTest = false;
      marker.name = module;
      this.mounts.add(marker);
    }
    const el = this.renderer.domElement;
    // Capture phase, so grabbing a part pre-empts the orbit controls.
    el.addEventListener('pointerdown', (e) => this.onPointerDown(e), { capture: true });
    el.addEventListener('pointermove', (e) => this.onPointerMove(e));
    el.addEventListener('pointerup', (e) => this.onPointerUp(e));
    el.addEventListener('pointercancel', () => this.release());
  }

  update(s: LabState, now: number, dt: number): void {
    const rec = isReviewStage(s.stage) ? s.recording : null;
    const live = rec !== null && (s.status === 'running' || s.replaying);
    if (s !== this.lastState || this.held || this.carried || live) this.stale = true;
    this.lastState = s;

    // Recordings keep their own copy of the arena they were made in.
    const mission = rec?.mission ?? s.mission;
    if (mission !== this.mission) this.loadMission(mission);
    const config = rec?.robot ?? s.robot;
    this.robot.build(config);
    const frame = rec ? frameAt(rec.frames, s.cursor) : null;
    const pose = frame ?? mission.start;
    const building = s.stage === 'construct';
    if (this.robot.animateExplode(building && s.exploded ? 1 : 0, dt)) this.stale = true;
    if (this.robot.placeModules(building, this.held, dt)) this.stale = true;
    this.updateCamera(s, pose, dt);
    this.controls.update(dt);
    // Nothing on screen changes while the user is only reading or typing.
    if (!this.stale) return;
    this.stale = false;

    this.robot.group.position.set(pose.x, 0, -pose.y);
    this.robot.group.rotation.y = pose.th;
    this.updateMounts(config, building);
    const closeUp = building || (s.stage === 'design' && !s.arenaEditing);
    this.robot.highlight(closeUp ? s.part : null);
    const rays = frame?.rays ?? sense(config, mission.start, mission.obstacles);
    this.robot.setBeams(
      rays.map((r) => r.d),
      effectiveRange(config),
    );
    this.robot.showBeams(config.sensorFitted && !(building && s.exploded));
    const radius = config.wheelDiameter / 2;
    this.robot.spinWheels((frame?.encL ?? 0) / radius, (frame?.encR ?? 0) / radius);
    this.updateDimensions(config, s.stage === 'design' && s.camera === 'rover');
    this.updatePreview(mission, config, rec === null && s.camera !== 'rover');
    this.overlays.visible = !closeUp || s.camera !== 'rover';
    this.updateTrails(s, rec, frame);
    this.environment?.update(live ? now : 0, frame?.contactId ?? null, s.selected);
    this.renderer.render(this.scene, this.camera);
  }

  private updateDimensions(c: RobotConfig, visible: boolean): void {
    this.dimensions.visible = visible;
    if (!visible) return;
    if (c !== this.dimensionsFor) {
      this.dimensionsFor = c;
      disposeDimensions(this.dimensions);
      this.dimensions.add(...buildDimensions(c).children);
    }
    this.dimensions.position.copy(this.robot.group.position);
    this.dimensions.rotation.copy(this.robot.group.rotation);
    sizeLabels(this.dimensions, this.host.clientHeight, this.camera.fov);
  }

  private loadMission(mission: Mission): void {
    const { width, depth } = mission.bounds;
    const old = this.mission?.bounds;
    if (!this.environment || !old || old.width !== width || old.depth !== depth) {
      if (this.environment) {
        this.scene.remove(this.environment.group);
        this.environment.dispose();
      }
      this.environment = new Environment(mission.bounds);
      this.scene.add(this.environment.group);
      this.viewKey = '';
    }
    this.mission = mission;
    this.environment.setMission(mission);
    disposeChildren(this.overlays);
    const route = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(mission.referenceRoute.map((p) => v3(p, 0.008))),
      new THREE.LineDashedMaterial({
        color: 0xa9bdd4,
        dashSize: 0.09,
        gapSize: 0.07,
        transparent: true,
        opacity: 0.55,
      }),
    );
    route.computeLineDistances();
    this.overlays.add(route);

    const cx = width / 2;
    const cz = -depth / 2;
    this.key.position.set(cx - 2.5, 7, cz + 4.5);
    this.key.target.position.set(cx, 0, cz);
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -width * 0.72;
    cam.right = cam.top = width * 0.72;
    cam.near = 1;
    cam.far = 18;
    cam.updateProjectionMatrix();
  }

  /** Floor projection of sensor coverage and stopping distance from the start pose. */
  private updatePreview(mission: Mission, c: RobotConfig, visible: boolean): void {
    this.preview.visible = visible;
    if (!visible || (this.previewFor === c && this.previewMission === mission)) return;
    this.previewFor = c;
    this.previewMission = mission;
    disposeChildren(this.preview);
    const d = derive(c);
    const { front, halfWidth } = bodyExtents(c);
    // A single beam still gets a visible sliver.
    const spread = Math.max(0.012, rad(sensorSpec(c.sensor).beams.at(-1)! * 2));
    const fan = new THREE.Mesh(
      new THREE.CircleGeometry(effectiveRange(c), 40, rad(c.sensorYawDeg) - spread / 2, spread),
      overlay(0x35d0e6, 0.13),
    );
    fan.position.set(c.sensorX, 0.005, -c.sensorY);
    const stop = new THREE.Mesh(
      new THREE.PlaneGeometry(d.braking, halfWidth * 2),
      overlay(0x3d8bff, 0.42),
    );
    stop.position.set(front + d.braking / 2, 0.007, 0);
    fan.rotation.x = stop.rotation.x = -Math.PI / 2;
    fan.visible = c.sensorFitted;
    this.preview.add(fan, stop);
    this.preview.position.copy(v3(mission.start));
    this.preview.rotation.y = mission.start.th;
  }

  private updateTrails(s: LabState, rec: Recording | null, frame: Frame | null): void {
    this.trail.set(rec?.frames ?? null, frame);
    const ghost = rec && s.status === 'finished' ? s.baseline : null;
    if (ghost !== this.ghostFor) {
      this.ghostFor = ghost;
      this.ghost.set(ghost?.frames ?? null, ghost?.frames.at(-1) ?? null);
    }
    const count = rec?.events.length ?? 0;
    if (rec === this.marksFor && count === this.marksCount) return;
    this.marksFor = rec;
    this.marksCount = count;
    disposeChildren(this.impacts);
    for (const e of rec?.events ?? []) {
      if (e.type !== 'collision') continue;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.16, 40), overlay(0xf0524f, 0.95));
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(v3(e.point, 0.012));
      const pin = new THREE.Mesh(
        new THREE.ConeGeometry(0.075, 0.2, 4),
        new THREE.MeshBasicMaterial({ color: 0xf0524f }),
      );
      pin.rotation.x = Math.PI;
      pin.position.copy(v3(e.point, 0.8));
      this.impacts.add(ring, pin);
    }
  }

  private updateCamera(s: LabState, pose: Vec2 & { th: number }, dt: number): void {
    const mode = s.stage === 'construct' ? 'bench' : s.camera;
    const at = v3(pose, 0.09);
    // A new pose, such as another mission's start, needs a new close-up.
    const where = mode === 'bench' || mode === 'rover' ? `${pose.x},${pose.y}` : '';
    const key = `${mode}:${where}:${this.camera.aspect.toFixed(2)}`;
    if (key !== this.viewKey) {
      this.viewKey = key;
      const { front, rear, halfWidth } = bodyExtents(this.robotConfig(s));
      const size = Math.max(front + rear, halfWidth * 2) / 0.45;
      const near = (x: number, y: number, z: number) => ({
        look: at,
        eye: at.clone().add(new THREE.Vector3(x, y, z).multiplyScalar(size / this.narrow())),
      });
      const views = {
        bench: () => near(0.8, 0.72, 1.02),
        rover: () => near(0.68, 0.5, 0.88),
        orbit: () => this.frameArena(new THREE.Vector3(-0.1, 0.8, 0.85)),
        top: () => this.frameArena(new THREE.Vector3(0, 1, 0.001)),
        chase: () => near(-1.7, 1.1, 0.7),
      };
      this.flight = { ...views[mode](), age: 0 };
    }
    if (this.flight) {
      this.flight.age += dt;
      const k = 1 - Math.exp(-dt * 6);
      this.camera.position.lerp(this.flight.eye, k);
      this.controls.target.lerp(this.flight.look, k);
      this.stale = true;
      if (this.flight.age > 1) {
        this.camera.position.copy(this.flight.eye);
        this.controls.target.copy(this.flight.look);
        this.flight = null;
      }
    } else if (mode === 'chase') {
      const delta = at.sub(this.controls.target).multiplyScalar(1 - Math.exp(-dt * 8));
      this.controls.target.add(delta);
      this.camera.position.add(delta);
    }
  }

  private robotConfig(s: LabState): RobotConfig {
    return (isReviewStage(s.stage) && s.recording?.robot) || s.robot;
  }

  /** Below 1 on portrait viewports, where the width limits what fits. */
  private narrow(): number {
    return Math.min(1, this.camera.aspect / 1.2);
  }

  /** Camera position along `direction` from which the whole arena just fits. */
  private frameArena(direction: THREE.Vector3): { look: THREE.Vector3; eye: THREE.Vector3 } {
    const { width, depth } = this.mission!.bounds;
    const toEye = direction.clone().normalize();
    const probe = this.camera.clone();
    probe.up.set(0, 1, 0);
    probe.position.copy(toEye);
    probe.lookAt(0, 0, 0);
    const inverse = probe.quaternion.clone().invert();
    const corners = [-0.2, width + 0.2].flatMap((x) =>
      [0.2, -depth - 0.2].flatMap((z) => [0, 0.42].map((y) => new THREE.Vector3(x, y, z))),
    );
    const tanY = Math.tan(rad(this.camera.fov / 2)) * 0.9;
    const tanX = tanY * this.camera.aspect;
    // In camera axes each side needs |offset| ≤ tan · depth; solve both axes for
    // the centre and the distance that make opposite corners touch the frame.
    const local = corners.map((c) => c.applyQuaternion(inverse));
    const span = (axis: 'x' | 'y', tan: number) => {
      const hi = Math.max(...local.map((p) => p[axis] + tan * p.z));
      const lo = Math.min(...local.map((p) => p[axis] - tan * p.z));
      return { centre: (hi + lo) / 2, back: (hi - lo) / (2 * tan) };
    };
    const [h, v] = [span('x', tanX), span('y', tanY)];
    const eye = new THREE.Vector3(h.centre, v.centre, Math.max(h.back, v.back)).applyQuaternion(
      probe.quaternion,
    );
    // Look at the floor point on the optical axis so orbiting feels anchored.
    const look = eye.clone().addScaledVector(toEye, -eye.y / toEye.y);
    return { look, eye };
  }

  /** Rings on the rover mark where removed parts belong. */
  private updateMounts(c: RobotConfig, visible: boolean): void {
    this.mounts.visible = visible;
    if (!visible) return;
    this.mounts.position.copy(this.robot.group.position);
    this.mounts.rotation.copy(this.robot.group.rotation);
    for (const marker of this.mounts.children) {
      const module = marker.name as Module;
      marker.visible = !isFitted(c, module);
      marker.position.copy(mountPoint(c, module));
      marker.position.y = mountHeight(c, module);
    }
  }

  private rayFrom(e: PointerEvent): THREE.Raycaster {
    const box = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((e.clientX - box.left) / box.width) * 2 - 1,
        1 - ((e.clientY - box.top) / box.height) * 2,
      ),
      this.camera,
    );
    return ray;
  }

  private canAssemble(s: LabState): boolean {
    return s.stage === 'construct' && !s.exploded;
  }

  private onPointerDown(e: PointerEvent): void {
    this.down = { x: e.clientX, y: e.clientY };
    const s = useLab.getState();
    if (e.button === 0 && s.arenaEditing) {
      const item = this.environment?.itemAt(this.rayFrom(e)) ?? null;
      s.select(item);
      if (!item) return;
      this.carried = item;
      this.controls.enabled = false;
      this.renderer.domElement.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0 || !this.canAssemble(s)) return;
    const hit = this.robot.moduleAt(this.rayFrom(e));
    if (!hit) return;
    const module = hit.name;
    const fitted = isFitted(s.robot, module);
    const at = fitted ? mountPoint(s.robot, module) : benchPoint(module);
    this.held = {
      module,
      at,
      // A part from the bench centres on the pointer; a fitted one keeps its grab point.
      grab: fitted ? this.robot.group.worldToLocal(hit.point.clone()).sub(at) : new THREE.Vector3(),
      // Drag at mount height, so a part lands where it appears to be over the rover.
      plane: new THREE.Plane(
        new THREE.Vector3(0, 1, 0),
        fitted ? -hit.point.y : -mountHeight(s.robot, module),
      ),
    };
    this.flight = null;
    this.controls.enabled = false;
    this.renderer.domElement.setPointerCapture(e.pointerId);
    s.setPart(MODULE_PART[module]);
  }

  private onPointerMove(e: PointerEvent): void {
    const el = this.renderer.domElement;
    const s = useLab.getState();
    if (this.carried) {
      if (!this.dragged(e)) return;
      this.down = { x: -1e4, y: -1e4 };
      const p = this.rayFrom(e).ray.intersectPlane(FLOOR, new THREE.Vector3());
      if (p) s.moveArenaItem(this.carried, { x: p.x, y: -p.z });
      return;
    }
    if (!this.held) {
      if (e.buttons !== 0) return;
      const hovering = s.arenaEditing
        ? this.environment?.itemAt(this.rayFrom(e))
        : this.canAssemble(s) && this.robot.moduleAt(this.rayFrom(e));
      el.style.cursor = hovering ? 'grab' : '';
      return;
    }
    if (!this.dragged(e)) return;
    el.style.cursor = 'grabbing';
    const point = this.rayFrom(e).ray.intersectPlane(this.held.plane, new THREE.Vector3());
    if (!point) return;
    this.held.at = this.robot.group.worldToLocal(point).sub(this.held.grab);
    this.down = { x: -1e4, y: -1e4 };
    const patch = placeModule(s.robot, this.held.module, this.held.at);
    const changed = Object.entries(patch).some(([k, v]) => s.robot[k as keyof RobotConfig] !== v);
    if (changed) s.patchRobot(patch);
  }

  private onPointerUp(e: PointerEvent): void {
    const click = this.down !== null && !this.dragged(e) && this.carried === null;
    this.release();
    this.down = null;
    const s = useLab.getState();
    if (!click || s.arenaEditing || (s.stage !== 'design' && s.stage !== 'construct')) return;
    const part = this.robot.partAt(this.rayFrom(e));
    if (part) s.setPart(part);
  }

  /** Whether the pointer has moved far enough to be a drag, not a click. */
  private dragged(e: PointerEvent): boolean {
    return this.down !== null && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4;
  }

  private release(): void {
    this.held = null;
    this.carried = null;
    this.stale = true;
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = '';
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.stale = true;
  }

  /** Renders the reflections into a texture, which is lost with the graphics context. */
  private lightEnvironment(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.5;
    pmrem.dispose();
  }

  dispose(): void {
    this.observer.disconnect();
    this.controls.dispose();
    this.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

/** Flat ribbon on the floor following recorded positions. */
class Trail {
  static readonly CAPACITY = 5000;
  readonly mesh: THREE.Mesh;
  private readonly positions: THREE.BufferAttribute;
  private source: Frame[] | null = null;
  private built = 0;

  constructor(
    color: number,
    private readonly width: number,
    opacity: number,
  ) {
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(new Float32Array(Trail.CAPACITY * 6), 3);
    geometry.setAttribute('position', this.positions);
    const index: number[] = [];
    for (let i = 0; i < Trail.CAPACITY - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, overlay(color, opacity));
    this.mesh.frustumCulled = false;
  }

  set(frames: Frame[] | null, until: Frame | null): void {
    this.mesh.visible = !!frames && !!until;
    if (!frames || !until) {
      this.source = null;
      return;
    }
    if (frames !== this.source) {
      this.source = frames;
      this.built = 0;
    }
    const count = Math.min(frames.length, Trail.CAPACITY);
    if (this.built < count) {
      for (let i = this.built; i < count; i++) {
        const f = frames[i]!;
        const nx = -Math.sin(f.th) * this.width;
        const ny = Math.cos(f.th) * this.width;
        this.positions.setXYZ(i * 2, f.x + nx, 0.01, -(f.y + ny));
        this.positions.setXYZ(i * 2 + 1, f.x - nx, 0.01, -(f.y - ny));
      }
      this.built = count;
      this.positions.needsUpdate = true;
    }
    let shown = Math.min(count, frames.indexOf(until) + 1);
    if (shown <= 0) shown = count;
    this.mesh.geometry.setDrawRange(0, Math.max(0, shown - 1) * 6);
  }
}

function overlay(color: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
