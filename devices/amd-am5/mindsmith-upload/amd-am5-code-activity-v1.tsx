// AMD Ryzen 7 7800X3D on AM5: Explore, Assemble, Check.
// Mindsmith Code Activity (React + Tailwind + Three.js). One default-exported component.
// Everything a learner reads lives in the data lists below, so another chip can be swapped in later.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { useRuntime } from '@/runtime';

// ───────────────────────────── DATA ─────────────────────────────
// Specs: AMD product page for the Ryzen 7 7800X3D (checked 2026-11-25).
const CHIP = {
  name: 'AMD Ryzen 7 7800X3D',
  board: 'AM5 motherboard',
  specs: [
    ['Cores / threads', '8 / 16'],
    ['Base / max boost', '4.2 GHz / up to 5.0 GHz'],
    ['Cache (L2 / L3)', '8 MB / 96 MB'],
    ['Architecture', 'Zen 4'],
    ['Process', 'TSMC 5 nm cores + 6 nm I/O die'],
    ['Socket', 'AM5'],
    ['Default TDP', '120 W'],
    ['Max temperature', '89 °C'],
    ['Memory', 'DDR5, 2 channels, up to 128 GB'],
  ] as [string, string][],
};

type PartDef = { id: string; name: string; group: 'cpu' | 'board' | 'added'; desc: string; stat?: string };
const PARTS: PartDef[] = [
  { id: 'ihs', group: 'cpu', name: 'Integrated heat spreader (IHS)', stat: 'AM5 shape',
    desc: 'The metal lid. It protects the dies and spreads their heat to the cooler. Its notched “octopus” outline is unique to AM5 chips.' },
  { id: 'caps', group: 'cpu', name: 'Capacitors',
    desc: 'Tiny components that smooth the chip’s power supply. They sit in the notches around the lid’s edges.' },
  { id: 'ccd', group: 'cpu', name: 'Compute die (CCD) with 3D V-Cache', stat: '8 cores · 5 nm',
    desc: 'The 8 Zen 4 cores, made on TSMC 5 nm. A 64 MB cache die stacked on top (AMD 3D V-Cache) brings the L3 cache to 96 MB.' },
  { id: 'iod', group: 'cpu', name: 'I/O die (IOD)', stat: '6 nm',
    desc: 'Handles memory, USB, PCIe and the built-in graphics connections. Made on TSMC 6 nm.' },
  { id: 'substrate', group: 'cpu', name: 'Substrate',
    desc: 'The green circuit board the dies sit on. It routes signals from the dies to the contacts underneath. The notches in its sides only fit the socket one way.' },
  { id: 'pads', group: 'cpu', name: 'Contact pads', stat: '1,718 contacts',
    desc: 'Flat gold pads on the bottom of the chip that touch the socket’s pins. The chip itself has no pins.' },
  { id: 'mobo', group: 'board', name: 'Motherboard',
    desc: 'The main circuit board that connects the CPU to memory, storage, graphics and power.' },
  { id: 'socket', group: 'board', name: 'AM5 socket', stat: 'LGA 1718',
    desc: 'The slot the CPU sits in. Its 1,718 delicate spring pins touch the chip’s pads. Never touch them.' },
  { id: 'load-plate', group: 'board', name: 'Load plate',
    desc: 'The metal frame that clamps the CPU down evenly onto the pins.' },
  { id: 'lever', group: 'board', name: 'Load lever',
    desc: 'The bent metal arm that locks the load plate shut. It tucks under a hook on the socket frame.' },
  { id: 'cover', group: 'board', name: 'Socket protective cover',
    desc: 'A plastic cap that protects the pins. It pops off by itself when the lever locks. Keep it for when the CPU is removed.' },
  { id: 'triangle', group: 'board', name: 'Alignment triangle',
    desc: 'Small triangles on the CPU’s corner and the socket’s top-left corner. Line them up so the chip goes in the only way it fits.' },
  { id: 'brackets', group: 'board', name: 'Cooler mounting brackets',
    desc: 'Black plastic brackets above and below the socket. The cooler hooks onto them.' },
  { id: 'dimm', group: 'board', name: 'Memory (DIMM) slots', stat: 'DDR5 · 2 channels',
    desc: 'The long slots where the DDR5 memory sticks go.' },
  { id: 'paste', group: 'added', name: 'Thermal paste', stat: 'Pea-sized dot',
    desc: 'A thin layer that fills microscopic gaps between the lid and the cooler so heat moves across well.' },
  { id: 'cooler', group: 'added', name: 'CPU cooler', stat: 'Not in the box',
    desc: 'A heatsink and fan that carry heat away. The 7800X3D ships without one, and AMD recommends a liquid cooler for best performance.' },
  { id: 'fan-cable', group: 'added', name: 'Fan cable (CPU_FAN)',
    desc: 'Powers the cooler’s fan and lets the motherboard control its speed. It plugs into the CPU_FAN header.' },
  { id: 'ram', group: 'added', name: 'DDR5 memory (RAM)', stat: 'Up to 128 GB',
    desc: 'Fast working memory the CPU reads from. The 7800X3D uses DDR5 in two channels.' },
];
const PART = Object.fromEntries(PARTS.map(p => [p.id, p])) as Record<string, PartDef>;
const GROUPS: [PartDef['group'], string][] = [['cpu', 'The processor'], ['board', 'Motherboard and socket'], ['added', 'Added during the build']];

// Install order (ASUS AM5 guide, Tom's Hardware; cooler, cable and memory are standard build practice).
type StepDef = { id: string; title: string; text: string; hint: string };
const STEPS: StepDef[] = [
  { id: 'release', title: 'Release the lever', hint: 'Click the load lever on the right of the socket.',
    text: 'Press the load lever down and out from under its hook, then swing it up.' },
  { id: 'open', title: 'Open the load plate', hint: 'Click the load plate’s front tab.',
    text: 'Lift the load plate by its front tab. Leave the plastic socket cover on: it protects the pins.' },
  { id: 'place', title: 'Align and lower the CPU', hint: 'Drag the CPU from the tray over the socket.',
    text: 'Drag the CPU over the socket. Rotate it until its gold triangle sits top-left, matching the socket’s triangle, then let go: it lowers straight down.' },
  { id: 'close', title: 'Close the load plate', hint: 'Click the open load plate.',
    text: 'Close the load plate over the chip.' },
  { id: 'lock', title: 'Lock the lever', hint: 'Click the raised lever.',
    text: 'Push the lever back under its hook. It takes firm pressure, and the plastic cover pops off. Keep the cover.' },
  { id: 'paste', title: 'Apply thermal paste', hint: 'Drag the thermal paste onto the CPU’s lid.',
    text: 'Drag the paste onto the lid, then press and hold to squeeze out a pea-sized dot in the center.' },
  { id: 'cooler', title: 'Mount the cooler', hint: 'Drag the cooler from the tray onto the CPU.',
    text: 'Drag the cooler onto the CPU. Its clips hook onto the black brackets and lock evenly on both sides.' },
  { id: 'fan', title: 'Connect the fan cable', hint: 'Drag the plug at the end of the fan cable.',
    text: 'Drag the fan cable’s plug to the CPU_FAN header, top right of the socket.' },
  { id: 'ram', title: 'Install the memory', hint: 'Drag the memory from the tray to the slots.',
    text: 'Drag the two DDR5 sticks to the highlighted slots, A2 and B2 (the board’s manual names them).' },
  { id: 'power', title: 'Power on and check', hint: 'Press Power on in the tray.',
    text: 'Power on. The BIOS should list the Ryzen 7 7800X3D and a safe CPU temperature.' },
];
const STEP_INDEX = Object.fromEntries(STEPS.map((s, i) => [s.id, i])) as Record<string, number>;

// Wrong moves the activity stops and explains.
const MISTAKES: Record<string, string> = {
  rotated: 'Match the triangles. The chip only fits one way, and forcing it bends the socket pins.',
  slide: 'Lower it straight down. Sliding it across the socket can bend the pins.',
  coverByHand: 'Leave the cover on. It pops off by itself when you lock the lever, so the pins stay protected.',
  leverFirst: 'Close the load plate first, then lock the lever.',
  coolerFirst: 'Add thermal paste first, or heat can’t move from the chip to the cooler.',
  blob: 'A pea-sized dot is enough. Too much can spill over the edges.',
  forgotFan: 'The fan needs power. Plug it into CPU_FAN, or the chip will overheat.',
  pins: 'Never touch the pins. They’re fragile and easy to bend.',
};

type Item = 'cpu' | 'paste' | 'cooler' | 'ram' | 'plug';
const TRAY: { id: Exclude<Item, 'plug'>; name: string; step: string }[] = [
  { id: 'cpu', name: 'Ryzen 7 7800X3D', step: 'place' },
  { id: 'paste', name: 'Thermal paste', step: 'paste' },
  { id: 'cooler', name: 'CPU cooler', step: 'cooler' },
  { id: 'ram', name: 'DDR5 memory ×2', step: 'ram' },
];
const CHECK_ROUNDS = 5;

// ─────────────────────────── 3D ENGINE ───────────────────────────
type Pose = {
  lever: number; leverOut: number; plate: number; cover: 'plate' | 'aside' | 'flying';
  cpuIn: boolean; cpuRot: number; pasteR: number; pasteSpread: number;
  coolerIn: boolean; plugIn: boolean; ramIn: boolean;
};
const FINAL: Pose = { lever: 0, leverOut: 0, plate: 0, cover: 'aside', cpuIn: true, cpuRot: 0, pasteR: 2.4, pasteSpread: 1, coolerIn: true, plugIn: true, ramIn: true };
const START: Pose = { lever: 0, leverOut: 0, plate: 0, cover: 'plate', cpuIn: false, cpuRot: 2, pasteR: 0, pasteSpread: 0, coolerIn: false, plugIn: false, ramIn: false };

const EASE = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const OUT = (k: number) => 1 - Math.pow(1 - k, 3);

const HEADER = new THREE.Vector3(45, 0, -66);
const PLUG_IDLE = new THREE.Vector3(52, 13, -36);
const COVER_ASIDE = new THREE.Vector3(-106, -1.6, 48);
// While dragging, the pointer picks a spot on the board (GROUND) and the item floats LIFT above it.
const GROUND: Record<Item, number> = { cpu: 2.5, paste: 6.7, cooler: 6.7, ram: 3.5, plug: 5.5 };
const LIFT: Record<Item, number> = { cpu: 16, paste: 5, cooler: 30, ram: 20, plug: 8 };

