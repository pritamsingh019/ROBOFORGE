import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Mission, Obstacle } from '../sim/types';

/** Small deterministic generator so decoration is identical on every load. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function floorTexture(width: number, depth: number): THREE.CanvasTexture {
  const px = 200;
  const canvas = document.createElement('canvas');
  canvas.width = width * px;
  canvas.height = depth * px;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#2c333d';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const rnd = seeded(7);
  for (let i = 0; i < 9000; i++) {
    const v = rnd();
    g.fillStyle = v > 0.5 ? `rgba(190,205,222,${0.07 * rnd()})` : `rgba(0,0,0,${0.12 * rnd()})`;
    const r = 0.6 + rnd() * 2.2;
    g.fillRect(rnd() * canvas.width, rnd() * canvas.height, r, r * (0.4 + rnd()));
  }
  // Large soft stains break up the flat colour.
  for (let i = 0; i < 40; i++) {
    const [x, y, r] = [rnd() * canvas.width, rnd() * canvas.height, 80 + rnd() * 260];
    const stain = g.createRadialGradient(x, y, 0, x, y, r);
    stain.addColorStop(0, rnd() > 0.5 ? 'rgba(12,16,22,0.16)' : 'rgba(150,165,185,0.06)');
    stain.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = stain;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // Half-metre and metre survey grid.
  for (let i = 0; i <= width * 2; i++) line(g, i * 100, 0, i * 100, canvas.height, i % 2 === 0);
  for (let i = 0; i <= depth * 2; i++) {
    const y = canvas.height - i * 100;
    line(g, 0, y, canvas.width, y, i % 2 === 0);
  }
  g.fillStyle = 'rgba(200,215,232,0.6)';
  g.font = '500 20px "IBM Plex Mono", monospace';
  for (let i = 1; i < width; i++) g.fillText(`${i} m`, i * px + 7, canvas.height - 9);
  for (let i = 1; i < depth; i++) g.fillText(`${i} m`, 9, canvas.height - i * px - 7);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function line(
  g: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  major: boolean,
) {
  g.strokeStyle = major ? 'rgba(16,21,28,0.75)' : 'rgba(150,175,200,0.07)';
  g.lineWidth = major ? 3 : 1;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
}

function hazardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c98a22';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#14171c';
  for (const o of [-64, 0, 64]) {
    g.beginPath();
    g.moveTo(o, 64);
    g.lineTo(o + 32, 64);
    g.lineTo(o + 96, 0);
    g.lineTo(o + 64, 0);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Everything static in the arena. Obstacle meshes match their colliders in plan. */
export class Environment {
  readonly group = new THREE.Group();
  private readonly items = new THREE.Group();
  private readonly obstacleMeshes = new Map<string, THREE.Mesh>();
  private ring: THREE.Mesh | null = null;

  constructor(bounds: Mission['bounds']) {
    const { width, depth } = bounds;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      new THREE.MeshStandardMaterial({
        map: floorTexture(width, depth),
        roughness: 0.78,
        metalness: 0.05,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(width / 2, 0, -depth / 2);
    floor.receiveShadow = true;
    const plinth = new THREE.Mesh(
      new RoundedBoxGeometry(width + 0.5, 0.16, depth + 0.5, 3, 0.03),
      std(0x20262f, 0.6, 0.5),
    );
    plinth.position.set(width / 2, -0.085, -depth / 2);
    plinth.receiveShadow = true;
    this.group.add(floor, plinth, this.items);
  }

  /** Rebuilds what stands on the floor. Cheap enough to call while dragging. */
  setMission(mission: Mission): void {
    disposeTree(this.items);
    this.items.clear();
    this.obstacleMeshes.clear();
    for (const o of mission.obstacles) this.addObstacle(o);
    this.addStart(mission);
    this.addBeacon(mission);
  }

  /** Arena item under the ray: an obstacle id, 'start' or 'target'. */
  itemAt(ray: THREE.Raycaster): string | null {
    for (const hit of ray.intersectObjects(this.items.children, true)) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.item) o = o.parent;
      if (o) return o.userData.item as string;
    }
    return null;
  }

