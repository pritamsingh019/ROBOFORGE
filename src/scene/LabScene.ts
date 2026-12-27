import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BEAM_ANGLES_DEG, bodyExtents, derive } from '../sim/kinematics';
import { rad } from '../sim/geometry';
import { getMission } from '../sim/missions';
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
import { Environment } from './environment';
import { RobotModel, disposeChildren } from './robotModel';

type LabState = ReturnType<typeof useLab.getState>;

const v3 = (p: Vec2, h = 0) => new THREE.Vector3(p.x, h, -p.y);

/** Renders lab state. Reads the simulation's output and never feeds back into it. */
export class LabScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
  private readonly controls: OrbitControls;
  private readonly robot = new RobotModel();
  private readonly key = new THREE.DirectionalLight(0xe8f1ff, 2.6);
  private environment: Environment | null = null;
  private mission: Mission | null = null;
  private readonly overlays = new THREE.Group();
  private readonly preview = new THREE.Group();
  private previewFor: RobotConfig | null = null;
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
    this.renderer.toneMappingExposure = 1.15;
    host.append(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x0a0f16);
    this.scene.fog = new THREE.Fog(0x0a0f16, 13, 30);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.38;
    pmrem.dispose();

    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.01;
    this.key.shadow.radius = 4;
    const rim = new THREE.DirectionalLight(0x3d8bff, 0.9);
    rim.position.set(-4, 3, -8);
    const grid = new THREE.GridHelper(60, 60, 0x182230, 0x111923);
    grid.position.y = -0.17;
    this.scene.add(this.key, this.key.target, rim, grid);
    this.scene.add(new THREE.HemisphereLight(0x8fb4e0, 0x0c1118, 0.5));
    this.scene.add(this.robot.group, this.overlays, this.preview, this.impacts);

    this.trail = new Trail(0x35d0e6, 0.013, 0.95);
    this.ghost = new Trail(0x8b9bb0, 0.009, 0.6);
    this.scene.add(this.trail.mesh, this.ghost.mesh);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 16;
    this.controls.addEventListener('start', () => (this.flight = null));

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
    const mission = getMission(s.missionId);
    if (mission !== this.mission) this.loadMission(mission);

    const rec = isReviewStage(s.stage) ? s.recording : null;
    const config = rec?.robot ?? s.robot;
    this.robot.build(config);
    const frame = rec ? frameAt(rec.frames, s.cursor) : null;
    const pose = frame ?? mission.start;
    this.robot.group.position.set(pose.x, 0, -pose.y);
    this.robot.group.rotation.y = pose.th;
    this.robot.animateExplode(s.stage === 'construct' && s.exploded ? 1 : 0, dt);
    const building = s.stage === 'construct';
    this.robot.placeModules(building, this.held, dt);
    this.updateMounts(config, building);
    this.robot.highlight(s.stage === 'construct' || s.stage === 'design' ? s.part : null);
    const rays = frame?.rays ?? sense(config, mission.start, mission.obstacles);
    this.robot.setBeams(
      rays.map((r) => r.d),
      config.sensorRange,
    );
    this.robot.showBeams(config.sensorFitted && !(building && s.exploded));
    const radius = config.wheelDiameter / 2;
    this.robot.spinWheels((frame?.encL ?? 0) / radius, (frame?.encR ?? 0) / radius);

    this.updatePreview(mission, config, rec === null && s.stage !== 'construct');
    this.updateTrails(s, rec, frame);
    this.environment?.update(now, frame?.contactId ?? null);
    this.updateCamera(s, pose, dt);
    this.controls.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private loadMission(mission: Mission): void {
    if (this.environment) {
      this.scene.remove(this.environment.group);
      this.environment.dispose();
    }
    this.mission = mission;
    this.previewFor = null;
    this.viewKey = '';
    this.environment = new Environment(mission);
    this.scene.add(this.environment.group);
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

    const { width, depth } = mission.bounds;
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
    if (!visible || this.previewFor === c) return;
    this.previewFor = c;
    disposeChildren(this.preview);
    const d = derive(c);
    const { front, halfWidth } = bodyExtents(c);
    const spread = rad(BEAM_ANGLES_DEG.at(-1)! - BEAM_ANGLES_DEG[0]);
    const fan = new THREE.Mesh(
      new THREE.CircleGeometry(c.sensorRange, 40, rad(c.sensorYawDeg) - spread / 2, spread),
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
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.125, 40), overlay(0xf0524f, 0.95));
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(v3(e.point, 0.012));
      const pin = new THREE.Mesh(
        new THREE.ConeGeometry(0.04, 0.11, 4),
        new THREE.MeshBasicMaterial({ color: 0xf0524f }),
      );
      pin.rotation.x = Math.PI;
      pin.position.copy(v3(e.point, 0.72));
      this.impacts.add(ring, pin);
    }
  }

  private updateCamera(s: LabState, pose: Vec2 & { th: number }, dt: number): void {
    const { width, depth } = this.mission!.bounds;
    const bench = s.stage === 'construct';
    const mode = bench ? 'bench' : s.camera;
    const key = `${mode}:${s.missionId}`;
    const at = v3(pose, 0.1);
    if (key !== this.viewKey) {
      this.viewKey = key;
      const aspect = Math.max(0.6, Math.min(1, this.camera.aspect / 1.5));
      const reach = Math.max(width, depth * 1.5) / aspect;
      const center = new THREE.Vector3(width / 2, 0, -depth / 2);
      const views = {
        bench: { look: at, eye: at.clone().add(new THREE.Vector3(0.85, 0.62, 1.05)) },
        orbit: {
          look: center.clone().add(new THREE.Vector3(0.2, 0, 0.25)),
          eye: center.clone().add(new THREE.Vector3(-reach * 0.13, reach * 0.87, reach * 0.95)),
        },
        top: { look: center, eye: center.clone().add(new THREE.Vector3(0, reach * 1.12, 0.01)) },
        chase: { look: at, eye: at.clone().add(new THREE.Vector3(-1.7, 1.1, 0.7)) },
      };
      this.flight = { ...views[mode], age: 0 };
    }
    if (this.flight) {
      this.flight.age += dt;
      const k = 1 - Math.exp(-dt * 6);
      this.camera.position.lerp(this.flight.eye, k);
      this.controls.target.lerp(this.flight.look, k);
      if (this.flight.age > 1.2) this.flight = null;
    } else if (mode === 'chase') {
      const delta = at.sub(this.controls.target).multiplyScalar(1 - Math.exp(-dt * 8));
      this.controls.target.add(delta);
      this.camera.position.add(delta);
    }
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
    if (!this.held) {
      const hovering =
        this.canAssemble(s) && e.buttons === 0 && this.robot.moduleAt(this.rayFrom(e));
      el.style.cursor = hovering ? 'grab' : '';
      return;
    }
    const moved = this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4;
    if (!moved) return;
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
    const click = this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) <= 4;
    this.release();
    this.down = null;
    const s = useLab.getState();
    if (!click || (s.stage !== 'design' && s.stage !== 'construct')) return;
    const part = this.robot.partAt(this.rayFrom(e));
    if (part) {
      s.setPart(part);
      s.setStage('construct');
    }
  }

  private release(): void {
    this.held = null;
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = '';
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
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