type Callbacks = {
  onHover: (id: string | null, x: number, y: number) => void;
  onPick: (id: string | null, act: string | null) => void;
  onDrop: (item: Item, zone: string | null, dist: number) => void;
  onDragState: (item: Item | null) => void;
  onHold: (down: boolean) => void;
};

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function std(color: string, rough: number, metal = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
}
function rectShape(x0: number, y0: number, x1: number, y1: number) {
  const s = new THREE.Shape(); s.moveTo(x0, y0); s.lineTo(x1, y0); s.lineTo(x1, y1); s.lineTo(x0, y1); s.closePath(); return s;
}
// A flat plate from a 2D outline (x, z in world), lying in XZ, from y0 up by `h`.
function slab(shape: THREE.Shape, h: number, mat: THREE.Material, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 24 });
  g.rotateX(Math.PI / 2); // shape y → world z, extrude → -y
  g.translate(0, h - bevel, 0);
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
}
// The AM5 lid's notched outline: a 36 mm square with two notches per side.
function ihsShape() {
  const H = 18, N = [[-12.5, -5.5], [5.5, 12.5]], D = 4.2;
  const s = new THREE.Shape(); s.moveTo(-H, -H);
  const side = (pt: (u: number, d: number) => [number, number]) => {
    for (const [a, b] of N) { s.lineTo(...pt(a, 0)); s.lineTo(...pt(a, D)); s.lineTo(...pt(b, D)); s.lineTo(...pt(b, 0)); }
  };
  side((u, d) => [u, -H + d]); s.lineTo(H, -H);
  side((u, d) => [H - d, u]); s.lineTo(H, H);
  side((u, d) => [-u, H - d]); s.lineTo(-H, H);
  side((u, d) => [-H + d, -u]); s.closePath();
  return s;
}
function substrateShape() {
  // 40 mm square with an orientation notch in the left and right edges, off-centre toward the back
  const H = 20, a = -7.6, b = -4.4, d = 1.6, s = new THREE.Shape();
  s.moveTo(-H, -H); s.lineTo(H, -H); s.lineTo(H, a); s.lineTo(H - d, a); s.lineTo(H - d, b); s.lineTo(H, b);
  s.lineTo(H, H); s.lineTo(-H, H); s.lineTo(-H, b); s.lineTo(-H + d, b); s.lineTo(-H + d, a); s.lineTo(-H, a); s.closePath();
  return s;
}
function triangleMesh(size: number, color: string, metal = 0) {
  const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(size, 0); s.lineTo(0, size); s.closePath();
  const g = new THREE.ShapeGeometry(s); g.rotateX(Math.PI / 2);
  return new THREE.Mesh(g, std(color, 0.35, metal, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
}
function decal(w: number, d: number, tex: THREE.Texture, rough = 0.5, metal = 0) {
  const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, std('#ffffff', rough, metal, { map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.receiveShadow = true; return m;
}

class Engine {
  host: HTMLElement; cb: Callbacks;
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera;
  root = new THREE.Group(); wraps: Record<string, THREE.Group> = {}; base: Record<string, THREE.Vector3> = {};
  explodeVec: Record<string, THREE.Vector3> = {}; explode = 0; explodeGoal = 0;
  meshes: THREE.Mesh[] = []; accent = new THREE.Color('#0071e3');
  // articulated pieces
  leverPivot = new THREE.Group(); platePivot = new THREE.Group(); coverObj = new THREE.Group();
  cpu = new THREE.Group(); cooler = new THREE.Group(); ram = new THREE.Group(); plug = new THREE.Group();
  paste!: THREE.Mesh; cable!: THREE.Mesh; fanBlades = new THREE.Group(); clips: THREE.Object3D[] = [];
  fanCorner = new THREE.Object3D(); led!: THREE.Mesh; ghostSyringe = new THREE.Group();
  targets: Record<string, THREE.Mesh> = {}; anchors: Record<string, THREE.Object3D> = {};
  pose: Pose = { ...FINAL }; mode: 'explore' | 'assemble' | 'check' = 'explore';
  cam = { theta: 0.5, phi: 0.95, dist: 300, target: new THREE.Vector3(10, 20, 0) };
  goal = { theta: 0.5, phi: 0.95, dist: 300, target: new THREE.Vector3(10, 20, 0) };
  autoRotate = true; tweens: { t: number; dur: number; fn: (k: number) => void; done: () => void; ease: (k: number) => number }[] = [];
  hl: Set<string> = new Set(); ghost = false; hoverId: string | null = null; selId: string | null = null;
  fanSpeed = 0; fanGoal = 0; raf = 0; last = performance.now(); clock = 0; ro: ResizeObserver;
  drag: { item: Item; inside: boolean; pt: THREE.Vector3 } | null = null; holding: Item | null = null;
  ptr = { down: false, x: 0, y: 0, moved: 0, id: -1, hold: false };
  hotspotEls: Record<string, HTMLElement | null> = {}; activeTarget: string | null = null;
  dispensing = false; disposed = false;

  constructor(host: HTMLElement, cb: Callbacks) {
    this.host = host; this.cb = cb;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const el = this.renderer.domElement; el.style.display = 'block'; el.style.width = '100%'; el.style.height = '100%';
    el.style.touchAction = 'none'; el.style.position = 'absolute'; el.style.inset = '0'; el.style.zIndex = '1'; el.setAttribute('aria-hidden', 'true');
    host.appendChild(el);
    this.camera = new THREE.PerspectiveCamera(32, 1, 5, 4000);
    this.scene.environment = this.makeEnv();
    this.lights(); this.build(); this.scene.add(this.root);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.resize();
    el.addEventListener('pointerdown', this.onDown); window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp); el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('pointerleave', () => { if (!this.ptr.down) this.setHover(null, 0, 0); });
    this.applyPose(); this.loop();
  }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); this.ro.disconnect();
    window.removeEventListener('pointermove', this.onMove); window.removeEventListener('pointerup', this.onUp);
    this.renderer.dispose(); this.renderer.domElement.remove();
  }

  makeEnv() {
    const pm = new THREE.PMREMGenerator(this.renderer); const s = new THREE.Scene();
    const room = new THREE.Mesh(new THREE.BoxGeometry(200, 100, 200), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 0.32, 0.34), side: THREE.BackSide }));
    room.position.y = 30; s.add(room);
    const panel = (w: number, h: number, i: number, p: [number, number, number], r: [number, number, number]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i), side: THREE.DoubleSide }));
      m.position.set(...p); m.rotation.set(...r); s.add(m);
    };
    panel(120, 60, 3.2, [0, 79, 0], [Math.PI / 2, 0, 0]);
    panel(40, 70, 2.4, [-98, 35, 20], [0, Math.PI / 2, 0]);
    panel(70, 18, 2.0, [30, 30, -98], [0, 0, 0]);
    panel(50, 40, 1.4, [98, 25, 40], [0, -Math.PI / 2, 0]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.08, 0.08, 0.09) }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -19; s.add(floor);
    const env = pm.fromScene(s, 0.035).texture; pm.dispose(); return env;
  }

  lights() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404048, 0.55));
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-120, 260, 160); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); const sc = key.shadow.camera; sc.left = -170; sc.right = 170; sc.top = 170; sc.bottom = -170; sc.near = 10; sc.far = 700;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.6; key.shadow.radius = 4; this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xdfe6ff, 0.5); rim.position.set(200, 120, -180); this.scene.add(rim);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -1.62; floor.receiveShadow = true; this.scene.add(floor);
  }

  // Register meshes under a part id (for picking and highlights); they keep their own materials.
  tag(obj: THREE.Object3D, part: string, act?: string) {
    obj.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      m.userData.part = part; if (act) m.userData.act = act;
      m.castShadow = true; m.receiveShadow = true;
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      m.material = mat; m.userData.base = { opacity: mat.opacity, transparent: mat.transparent, emissive: mat.emissive ? mat.emissive.clone() : null, depthWrite: mat.depthWrite };
      this.meshes.push(m);
    });
    return obj;
  }
  wrap(id: string, parent: THREE.Object3D, base: [number, number, number], explode: [number, number, number]) {
    const g = new THREE.Group(); g.position.set(...base); parent.add(g);
    this.wraps[id] = g; this.base[id] = new THREE.Vector3(...base); this.explodeVec[id] = new THREE.Vector3(...explode);
    return g;
  }
  anchor(name: string, parent: THREE.Object3D, p: [number, number, number]) {
    const a = new THREE.Object3D(); a.position.set(...p); parent.add(a); this.anchors[name] = a; return a;
  }

  build() {
    const R = this.root;
    // ── motherboard ──
    const mobo = this.wrap('mobo', R, [0, 0, 0], [0, 0, 0]);
    const pcb = new THREE.Mesh(new THREE.BoxGeometry(180, 1.6, 160), std('#2a2320', 0.62, 0.15)); pcb.position.set(10, -0.8, 0); mobo.add(pcb);
    const silk = decal(180, 160, this.silkTexture(), 0.6); silk.position.set(10, 0.01, 0); mobo.add(silk);
    const sinkMat = std('#3b3a3d', 0.45, 0.7);
    const vrmL = new THREE.Mesh(new THREE.BoxGeometry(16, 18, 104), sinkMat); vrmL.position.set(-60, 9, -6); mobo.add(vrmL);
    const vrmT = new THREE.Mesh(new THREE.BoxGeometry(62, 18, 15), sinkMat); vrmT.position.set(-21, 9, -68); mobo.add(vrmT);
    const capMat = std('#2b2b2e', 0.4, 0.6), capTop = std('#9a9aa0', 0.3, 0.9);
    for (let i = 0; i < 5; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 9, 20), capMat); c.position.set(-74, 4.5, 30 + i * 8.5); mobo.add(c);
      const t = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 0.3, 20), capTop); t.position.set(-74, 9.1, 30 + i * 8.5); mobo.add(t);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(10.5, 5.5, 3.6), std('#1d1d20', 0.55)); header.position.set(HEADER.x, 2.75, HEADER.z); mobo.add(header);
    for (let i = 0; i < 4; i++) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.64, 4, 0.64), std('#d8b45a', 0.3, 1)); p.position.set(HEADER.x - 3.8 + i * 2.54, 4.5, HEADER.z); mobo.add(p); }
    this.led = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1.4), std('#2a2a2a', 0.4, 0, { emissive: '#000000' })); this.led.position.set(62, 0.5, -74); mobo.add(this.led);
    this.tag(mobo, 'mobo');
    this.anchor('header', mobo, [HEADER.x, 6, HEADER.z]);

    // ── DIMM slots ──
    const dimm = this.wrap('dimm', R, [0, 0, 0], [0, 0, 0]);
    const slotMat = std('#1b1b1e', 0.5), latchMat = std('#3a3a40', 0.45);
    [66, 73, 80, 87].forEach(x => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(5.6, 7, 140), slotMat); s.position.set(x, 3.5, 0); dimm.add(s);
      for (const z of [-73, 73]) { const l = new THREE.Mesh(new THREE.BoxGeometry(5.6, 9, 4), latchMat); l.position.set(x, 4.5, z); dimm.add(l); }
    });
    this.tag(dimm, 'dimm'); this.anchor('dimm', dimm, [80, 10, 0]);

    // ── memory sticks (A2, B2) ──
    const ram = this.wrap('ram', R, [0, 0, 0], [0, 34, 0]);
    this.ram.position.set(80, 0, 0); ram.add(this.ram);
    for (const dx of [-7, 7]) {
      const pcbR = new THREE.Mesh(new THREE.BoxGeometry(1.3, 31, 133), std('#22513a', 0.5)); pcbR.position.set(dx, 18.5, 0); this.ram.add(pcbR);
      const sp = new THREE.Mesh(new THREE.BoxGeometry(4.4, 27, 131), std('#45474d', 0.38, 0.75)); sp.position.set(dx, 21.5, 0); this.ram.add(sp);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.2, 120), std('#9aa0a8', 0.3, 0.9)); strip.position.set(dx, 34.2, 0); this.ram.add(strip);
    }
    this.tag(ram, 'ram');

    // ── socket ──
    const socket = this.wrap('socket', R, [0, 0, 0], [0, 0, 0]);
    const plastic = std('#26262a', 0.72);
    const sb = new THREE.Mesh(new THREE.BoxGeometry(44, 2.5, 44), plastic); sb.position.y = 1.25; socket.add(sb);
    const pins = decal(40, 40, this.pinTexture(), 0.35, 0.6); pins.position.y = 2.52; pins.userData.pins = true; socket.add(pins);
    for (const [w, d, x, z] of [[2, 44, -21, 0], [2, 44, 21, 0], [40, 2, 0, -21], [40, 2, 0, 21]] as const) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(w, 1.4, d), plastic); r.position.set(x, 3.2, z); socket.add(r);
    }
    for (const x of [-19.4, 19.4]) { const k = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.1, 2.8), plastic); k.position.set(x, 3.0, -6); socket.add(k); }
    const steel = std('#c9cace', 0.3, 1);
    for (const [w, d, x, z] of [[58, 4, 0, -29], [58, 4, 0, 29], [4, 54, -27, 0], [4, 54, 27, 0]] as const) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, 1.2, d), steel); f.position.set(x, 0.6, z); socket.add(f);
    }
    for (const [x, z] of [[-27, -29], [27, -29], [-27, 29], [27, 29]]) {
      const sc = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 1.6, 20), std('#b9b9bd', 0.25, 1)); sc.position.set(x, 1.6, z); socket.add(sc);
    }
    const hookBase = new THREE.Mesh(new THREE.BoxGeometry(1.4, 7.4, 4), steel); hookBase.position.set(32.7, 3.7, -20); socket.add(hookBase);
    const hookLip = new THREE.Mesh(new THREE.BoxGeometry(5, 0.9, 4), steel); hookLip.position.set(30.9, 6.9, -20); socket.add(hookLip);
    this.tag(socket, 'socket');
    const triS = triangleMesh(3, '#f2f2f2'); triS.position.set(-21.9, 3.92, -21.9); socket.add(triS); this.tag(triS, 'triangle');
    this.anchor('socket', socket, [0, 14, 0]);
    pins.userData.act = 'pins';

    // ── load plate (hinged at the back edge) ──
    const plateW = this.wrap('load-plate', R, [0, 3.7, -27], [0, 12, 0]);
    plateW.add(this.platePivot);
    const outline = new THREE.Shape(); outline.moveTo(-25, 0); outline.lineTo(25, 0); outline.lineTo(25, 52); outline.lineTo(8, 52); outline.lineTo(8, 59); outline.lineTo(-8, 59); outline.lineTo(-8, 52); outline.lineTo(-25, 52); outline.closePath();
    outline.holes.push(rectShape(-18.7, 8.3, 18.7, 45.7) as unknown as THREE.Path);
    const plate = slab(outline, 0.8, std('#cfd0d4', 0.28, 1), 0.2); this.platePivot.add(plate);
    for (const x of [-25, 25]) { const sk = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.6, 44), std('#cfd0d4', 0.28, 1)); sk.position.set(x, -0.5, 27); this.platePivot.add(sk); }
    const stamp = decal(16, 5, canvasTex(320, 100, g => { g.fillStyle = 'rgba(120,120,126,0.85)'; g.font = '600 76px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('AM5', 160, 54); }), 0.35, 1);
    stamp.position.set(0, 0.82, 49); this.platePivot.add(stamp);
    const plateGrab = new THREE.Mesh(new THREE.BoxGeometry(22, 6, 12), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    plateGrab.position.set(0, 1, 55); this.platePivot.add(plateGrab);
    this.tag(this.platePivot, 'load-plate', 'plate'); plateGrab.castShadow = plateGrab.receiveShadow = false;
    const triP = triangleMesh(3.2, '#9a9aa2', 1); triP.position.set(-23.4, 0.83, 3.4); this.platePivot.add(triP); this.tag(triP, 'triangle', 'plate');
    this.anchor('plate', this.platePivot, [0, 1, 55]);

    // ── socket protective cover (clips on top of the load plate) ──
    const coverW = this.wrap('cover', R, [COVER_ASIDE.x, COVER_ASIDE.y, COVER_ASIDE.z], [0, 0, 0]);
    const cm = std('#121214', 0.38);
    const top = new THREE.Mesh(new THREE.BoxGeometry(40, 0.9, 40), cm); top.position.y = 3.6; this.coverObj.add(top);
    for (const [w, d, x, z] of [[40, 1.2, 0, -19.4], [40, 1.2, 0, 19.4], [1.2, 40, -19.4, 0], [1.2, 40, 19.4, 0]] as const) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, d), cm); s.position.set(x, 1.6, z); this.coverObj.add(s);
    }
    const tab = new THREE.Mesh(new THREE.BoxGeometry(10, 0.9, 4), cm); tab.position.set(0, 3.6, 21.5); this.coverObj.add(tab);
    const coverLbl = decal(28, 7.5, canvasTex(480, 128, g => { g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = '600 40px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('PROTECTIVE COVER', 240, 78); }), 0.4);
    coverLbl.position.y = 4.07; this.coverObj.add(coverLbl);
    this.tag(this.coverObj, 'cover', 'cover');
    this.anchor('cover', this.coverObj, [0, 5, 0]);

    // ── load lever (pivots on its shaft along the front edge) ──
    const leverW = this.wrap('lever', R, [0, 5.4, 31.5], [0, 12, 4]);
    leverW.add(this.leverPivot);
    const lm = std('#d2d3d7', 0.25, 1);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 56, 16), lm); shaft.rotation.z = Math.PI / 2; shaft.position.x = 2; this.leverPivot.add(shaft);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 54, 16), lm); handle.rotation.x = Math.PI / 2; handle.position.set(30, 0, -27); this.leverPivot.add(handle);
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.85, 16, 12), lm); elbow.position.set(30, 0, 0); this.leverPivot.add(elbow);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 7, 16), lm); tip.position.set(30, 3.2, -54); tip.rotation.x = -0.35; this.leverPivot.add(tip);
    const proxyMat = () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
    const grab = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 58, 8), proxyMat()); grab.rotation.x = Math.PI / 2; grab.position.set(30, 1.5, -28); grab.castShadow = false; this.leverPivot.add(grab);
    this.tag(this.leverPivot, 'lever', 'lever'); grab.castShadow = grab.receiveShadow = false;
    this.anchor('lever', this.leverPivot, [30, 1, -30]);

    // ── cooler brackets ──
    const br = this.wrap('brackets', R, [0, 0, 0], [0, 6, 0]);
    const bm = std('#161618', 0.6);
    for (const s of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(66, 7, 9), bm); b.position.set(0, 3.5, s * 43); br.add(b);
      const lug = new THREE.Mesh(new THREE.BoxGeometry(11, 3.4, 2.4), bm); lug.position.set(0, 4.6, s * 48.6); br.add(lug);
      for (const x of [-29, 29]) { const sc = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 1, 20), std('#b9b9bd', 0.3, 1)); sc.position.set(x, 7.4, s * 43); br.add(sc); }
    }
    this.tag(br, 'brackets');

    // ── the CPU package (moves as one while it's being installed) ──
    R.add(this.cpu);
    const pads = this.wrap('pads', this.cpu, [0, 0, 0], [0, 24, 0]);
    const padTex = this.padTexture();
    const padBase = new THREE.Mesh(new THREE.BoxGeometry(39.6, 0.1, 39.6), std('#2e5a3c', 0.5)); padBase.position.y = 2.55; pads.add(padBase);
    const padTop = decal(39.6, 39.6, padTex, 0.35, 0.8); padTop.position.y = 2.61; pads.add(padTop); this.tag(pads, 'pads');
    const sub = this.wrap('substrate', this.cpu, [0, 0, 0], [0, 38, 0]);
    const subMesh = slab(substrateShape(), 1.1, std('#2f5e3f', 0.42, 0.1), 0.1); subMesh.position.y = 2.62; sub.add(subMesh); this.tag(subMesh, 'substrate');
    const triC = triangleMesh(2.6, '#e3b95a', 1); triC.position.set(-19.7, 3.74, -19.7); sub.add(triC); this.tag(triC, 'triangle');
    const capG = new THREE.BoxGeometry(1.1, 0.6, 0.55), capM = std('#7d6243', 0.5, 0.2), capEnd = std('#c9c9cc', 0.3, 1);
    const notchCentres: [number, number, number][] = [];
    for (const c of [-9, 9]) { notchCentres.push([c, -15.9, 0], [c, 15.9, 0], [-15.9, c, 1], [15.9, c, 1]); }
    for (const [a, b, rot] of notchCentres) for (let i = -1; i <= 1; i++) {
      const g = new THREE.Group(); const body = new THREE.Mesh(capG, capM); g.add(body);
      for (const e of [-0.6, 0.6]) { const en = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.57), capEnd); en.position.x = e; g.add(en); }
      g.position.set(rot ? a : a + i * 2.1, 4.02, rot ? b + i * 2.1 : b); if (rot) g.rotation.y = Math.PI / 2; sub.add(g); this.tag(g, 'caps');
    }
    const ccd = this.wrap('ccd', this.cpu, [0, 0, 0], [0, 54, 0]);
    const die = std('#353a4d', 0.22, 0.55);
    const ccdM = new THREE.Mesh(new THREE.BoxGeometry(10.7, 0.75, 6.6), die); ccdM.position.set(-3.5, 4.1, -8); ccd.add(ccdM);
    const vc = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 6), std('#5a4d78', 0.2, 0.55)); vc.position.set(-3.5, 4.68, -8); ccd.add(vc);
    for (const dx of [-4.35, 4.35]) { const ss = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.4, 6.6), std('#9aa2b4', 0.25, 0.4)); ss.position.set(-3.5 + dx, 4.68, -8); ccd.add(ss); }
    this.tag(ccd, 'ccd');
    const iod = this.wrap('iod', this.cpu, [0, 0, 0], [0, 54, 0]);
    const iodM = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.75, 9.8), die); iodM.position.set(1, 4.1, 6.5); iod.add(iodM); this.tag(iod, 'iod');
    const ihs = this.wrap('ihs', this.cpu, [0, 0, 0], [0, 74, 0]);
    const lid = slab(ihsShape(), 3.0, std('#d4d5d8', 0.26, 1), 0.3); lid.position.y = 3.72; ihs.add(lid);
    const lbl = decal(30, 30, this.lidTexture(), 0.3, 1); lbl.position.y = 6.73; ihs.add(lbl);
    this.tag(ihs, 'ihs');
    const pasteW = this.wrap('paste', this.cpu, [0, 0, 0], [0, 96, 0]);
    this.paste = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), std('#a3a7ad', 0.55, 0.15));
    this.paste.position.y = 6.72; pasteW.add(this.paste); this.tag(pasteW, 'paste');
    this.anchor('lid', this.cpu, [0, 9, 0]);

    // ── cooler (top-down heatsink with clips onto the brackets) ──
    R.add(this.cooler);
    const cw = this.wrap('cooler', this.cooler, [0, 0, 0], [0, 118, 0]);
    const copper = std('#c47b4b', 0.28, 1), alu = std('#bfc3c9', 0.42, 0.9);
    const basePl = new THREE.Mesh(new THREE.BoxGeometry(38, 4, 38), copper); basePl.position.y = 8.85; cw.add(basePl);
    for (const z of [-11, 0, 11]) {
      const path = new THREE.CatmullRomCurve3([new THREE.Vector3(-38, 38, z), new THREE.Vector3(-30, 20, z), new THREE.Vector3(-14, 11.5, z), new THREE.Vector3(14, 11.5, z), new THREE.Vector3(30, 20, z), new THREE.Vector3(38, 38, z)]);
      const pipe = new THREE.Mesh(new THREE.TubeGeometry(path, 48, 3, 14), copper); cw.add(pipe);
    }
    const fin = new THREE.InstancedMesh(new THREE.BoxGeometry(84, 24, 0.5), alu, 27);
    const mtx = new THREE.Matrix4(); for (let i = 0; i < 27; i++) { mtx.makeTranslation(0, 27, -39 + i * 3); fin.setMatrixAt(i, mtx); }
    cw.add(fin);
    const frameShape = rectShape(-42, -42, 42, 42); const hole = new THREE.Path(); hole.absarc(0, 0, 39.5, 0, Math.PI * 2, true); frameShape.holes.push(hole);
    const frame = slab(frameShape, 20, std('#1f1f22', 0.55), 0.6); frame.position.y = 39; cw.add(frame);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 18, 36), std('#1a1a1c', 0.4)); hub.position.y = 49; cw.add(hub);
    const hubCap = decal(22, 22, canvasTex(256, 256, g => { g.fillStyle = '#2c2c30'; g.beginPath(); g.arc(128, 128, 120, 0, 7); g.fill(); g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 6; g.beginPath(); g.arc(128, 128, 96, 0, 7); g.stroke(); }), 0.4);
    hubCap.position.y = 58.05; cw.add(hubCap);
    this.fanBlades.position.y = 49; cw.add(this.fanBlades);
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(25, 1.2, 13), std('#26262a', 0.5));
      const g = new THREE.Group(); b.position.x = 26; b.rotation.x = 0.5; g.add(b); g.rotation.y = (i / 7) * Math.PI * 2; this.fanBlades.add(g);
    }
    for (const s of [-1, 1]) {
      const clip = new THREE.Group(); clip.position.set(0, 0, s * 47.6);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(14, 30, 1), std('#a8abb0', 0.3, 1)); strap.position.y = 18; clip.add(strap);
      const holeBar = new THREE.Mesh(new THREE.BoxGeometry(14, 1.6, 3), std('#a8abb0', 0.3, 1)); holeBar.position.set(0, 3.2, s * 0.8); clip.add(holeBar);
      cw.add(clip); this.clips.push(clip);
    }
    const cam = new THREE.Mesh(new THREE.BoxGeometry(5, 18, 3), std('#1c1c1f', 0.5)); cam.position.set(9, 22, 50); cw.add(cam);
    this.fanCorner.position.set(40, 44, -40); cw.add(this.fanCorner);
    this.tag(cw, 'cooler');

    // ── fan cable + plug ──
    this.cable = new THREE.Mesh(new THREE.BufferGeometry(), std('#151517', 0.6));
    R.add(this.cable); this.tag(this.cable, 'fan-cable');
    const plugBody = new THREE.Mesh(new THREE.BoxGeometry(10.8, 5, 4.4), std('#f1f1f1', 0.5)); plugBody.position.y = 2.5; this.plug.add(plugBody);
    const plugTab = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 1.2), std('#f1f1f1', 0.5)); plugTab.position.set(0, 3, -2.6); this.plug.add(plugTab);
    const plugGrab = new THREE.Mesh(new THREE.BoxGeometry(18, 12, 14), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })); plugGrab.position.y = 3; this.plug.add(plugGrab);
    R.add(this.plug); this.tag(this.plug, 'fan-cable', 'plug'); plugGrab.castShadow = plugGrab.receiveShadow = false;
    this.anchor('plug', this.plug, [0, 5, 0]);

    // ── glowing target zones for each step ──
    const mk = (name: string, r0: number, r1: number, p: [number, number, number], parent: THREE.Object3D = R) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 48), new THREE.MeshBasicMaterial({ color: this.accent, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      m.rotation.x = -Math.PI / 2; m.position.set(...p); m.renderOrder = 10; m.visible = false; parent.add(m); this.targets[name] = m;
    };
    mk('lever', 4, 6, [30, 1.2, -42], this.leverPivot);
    mk('plate', 7, 9.5, [0, 1.2, 55.5], this.platePivot);
    mk('socket', 27, 30, [0, 4.2, 0]);
    mk('lid', 20, 23, [0, 7.2, 0]);
    mk('cooler', 44, 48, [0, 8, 0]);
    mk('plug', 6, 8.5, [0, 0.4, 0], this.plug);
    mk('header', 7, 9.5, [HEADER.x, 0.4, HEADER.z]);
    mk('dimm', 12, 15, [80, 7.5, 0]);
    (this.targets.dimm.geometry as THREE.BufferGeometry).scale(1, 5.2, 1);

    // ghost syringe shown while dispensing paste
    const sy = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 34, 24), std('#e8e9ec', 0.3, 0, { transparent: true, opacity: 0.9 }));
    sy.position.y = 24; this.ghostSyringe.add(sy);
    const nz = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.6, 6, 16), std('#d0d2d6', 0.3)); nz.position.y = 4; this.ghostSyringe.add(nz);
    const plunger = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 10, 20), std('#7c8088', 0.4)); plunger.position.y = 44; plunger.name = 'plunger'; this.ghostSyringe.add(plunger);
    this.ghostSyringe.visible = false; R.add(this.ghostSyringe);
  }

  silkTexture() {
    const s = 10; return canvasTex(1800, 1600, g => {
      const P = (x: number, z: number): [number, number] => [(x + 70) * s, (z + 80) * s];
      g.strokeStyle = 'rgba(160,150,146,0.55)'; g.fillStyle = 'rgba(170,160,156,0.7)'; g.lineWidth = 3;
      g.strokeRect(...P(-31, -33), 62 * s, 66 * s);
      g.font = '600 46px Arial, sans-serif'; g.fillText('SOCKET AM5', ...P(-30, -36));
      g.font = '600 34px Arial, sans-serif'; g.fillText('CPU_FAN', ...P(HEADER.x - 9, HEADER.z - 5));
      ['DDR5_A1', 'DDR5_A2', 'DDR5_B1', 'DDR5_B2'].forEach((t, i) => {
        g.save(); g.translate(...P(66 + i * 7 + 1.4, 76)); g.rotate(-Math.PI / 2); g.font = '600 26px Arial, sans-serif'; g.fillText(t, 0, 0); g.restore();
      });
      g.strokeStyle = 'rgba(150,140,136,0.22)'; g.lineWidth = 2;
      let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 70; i++) { const x = -40 + rnd() * 140, z = -78 + rnd() * 156; if (Math.abs(x) < 34 && Math.abs(z) < 36) continue; g.beginPath(); g.moveTo(...P(x, z)); g.lineTo(...P(x + (rnd() - 0.5) * 30, z)); g.lineTo(...P(x + (rnd() - 0.5) * 30, z + (rnd() - 0.5) * 30)); g.stroke(); }
      g.fillStyle = 'rgba(120,112,108,0.7)';
      for (let i = 0; i < 90; i++) { const x = -45 + rnd() * 150, z = -78 + rnd() * 156; if (Math.abs(x) < 50 && Math.abs(z) < 50) continue; if (x > 60) continue; g.fillRect(...P(x, z), 18, 10); }
    });
  }
  pinTexture() {
    return canvasTex(512, 512, g => {
      g.fillStyle = '#2a2118'; g.fillRect(0, 0, 512, 512);
      const n = 42, st = 512 / n; g.fillStyle = '#c9a24e';
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { g.beginPath(); g.arc((i + 0.5) * st, (j + 0.5) * st, st * 0.26, 0, 7); g.fill(); }
    });
  }
  padTexture() {
    return canvasTex(512, 512, g => {
      g.fillStyle = '#2e5a3c'; g.fillRect(0, 0, 512, 512);
      const n = 42, st = 512 / n; g.fillStyle = '#d9b25c';
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) g.fillRect((i + 0.25) * st, (j + 0.25) * st, st * 0.5, st * 0.5);
      g.fillStyle = '#e3b95a'; g.beginPath(); g.moveTo(0, 0); g.lineTo(30, 0); g.lineTo(0, 30); g.fill();
    });
  }
  lidTexture() {
    return canvasTex(1024, 1024, g => {
      g.fillStyle = 'rgba(140,92,52,0.92)'; g.textBaseline = 'alphabetic';
      // plain text only: no AMD or Ryzen logo artwork
      g.font = '600 92px Arial, Helvetica, sans-serif'; g.fillText('AMD Ryzen 7', 120, 360);
      g.font = '700 112px Arial, Helvetica, sans-serif'; g.fillText('7800X3D', 120, 490);
      g.font = '500 38px "Courier New", monospace';
      ['100-000000910', 'MADE IN MALAYSIA', '© 2022 AMD'].forEach((t, i) => g.fillText(t, 470, 660 + i * 48));
      let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const c = 9; for (let i = 0; i < 18; i++) for (let j = 0; j < 18; j++) if (rnd() > 0.5 || i === 0 || j === 17) g.fillRect(170 + i * c * 1.6, 620 + j * c * 1.6, c * 1.6, c * 1.6);
      g.beginPath(); g.arc(70, 110, 14, 0, 7); g.lineWidth = 4; g.strokeStyle = 'rgba(140,92,52,0.92)'; g.stroke();
    });
  }

  // ── pose ──
  applyPose() {
    const p = this.pose;
    this.leverPivot.rotation.x = p.lever * 1.85; this.leverPivot.position.x = p.leverOut * 4.6;
    this.platePivot.rotation.x = -p.plate * 1.92;
    if (p.cover === 'plate' && this.coverObj.parent !== this.platePivot) { this.platePivot.add(this.coverObj); this.coverObj.position.set(0, 0.6, 27); this.coverObj.rotation.set(0, 0, 0); }
    if (p.cover === 'aside' && this.coverObj.parent !== this.wraps.cover) { this.wraps.cover.add(this.coverObj); this.coverObj.position.set(0, 0, 0); this.coverObj.rotation.set(0, 0.35, 0); }
    this.coverObj.visible = true;
    if (!this.drag || this.drag.item !== 'cpu') { this.cpu.visible = p.cpuIn; this.cpu.position.set(0, 0, 0); }
    this.cpu.rotation.y = p.cpuRot * Math.PI / 2;
    const r = p.pasteR; this.paste.visible = r > 0.05;
    const spread = p.pasteSpread; const rad = r * (1 + spread * 4.6); this.paste.scale.set(rad, Math.max(0.12, r * 0.7 * (1 - spread * 0.93)), rad);
    if (!this.drag || this.drag.item !== 'cooler') { this.cooler.visible = p.coolerIn; this.cooler.position.set(0, 0, 0); }
    if (!this.drag || this.drag.item !== 'ram') { this.ram.visible = p.ramIn; this.ram.position.set(80, 0, 0); }
    if (!this.drag || this.drag.item !== 'plug') this.plug.position.copy(p.plugIn ? new THREE.Vector3(HEADER.x, 5.5, HEADER.z) : PLUG_IDLE);
    this.plug.visible = this.cable.visible = p.coolerIn;
    for (const c of this.clips) c.rotation.x = 0;
    this.updateCable();
  }
  updateCable() {
    if (!this.cooler.visible) return;
    this.root.updateMatrixWorld(true);
    const a = this.fanCorner.getWorldPosition(new THREE.Vector3()); const b = this.plug.position.clone().add(new THREE.Vector3(0, 5, 0));
    const m1 = new THREE.Vector3(a.x + 6, a.y - 4, a.z - 2), m2 = new THREE.Vector3((a.x + b.x) / 2 + 6, Math.max(b.y + 12, (a.y + b.y) / 2), (a.z + b.z) / 2);
    const curve = new THREE.CatmullRomCurve3([a, m1, m2, b.clone().add(new THREE.Vector3(0, 6, 0)), b]);
    this.cable.geometry.dispose(); this.cable.geometry = new THREE.TubeGeometry(curve, 60, 1.1, 8);
  }
  setExplode(on: boolean) { this.explodeGoal = on ? 1 : 0; }
  setPose(p: Partial<Pose>) { Object.assign(this.pose, p); this.applyPose(); }

  tween(dur: number, fn: (k: number) => void, ease = EASE): Promise<void> {
    return new Promise(res => this.tweens.push({ t: 0, dur, fn, ease, done: res }));
  }
  async animate(key: keyof Pose, to: number, dur: number, ease = EASE) {
    const from = this.pose[key] as number;
    await this.tween(dur, k => { (this.pose as any)[key] = from + (to - from) * k; this.applyPose(); }, ease);
  }

  // ── camera ──
  frame(theta: number, phi: number, dist: number, target: [number, number, number]) {
    Object.assign(this.goal, { theta, phi, dist }); this.goal.target.set(...target);
  }
  // shift: fraction of the view width to move the subject left (positive) to clear a panel on the right
  fitTo(ids: string[] | null, minR = 40, shift = 0) {
    const box = new THREE.Box3(); this.root.updateMatrixWorld(true);
    for (const m of this.meshes) { if (!m.visible || !this.visibleChain(m)) continue; if (ids && !ids.includes(m.userData.part)) continue; box.expandByObject(m); }
    if (box.isEmpty()) return;
    const s = box.getBoundingSphere(new THREE.Sphere()); const r = Math.max(minR, s.radius);
    const fov = this.camera.fov * Math.PI / 180, aspect = this.camera.aspect;
    const dist = r / Math.sin(Math.min(fov, fov * aspect) / 2) * 1.02;
    this.goal.dist = dist; this.goal.target.copy(s.center);
    if (shift && this.host.clientWidth >= 768) {
      const g = this.goal, sp = Math.sin(g.phi);
      const fwd = new THREE.Vector3(-sp * Math.sin(g.theta), -Math.cos(g.phi), -sp * Math.cos(g.theta));
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
      const viewW = 2 * dist * Math.tan(fov / 2) * aspect;
      g.dist = dist * 1.15; g.target.addScaledVector(right, viewW * 1.15 * shift);
    }
  }
  visibleChain(o: THREE.Object3D) { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; }

  // ── highlights ──
  setHighlight(ids: string[], ghost: boolean) { this.hl = new Set(ids); this.ghost = ghost; this.refreshMaterials(); }
  refreshMaterials() {
    for (const m of this.meshes) {
      const mat = m.material as THREE.MeshStandardMaterial; const b = m.userData.base; const id = m.userData.part;
      if (!mat.colorWrite) continue;
      const lit = this.hl.has(id) || this.selId === id || this.hoverId === id;
      const ghosted = this.ghost && this.hl.size > 0 && !this.hl.has(id);
      mat.transparent = ghosted || b.transparent; mat.opacity = ghosted ? 0.12 : b.opacity; mat.depthWrite = ghosted ? false : b.depthWrite;
      if (mat.emissive) mat.emissive.copy(lit ? this.accent : b.emissive);
      mat.emissiveIntensity = lit ? 0.0 : 1; m.userData.lit = lit; mat.needsUpdate = true;
    }
  }
  setHover(id: string | null, x: number, y: number) {
    if (id !== this.hoverId) { this.hoverId = id; this.refreshMaterials(); }
    this.cb.onHover(id, x, y);
  }
  select(id: string | null) { this.selId = id; this.refreshMaterials(); }

  setTarget(name: string | null) {
    this.activeTarget = name;
    for (const [k, m] of Object.entries(this.targets)) m.visible = k === name;
  }

  // ── input ──
  rayAt(cx: number, cy: number) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(v, this.camera); return rc;
  }
  pick(cx: number, cy: number) {
    const hits = this.rayAt(cx, cy).intersectObjects(this.meshes, false);
    for (const h of hits) {
      const m = h.object as THREE.Mesh; if (!this.visibleChain(m)) continue;
      if (this.ghost && this.hl.size && !this.hl.has(m.userData.part)) continue;
      return m;
    }
    return null;
  }
  inside(cx: number, cy: number) {
    const r = this.renderer.domElement.getBoundingClientRect(); return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
  }
  onDown = (e: PointerEvent) => {
    this.autoRotate = false;
    if (this.mode === 'assemble' && this.dispensing) { this.ptr.hold = true; this.cb.onHold(true); return; }
    if (this.mode === 'assemble' && !this.drag) {
      const m = this.pick(e.clientX, e.clientY);
      if (m && m.userData.act === 'plug' && !this.pose.plugIn) { this.startDrag('plug', e.clientX, e.clientY); return; }
    }
    Object.assign(this.ptr, { down: true, x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId });
  };
  onMove = (e: PointerEvent) => {
    if (this.drag) { this.moveDrag(e.clientX, e.clientY); return; }
    if (this.ptr.down) {
      const dx = e.clientX - this.ptr.x, dy = e.clientY - this.ptr.y; this.ptr.x = e.clientX; this.ptr.y = e.clientY;
      this.ptr.moved += Math.abs(dx) + Math.abs(dy);
      if (this.ptr.moved > 4) { this.goal.theta -= dx * 0.006; this.goal.phi = THREE.MathUtils.clamp(this.goal.phi - dy * 0.005, 0.12, 1.42); }
      return;
    }
    if (!this.inside(e.clientX, e.clientY)) return;
    const m = this.pick(e.clientX, e.clientY);
    const el = this.renderer.domElement;
    if (this.mode === 'explore') { this.setHover(m ? m.userData.part : null, e.clientX, e.clientY); el.style.cursor = m ? 'pointer' : 'grab'; }
    else if (this.mode === 'assemble') el.style.cursor = this.dispensing ? 'pointer' : m && m.userData.act ? (m.userData.act === 'plug' ? 'grab' : 'pointer') : 'grab';
    else el.style.cursor = 'grab';
  };
  onUp = (e: PointerEvent) => {
    if (this.ptr.hold) { this.ptr.hold = false; this.cb.onHold(false); return; }
    if (this.drag) { this.endDrag(e.clientX, e.clientY); return; }
    if (!this.ptr.down) return; this.ptr.down = false;
    if (this.ptr.moved > 4 || !this.inside(e.clientX, e.clientY)) return;
    const m = this.pick(e.clientX, e.clientY);
    this.cb.onPick(m ? m.userData.part : null, m ? (m.userData.act || null) : null);
  };
  onWheel = (e: WheelEvent) => {
    e.preventDefault(); this.autoRotate = false;
    this.goal.dist = THREE.MathUtils.clamp(this.goal.dist * (1 + Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 100) * 0.0012), 50, 900);
  };
  nudge(dTheta: number, dPhi: number, zoom: number) {
    this.autoRotate = false; this.goal.theta += dTheta; this.goal.phi = THREE.MathUtils.clamp(this.goal.phi + dPhi, 0.12, 1.42);
    this.goal.dist = THREE.MathUtils.clamp(this.goal.dist * zoom, 50, 900);
  }

  // ── dragging items into the scene ──
  objFor(item: Item) { return item === 'cpu' ? this.cpu : item === 'cooler' ? this.cooler : item === 'ram' ? this.ram : item === 'plug' ? this.plug : this.ghostSyringe; }
  startDrag(item: Item, cx: number, cy: number) {
    this.drag = { item, inside: false, pt: new THREE.Vector3() }; this.cb.onDragState(item);
    if (item === 'cpu') this.cpu.rotation.y = this.pose.cpuRot * Math.PI / 2;
    this.moveDrag(cx, cy);
  }
  moveDrag(cx: number, cy: number) {
    const d = this.drag!; const obj = this.objFor(d.item); d.inside = this.inside(cx, cy);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND[d.item]);
    const hit = this.rayAt(cx, cy).ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit || !d.inside) { if (d.item !== 'plug') obj.visible = false; return; }
    d.pt.copy(hit); obj.visible = true; this.place(d.item, hit.x, hit.z);
  }
  endDrag(cx: number, cy: number) {
    const d = this.drag!; this.drag = null; this.cb.onDragState(null);
    if (!d.inside) { this.cancelItem(d.item); this.cb.onDrop(d.item, null, Infinity); return; }
    const zones: Record<string, THREE.Vector3> = { center: new THREE.Vector3(0, 0, 0), header: HEADER, dimm: new THREE.Vector3(80, 0, 0) };
    let best: string | null = null, bd = Infinity;
    for (const [k, v] of Object.entries(zones)) {
      const dx = d.pt.x - v.x, dz = d.pt.z - v.z; const dist = k === 'dimm' ? Math.hypot(dx, Math.max(0, Math.abs(dz) - 40)) : Math.hypot(dx, dz);
      if (dist < bd) { bd = dist; best = k; }
    }
    this.cb.onDrop(d.item, bd < 60 ? best : null, bd);
  }
  // keyboard: hold an item above its zone
  // put an item in the air above a board spot (item origins: cpu/cooler/ram at their seat, plug at its base, syringe at its tip)
  place(item: Item, x: number, z: number) {
    const obj = this.objFor(item); const lift = LIFT[item];
    const y = item === 'cpu' || item === 'cooler' ? lift : item === 'ram' ? lift : GROUND[item] + lift;
    obj.position.set(x, item === 'paste' ? y - 1 : y, z);
    if (item === 'plug') this.updateCable();
  }
  hover(item: Item, zone: 'center' | 'header' | 'dimm') {
    const obj = this.objFor(item); obj.visible = true;
    const v = zone === 'center' ? new THREE.Vector3(0, 0, 0) : zone === 'header' ? HEADER.clone() : new THREE.Vector3(80, 0, 0);
    if (item === 'cpu') this.cpu.rotation.y = this.pose.cpuRot * Math.PI / 2;
    this.place(item, v.x, v.z);
  }
  cancelItem(item: Item) {
    const obj = this.objFor(item);
    if (item === 'plug') { this.tween(300, k => { obj.position.lerp(PLUG_IDLE, k); this.updateCable(); }); return; }
    obj.visible = false; this.applyPose();
  }
  // ── step animations ──
  async snapDown(item: Item) {
    const obj = this.objFor(item); const from = obj.position.clone();
    const dest = item === 'cpu' ? new THREE.Vector3(0, 0, 0) : item === 'cooler' ? new THREE.Vector3(0, 0, 0) : item === 'ram' ? new THREE.Vector3(80, 0, 0) : new THREE.Vector3(HEADER.x, 5.5, HEADER.z);
    const above = dest.clone().setY(from.y);
    await this.tween(260, k => { obj.position.lerpVectors(from, above, k); if (item === 'plug') this.updateCable(); });
    await this.tween(item === 'plug' ? 260 : 700, k => { obj.position.lerpVectors(above, dest, k); if (item === 'plug') this.updateCable(); }, OUT);
  }
  async popCover() {
    this.root.updateMatrixWorld(true);
    const wp = this.coverObj.getWorldPosition(new THREE.Vector3());
    this.root.attach(this.coverObj); this.pose.cover = 'flying';
    const to = COVER_ASIDE.clone(); const ry0 = this.coverObj.rotation.y;
    await this.tween(1000, k => {
      this.coverObj.position.set(wp.x + (to.x - wp.x) * k, wp.y + (to.y - wp.y) * k + Math.sin(k * Math.PI) * 38, wp.z + (to.z - wp.z) * k);
      this.coverObj.rotation.set(Math.sin(k * Math.PI) * 0.5, ry0 + 0.35 * k, 0);
    }, EASE);
    this.pose.cover = 'aside'; this.applyPose();
  }
  async mountCooler() {
    await this.snapDown('cooler');
    this.pose.coolerIn = true;
    await this.animate('pasteSpread', 1, 380);
    this.applyPose();
  }
  power(on: boolean) {
    this.fanGoal = on ? 1 : 0;
    (this.led.material as THREE.MeshStandardMaterial).emissive.set(on ? '#30d158' : '#000000');
    (this.led.userData.base as any).emissive = new THREE.Color(on ? '#30d158' : '#000000');
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now(); const raw = (now - this.last) / 1000; const dt = Math.min(0.05, raw); this.last = now; this.clock += dt;
    for (const tw of [...this.tweens]) {
      tw.t += Math.min(raw, 0.5) * 1000; const k = Math.min(1, tw.t / tw.dur); tw.fn(tw.ease(k));
      if (k >= 1) { this.tweens.splice(this.tweens.indexOf(tw), 1); tw.done(); }
    }
    if (Math.abs(this.explode - this.explodeGoal) > 1e-4) {
      this.explode += (this.explodeGoal - this.explode) * Math.min(1, dt * 4.2);
      if (Math.abs(this.explode - this.explodeGoal) < 0.002) this.explode = this.explodeGoal;
      const e = EASE(this.explode);
      for (const id in this.wraps) this.wraps[id].position.copy(this.base[id]).addScaledVector(this.explodeVec[id], e);
      this.updateCable();
    }
    if (this.autoRotate && this.mode === 'explore') this.goal.theta += dt * (Math.PI * 2 / 45);
    const c = this.cam, g = this.goal, f = Math.min(1, dt * 5);
    c.theta += (g.theta - c.theta) * f; c.phi += (g.phi - c.phi) * f; c.dist += (g.dist - c.dist) * f; c.target.lerp(g.target, f);
    const sp = Math.sin(c.phi);
    this.camera.position.set(c.target.x + c.dist * sp * Math.sin(c.theta), c.target.y + c.dist * Math.cos(c.phi), c.target.z + c.dist * sp * Math.cos(c.theta));
    this.camera.lookAt(c.target);
    // pulse highlights and targets
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * 4);
    for (const m of this.meshes) if (m.userData.lit) (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.35 + 0.35 * pulse;
    for (const t of Object.values(this.targets)) if (t.visible) { (t.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.45 * pulse; }
    this.fanSpeed += (this.fanGoal - this.fanSpeed) * Math.min(1, dt * 1.2);
    this.fanBlades.rotation.y -= this.fanSpeed * dt * 30;
    if (this.ghostSyringe.visible) { const pl = this.ghostSyringe.getObjectByName('plunger'); if (pl) pl.position.y = 44 - Math.min(8, this.pose.pasteR * 2.2); }
    this.renderer.render(this.scene, this.camera);
    this.placeHotspots();
  };
  placeHotspots() {
    const r = this.host.getBoundingClientRect();
    for (const [name, el] of Object.entries(this.hotspotEls)) {
      if (!el) continue; const a = this.anchors[name]; if (!a) continue;
      const p = a.getWorldPosition(new THREE.Vector3()).project(this.camera);
      el.style.left = `${((p.x + 1) / 2) * r.width}px`; el.style.top = `${((1 - p.y) / 2) * r.height}px`;
    }
  }
}