  private addObstacle(o: Obstacle): void {
    let geometry: THREE.BufferGeometry;
    let material: THREE.MeshStandardMaterial;
    if (o.style === 'pillar') {
      geometry = new THREE.CylinderGeometry(o.size.x / 2, o.size.x / 2, o.height, 16);
      geometry.rotateY(Math.PI / 2);
      material = std(0x707a87, 0.85, 0.03);
    } else if (o.style === 'wall') {
      geometry = new THREE.BoxGeometry(o.size.x, o.height, o.size.y);
      material = std(0x46505e, 0.6, 0.35);
    } else {
      const radius = Math.min(0.02, o.height / 5);
      geometry = new RoundedBoxGeometry(o.size.x, o.height, o.size.y, 3, radius);
      material = {
        slab: std(0x7f8792, 0.92, 0.02),
        debris: std(0x7d5d42, 0.85, 0.05),
        crate: std(0x33567b, 0.55, 0.35),
      }[o.style];
    }
    const m = new THREE.Mesh(geometry, material);
    m.position.set(o.center.x, o.height / 2, -o.center.y);
    m.rotation.y = o.yaw;
    m.castShadow = o.style !== 'wall';
    m.receiveShadow = true;
    if (o.style !== 'wall') m.userData.item = o.id;
    this.items.add(m);
    this.obstacleMeshes.set(o.id, m);

    if (o.style === 'wall') {
      // Pale coping makes the arena edge readable against the dark surround.
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(o.size.x, 0.012, o.size.y),
        std(0x65758a, 0.5, 0.4),
      );
      cap.position.y = o.height / 2 + 0.006;
      m.add(cap);
    }
    if (o.style === 'slab') this.addRebar(m, o);
    if (o.style === 'crate') {
      for (const y of [-0.3, 0.3]) {
        const band = new THREE.Mesh(
          new THREE.BoxGeometry(o.size.x + 0.006, 0.03, o.size.y + 0.006),
          std(0x9fb0c2, 0.35, 0.85),
        );
        band.position.y = y * o.height;
        m.add(band);
      }
    }
    if (o.style === 'pillar') {
      const map = hazardTexture();
      map.repeat.set(8, 1);
      const sleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(o.size.x / 2 + 0.004, o.size.x / 2 + 0.004, 0.14, 32, 1, true),
        new THREE.MeshStandardMaterial({ map, roughness: 0.7 }),
      );
      sleeve.position.y = 0.3 - o.height / 2;
      m.add(sleeve);
    }
  }

  /** Bent reinforcement bars out of the slab top: decorative, inside the footprint. */
  private addRebar(parent: THREE.Mesh, o: Obstacle): void {
    const rnd = seeded(Math.round(o.center.x * 100));
    for (let i = 0; i < 6; i++) {
      const x = (rnd() - 0.5) * o.size.x * 0.6;
      const z = (rnd() - 0.5) * o.size.y * 0.8;
      const h = 0.06 + rnd() * 0.12;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, o.height / 2 - 0.02, z),
        new THREE.Vector3(x, o.height / 2 + h * 0.6, z),
        new THREE.Vector3(x * 0.8 + 0.02, o.height / 2 + h, z * 0.92),
      ]);
      const bar = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 10, 0.006, 6),
        std(0x6b3f2a, 0.8, 0.5),
      );
      bar.castShadow = true;
      parent.add(bar);
    }
  }

  private addStart(mission: Mission): void {
    const { x, y } = mission.start;
    const g = new THREE.Group();
    g.userData.item = 'start';
    g.position.set(x, 0.004, -y);
    g.rotation.y = mission.start.th;
    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(0.86, 0.72),
      new THREE.MeshBasicMaterial({
        color: 0x2a6fe8,
        transparent: true,
        opacity: 0.05,
        depthWrite: false,
      }),
    );
    pad.rotation.x = -Math.PI / 2;
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.86, 0.72)),
      new THREE.LineBasicMaterial({ color: 0x5b9bff }),
    );
    edge.rotation.x = -Math.PI / 2;
    g.add(pad, edge);
    this.items.add(g);
  }

  private addBeacon(mission: Mission): void {
    const { x, y, radius } = mission.target;
    const g = new THREE.Group();
    g.userData.item = 'target';
    g.position.set(x, 0, -y);
    const flat = (inner: number, outer: number, opacity: number) => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(inner, outer, 64),
        new THREE.MeshBasicMaterial({
          color: 0x35e0c8,
          transparent: true,
          opacity,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.006;
      return m;
    };
    this.ring = flat(0.94, 1, 0.6);
    g.add(flat(radius - 0.02, radius, 0.95), flat(0, radius, 0.1), this.ring);
    const puck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.07, 0.05, 24),
      std(0x1a2430, 0.4, 0.8),
    );
    puck.position.y = 0.025;
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0x9ffff0 }),
    );
    lamp.position.y = 0.07;
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.05, 1.5, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x35e0c8,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    shaft.position.y = 0.8;
    const light = new THREE.PointLight(0x35e0c8, 1.6, 2.4, 1.6);
    light.position.y = 0.35;
    g.add(puck, lamp, shaft, light);
    this.ring.userData.radius = radius;
    this.items.add(g);
  }

  update(time: number, contactId: string | null, selected: string | null): void {
    if (this.ring) {
      const phase = (time * 0.4) % 1;
      const s = this.ring.userData.radius * (0.25 + phase * 0.75);
      this.ring.scale.set(s, s, 1);
      (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - phase);
    }
    for (const [id, m] of this.obstacleMeshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.emissive.set(id === contactId ? 0xc0261f : id === selected ? 0x1d6fd0 : 0x000000);
      mat.emissiveIntensity = 0.6;
    }
  }

  dispose(): void {
    disposeTree(this.group);
  }
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return;
    o.geometry.dispose();
    const mat = o.material as THREE.Material & { map?: THREE.Texture | null };
    mat.map?.dispose();
    mat.dispose();
  });
}

function std(color: number, roughness: number, metalness: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}