// ─────────────────────────── UI ───────────────────────────
type Mode = 'explore' | 'assemble' | 'check';
type Feedback = { kind: 'ok' | 'no' | 'info'; text: string } | null;
type Round = { part: string; options: string[]; picked: string | null };

function shuffle<T>(a: T[]): T[] { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }
function makeRounds(): Round[] {
  return shuffle(PARTS.map(p => p.id)).slice(0, CHECK_ROUNDS).map(id => {
    const others = shuffle(PARTS.filter(p => p.id !== id && p.group === PART[id].group).map(p => p.id));
    const pool = others.length >= 3 ? others : shuffle(PARTS.filter(p => p.id !== id).map(p => p.id));
    return { part: id, options: shuffle([id, ...pool.slice(0, 3)]), picked: null };
  });
}

const ITEM_ICON: Record<string, React.ReactNode> = {
  cpu: <svg viewBox="0 0 40 40" className="h-9 w-9" aria-hidden="true"><rect x="4" y="4" width="32" height="32" rx="1.5" fill="#2f5e3f" /><path d="M8 8h24v24H8z" fill="#d4d5d8" /><path d="M5 5l5 0-5 5z" fill="#e3b95a" /><text x="20" y="23" fontSize="5.5" textAnchor="middle" fill="#8c5c34" fontFamily="Arial" fontWeight="700">7800X3D</text></svg>,
  paste: <svg viewBox="0 0 40 40" className="h-9 w-9" aria-hidden="true"><rect x="16" y="3" width="8" height="26" rx="2" fill="#e8e9ec" stroke="#9a9ea6" /><path d="M18 29h4l-1 7h-2z" fill="#9a9ea6" /><circle cx="20" cy="38" r="1.8" fill="#a3a7ad" /></svg>,
  cooler: <svg viewBox="0 0 40 40" className="h-9 w-9" aria-hidden="true"><rect x="5" y="14" width="30" height="14" fill="#bfc3c9" /><path d="M7 14v14M11 14v14M15 14v14M19 14v14M23 14v14M27 14v14M31 14v14" stroke="#8d929a" /><rect x="4" y="5" width="32" height="9" fill="#1f1f22" /><rect x="13" y="28" width="14" height="4" fill="#c47b4b" /></svg>,
  ram: <svg viewBox="0 0 40 40" className="h-9 w-9" aria-hidden="true"><rect x="3" y="10" width="34" height="9" fill="#45474d" /><rect x="3" y="22" width="34" height="9" fill="#45474d" /><path d="M5 19h30M5 31h30" stroke="#d9b25c" strokeWidth="2" /></svg>,
};

export default function AmdAm5Activity() {
  const rt = useRuntime();
  const stageRef = useRef<HTMLDivElement>(null);
  const engRef = useRef<Engine | null>(null);
  const [mode, setMode] = useState<Mode>('explore');
  const [exploded, setExploded] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [listOpen, setListOpen] = useState(false);
  // assemble
  const [step, setStep] = useState(0);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [rot, setRot] = useState(2);
  const [held, setHeld] = useState<Item | null>(null);
  const [dragging, setDragging] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const [mistakes, setMistakes] = useState<string[]>([]);
  const [dispensing, setDispensing] = useState(false);
  const [pasteR, setPasteR] = useState(0);
  const [built, setBuilt] = useState(false);
  const [showReady, setShowReady] = useState(false);
  // check
  const [rounds, setRounds] = useState<Round[]>(() => makeRounds());
  const [ri, setRi] = useState(0);
  const [checkDone, setCheckDone] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [live, setLive] = useState('');

  const S = useRef({ step: 0, rot: 2, busy: false, held: null as Item | null, dispensing: false, pasteR: 0, mode: 'explore' as Mode, pose: { ...START } as Pose });
  S.current.step = step; S.current.rot = rot; S.current.busy = busy; S.current.held = held; S.current.dispensing = dispensing; S.current.mode = mode;

  const say = useCallback((f: Feedback) => { setFeedback(f); if (f) setLive(f.text); }, []);
  const mistake = useCallback((key: string) => {
    setMistakes(m => [...m, key]); say({ kind: 'no', text: MISTAKES[key] });
    try { rt?.emit?.('mistake', { mistake: key, step: STEPS[S.current.step]?.id }); } catch { /* preview */ }
  }, [rt, say]);

  // ── engine ──
  useEffect(() => {
    const host = stageRef.current!; let e: Engine;
    e = new Engine(host, {
      onHover: (id, x, y) => { if (!id) return setHover(null); const r = host.getBoundingClientRect(); setHover({ id, x: x - r.left, y: y - r.top }); },
      onPick: (id, act) => handlers.current.pick(id, act),
      onDrop: (item, zone, dist) => handlers.current.drop(item, zone, dist),
      onDragState: item => setDragging(item),
      onHold: down => handlers.current.hold(down),
    });
    engRef.current = e; (window as any).__am5 = e; e.setExplode(true); e.explode = 0.999;
    e.frame(0.55, 0.98, 330, [10, 40, 0]);
    setTimeout(() => e.fitTo(null, 60), 80);
    return () => e.dispose();
  }, []);

  // ── mode changes ──
  useEffect(() => {
    const e = engRef.current; if (!e) return;
    e.mode = mode; e.setTarget(null); e.select(null); setHover(null); setSelected(null);
    e.ghostSyringe.visible = false; e.dispensing = false; setDispensing(false); setHeld(null);
    if (mode === 'explore') {
      e.pose = { ...FINAL }; e.applyPose(); e.power(false); e.setHighlight([], false); e.setExplode(exploded);
      setTimeout(() => e.fitTo(null, 60), 30);
    } else if (mode === 'assemble') {
      e.pose = S.current.pose; e.applyPose(); e.setHighlight([], false); e.setExplode(false); e.power(showReady);
      cameraForStep(step); e.setTarget(targetFor(step));
    } else {
      e.pose = { ...FINAL }; e.applyPose(); e.power(false); e.setExplode(true);
      if (!checkDone) focusRound(rounds, ri); else { e.setHighlight([], false); setTimeout(() => e.fitTo(null, 60), 30); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    const e = engRef.current; if (!e || mode !== 'assemble') return;
    e.setHighlight(STEPS[step]?.id === 'place' ? ['triangle'] : [], false);
  }, [step, mode]);
  useEffect(() => { const e = engRef.current; if (e && mode === 'explore') { e.setExplode(exploded); setTimeout(() => e.fitTo(null, 60), 400); } }, [exploded]); // eslint-disable-line

  function targetFor(i: number): string | null {
    const id = STEPS[i]?.id;
    return ({ release: 'lever', open: 'plate', place: 'socket', close: 'plate', lock: 'lever', paste: 'lid', cooler: 'cooler', fan: 'plug', ram: 'dimm', power: null } as Record<string, string | null>)[id] ?? null;
  }
  function cameraForStep(i: number) {
    const e = engRef.current!; const id = STEPS[i]?.id;
    if (id === 'release' || id === 'lock') e.frame(0.42, 0.9, 175, [4, 8, 2]);
    else if (id === 'open' || id === 'close') e.frame(0.45, 1.05, 235, [2, 22, -8]);
    else if (id === 'place') e.frame(0.25, 0.72, 150, [0, 6, 0]);
    else if (id === 'paste') e.frame(0.3, 0.62, 125, [0, 8, 0]);
    else if (id === 'cooler') e.frame(0.5, 0.95, 290, [6, 26, 0]);
    else if (id === 'fan') e.frame(0.15, 0.85, 270, [22, 24, -24]);
    else if (id === 'ram') e.frame(0.75, 0.95, 330, [40, 22, 0]);
    else e.frame(0.55, 0.98, 360, [18, 26, 0]);
  }
  function focusRound(rs: Round[], i: number) {
    const e = engRef.current!; const id = rs[i].part;
    e.setHighlight([id], true);
    setTimeout(() => e.fitTo(['triangle', 'caps', 'pads'].includes(id) ? [id, 'substrate', 'socket'] : [id], 45, 0.17), 420);
  }

  // ── assembly ──
  const advance = useCallback((okText: string) => {
    const e = engRef.current!; const next = S.current.step + 1;
    S.current.pose = e.pose; say({ kind: 'ok', text: okText });
    setStep(next); S.current.step = next;
    if (next < STEPS.length) { e.setTarget(targetFor(next)); cameraForStep(next); }
    else e.setTarget(null);
  }, [say]); // eslint-disable-line

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true); S.current.busy = true; engRef.current!.setTarget(null);
    try { await fn(); } finally { setBusy(false); S.current.busy = false; }
  }, []);

  const notYet = useCallback(() => {
    const st = STEPS[S.current.step]; if (!st) return;
    say({ kind: 'info', text: `Not yet. Step ${S.current.step + 1}: ${st.title.toLowerCase()}. ${st.hint}` });
  }, [say]);

  const act = useCallback((what: string) => {
    const e = engRef.current; if (!e || S.current.busy || S.current.mode !== 'assemble') return;
    const id = STEPS[S.current.step]?.id; const p = e.pose;
    if (what === 'cover') {
      if (p.cover === 'plate') return mistake('coverByHand');
      return;
    }
    if (what === 'pins') {
      if (p.plate > 0.5 && !p.cpuIn) return mistake('pins');
      return notYet();
    }
    if (what === 'lever') {
      if (id === 'release') return void run(async () => { await e.animate('leverOut', 1, 220); await e.animate('lever', 1, 750); advance('Lever released.'); });
      if (id === 'lock') return void run(async () => {
        await e.animate('lever', 0, 650); await e.animate('leverOut', 0, 200);
        await e.popCover(); advance('Locked. The cover popped off by itself: keep it for later.');
      });
      if (id === 'close') return mistake('leverFirst');
      if (id === 'open' || id === 'place') return say({ kind: 'info', text: 'Leave the lever up until the CPU is in and the load plate is closed.' });
      return notYet();
    }
    if (what === 'plate') {
      if (id === 'release') return say({ kind: 'info', text: 'Release the lever first: it holds the load plate down.' });
      if (id === 'open') return void run(async () => { await e.animate('plate', 1, 850); advance('Load plate open. The cover stays on.'); });
      if (id === 'close') return void run(async () => { await e.animate('plate', 0, 750); advance('Load plate closed.'); });
      if (id === 'place') return say({ kind: 'info', text: 'Put the CPU in before closing the load plate. Drag it from the tray.' });
      return notYet();
    }
  }, [advance, mistake, notYet, run, say]);

  const drop = useCallback((item: Item, zone: string | null, dist: number) => {
    const e = engRef.current!; const id = STEPS[S.current.step]?.id;
    setHeld(null);
    const back = () => e.cancelItem(item);
    if (zone === null) { back(); return; }
    if (item === 'cpu') {
      if (id !== 'place') { back(); return S.current.step < STEP_INDEX.place ? say({ kind: 'info', text: 'Open the socket first: release the lever, then lift the load plate.' }) : notYet(); }
      if (zone !== 'center') { back(); return say({ kind: 'info', text: 'The CPU goes in the socket, in the middle of the board.' }); }
      if (dist > 28) { back(); return say({ kind: 'info', text: 'Hold the CPU right over the socket before you let go.' }); }
      if (dist > 7) { back(); return mistake('slide'); }
      if (S.current.rot % 4 !== 0) { back(); return mistake('rotated'); }
      return void run(async () => { e.pose.cpuRot = 0; await e.snapDown('cpu'); e.setPose({ cpuIn: true }); advance('Seated flat under its own weight. Triangles match.'); });
    }
    if (item === 'cooler') {
      if (id === 'paste') { back(); return mistake('coolerFirst'); }
      if (id !== 'cooler') { back(); return notYet(); }
      if (zone !== 'center' || dist > 22) { back(); return say({ kind: 'info', text: 'Drop the cooler right over the CPU so its clips line up with the brackets.' }); }
      return void run(async () => { await e.mountCooler(); advance('Cooler mounted: clips locked on both brackets, paste spread thin.'); });
    }
    if (item === 'paste') {
      if (id !== 'paste') { back(); return notYet(); }
      if (zone !== 'center' || dist > 18) { back(); return say({ kind: 'info', text: 'Paste goes on the CPU’s metal lid.' }); }
      e.hover('paste', 'center'); e.ghostSyringe.position.set(0, 7.2, 0); e.dispensing = true; setDispensing(true);
      return say({ kind: 'info', text: 'Now press and hold to squeeze. Let go at a pea-sized dot.' });
    }
    if (item === 'plug') {
      if (id !== 'fan') { back(); return notYet(); }
      if (zone !== 'header' || dist > 12) { back(); return say({ kind: 'info', text: 'Find the CPU_FAN header: top right of the socket, near the memory slots.' }); }
      return void run(async () => { await e.snapDown('plug'); e.setPose({ plugIn: true }); advance('Fan connected to CPU_FAN.'); });
    }
    if (item === 'ram') {
      if (id !== 'ram') { back(); return notYet(); }
      if (zone !== 'dimm' || dist > 14) { back(); return say({ kind: 'info', text: 'Memory goes in the long slots to the right of the socket.' }); }
      return void run(async () => { await e.snapDown('ram'); e.setPose({ ramIn: true }); advance('Memory clicked in: slots A2 and B2.'); });
    }
  }, [advance, mistake, notYet, run, say]);

  // paste: hold to squeeze
  const holdTimer = useRef<number | null>(null);
  const hold = useCallback((down: boolean) => {
    const e = engRef.current!; if (!S.current.dispensing) return;
    if (down) {
      if (holdTimer.current) return;
      const t0 = performance.now(); const r0 = e.pose.pasteR;
      holdTimer.current = window.setInterval(() => {
        const r = r0 + (performance.now() - t0) / 1000 * 1.7; e.setPose({ pasteR: r }); setPasteR(r);
        if (r > 4.6) hold(false);
      }, 30);
      return;
    }
    if (holdTimer.current) { clearInterval(holdTimer.current); holdTimer.current = null; }
    const r = e.pose.pasteR;
    if (r < 0.05) return;
    if (r > 3.3) { e.setPose({ pasteR: 0 }); setPasteR(0); return mistake('blob'); }
    if (r < 1.7) return say({ kind: 'info', text: 'A bit more. Aim for a pea-sized dot. Press and hold again.' });
    e.dispensing = false; setDispensing(false); e.ghostSyringe.visible = false;
    advance('A pea-sized dot in the center. The cooler’s pressure will spread it.');
  }, [advance, mistake, say]);

  const handlers = useRef({ pick: (_i: string | null, _a: string | null) => { }, drop, hold });
  handlers.current.drop = drop; handlers.current.hold = hold;
  handlers.current.pick = (id, a) => {
    if (S.current.mode === 'explore') { setSelected(id); engRef.current?.select(id); if (id) setLive(PART[id].name); return; }
    if (S.current.mode === 'assemble' && a) act(a);
  };

  const power = useCallback(() => {
    const e = engRef.current!; const id = STEPS[S.current.step]?.id; if (S.current.busy) return;
    if (id === 'power') {
      e.power(true); setBuilt(true); setShowReady(true); S.current.pose = e.pose; setStep(STEPS.length); e.setTarget(null);
      say({ kind: 'ok', text: 'System ready. The fan spins up and the BIOS lists the Ryzen 7 7800X3D.' });
      try { rt?.emit?.('assembly-complete', { mistakes: mistakes.length }); } catch { /* preview */ }
      return;
    }
    if (e.pose.coolerIn && !e.pose.plugIn) return mistake('forgotFan');
    say({ kind: 'info', text: `Not ready to power on: ${STEPS.length - 1 - S.current.step} steps to go. Next: ${STEPS[S.current.step].title.toLowerCase()}.` });
  }, [mistake, mistakes.length, rt, say]);

  // completion: the learner has built it and named the parts
  useEffect(() => {
    if (built && checkDone && !completed) { setCompleted(true); try { rt?.complete?.(); } catch { /* preview */ } }
  }, [built, checkDone, completed, rt]);

  const resetBuild = () => {
    const e = engRef.current!; S.current.pose = { ...START }; e.pose = S.current.pose; e.applyPose(); e.power(false);
    setStep(0); S.current.step = 0; setRot(2); setMistakes([]); setShowReady(false); setPasteR(0); say(null);
    e.setTarget(targetFor(0)); cameraForStep(0);
  };

  // tray: mouse drag or keyboard pick-up
  const trayDown = (item: Item) => (ev: React.PointerEvent) => {
    if (busy || dispensing) return; ev.preventDefault();
    const e = engRef.current!; e.pose.cpuRot = rot; e.startDrag(item, ev.clientX, ev.clientY);
  };
  const trayKey = (item: Item) => (ev: React.KeyboardEvent) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return; ev.preventDefault();
    const e = engRef.current!; if (busy || dispensing) return;
    if (held === item) { setHeld(null); e.cancelItem(item); return; }
    if (held) e.cancelItem(held);
    e.pose.cpuRot = rot; e.hover(item, item === 'ram' ? 'dimm' : 'center'); setHeld(item);
    say({ kind: 'info', text: `Holding the ${item === 'ram' ? 'memory' : item === 'cpu' ? 'CPU' : item === 'paste' ? 'thermal paste' : 'cooler'}. Tab to a place in the scene and press Enter to put it there.` });
  };
  const placeHeld = (zone: 'center' | 'header' | 'dimm') => { const it = S.current.held; if (it) drop(it, zone, 0); };
  const rotate = (d: number) => {
    const r = (rot + d + 4) % 4; setRot(r); const e = engRef.current!; e.pose.cpuRot = r;
    if (e.cpu.visible && !e.pose.cpuIn) e.cpu.rotation.y = r * Math.PI / 2;
    setLive(r === 0 ? 'Triangle at top-left: matches the socket.' : `Rotated: triangle at ${['top-left', 'bottom-left', 'bottom-right', 'top-right'][r]}.`);
  };
  useEffect(() => {
    const k = (ev: KeyboardEvent) => { if (mode === 'assemble' && (dragging === 'cpu' || held === 'cpu') && (ev.key === 'r' || ev.key === 'R')) rotate(1); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }); // eslint-disable-line

  // ── check ──
  const choose = (opt: string) => {
    const r = rounds[ri]; if (r.picked) return;
    const nr = rounds.map((x, i) => (i === ri ? { ...x, picked: opt } : x)); setRounds(nr);
    setLive(opt === r.part ? `Correct: ${PART[r.part].name}.` : `Not quite. That's the ${PART[r.part].name}.`);
  };
  const nextRound = () => {
    if (ri + 1 >= rounds.length) {
      setCheckDone(true); const e = engRef.current!; e.setHighlight([], false); setTimeout(() => e.fitTo(null, 60), 30);
      const score = rounds.filter(r => r.picked === r.part).length;
      try { rt?.emit?.('check-score', { score, of: rounds.length }); } catch { /* preview */ }
      return;
    }
    setRi(ri + 1); focusRound(rounds, ri + 1);
  };
  const retryCheck = () => { const nr = makeRounds(); setRounds(nr); setRi(0); setCheckDone(false); focusRound(nr, 0); };
  const score = rounds.filter(r => r.picked === r.part).length;

  const cur = STEPS[step];
  const used = (it: string) => { const s = TRAY.find(t => t.id === it)!.step; return step > STEP_INDEX[s]; };
  const pose = engRef.current?.pose;
  const hotspots: { name: string; label: string; onActivate: () => void; show: boolean }[] = mode === 'assemble' && !showReady ? [
    { name: 'lever', label: 'Load lever', onActivate: () => act('lever'), show: true },
    { name: 'plate', label: 'Load plate', onActivate: () => act('plate'), show: true },
    { name: 'cover', label: 'Plastic socket cover', onActivate: () => act('cover'), show: step < STEP_INDEX.lock + 1 },
    { name: 'socket', label: held ? 'Put it on the socket' : 'Socket pins', onActivate: () => (held ? placeHeld('center') : act('pins')), show: true },
    { name: 'plug', label: held === 'plug' ? 'Put the plug back' : 'Pick up the fan plug', onActivate: () => { const e = engRef.current!; if (held === 'plug') { setHeld(null); e.cancelItem('plug'); } else { e.hover('plug', 'header'); setHeld('plug'); say({ kind: 'info', text: 'Holding the fan plug. Tab to the CPU_FAN header and press Enter.' }); } }, show: !!pose?.coolerIn && !pose?.plugIn },
    { name: 'header', label: 'CPU_FAN header', onActivate: () => (held ? placeHeld('header') : say({ kind: 'info', text: 'This is the CPU_FAN header.' })), show: !!held },
    { name: 'dimm', label: 'Memory slots A2 and B2', onActivate: () => (held ? placeHeld('dimm') : say({ kind: 'info', text: 'These are the memory slots.' })), show: !!held },
  ] : [];

  const progress = Math.min(step, STEPS.length) / STEPS.length;

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-background text-foreground" style={{ fontVariantNumeric: 'tabular-nums' }}>
      <div className="sr-only" aria-live="polite">{live}</div>
      <div className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden border border-border bg-muted text-foreground">
        {/* scene */}
        <div ref={stageRef} className="relative min-h-[380px] w-full flex-1 md:min-h-[640px]" role="img"
          aria-label="3D view of an AMD Ryzen 7 7800X3D processor in an AM5 socket on a motherboard. Drag to rotate, scroll to zoom, or use the arrow buttons.">
          <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(90% 80% at 50% 35%, rgba(255,255,255,0.55), rgba(255,255,255,0) 70%)' }} aria-hidden="true" />
        </div>

        {/* keyboard proxies for things in the scene */}
        {hotspots.filter(h => h.show).map(h => (
          <button key={h.name} ref={el => { if (engRef.current) engRef.current.hotspotEls[h.name] = el; }}
            onClick={h.onActivate} aria-label={h.label}
            className="pointer-events-none absolute z-10 h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-0 outline-none focus-visible:opacity-100 focus-visible:ring-4 focus-visible:ring-ring">
            <span className="absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap bg-card px-2 py-0.5 text-xs font-medium text-card-foreground shadow">{h.label}</span>
          </button>
        ))}

        {hover && mode === 'explore' && (
          <div className="pointer-events-none absolute z-20 -translate-x-1/2 bg-card px-2.5 py-1 text-xs font-semibold text-card-foreground shadow-md"
            style={{ left: hover.x, top: hover.y - 34 }}>{PART[hover.id].name}</div>
        )}

        {/* top bar: title + mode switcher */}
        <div className="absolute left-3 right-3 top-3 z-30 flex flex-wrap items-start justify-between gap-2">
          <div className="bg-card px-3 py-2 text-card-foreground shadow-md">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-foreground/80">AMD Ryzen 7 7800X3D · AM5</div>
            <div className="text-sm font-semibold">From empty socket to cooled CPU</div>
          </div>
          <div role="tablist" aria-label="Activity mode" className="flex bg-card p-1 text-card-foreground shadow-md">
            {(['explore', 'assemble', 'check'] as Mode[]).map((m, i) => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                className={`px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${mode === m ? 'bg-foreground text-background' : 'bg-card text-card-foreground hover:bg-muted'}`}>
                <span className="mr-1 opacity-60">{i + 1}</span>{m === 'explore' ? 'Explore' : m === 'assemble' ? 'Assemble' : 'Check'}
                {((m === 'assemble' && built) || (m === 'check' && checkDone)) && <span className="ml-1" aria-label="done">✓</span>}
              </button>
            ))}
          </div>
        </div>

        {/* camera buttons */}
        <div className="absolute bottom-3 left-3 z-30 hidden gap-1 md:flex" role="group" aria-label="Camera">
          {([['↺', 'Rotate left', -0.35, 0, 1], ['↻', 'Rotate right', 0.35, 0, 1], ['+', 'Zoom in', 0, 0, 0.8], ['−', 'Zoom out', 0, 0, 1.25]] as const).map(([s, l, a, b, z]) => (
            <button key={l} aria-label={l} onClick={() => engRef.current?.nudge(a, b, z)}
              className="h-8 w-8 bg-card text-base font-semibold text-card-foreground shadow-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{s}</button>
          ))}
        </div>

        {/* ── EXPLORE ── */}
        {mode === 'explore' && <>
          <div className="pointer-events-none absolute left-1/2 top-[74px] z-20 hidden -translate-x-1/2 text-xs text-foreground/80 md:block">
            <b className="text-foreground">Drag</b> to rotate · <b className="text-foreground">Scroll</b> to zoom · <b className="text-foreground">Click</b> a part
          </div>
          <div className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 bg-card p-1 text-card-foreground shadow-md" role="group" aria-label="View">
            {[['Exploded', true], ['Assembled', false]].map(([l, v]) => (
              <button key={l as string} aria-pressed={exploded === v} onClick={() => setExploded(v as boolean)}
                className={`px-4 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${exploded === v ? 'bg-foreground text-background' : 'hover:bg-muted'}`}>{l as string}</button>
            ))}
          </div>
          <div className="absolute left-3 top-[84px] z-30 w-[230px] max-md:hidden">
            <button onClick={() => setListOpen(o => !o)} aria-expanded={listOpen}
              className="flex w-full items-center justify-between bg-card px-3 py-2 text-sm font-semibold text-card-foreground shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Parts ({PARTS.length}) <span aria-hidden="true">{listOpen ? '▴' : '▾'}</span>
            </button>
            {listOpen && <PartList selected={selected} onSelect={id => { setSelected(id); engRef.current?.select(id); }} className="max-h-[440px] shadow-md" />}
          </div>
          {selected && (
            <div className="absolute bottom-16 right-3 z-30 w-[300px] bg-card p-4 text-card-foreground shadow-lg max-md:hidden">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-foreground/80">{GROUPS.find(g => g[0] === PART[selected].group)![1]}</div>
                  <h3 className="mt-0.5 text-base font-semibold leading-snug">{PART[selected].name}</h3>
                </div>
                <button aria-label="Close details" onClick={() => { setSelected(null); engRef.current?.select(null); }} className="px-1 text-lg leading-none text-foreground/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">×</button>
              </div>
              <p className="mt-2 text-sm leading-relaxed">{PART[selected].desc}</p>
              {PART[selected].stat && <span className="mt-3 inline-block bg-muted px-2 py-0.5 text-xs font-semibold text-foreground/80">{PART[selected].stat}</span>}
            </div>
          )}
        </>}

        {/* ── ASSEMBLE ── */}
        {mode === 'assemble' && <>
          <div className="absolute left-3 top-[84px] z-30 w-[300px] bg-card p-4 text-card-foreground shadow-lg max-md:hidden">
            <AssembleCard {...{ cur, step, progress, feedback, rot, rotate, dispensing, pasteR, hold, busy, held, showReady, resetBuild, mistakes }} />
          </div>
          <Tray {...{ used, busy, dispensing, held, trayDown, trayKey, power, step, showReady }} />
          {showReady && <ReadyCard onCheck={() => setMode('check')} onReset={resetBuild} mistakes={mistakes.length} checkDone={checkDone} />}
        </>}

        {/* ── CHECK ── */}
        {mode === 'check' && (
          <div className="absolute right-3 top-[84px] z-30 w-[300px] bg-card p-4 text-card-foreground shadow-lg max-md:hidden">
            <CheckCard {...{ rounds, ri, checkDone, score, choose, nextRound, retryCheck, built, goAssemble: () => setMode('assemble') }} />
          </div>
        )}
      </div>

      {/* phone layout: the same panels below the scene */}
      <div className="md:hidden">
        {mode === 'explore' && (
          <div className="space-y-2 p-3">
            {selected ? (
              <div className="bg-card p-4 text-card-foreground shadow">
                <h3 className="text-base font-semibold">{PART[selected].name}</h3>
                <p className="mt-1 text-sm leading-relaxed">{PART[selected].desc}</p>
                {PART[selected].stat && <span className="mt-2 inline-block bg-muted px-2 py-0.5 text-xs font-semibold text-foreground/80">{PART[selected].stat}</span>}
              </div>
            ) : <p className="text-sm text-foreground/80">Tap a part, or pick one from the list.</p>}
            <PartList selected={selected} onSelect={id => { setSelected(id); engRef.current?.select(id); }} className="max-h-[260px] border border-border" />
          </div>
        )}
        {mode === 'assemble' && <div className="bg-card p-4 text-card-foreground"><AssembleCard {...{ cur, step, progress, feedback, rot, rotate, dispensing, pasteR, hold, busy, held, showReady, resetBuild, mistakes }} /></div>}
        {mode === 'check' && <div className="bg-card p-4 text-card-foreground"><CheckCard {...{ rounds, ri, checkDone, score, choose, nextRound, retryCheck, built, goAssemble: () => setMode('assemble') }} /></div>}
      </div>
    </div>
  );
}

function PartList({ selected, onSelect, className = '' }: { selected: string | null; onSelect: (id: string) => void; className?: string }) {
  return (
    <div className={`overflow-y-auto bg-card text-card-foreground ${className}`}>
      {GROUPS.map(([g, label]) => (
        <div key={g} className="py-1">
          <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-foreground/80">{label}</div>
          {PARTS.filter(p => p.group === g).map(p => (
            <button key={p.id} onClick={() => onSelect(p.id)} aria-pressed={selected === p.id}
              className={`block w-full px-3 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${selected === p.id ? 'bg-foreground font-semibold text-background' : 'hover:bg-muted'}`}>{p.name}</button>
          ))}
        </div>
      ))}
    </div>
  );
}

function AssembleCard(p: any) {
  const { cur, step, progress, feedback, rot, rotate, dispensing, pasteR, hold, busy, held, showReady, resetBuild, mistakes } = p;
  const pea = pasteR >= 1.7 && pasteR <= 3.3;
  return (
    <div>
      <div className="flex items-center justify-between text-xs font-semibold text-foreground/80">
        <span>{showReady ? 'Build complete' : `Step ${step + 1} of ${STEPS.length}`}</span>
        <button onClick={resetBuild} className="font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Start over</button>
      </div>
      <div className="mt-2 h-1.5 w-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={Math.min(step, STEPS.length)} aria-label="Build progress">
        <div className="h-full bg-primary transition-all duration-500" style={{ width: `${progress * 100}%` }} />
      </div>
      {cur && !showReady && <>
        <h3 className="mt-3 text-base font-semibold leading-snug">{cur.title}</h3>
        <p className="mt-1 text-sm leading-relaxed">{cur.text}</p>
      </>}
      {showReady && <p className="mt-3 text-sm leading-relaxed">The processor is installed, cooled and running. {mistakes.length === 0 ? 'No wrong moves.' : `${mistakes.length} wrong move${mistakes.length > 1 ? 's' : ''} caught along the way.`}</p>}
      {cur?.id === 'place' && !busy && (
        <div className="mt-3 flex items-center gap-2" role="group" aria-label="Rotate the CPU">
          <button onClick={() => rotate(1)} aria-label="Rotate CPU counterclockwise" className="h-8 w-8 border border-border bg-card text-card-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">↺</button>
          <button onClick={() => rotate(-1)} aria-label="Rotate CPU clockwise" className="h-8 w-8 border border-border bg-card text-card-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">↻</button>
          <TriangleDial rot={rot} />
          <span className="text-xs text-foreground/80">Triangle: {['top-left', 'bottom-left', 'bottom-right', 'top-right'][rot]}<br />Press R while dragging</span>
        </div>
      )}
      {cur?.id === 'paste' && dispensing && (
        <div className="mt-3">
          <button
            onPointerDown={e => { e.preventDefault(); hold(true); }} onPointerUp={() => hold(false)} onPointerLeave={() => hold(false)}
            onKeyDown={e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); hold(true); } }}
            onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hold(false); } }}
            className="w-full bg-foreground px-3 py-2 text-sm font-semibold text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Press and hold to squeeze
          </button>
          <div className="mt-2 text-xs text-foreground/80">Dot size: <b className="text-foreground">{pasteR < 0.05 ? 'none' : pea ? 'pea-sized' : pasteR < 1.7 ? 'too small' : 'too big'}</b></div>
          <div className="relative mt-1 h-2 w-full bg-muted" aria-hidden="true">
            <div className="absolute inset-y-0 border-x-2 border-primary/70 bg-primary/15" style={{ left: `${1.7 / 4.6 * 100}%`, width: `${1.6 / 4.6 * 100}%` }} />
            <div className="absolute inset-y-0 left-0 bg-foreground/60" style={{ width: `${Math.min(1, pasteR / 4.6) * 100}%` }} />
          </div>
          <div className="mt-1 text-[11px] text-foreground/80">Or press and hold on the scene.</div>
        </div>
      )}
      {held && <p className="mt-2 text-xs text-foreground/80">Holding an item: Tab to a spot in the scene and press Enter.</p>}
      {feedback && (
        <div className={`mt-3 flex gap-2 border-l-4 px-3 py-2 text-sm leading-snug ${feedback.kind === 'no' ? 'border-red-600 bg-red-600/10' : feedback.kind === 'ok' ? 'border-green-600 bg-green-600/10' : 'border-border bg-muted'}`}>
          <span aria-hidden="true" className="font-bold">{feedback.kind === 'no' ? '✕' : feedback.kind === 'ok' ? '✓' : 'i'}</span>
          <span><span className="sr-only">{feedback.kind === 'no' ? 'Stop: ' : feedback.kind === 'ok' ? 'Done: ' : ''}</span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
}

function TriangleDial({ rot }: { rot: number }) {
  return (
    <svg viewBox="0 0 30 30" className="h-8 w-8" aria-hidden="true">
      <g transform={`rotate(${-rot * 90} 15 15)`} style={{ transition: 'transform .3s' }}>
        <rect x="4" y="4" width="22" height="22" fill="#2f5e3f" /><rect x="7" y="7" width="16" height="16" fill="#d4d5d8" />
        <path d="M4 4h6l-6 6z" fill="#e3b95a" />
      </g>
    </svg>
  );
}

function Tray(p: any) {
  const { used, busy, dispensing, held, trayDown, trayKey, power, step, showReady } = p;
  return (
    <div className="absolute bottom-3 left-1/2 z-30 flex max-w-[calc(100%-24px)] -translate-x-1/2 gap-1 overflow-x-auto bg-card p-1.5 text-card-foreground shadow-lg" role="group" aria-label="Parts tray">
      {TRAY.map(t => {
        const done = used(t.id); const isNext = STEPS[step]?.id === t.step;
        return (
          <button key={t.id} disabled={done || busy || dispensing} aria-pressed={held === t.id}
            aria-label={`${t.name}${done ? ', installed' : ''}. Drag into the scene, or press Enter to pick up.`}
            onPointerDown={done ? undefined : trayDown(t.id)} onKeyDown={trayKey(t.id)}
            className={`flex w-[92px] shrink-0 touch-none select-none flex-col items-center gap-1 border px-2 py-1.5 text-[11px] font-medium leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${done ? 'cursor-default border-transparent opacity-35' : 'cursor-grab border-border hover:bg-muted'} ${isNext && !done ? 'border-primary' : ''} ${held === t.id ? 'bg-muted' : ''}`}>
            {ITEM_ICON[t.id]}<span>{t.name}</span>
          </button>
        );
      })}
      <button onClick={power} disabled={busy || showReady}
        className={`flex w-[92px] shrink-0 flex-col items-center justify-center gap-1 border px-2 py-1.5 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${STEPS[step]?.id === 'power' ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-muted'} ${showReady ? 'opacity-35' : ''}`}>
        <svg viewBox="0 0 24 24" className="h-7 w-7" aria-hidden="true"><path d="M12 3v8M6.3 6.3a8 8 0 1 0 11.4 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        Power on
      </button>
    </div>
  );
}

function ReadyCard({ onCheck, onReset, mistakes, checkDone }: { onCheck: () => void; onReset: () => void; mistakes: number; checkDone: boolean }) {
  return (
    <div className="absolute right-3 top-[84px] z-30 w-[300px] bg-card p-4 text-card-foreground shadow-lg max-md:left-3 max-md:right-3 max-md:w-auto">
      <div className="flex items-center gap-2 text-sm font-semibold text-green-700 dark:text-green-400"><span aria-hidden="true">●</span> System ready</div>
      <h3 className="mt-1 text-lg font-semibold leading-snug">{CHIP.name}</h3>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        {CHIP.specs.map(([k, v]) => <React.Fragment key={k}><dt className="text-foreground/80">{k}</dt><dd className="font-medium">{v}</dd></React.Fragment>)}
      </dl>
      <div className="mt-3 flex gap-2">
        {!checkDone && <button onClick={onCheck} className="bg-foreground px-3 py-1.5 text-sm font-semibold text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Next: name the parts</button>}
        <button onClick={onReset} className="border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Build again</button>
      </div>
    </div>
  );
}

function CheckCard(p: any) {
  const { rounds, ri, checkDone, score, choose, nextRound, retryCheck, built, goAssemble } = p;
  if (checkDone) return (
    <div>
      <div className="text-xs font-semibold text-foreground/80">Check complete</div>
      <div className="mt-2 flex items-baseline gap-2"><span className="text-3xl font-bold">{score}</span><span className="text-sm text-foreground/80">of {rounds.length} named correctly</span></div>
      <ul className="mt-3 space-y-1 text-sm">
        {rounds.map((r: Round) => <li key={r.part} className="flex gap-2"><span aria-hidden="true">{r.picked === r.part ? '✓' : '✕'}</span><span>{PART[r.part].name}<span className="sr-only">{r.picked === r.part ? ', correct' : ', missed'}</span></span></li>)}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={retryCheck} className="border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Try again</button>
        {!built && <button onClick={goAssemble} className="bg-foreground px-3 py-1.5 text-sm font-semibold text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Now build it</button>}
      </div>
    </div>
  );
  const r: Round = rounds[ri];
  return (
    <div>
      <div className="flex items-center justify-between text-xs font-semibold text-foreground/80">
        <span>Part {ri + 1} of {rounds.length}</span>
        <span className="flex gap-1" aria-hidden="true">{rounds.map((x: Round, i: number) => <span key={i} className={`h-1.5 w-4 ${x.picked ? (x.picked === x.part ? 'bg-green-600' : 'bg-red-600') : i === ri ? 'bg-primary' : 'bg-muted'}`} />)}</span>
      </div>
      <h3 className="mt-2 text-base font-semibold">Which part is highlighted?</h3>
      <div className="mt-3 space-y-1.5">
        {r.options.map(o => {
          const st = !r.picked ? '' : o === r.part ? 'border-green-600 bg-green-600/10' : o === r.picked ? 'border-red-600 bg-red-600/10' : 'opacity-60';
          return (
            <button key={o} onClick={() => choose(o)} disabled={!!r.picked}
              className={`block w-full border border-border px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${st}`}>
              {PART[o].name}{r.picked && o === r.part && <span className="sr-only"> (correct answer)</span>}
            </button>
          );
        })}
      </div>
      {r.picked && (
        <div className="mt-3">
          <p className="text-sm leading-relaxed"><b>{r.picked === r.part ? 'Correct.' : 'Not quite.'}</b> {PART[r.part].desc}</p>
          <button onClick={nextRound} autoFocus className="mt-3 bg-foreground px-3 py-1.5 text-sm font-semibold text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{ri + 1 >= rounds.length ? 'See score' : 'Next part'}</button>
        </div>
      )}
    </div>
  );
}
