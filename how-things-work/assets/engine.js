// How-Things-Work teardown engine.
// Reads the device config from <script id="teardown-data"> and the base64 GLB from
// <script id="teardown-model">, then drives the stage + side panel in template-*.html.
// Schema: references/engine.md. All model-space vectors are glTF (Y up), in model units.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const cfg = JSON.parse(document.getElementById('teardown-data').textContent);
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = id => document.getElementById(id);
const parts = cfg.parts;
const partById = Object.fromEntries(parts.map(p => [p.id, p]));
const actionById = Object.fromEntries((cfg.actions || []).map(a => [a.id, a]));
const GHOST = 0.09, XRAY = 0.22;
// The tutor (cfg.tutor) replaces the Quiz: an ElevenLabs voice agent that quizzes the learner and drives the model.
const QUIZ = cfg.tutor ? 'tutor' : 'check';

const S = {
  explode: 0, explodeTween: null,
  selected: null, preview: null, hover: null,
  hidden: new Set(), xray: false,
  mode: 'explore', tour: 0,
  check: { i: 0, tries: 0, firstTry: 0, solved: false },
  action: null, fly: null, hintGone: false, cue: null, pull: {}, slide: {},
  pulse: new Map(),  // node name -> start time: pieces glowing because the tutor just named or pointed at them
};
// Video and tutor both direct the model with cues: focus + callouts instead of the learner's own selection.
const directed = () => S.mode === 'video' || S.mode === 'tutor';

// ── renderer / scene ─────────────────────────────────────────────────────
const stage = $('tw-stage'), canvas = $('tw-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, innerWidth <= 768 ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = cfg.render?.exposure ?? 1.0;
renderer.localClippingEnabled = true;  // the video's cutaway slices housings open

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = cfg.render?.environment ?? 0.85;
const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(3, 5, 4); scene.add(key);
const rim = new THREE.DirectionalLight(0xdbe7ff, 0.7); rim.position.set(-4, 2, -3); scene.add(rim);

const camera = new THREE.PerspectiveCamera(cfg.camera?.fov ?? 35, 1, 0.01, 1000);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, screenSpacePanning: true,
  minDistance: 0.05, maxDistance: 20 });
// Showcase spin on first view (unless the OS asks for reduced motion); it stops for good the
// moment the learner presses, drags or scrolls on the model. Speed 1.5 ≈ one turn per 40 s.
controls.autoRotate = !REDUCED && cfg.camera?.autoRotate !== false;
controls.autoRotateSpeed = cfg.camera?.autoRotateSpeed ?? 1.5;
controls.addEventListener('start', () => { setAutoRotate(false); killHint(); S.fly = null; learnerTookOver(); });
canvas.addEventListener('pointerdown', () => { setAutoRotate(false); learnerTookOver(); });

// The free part of the stage the model is framed into. In the video that's the space between the gauge
// (when it's up) and the caption + play bar, so overlays never sit on the part being shown; elsewhere the
// view is nudged up by camera.lift to clear the slider dock.
function safeRect() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!directed()) { const lift = h * (cfg.camera?.lift ?? 0.05); return { x0: 0, x1: w, y0: -lift, y1: h - lift }; }
  const sr = stage.getBoundingClientRect(), edge = id => { const el = $(id); return !el || el.hidden ? null : el.getBoundingClientRect(); };
  // Overlays the model keeps clear of: the gauge or force graph above, the player or tutor bar (and a challenge
  // panel) below, a question card on the right.
  const tops = ['tw-gauge', 'tw-graph'].map(edge).filter(Boolean), bottoms = [S.mode === 'video' ? 'tw-player' : 'tw-tbar', 'tw-chal'].map(edge).filter(Boolean);
  const card = S.mode === 'tutor' ? edge('tw-qcard') : null;
  const y0 = tops.length ? Math.max(...tops.map(r => r.bottom)) - sr.top + 12 : 20;
  const y1 = bottoms.length ? Math.min(...bottoms.map(r => r.top)) - sr.top - 12 : h - 20;
  const x1 = card && w > 640 ? card.left - sr.left - 12 : w - 20;
  return { x0: 20, x1: Math.max(w * 0.45, x1), y0, y1: Math.max(y0 + h * 0.3, y1) };
}
// The view offset eases toward the safe rect's centre, so the model glides (never jumps) when an overlay
// appears or the caption grows a line.
const viewOff = { x: 0, y: 0, ready: false };
function stepViewOffset(dt) {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  const r = safeRect(), tx = w / 2 - (r.x0 + r.x1) / 2, ty = h / 2 - (r.y0 + r.y1) / 2;
  const k = viewOff.ready && !REDUCED ? Math.min(1, dt * 3) : 1;
  const nx = viewOff.x + (tx - viewOff.x) * k, ny = viewOff.y + (ty - viewOff.y) * k;
  if (viewOff.ready && Math.abs(nx - viewOff.x) < 0.05 && Math.abs(ny - viewOff.y) < 0.05) return;
  viewOff.x = nx; viewOff.y = ny; viewOff.ready = true;
  camera.setViewOffset(w, h, viewOff.x, viewOff.y, w, h);
  camera.updateProjectionMatrix();
}
function fitView() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  camera.aspect = w / h;
  viewOff.ready = false; stepViewOffset(0);
  renderer.setSize(w, h, false);
}
new ResizeObserver(fitView).observe(stage);

// ── model ────────────────────────────────────────────────────────────────
const holder = new THREE.Group(); scene.add(holder);
let root = null;
const nodes = {};        // node name -> { obj, pos, quat, scale, part, off }
const meshes = [];       // pickable meshes, userData.part = part id (or null)

function loadModel() {
  const b64 = document.getElementById('teardown-model').textContent.trim();
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  loader.setDRACOLoader(draco);
  loader.parse(bytes.buffer, '', gltf => onModel(gltf.scene), err => {
    console.error('[teardown] model failed to load', err);
    $('tw-loader-text').textContent = 'Unable to load the 3D model';
  });
}

function onModel(model) {
  root = model;
  holder.add(root);
  root.rotation.set(...(cfg.model?.rotation || [0, 0, 0]));
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  root.position.sub(box.getCenter(new THREE.Vector3()));
  holder.scale.setScalar((cfg.model?.fit ?? 1.5) / Math.max(...box.getSize(new THREE.Vector3()).toArray()));

  for (const p of parts) {
    p._color = new THREE.Color(p.color);
    for (const name of p.nodes || []) {
      const obj = root.getObjectByName(name) || root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));
      if (!obj) { console.warn(`[teardown] node "${name}" (part ${p.id}) not found in model`); continue; }
      const off = new THREE.Vector3(...(p.nodeExplode?.[name] || p.explode || [0, 0, 0]));
      nodes[name] = { obj, pos: obj.position.clone(), quat: obj.quaternion.clone(), scale: obj.scale.clone(), part: p.id, off };
      obj.userData.twPart = p.id; obj.userData.twNode = name;
    }
  }

  // Materials are cloned per mesh: GLBs share materials across unrelated parts, so
  // ghosting one part would otherwise ghost others. Originals live in userData.orig.
  root.traverse(o => {
    if (!o.isMesh) return;
    let a = o, pid = null, node = null;
    while (a && !pid) { pid = a.userData.twPart || null; node = a.userData.twNode || null; a = a.parent; }
    o.userData.part = pid; o.userData.node = node;
    const over = pid && partById[pid].material;
    o.material = (Array.isArray(o.material) ? o.material : [o.material]).map(m => {
      const c = m.clone();
      if (over) {
        if (over.color) c.color.set(over.color);
        for (const k of ['metalness', 'roughness']) if (over[k] !== undefined) c[k] = over[k];
        if (over.opacity !== undefined) { c.opacity = over.opacity; c.transparent = over.opacity < 1; c.depthWrite = over.opacity >= 1; }
      }
      c.userData.orig = { opacity: c.opacity, transparent: c.transparent, depthWrite: c.depthWrite, emissive: c.emissive.clone(), side: c.side };
      return c;
    });
    if (o.material.length === 1) o.material = o.material[0];
    meshes.push(o);
  });

  $('tw-loader').classList.add('gone');
  applyLook();
  home(0);
  vPreview();
}

// ── transforms: base + explode offset + track deltas ──────────────────────
const deltas = new Map();
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
const delta = name => {
  if (!deltas.has(name)) deltas.set(name, { p: new THREE.Vector3(), r: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1) });
  return deltas.get(name);
};
const trackNodes = t => [...(t.nodes || []), ...(t.parts || []).flatMap(id => partById[id]?.nodes || [])];

function evalKeys(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    if (t <= t1) { const u = (t - t0) / (t1 - t0 || 1), s = u * u * (3 - 2 * u); return v0 + (v1 - v0) * s; }
  }
  return keys[keys.length - 1][1];
}

function applyTracks(tracks, t) {
  for (const tr of tracks || []) {
    const v = evalKeys(tr.keys, t), ax = tr.axis || 'y';
    for (const name of trackNodes(tr)) {
      const d = delta(name);
      if (tr.prop === 'position') d.p[ax] += v;
      else if (tr.prop === 'rotation') d.r[ax] += THREE.MathUtils.degToRad(v);
      else if (tr.prop === 'scale') d.s[ax] *= v;
    }
  }
}

// S.pull: parts pulled out on their own (the tutor's pull_out) while the rest stays where the explode puts it.
// goal: measure where pulls are heading rather than where they are mid-tween (for framing).
const pullOf = (pid, goal) => { const P = S.pull[pid]; return P ? (goal ? P.to : P.v) : 0; };
// S.slide: a video cue can slide parts sideways ({ partId: [x, y, z] } in model units) so a piece hidden in the
// stack comes out where it can be seen; parts not named slide back. Eased like pulls; framing uses the target.
const _slv = new THREE.Vector3();
const slideOf = (pid, goal) => { const P = S.slide[pid]; return P ? _slv.copy(P.from).lerp(P.to, goal ? 1 : P.e) : null; };
function applyTransforms(explode = S.explode, goal = false) {
  for (const [name, n] of Object.entries(nodes)) {
    n.obj.position.copy(n.pos).addScaledVector(n.off, Math.max(explode, pullOf(n.part, goal)));
    const sl = slideOf(n.part, goal); if (sl) n.obj.position.add(sl);
    const d = deltas.get(name);
    if (d) {
      n.obj.position.add(d.p);
      n.obj.quaternion.copy(n.quat).multiply(_q.setFromEuler(_e.set(d.r.x, d.r.y, d.r.z)));
      n.obj.scale.copy(n.scale).multiply(d.s);
    } else {
      n.obj.quaternion.copy(n.quat); n.obj.scale.copy(n.scale);
    }
  }
}

function updateDeltas(now) {
  deltas.clear();
  applyTracks(cfg.explodeTracks, S.explode);
  const A = S.action;
  if (!A) return;
  const t = A.ext ? A.t : Math.min(1, (now - A.start) / (A.dur * 1000));
  applyTracks(A.def.tracks, t);
  for (const ev of A.def.events || []) {
    if (t >= ev.t && !A.fired.has(ev)) { A.fired.add(ev); if (!A.quiet) toast(ev.text); }
  }
  if ((A.ext || A.quietGauge) && !gaugePinned) { /* in the video (and the tutor's real-speed taps), readouts only show where asked */ }
  else if (A.def.gauge) showGauge(A.def, t);
  else if (A.def.readout) {
    const r = A.def.readout;
    $('tw-readout').textContent = `${r.label} ${evalKeys(r.keys, t).toFixed(r.decimals ?? 1)}${r.unit ? ' ' + r.unit : ''}`;
  }
  if (t >= 1 && !A.ext) endAction();
}

// ── look: isolate / x-ray / hide / hover ─────────────────────────────────
const mats = m => Array.isArray(m.material) ? m.material : [m.material];

function applyLook() {
  const VF = directed() && S.vfocus?.nodes.size ? S.vfocus : null;
  const focus = VF ? null : S.selected || S.preview;
  for (const m of meshes) {
    const pid = m.userData.part, p = pid && partById[pid];
    m.visible = !S.hidden.has(pid);
    let inFocus, ghost, near = false;
    if (VF) {
      // The rest of a part whose piece is in focus (the stem around its leg) stays faintly visible.
      inFocus = VF.nodes.has(m.userData.node);
      near = !inFocus && (VF.parts.has(pid) || VF.dim.has(pid));  // see-through but present (dim: [...] in the cue)
      ghost = VF.ghost && !inFocus && !VF.keep.has(pid);
    } else {
      inFocus = focus && pid === focus;
      ghost = (focus && !inFocus) || (!focus && S.xray);
    }
    if (ghost && S.pulse?.has(m.userData.node)) ghost = false;  // the tutor is naming it: bring it forward while it pulses
    for (const mat of mats(m)) {
      const o = mat.userData.orig;
      mat.userData.goal = ghost ? Math.min(o.opacity, near ? 0.3 : focus || VF ? GHOST : XRAY) : o.opacity;
      if (ghost && !mat.transparent) { mat.transparent = true; mat.depthWrite = false; mat.needsUpdate = true; }
      mat.emissive.copy(o.emissive);
      if (p && inFocus) mat.emissive.copy(p._color).multiplyScalar(0.14);
      else if (p && S.hover === pid && !ghost && !quizzing()) mat.emissive.copy(p._color).multiplyScalar(0.12);
      else if (p && S.hover === pid && quizzing()) mat.emissive.setScalar(0.12);
    }
    m.renderOrder = ghost ? 2 : (mats(m)[0].userData.orig.transparent ? 1 : 0);
  }
  const hue = focus ? partById[focus].color : VF ? partById[VF.items[0].part].color : null;
  $('tw-halo').style.setProperty('--tw-halo-c', hue ? hexA(hue, 0.18) : getComputedStyle(stage).getPropertyValue('--tw-halo'));
}
// Ease every material toward its goal opacity (~0.35 s), so focus changes fade rather than flash.
function stepLook(dt) {
  for (const m of meshes) for (const mat of mats(m)) {
    const o = mat.userData.orig, goal = mat.userData.goal ?? o.opacity;
    if (mat.opacity === goal) continue;
    const step = REDUCED ? 1 : dt / 0.35;
    mat.opacity = Math.abs(goal - mat.opacity) <= step ? goal : mat.opacity + Math.sign(goal - mat.opacity) * step;
    if (mat.opacity === o.opacity && goal === o.opacity && mat.transparent !== o.transparent) {
      mat.transparent = o.transparent; mat.depthWrite = o.depthWrite; mat.needsUpdate = true;
    }
  }
}
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };

// ── camera ───────────────────────────────────────────────────────────────
function boxAt(explode, partId = null, nodeList = null) {
  applyTransforms(explode, true);
  scene.updateMatrixWorld(true);  // holder carries the fit scale; root alone would measure in raw model units
  const box = new THREE.Box3();
  const list = nodeList || (partId ? partById[partId].nodes || [] : null);
  if (list) for (const name of list) { if (nodes[name]) box.expandByObject(nodes[name].obj); }
  else box.setFromObject(root);
  applyTransforms(S.explode);
  return box;
}

// whole: the rest of the build. After framing `box`, the view slides (by no more than the free space allows)
// so the whole build also clears the overlays whenever it can.
const _fitCam = new THREE.PerspectiveCamera(), _corner = new THREE.Vector3();
function slideToFit(target, pos, whole, dist) {
  const w = stage.clientWidth, h = stage.clientHeight, r = safeRect();
  _fitCam.copy(camera); _fitCam.position.copy(pos); _fitCam.lookAt(target);
  _fitCam.setViewOffset(w, h, w / 2 - (r.x0 + r.x1) / 2, h / 2 - (r.y0 + r.y1) / 2, w, h);
  _fitCam.updateProjectionMatrix(); _fitCam.updateMatrixWorld();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < 8; i++) {
    _corner.set(i & 1 ? whole.max.x : whole.min.x, i & 2 ? whole.max.y : whole.min.y, i & 4 ? whole.max.z : whole.min.z).project(_fitCam);
    const sx = (_corner.x + 1) / 2 * w, sy = (1 - _corner.y) / 2 * h;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  const M = 28;  // keep the build this far from the overlays' edges
  const slide = (lo, hi, a, b) => { a += M; b -= M; return hi > b && lo > a ? -Math.min(hi - b, lo - a) : lo < a && hi < b ? Math.min(a - lo, b - hi) : 0; };
  const up = slide(y0, y1, r.y0, r.y1), side = slide(x0, x1, r.x0, r.x1);  // px the content should move (screen y down / x right)
  const wpp = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / h;  // world units per pixel at the target
  const U = new THREE.Vector3(0, 1, 0).applyQuaternion(_fitCam.quaternion), R = new THREE.Vector3(1, 0, 0).applyQuaternion(_fitCam.quaternion);
  // Moving the camera down moves the picture up, and vice versa.
  return U.multiplyScalar(up * wpp).add(R.multiplyScalar(-side * wpp));
}

function frameBox(box, dir = null, ms = 900, whole = null) {
  // Fit into the safe rect, not the whole stage: shrink the field of view by the share of the stage it covers.
  const r = safeRect(), w = stage.clientWidth || 1, h = stage.clientHeight || 1;
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const vfov = 2 * Math.atan(t * (r.y1 - r.y0) / h), hfov = 2 * Math.atan(t * camera.aspect * (r.x1 - r.x0) / w);
  const pad = (cfg.camera?.padding ?? 1.35) * (directed() ? 1.08 : 1);  // a little air for the callout labels
  const fit = b => { const sp = b.getBoundingSphere(new THREE.Sphere()); return [sp.center, sp.radius / Math.sin(Math.min(vfov, hfov) / 2) * pad]; };
  let [center, dist] = fit(box);
  if (whole) {
    // Show the rest of the build too when that costs little zoom; otherwise pull back a bit and slide into free space.
    const [wc, wd] = fit(whole);
    if (wd <= dist * WHOLE_ZOOM) { center = wc; dist = wd; whole = null; } else dist *= WHOLE_ZOOM;
  }
  const d = (dir ? new THREE.Vector3(...dir) : camera.position.clone().sub(controls.target)).normalize();
  const target = center.clone(), pos = target.clone().addScaledVector(d, dist);
  if (whole) { const m = slideToFit(target, pos, whole, dist); target.add(m); pos.add(m); }
  flyTo(target, pos, ms);
}
const WHOLE_ZOOM = 1.35;  // how much farther back the camera may go to keep the whole build in view

function flyTo(target, pos, ms) {
  if (REDUCED || ms <= 0) { controls.target.copy(target); camera.position.copy(pos); controls.update(); return; }
  S.fly = { t0: controls.target.clone(), p0: camera.position.clone(), t1: target, p1: pos, start: performance.now(), ms };
}

function stepFly(now) {
  const F = S.fly; if (!F) return;
  const u = Math.min(1, (now - F.start) / F.ms), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  controls.target.lerpVectors(F.t0, F.t1, e); camera.position.lerpVectors(F.p0, F.p1, e);
  if (u >= 1) S.fly = null;
}

const homeDir = () => cfg.camera?.direction || [1, 0.8, 1.6];
// Framing aims where the model is heading: mid-tween, the current explode would frame a stale layout.
const explodeGoal = () => S.explodeTween ? S.explodeTween.to : S.explode;
function home(ms = 900, explode = explodeGoal()) { frameBox(boxAt(explode), homeDir(), ms); }
// A part's optional `view` direction swings the camera to where that part isn't hidden behind others.
function framePart(id, explode = explodeGoal(), ms = 900) { frameBox(boxAt(explode, id), partById[id].view || null, ms); }

// ── explode ──────────────────────────────────────────────────────────────
function setExplode(v, { fromSlider = false } = {}) {
  S.explode = v;
  const pct = Math.round(v * 100);
  $('tw-scrub').value = pct;
  $('tw-scrub').style.setProperty('--fill', pct + '%');
  $('tw-scrub').setAttribute('aria-valuetext', `${pct}% exploded`);
  $('tw-epct').textContent = pct + '%';
  if (fromSlider) { killHint(); S.explodeTween = null; if (!S.selected) frameBox(boxAt(v), null, 350); challengeHit('explode', v); }
}

function tweenExplode(to, ms = 900) {
  if (REDUCED) return setExplode(to);
  S.explodeTween = { from: S.explode, to, start: performance.now(), ms };
}

// Pull parts out (or back in) on their own: { partId: 0..1 }; 0 puts a part back with the rest.
function pullParts(map, ms = 1100) {
  const now = performance.now();
  for (const [pid, to] of Object.entries(map)) {
    const v = S.pull[pid]?.v || 0;
    if (Math.abs(v - to) < 1e-3 && !to) { delete S.pull[pid]; continue; }
    S.pull[pid] = { v, from: v, to, start: now, ms: REDUCED ? 0 : ms };
  }
}
function slideParts(map = {}, ms = 1300) {
  const now = performance.now(), zero = new THREE.Vector3();
  for (const pid of new Set([...Object.keys(S.slide), ...Object.keys(map)])) {
    const to = map[pid] ? new THREE.Vector3(...map[pid]) : zero.clone(), P = S.slide[pid];
    const cur = P ? P.from.clone().lerp(P.to, P.e) : zero.clone();
    if (P && P.to.equals(to)) continue;
    S.slide[pid] = { from: cur, to, e: 0, start: now, ms: REDUCED ? 0 : ms };
  }
}
function stepSlide(now) {
  for (const [pid, P] of Object.entries(S.slide)) {
    const u = P.ms ? Math.min(1, (now - P.start) / P.ms) : 1;
    P.e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    if (u >= 1 && P.to.lengthSq() === 0) delete S.slide[pid];
  }
}
const clearPulls = (ms) => pullParts(Object.fromEntries(Object.keys(S.pull).map(pid => [pid, 0])), ms);
function stepPull(now) {
  for (const [pid, P] of Object.entries(S.pull)) {
    const u = P.ms ? Math.min(1, (now - P.start) / P.ms) : 1, e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    P.v = P.from + (P.to - P.from) * e;
    if (u >= 1 && !P.to) delete S.pull[pid];
  }
}

function stepExplode(now) {
  const T = S.explodeTween; if (!T) return;
  const u = Math.min(1, (now - T.start) / T.ms), e = 1 - Math.pow(1 - u, 3);
  setExplode(T.from + (T.to - T.from) * e);
  if (u >= 1) S.explodeTween = null;
}

// ── selection & description ──────────────────────────────────────────────
function select(id, { fly = true, explode = explodeGoal() } = {}) {
  S.selected = id; S.preview = null;
  syncList(); describe(partById[id]); applyLook(); killHint(); setAutoRotate(false);
  challengeHit('select', id);
  if (fly) framePart(id, explode);
}

function deselect() {
  S.selected = null; S.preview = null;
  syncList(); describe(null); applyLook();
}

function describe(p) {
  $('tw-detail').style.borderLeftColor = p ? p.color : 'var(--tw-accent)';
  $('tw-detail').style.setProperty('--hue', p ? p.color : 'var(--tw-accent)');  // themes may show the part color differently
  $('tw-dkick').textContent = p ? 'Part' : 'Overview';
  $('tw-dname').textContent = p ? p.name : cfg.title;
  $('tw-dstat').hidden = !(p && p.stat);
  if (p && p.stat) $('tw-dstat').textContent = p.stat;
  $('tw-ddesc').textContent = p ? p.desc : cfg.overview;
  $('tw-dhint').hidden = !!p || S.mode !== 'explore';
}

// ── picking ──────────────────────────────────────────────────────────────
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(e) {
  if (!root) return null;
  const r = canvas.getBoundingClientRect();
  ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(meshes, false).filter(h => h.object.visible && h.object.userData.part)
    .map(h => ({ part: h.object.userData.part, distance: h.distance }));
  // Open or thin parts (springs, wires) are clickable anywhere inside their bounding box.
  for (const p of parts) {
    if (!p.pickBox || S.hidden.has(p.id)) continue;
    const box = new THREE.Box3();
    for (const name of p.nodes || []) if (nodes[name]) box.expandByObject(nodes[name].obj);
    const at = ray.ray.intersectBox(box, new THREE.Vector3());
    if (at) hits.push({ part: p.id, distance: at.distanceTo(ray.ray.origin) });
  }
  hits.sort((a, b) => a.distance - b.distance);
  const focus = S.selected || S.preview;
  const solid = hits.find(h => !(focus && h.part !== focus) && !(S.xray && !focus) && !partById[h.part].pickThrough);
  return (solid || hits[0])?.part || null;
}

let down = null;
canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointermove', e => {
  if (e.buttons) { hideTip(); return; }
  const pid = pick(e);
  if (pid !== S.hover) { S.hover = pid; applyLook(); }
  canvas.style.cursor = pid ? 'pointer' : 'grab';
  if (pid && !quizzing()) showTip(partById[pid], e); else hideTip();
});
canvas.addEventListener('pointerleave', () => { S.hover = null; applyLook(); hideTip(); });
canvas.addEventListener('pointerup', e => {
  if (!down || e.button !== 0) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
  if (moved > 5) return;
  const pid = pick(e);
  if (S.mode === 'check') return answer(pid);
  if (S.mode === 'tutor') return tutorClick(pid);
  if (pid) S.selected === pid ? deselect() : select(pid);
  else if (S.selected && S.mode === 'explore') deselect();
});

function showTip(p, e) {
  const tip = $('tw-tip'), r = stage.getBoundingClientRect();
  tip.innerHTML = `<i style="background:${p.color}"></i>${esc(p.name)}`;
  tip.style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 14}px)`;
  tip.hidden = false;
}
const hideTip = () => { $('tw-tip').hidden = true; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ── actions (functional animations) ──────────────────────────────────────
// duration overrides the action's own (the video slows the press down to match the narration).
// quiet: no pop-up notes (someone is narrating); gauge: false keeps the travel/force gauge down.
function play(id, { duration, quiet = false, gauge = true } = {}) {
  const def = actionById[id]; if (!def || !root) return;
  S.action = { def, dur: duration || def.duration, start: performance.now(), fired: new Set(), quiet, quietGauge: !gauge };
  document.querySelectorAll('.tw-action').forEach(b => b.classList.toggle('on', b.dataset.id === id));
  $('tw-readout').hidden = !def.readout || !!def.gauge || !gauge;
  $('tw-gauge').hidden = !def.gauge || !gauge;
  killHint();
  challengeHit('action', id);
}
function endAction() {
  S.action = null;
  document.querySelectorAll('.tw-action').forEach(b => b.classList.remove('on'));
  setTimeout(() => { if (!S.action) { $('tw-readout').hidden = true; if (!gaugePinned) $('tw-gauge').hidden = true; } }, 1200);
}

// action.gauge = { max: 4, mark: 2, markLabel, force: [[travel, gf], ...] }: travel comes from the readout keys.
let gaugePinned = false;  // the video keeps the gauge up between presses
function showGauge(def, t) {
  const g = def.gauge, r = def.readout, travel = r ? evalKeys(r.keys, t) : 0;
  const force = g.force ? evalLinear(g.force, travel) : null;
  $('tw-gauge').hidden = false;
  $('tw-g-travel').textContent = `${travel.toFixed(1)} ${r?.unit || 'mm'}`;
  $('tw-g-force').textContent = force === null ? '' : `${Math.round(force)} ${g.forceUnit || 'gf'}`;
  $('tw-g-fill').style.width = `${Math.min(100, travel / g.max * 100)}%`;
  $('tw-g-mark').style.left = `${g.mark / g.max * 100}%`;
  $('tw-g-mark').dataset.label = g.markLabel || '';
  $('tw-gauge').classList.toggle('past', travel >= g.mark - 0.01);
}
const evalLinear = (pts, x) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0 || 1);
  }
  return pts[pts.length - 1][1];
};

let toastTimer = null;
function toast(text) {
  const t = $('tw-toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ── try it: hands-on challenges after the video ──────────────────────────
// cfg.challenges = [{ text, success, done: { select: partId } | { action: actionId } | { explode: 0.9 } }]
const tryDone = new Set();
function challengeHit(kind, value) {
  if (S.mode !== 'try') return;
  (cfg.challenges || []).forEach((c, i) => {
    const d = c.done || {};
    const hit = kind === 'select' ? d.select === value : kind === 'action' ? d.action === value : d.explode !== undefined && value >= d.explode;
    if (!hit || tryDone.has(i)) return;
    tryDone.add(i);
    toast(c.success || 'Done');
    renderTry();
  });
}
function renderTry() {
  const list = cfg.challenges || [];
  $('tw-tasks').innerHTML = list.map((c, i) => {
    const ok = tryDone.has(i);
    return `<div class="tw-task${ok ? ' done' : ''}"><span class="tw-step${ok ? ' done ok' : ''}">${ok ? MARK.ok : i + 1}</span><span class="tw-task-text">${esc(c.text)}</span></div>`;
  }).join('');
  $('tw-try-done').hidden = tryDone.size < list.length;
}

// ── modes: explore / tour / check ────────────────────────────────────────
function setMode(mode) {
  S.mode = mode;
  document.querySelectorAll('.tw-mode').forEach(b => {
    const on = b.dataset.mode === mode;
    b.classList.toggle('on', on); b.setAttribute('aria-selected', on);
  });
  for (const m of ['video', 'try', 'explore', 'tour', 'check', 'tutor']) $(`tw-${m}`).hidden = m !== mode;
  stage.classList.toggle('tw-in-video', mode === 'video');
  if (mode !== 'video' && mode !== 'tutor') S.slide = {};  // Explore and the Quiz show the plain stack
  stage.classList.toggle('tw-in-tutor', mode === 'tutor');
  if (TU) { $('tw-tbar').hidden = mode !== 'tutor'; if (mode !== 'tutor') tutorLeave(); }
  fitView();
  if (V) {
    // Leaving mid-video pauses it; coming back offers Resume (or the end card if it finished).
    if (mode !== 'video' && V.playing) { V.interrupted = true; vPause(); }
    if (mode !== 'video' && V.tail) vPause();  // leaving the end card stops the music tail
    if (mode !== 'video') {
      // Explore and the quiz always start from the plain, whole model.
      S.vfocus = null; setCut(false); setContext(false, true); gaugePinned = false;
      if (S.action?.ext) S.action = null;
      $('tw-gauge').hidden = true;
    }
    $('tw-player').hidden = mode !== 'video';
    $('tw-endcard').hidden = mode !== 'video' || !V.ended;
    $('tw-resume').hidden = mode !== 'video' || !V.interrupted;
  }
  if (mode !== 'video') nudge(null);
  $('tw-badge').hidden = directed();
  deselect(); hideTip();
  if (mode === 'tour') goTour(0);
  if (mode === 'check') startCheck();
  if (mode === 'tutor') tutorEnter();
  if (mode === 'explore' || mode === 'video') describe(null);
  // Arriving from the video (before, during or after it): open on the single switch, assembled, big and centred.
  if (mode === 'explore' && root && V) { S.explodeTween = null; setExplode(0); setAutoRotate(!REDUCED && cfg.camera?.autoRotate !== false); home(0, 0); }
  if (mode === 'video') { renderChapters(); if (V.started && !V.ended) { V.beat = -2; stepVideo(0); } else vPreview(); }
  if (mode === 'try') renderTry();
}

function goTour(i) {
  const steps = cfg.tour; S.tour = Math.max(0, Math.min(steps.length - 1, i));
  const st = steps[S.tour];
  $('tw-tour-title').textContent = st.title;
  $('tw-tour-text').textContent = st.text;
  $('tw-tour-steps').innerHTML = stepper(steps.length, S.tour, k => `Step ${k + 1} of ${steps.length}: ${steps[k].title}`, true);
  $('tw-tour-prev').disabled = S.tour === 0;
  $('tw-tour-next').textContent = S.tour === steps.length - 1 ? 'Finish' : 'Next';
  const ex = st.explode ?? S.explode;
  tweenExplode(ex);
  if (st.part) select(st.part, { fly: false }); else deselect();
  if (st.camera === 'home' || !st.part) home(900, ex); else framePart(st.part, ex);
  if (st.action) setTimeout(() => play(st.action), REDUCED ? 0 : 950);
}

// Numbered stepper shared by Tour (clickable) and Check (display only, so questions can't be skipped).
// current === n means everything is complete. marks[k] = 'ok' | 'no' swaps the number for ✓ / ✗.
const MARK = {
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  no: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M7 7l10 10M17 7L7 17"/></svg>',
};
function stepper(n, current, label, clickable, marks = []) {
  const tag = clickable ? 'button' : 'span';
  return Array.from({ length: n }, (_, k) => `<${tag} class="tw-step${k <= current ? ' done' : ''}${k === current ? ' on' : ''}${marks[k] ? ' ' + marks[k] : ''}"
    data-step="${k}"${clickable ? ` aria-label="${esc(label(k))}"` : ''}${k === current ? ' aria-current="step"' : ''}>${MARK[marks[k]] || k + 1}</${tag}>`).join('');
}

function startCheck() {
  S.check = { i: 0, tries: 0, firstTry: 0, solved: false, results: [] };
  renderCheck();
}

function renderCheckSteps() {
  const C = S.check, list = cfg.checks, done = C.i >= list.length;
  $('tw-check-steps').innerHTML = stepper(list.length, C.i, null, false, C.results);
  const right = C.results.filter(r => r === 'ok').length, wrong = C.results.filter(r => r === 'no').length;
  $('tw-check-steps').setAttribute('aria-label', (done ? 'All questions answered' : `Question ${C.i + 1} of ${list.length}`)
    + (C.results.length ? `, ${right} right, ${wrong} wrong` : ''));
}

function renderCheck() {
  const C = S.check, list = cfg.checks;
  const done = C.i >= list.length;
  renderCheckSteps();
  // Every question (and the results) starts from the full overview, not zoomed in on the last answer.
  const ex = cfg.checkExplode ?? 0.6;
  deselect(); tweenExplode(ex); home(900, ex);
  $('tw-check-sub').hidden = done;
  $('tw-check-steps').hidden = done;
  $('tw-check-result').hidden = !done;
  if (done) {
    renderResults();
    $('tw-check-feedback').hidden = true;
    $('tw-check-next').hidden = true;  // the results card has its own Try again button, above the review list
    return;
  }
  $('tw-check-prompt').textContent = list[C.i].prompt;
  $('tw-check-feedback').hidden = true;
  $('tw-check-next').hidden = true;
}

// Score = questions answered right on the first click. Review rows re-highlight each answer on the model.
function renderResults() {
  const C = S.check, list = cfg.checks, n = list.length, right = C.firstTry;
  const pct = Math.round(right / n * 100);
  const [headline, note] = pct === 100 ? ['Perfect score', 'You found every part on the first try.']
    : pct >= 75 ? ['Great work', 'You know your way around this device.']
    : pct >= 50 ? ['Good start', 'Review the ones you missed below, then try again.']
    : ['Keep exploring', `${cfg.tour?.length ? 'Take the tour' : V ? 'Watch the video again' : 'Explore the parts'}, then try again. Tap a question below to see its answer.`];
  $('tw-check-prompt').textContent = headline;
  $('tw-score-note').textContent = note;
  $('tw-score-pct').textContent = `${pct}%`;
  $('tw-score-frac').textContent = `${right} of ${n}`;
  $('tw-score-ring').setAttribute('aria-label', `Score: ${right} of ${n} correct, ${pct} percent`);
  const fill = $('tw-ring-fill'), len = 2 * Math.PI * 42;
  fill.style.strokeDasharray = len;
  fill.style.strokeDashoffset = len;
  requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.strokeDashoffset = len * (1 - right / n); }));
  $('tw-check-review').innerHTML = list.map((q, k) => {
    const ok = C.results[k] === 'ok';
    return `<button class="tw-review-row" data-part="${q.answer}" aria-label="${esc(`${ok ? 'Correct' : 'Missed'}: ${q.prompt} Answer: ${partById[q.answer].name}`)}">
      <span class="tw-step done ${ok ? 'ok' : 'no'}">${MARK[ok ? 'ok' : 'no']}</span>
      <span class="tw-review-text"><span>${esc(q.prompt)}</span><small>${esc(partById[q.answer].name)}</small></span></button>`;
  }).join('');
}

function answer(pid) {
  const C = S.check, q = cfg.checks[C.i];
  if (!q || C.solved || !pid) return;
  const fb = $('tw-check-feedback'); fb.hidden = false;
  if (C.results[C.i] === undefined) { C.results[C.i] = pid === q.answer ? 'ok' : 'no'; renderCheckSteps(); }  // scored on the first click
  const finish = (cls, text) => {
    C.solved = true;
    fb.className = `tw-feedback ${cls}`; fb.textContent = text;
    select(q.answer);
    $('tw-check-next').textContent = C.i === cfg.checks.length - 1 ? 'See results' : 'Next question';
    $('tw-check-next').hidden = false;
  };
  if (pid === q.answer) {
    if (C.tries === 0) C.firstTry++;
    return finish('ok', `Correct: that's the ${partById[pid].name}.`);
  }
  C.tries++;
  // After `checkRevealAfter` wrong tries (default 3) stop guessing: show the right part and name it.
  if (C.tries >= (cfg.checkRevealAfter ?? 3)) {
    return finish('reveal', `That's the ${partById[pid].name}. The answer is the ${partById[q.answer].name}, highlighted on the model.`);
  }
  fb.className = 'tw-feedback no';
  fb.textContent = `That's the ${partById[pid].name}. Try again.` + (C.tries >= 2 && q.hint ? ` Hint: ${q.hint}` : '');
  S.preview = pid; applyLook();
  setTimeout(() => { if (S.preview === pid) { S.preview = null; applyLook(); } }, 900);
}

$('tw-check-retry').addEventListener('click', () => startCheck());
$('tw-check-review').addEventListener('click', e => {
  const row = e.target.closest('.tw-review-row'); if (!row) return;
  document.querySelectorAll('.tw-review-row').forEach(r => r.classList.toggle('on', r === row));
  select(row.dataset.part);
});

$('tw-check-next').addEventListener('click', () => {
  if (S.check.i >= cfg.checks.length) return startCheck();
  S.check.i++; S.check.tries = 0; S.check.solved = false; renderCheck();
});

// ── panel UI ─────────────────────────────────────────────────────────────
const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';

function buildPanel() {
  document.title = cfg.title;
  $('tw-cat').textContent = cfg.category || '';
  $('tw-title').textContent = cfg.title;
  $('tw-badge').textContent = `${cfg.badge || cfg.title} · ${parts.length} parts`;

  const modes = [...(V ? [['video', 'Video']] : []), ...(cfg.challenges?.length ? [['try', 'Try it']] : []), ['explore', 'Explore'], ...(cfg.tour?.length ? [['tour', 'Tour']] : []),
    ...(cfg.tutor ? [['tutor', cfg.tutor.tab || 'Quiz']] : cfg.checks?.length ? [['check', 'Quiz']] : [])];
  $('tw-modes').hidden = modes.length < 2;
  $('tw-modes').innerHTML = modes.map(([m, l]) => `<button class="tw-mode" data-mode="${m}" role="tab">${l}</button>`).join('');
  $('tw-modes').addEventListener('click', e => { const b = e.target.closest('.tw-mode'); if (b) setMode(b.dataset.mode); });

  const list = $('tw-list');
  for (const p of parts) {
    const row = document.createElement('div');
    row.className = 'tw-row'; row.id = 'tw-row-' + p.id; row.style.setProperty('--hue', p.color);
    row.innerHTML = `<button class="tw-el" aria-pressed="false"><span class="tw-dot"></span><span class="tw-name">${esc(p.name)}</span></button>
      <button class="tw-eye" aria-label="Hide ${esc(p.name)}" aria-pressed="false">${EYE}</button>`;
    const [el, eye] = row.querySelectorAll('button');
    el.addEventListener('click', () => { learnerTookOver(); S.selected === p.id ? deselect() : select(p.id); });
    el.addEventListener('mouseenter', () => { if (!S.selected) { S.preview = p.id; applyLook(); } });
    el.addEventListener('mouseleave', () => { if (S.preview === p.id) { S.preview = null; applyLook(); } });
    eye.addEventListener('click', () => {
      const off = !S.hidden.has(p.id);
      off ? S.hidden.add(p.id) : S.hidden.delete(p.id);
      row.classList.toggle('hidden-part', off);
      eye.setAttribute('aria-pressed', off); eye.setAttribute('aria-label', `${off ? 'Show' : 'Hide'} ${p.name}`);
      applyLook();
    });
    list.appendChild(row);
  }

  const acts = $('tw-actions');
  acts.hidden = !(cfg.actions?.length);
  acts.innerHTML = (cfg.actions || []).map(a => `<button class="tw-action" data-id="${a.id}"><svg viewBox="0 0 24 24" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg>${esc(a.label)}</button>`).join('');
  acts.addEventListener('click', e => {
    const b = e.target.closest('.tw-action'); if (!b) return;
    learnerTookOver();
    // A part may be selected (everything else ghosted): the action shows the whole device moving, so clear it first.
    if (S.mode !== 'check' && (S.selected || S.preview)) { deselect(); home(); }
    play(b.dataset.id);
  });

  $('tw-tour-prev').addEventListener('click', () => goTour(S.tour - 1));
  $('tw-tour-steps').addEventListener('click', e => { const b = e.target.closest('.tw-step'); if (b) goTour(+b.dataset.step); });
  $('tw-tour-next').addEventListener('click', () => S.tour === cfg.tour.length - 1 ? setMode('explore') : goTour(S.tour + 1));
  $('tw-scrub').addEventListener('input', e => { learnerTookOver(); setExplode(e.target.value / 100, { fromSlider: true }); });
  $('tw-rot').addEventListener('click', () => setAutoRotate(!controls.autoRotate));
  $('tw-xray').addEventListener('click', () => { S.xray = !S.xray; $('tw-xray').classList.toggle('on', S.xray); $('tw-xray').setAttribute('aria-pressed', S.xray); applyLook(); });
  $('tw-home').addEventListener('click', () => home());
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'Escape' && S.mode !== 'check') deselect();
    if (S.mode === 'tour' && e.key === 'ArrowRight') goTour(S.tour + 1);
    if (S.mode === 'tour' && e.key === 'ArrowLeft') goTour(S.tour - 1);
  });
  if (V) buildVideo();
  if (TU) buildTutor();
  setMode(V ? 'video' : cfg.challenges?.length ? 'try' : 'explore');
  $('tw-try-check').addEventListener('click', () => setMode('check'));
  setAutoRotate(controls.autoRotate);
}

function syncList() {
  for (const p of parts) {
    const on = S.selected === p.id, el = $('tw-row-' + p.id).querySelector('.tw-el');
    el.classList.toggle('on', on); el.setAttribute('aria-pressed', on);
  }
}

function setAutoRotate(on) {
  controls.autoRotate = on;
  $('tw-rot').classList.toggle('on', on); $('tw-rot').setAttribute('aria-pressed', on);
}

function killHint() { if (S.hintGone) return; S.hintGone = true; $('tw-hint').classList.add('gone'); }


// ── narrated video ──────────────────────────────────────────────────────
// The 3D model performs the video, cued to the words of one narration recording. The build inlines
// cfg.video.audio (the narration), .music (a quiet bed) and .sfx.click, and gives each scene its slice of
// the recording (a0..a1 seconds), its caption words with times, and its beats' times (seconds after the
// scene's voice starts). A scene applies `cue`, then each beat merges its own cue in when its word is
// spoken, so whatever the narrator names is what's highlighted. Cue fields:
//   focus: [partId | { part, label } | { node, label }]  highlighted (glow + callout in the part's color);
//          everything else ghosts unless listed in keep: [partId] or ghost: false
//   explode, camera: 'home' | 'wide' | 'stay' (default: frame the focus), view: [x, y, z] camera direction,
//   frame: [...focus-like items] to frame instead of the focus, cut: true (slice the housings open),
//   context: true (a keyboard of switches around this one), spin, nudge: modeId, gauge: true,
//   current: true (the focused parts flicker like current is flowing),
//   action: { id, sync: [[actionT, seconds], ...] }  the action's progress follows the narration,
//   taps: { id, count, every, duration, at }  real-speed presses, each with a click.
// lead/hold (seconds) add silence before/after a scene's narration. Any hands-on interaction pauses
// the video ("learner took over"); Resume re-applies the current beat.
const V = cfg.video?.audio && cfg.video.scenes?.length ? (() => {
  let t = 0;
  const scenes = cfg.video.scenes.map(sc => {
    const s = { ...sc, start: t, beats: sc.beats || [] };
    s.voiceAt = t + (sc.lead ?? 0);
    s.dur = sc.a1 - sc.a0;
    s.end = t = s.voiceAt + s.dur + (sc.hold ?? 0);
    return s;
  });
  const audio = (src, props = {}) => Object.assign(new Audio(src), { preload: 'auto' }, props);
  return {
    scenes, total: t, t: 0, current: -1, beat: -2, cue: null,
    playing: false, started: false, ended: false, interrupted: false, voiceOn: false, tapsDone: new Set(),
    voice: audio(cfg.video.audio),
    music: cfg.video.music ? audio(cfg.video.music, { loop: true, volume: 0 }) : null,
    clicks: cfg.video.sfx?.click ? [0, 1, 2].map(() => audio(cfg.video.sfx.click, { volume: 1 })) : [],
  };
})() : null;
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="7,4 20,12 7,20"/></svg>';
const PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
const sceneAt = t => { let k = 0; V.scenes.forEach((sc, i) => { if (t >= sc.start) k = i; }); return k; };
const vAudio = () => [V.voice, V.music, ...V.clicks].filter(Boolean);

function vPlay() {
  // Called from a click: touching every audio element inside the gesture lets them start later from
  // the animation loop on browsers (Safari) that unlock audio per element.
  for (const a of vAudio()) if (a.paused) { a.play().catch(() => {}); a.pause(); }
  if (V.ended) vSeek(0);
  if (V.interrupted || !V.started) { V.interrupted = false; V.beat = -2; }  // (re)apply the current beat
  V.playing = V.started = true;
  $('tw-resume').hidden = $('tw-endcard').hidden = true;
  $('tw-player').classList.remove('fresh');
  if (V.music) { V.music.currentTime = V.t % (V.music.duration || 1e9); V.music.play().catch(() => {}); }
  killHint(); syncPlayer();
}

function vPause() {
  V.playing = false; V.voiceOn = false; V.tail = null;
  for (const a of vAudio()) a.pause();
  syncPlayer();
}

function vSeek(t) {
  vPause();
  V.t = Math.max(0, Math.min(V.total - 0.05, t));
  V.beat = -2; V.ended = V.interrupted = false; V.tapsDone.clear();
  $('tw-endcard').hidden = $('tw-resume').hidden = true;
}

function learnerTookOver() {
  if (!V || !V.playing || S.mode !== 'video') return;
  V.interrupted = true; vPause();
  S.vfocus = null; applyLook(); clearCallouts();
  $('tw-resume').hidden = false;
}

function finishVideo() {
  V.t = V.total; V.ended = true; vPause();
  // The music outlasts the narration a little, then fades out slowly instead of stopping dead.
  if (V.music) { V.music.play().catch(() => {}); V.tail = performance.now(); }
  clearCallouts();
  $('tw-endcard').hidden = false;
  nudge(null);
}

// Focus items -> { part, nodes, label }.
function focusItems(list) {
  return (list || []).map(it => {
    if (typeof it === 'string') it = { part: it };
    if (it.node) return { part: nodes[it.node]?.part, nodes: [it.node], label: it.label };
    return { part: it.part, nodes: partById[it.part]?.nodes || [], label: it.label };
  }).filter(it => it.part);
}

const mergedCue = (sc, j) => Object.assign({}, sc.cue, ...sc.beats.slice(0, j + 1).map(b => b.cue));

// fresh: arriving by a jump (start, seek, chapter, resume), so 'stay' has nothing to stay with: frame normally.
function applyCue(c, fresh = false, instant = false) {
  S.cue = c; if (V) V.cue = c;
  const ex = c.explode ?? explodeGoal(), items = focusItems(c.focus), ms = k => instant ? 0 : k;
  setAutoRotate(!!c.spin && !REDUCED);
  if (instant) setExplode(ex); else tweenExplode(ex);
  slideParts(c.slide, instant ? 0 : 1300);
  S.selected = S.preview = null; syncList();
  S.vfocus = { items, nodes: new Set(items.flatMap(it => it.nodes)), parts: new Set(items.map(it => it.part)),
    keep: new Set(c.keep || []), dim: new Set(c.dim || []), ghost: c.ghost !== false };
  applyLook();
  describe(items.length ? partById[items[0].part] : null);
  setCut(!!c.cut);
  setContext(!!c.context, instant || fresh);  // after a jump, don't fade the keyboard over a later scene
  gaugePinned = !!c.gauge;
  const g = (cfg.actions || []).find(a => a.gauge);
  if (c.gauge && g && !S.action) showGauge(g, 0);
  if (!c.gauge) $('tw-gauge').hidden = true;
  if (c.nudge) nudge(c.nudge);
  // Camera: wide on the keyboard, home on the whole switch, or framing what's being named.
  if (c.camera === 'wide') frameBox(contextBox(), c.view || homeDir(), ms(1600));
  else if (c.camera !== 'stay' || fresh) {
    const frame = c.frame ? focusItems(c.frame) : items;
    if (c.camera === 'home' || !frame.length) frameBox(boxAt(ex), c.view || homeDir(), ms(c.cameraMs ?? 1300));
    else {
      const box = boxAt(ex, null, frame.flatMap(it => it.nodes)), whole = boxAt(ex);
      // minFrame (the tutor's cues): never frame less than this share of the whole build, so a small piece
      // is shown in its surroundings rather than filling the screen.
      const want = c.minFrame ? whole.getSize(new THREE.Vector3()).length() * c.minFrame : 0, has = box.getSize(new THREE.Vector3()).length();
      if (has < want) box.expandByScalar((want - has) / (2 * Math.sqrt(3)));
      frameBox(box, c.view || partById[frame[0].part].view || null, ms(c.cameraMs ?? 1200), whole);
    }
  }
  renderCallouts(items);
}

// The video's clock: advance, switch scene and beat, keep the voice on its slice, drive actions and taps.
function stepVideo(dt) {
  if (!V || S.mode !== 'video') return;
  V.dt = V.playing ? dt : 0;
  if (V.playing) {
    const cur = V.scenes[V.current];
    // The voice is the clock while it plays; once it stops (including the file ending a hair before the
    // timeline does) real time carries on, so the video always reaches its end.
    if (V.voiceOn && (V.voice.paused || V.voice.ended)) V.voiceOn = false;
    V.t = cur && V.voiceOn ? cur.voiceAt + (V.voice.currentTime - cur.a0) : V.t + dt;
    if (V.t >= V.total) return finishVideo();
  }
  const k = sceneAt(V.t), sc = V.scenes[k], local = V.t - sc.voiceAt;
  if (k !== V.current) { V.current = k; V.beat = -2; renderChapters(); }
  renderCaption(sc, local);
  let j = -1; sc.beats.forEach((b, i) => { if (local >= b.t) j = i; });
  if (V.started && j !== V.beat) { const fresh = V.beat === -2; V.beat = j; applyCue(mergedCue(sc, j), fresh); }

  const inVoice = local >= 0 && local < sc.dur;
  if (V.playing && inVoice && !V.voiceOn) { V.voice.currentTime = sc.a0 + local; V.voice.play().catch(() => {}); V.voiceOn = true; }
  if (V.voiceOn && !inVoice) { V.voice.pause(); V.voiceOn = false; }
  if (V.started && V.cue) driveAction(V.cue, local, k);
  if (V.music && V.playing) V.music.volume = (cfg.video.musicVolume ?? 0.12) * Math.max(0, Math.min(1, V.t / 1.5));

  const pct = V.t / V.total * 100;
  $('tw-vscrub').value = Math.round(pct * 10);
  $('tw-vscrub').style.setProperty('--fill', `${pct}%`);
  $('tw-vtime').textContent = `${clock(V.t)} / ${clock(V.total)}`;
}

// An action whose progress follows the narration (sync points), or real-speed taps with a click each.
function driveAction(c, local, k) {
  let def = null, t = 0;
  if (c.taps) {
    const T = c.taps, start = T.at ?? 0;
    def = actionById[T.id];
    for (let i = 0; i < T.count; i++) {
      const p = (local - start - i * T.every) / T.duration;
      if (p >= 0 && p < 1) t = p;
      const key = `${k}:${i}`, bottom = def?.gauge ? 0.35 : 0.3;
      if (p >= bottom && p < 1.5 && !V.tapsDone.has(key)) {
        V.tapsDone.add(key);
        if (V.playing) { const a = V.clicks[i % V.clicks.length]; if (a) { a.currentTime = 0; a.play().catch(() => {}); } }
      }
    }
    if (t === 0) def = null;
  } else if (c.action?.sync) {
    def = actionById[c.action.id];
    const pts = c.action.sync;
    if (!def || local < pts[0][1]) def = null;
    else {
      t = pts[pts.length - 1][0] + (local - pts[pts.length - 1][1]) / def.duration;  // after the last word: normal speed
      for (let i = 0; i < pts.length - 1; i++) {
        const [a0, s0] = pts[i], [a1, s1] = pts[i + 1];
        if (local <= s1) { t = a0 + (a1 - a0) * (local - s0) / (s1 - s0 || 1); break; }
      }
      if (t >= 1) def = null;
    }
  }
  if (!def) {
    // A press the next beat no longer drives finishes its motion (at double speed) rather than snapping back.
    const A = S.action;
    if (A?.ext && A.t > 0 && A.t < 1) { A.t = Math.min(1, A.t + V.dt * 2 / A.def.duration); return; }
    if (A?.ext) { S.action = null; if (gaugePinned) showGauge(actionById[c.action?.id || c.taps?.id] || {}, 0); }
    return;
  }
  if (!S.action?.ext || S.action.def !== def) S.action = { def, ext: true, t, fired: new Set(), quiet: true };
  S.action.t = t; S.action.quiet = true;  // in the video the narration and gauge say it; no pop-up notes
}

// Captions: the scene's words, filled in as they're spoken; part names underlined in the part's color.
let capFor = null;
function renderCaption(sc, local) {
  const cap = $('tw-vcap');
  if (capFor !== sc) {
    capFor = sc;
    cap.classList.remove('enter'); void cap.offsetWidth; cap.classList.add('enter');  // fade the new scene's words in
    cap.innerHTML = (sc.words || [[sc.say, 0]]).map(([w, t, part]) => {
      const hue = part && partById[part]?.color;
      return `<span data-t="${t}"${hue ? ` class="term" style="--hue:${hue}"` : ''}>${esc(w)}</span>`;
    }).join(' ');
  }
  for (const el of cap.children) el.classList.toggle('said', !V.started || local >= +el.dataset.t);
}

function syncPlayer() {
  $('tw-vplay').innerHTML = V.playing ? PAUSE : PLAY;
  $('tw-vplay').setAttribute('aria-label', V.playing ? 'Pause video' : 'Play video');
}

function renderChapters() {
  if (!V) return;
  $('tw-chapters').innerHTML = V.scenes.map((sc, k) => {
    const on = V.started && k === V.current, first = focusItems(sc.cue?.focus)[0], hue = first ? partById[first.part].color : null;
    return `<button class="tw-chap${on ? ' on' : ''}" data-k="${k}"${on ? ' aria-current="true"' : ''}>
      <span class="tw-chap-dot" style="background:${hue || 'var(--tw-todo)'}"></span>
      <span class="tw-chap-body"><span class="tw-chap-title">${esc(sc.title)}</span></span>
      <span class="tw-chap-time">${clock(sc.start)}</span></button>`;
  }).join('');
}

function seekScene(k) { vSeek(V.scenes[k].start); vPlay(); }

// Before the first play the stage already shows the video's opening shot, so pressing play doesn't pop.
function vPreview() {
  if (!V || V.started || !root || S.mode !== 'video') return;
  V.current = 0; V.beat = -1;
  applyCue(mergedCue(V.scenes[0], -1), true, true);
  setCut(true); renderer.compile(scene, camera); setCut(false);
  setAutoRotate(!REDUCED);  // the keyboard turns slowly until play; play glides the camera to the opening angle
}

// After the video: hold the music for `musicHold` s, then fade it over `musicFade` s.
function stepMusicTail(now) {
  if (!V?.tail || !V.music) return;
  const s = (now - V.tail) / 1000, hold = cfg.video.musicHold ?? 1.5, fade = cfg.video.musicFade ?? 4;
  const u = Math.max(0, Math.min(1, (s - hold) / fade));
  V.music.volume = (cfg.video.musicVolume ?? 0.12) * (1 - u * u * (3 - 2 * u));
  if (u >= 1) { V.music.pause(); V.tail = null; }
}

// Pulse a mode tab to say "go here next" (the video's last scene and its end card point at Explore).
function nudge(mode) {
  if (mode === 'check') mode = QUIZ;  // the video's outro points at the Quiz tab, whichever kind it is
  document.querySelectorAll('.tw-mode').forEach(b => b.classList.toggle('nudge', b.dataset.mode === mode && S.mode !== mode));
}

// ── cutaway: slice the housings open along the plane facing the camera ──
const CUT = new THREE.Plane(), _cn = new THREE.Vector3();
let cutOn = false;
function setCut(on) {
  if (on === cutOn) return;
  cutOn = on;
  const list = new Set(cfg.video?.cutParts || ['upper_housing', 'lower_housing', 'keycap']);
  for (const m of meshes) {
    if (!list.has(m.userData.part)) continue;
    for (const mat of mats(m)) {
      mat.clippingPlanes = on ? [CUT] : null;
      mat.side = on ? THREE.DoubleSide : mat.userData.orig.side;
      mat.needsUpdate = true;
    }
  }
}
function stepCut() {
  if (!cutOn) return;
  _cn.subVectors(controls.target, camera.position).setY(0).normalize();  // points away from the viewer
  CUT.setFromNormalAndCoplanarPoint(_cn, controls.target);
}

// ── context: the switch sits in a small keyboard at the start ──
// Copies of the switch with the legends around A on a QWERTY board, rows staggered like a real one, on one
// shared board (separate copies of the PCB would overlap and flicker). Each copy fades as one solid object:
// a depth-only pre-pass records its front surface, so its insides never show through mid-fade. The keys
// fade first, then the board.
const ctx = { group: null, keys: null, board: null, target: 0, opacity: 0, mats: [] };
const DEPTH_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false });
const PITCH = 19.05;  // mm between key centres on a keyboard
const KEYS = cfg.video?.keyboard || {
  rows: [{ keys: ['Tab', 'Q', 'W', 'E', 'R'], shift: -0.25 }, { keys: ['Caps', 'A', 'S', 'D', 'F'], shift: 0 },
         { keys: ['Shift', 'Z', 'X', 'C', 'V'], shift: 0.5 }],
  home: [1, 1],  // [row, column] of the key this switch is
  legend: { y: 23.5, z: -0.3, size: 7, color: '#2A2C31' },
};
function legendPlane(text) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), L = KEYS.legend;
  g.fillStyle = L.color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `600 ${text.length > 1 ? 88 : 150}px ${getComputedStyle(document.body).fontFamily}`;
  g.fillText(text, 128, 132);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  mat.userData.orig = { opacity: 1 };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(L.size, L.size), mat);
  mesh.rotation.x = -Math.PI / 2; mesh.position.set(0, L.y, L.z);
  return mesh;
}
function setContext(on, instant = false) {
  if (on && !ctx.group && root) {
    ctx.group = new THREE.Group(); holder.add(ctx.group);
    ctx.keys = new THREE.Group(); ctx.group.add(ctx.keys);
    const [hr, hc] = KEYS.home, xs = [];
    KEYS.rows.forEach((row, r) => row.keys.forEach((label, c) => {
      const x = (c - hc + row.shift - KEYS.rows[hr].shift) * PITCH, z = (r - hr) * PITCH;
      xs.push(x);
      if (r === hr && c === hc) return;
      const k = root.clone(true);
      k.position.x += x; k.position.z += z;
      k.getObjectByName('PCB')?.removeFromParent();
      const solid = [];
      k.traverse(o => {
        if (!o.isMesh) return;
        if (!mats(o)[0].userData.orig?.transparent) solid.push(o);
        o.material = mats(o).map(m => {
          const n = m.clone(); n.transparent = true;
          if (n.name === 'Legend') n.visible = false;  // every copy would say "A"
          ctx.mats.push(n); return n;
        });
        if (o.material.length === 1) o.material = o.material[0];
      });
      for (const o of solid) { const d = new THREE.Mesh(o.geometry, DEPTH_ONLY); d.renderOrder = 1; o.add(d); }
      const lp = legendPlane(label); k.add(lp); ctx.mats.push(lp.material);
      ctx.keys.add(k);
    }));
    // One board under the whole block, a hair below the real PCB so they never z-fight.
    const pcb = root.getObjectByName('PCB'), pm = mats(pcb.isMesh ? pcb : pcb.children.find(o => o.isMesh))[0].clone();
    pm.userData.orig = { opacity: 1 };
    const w = Math.max(...xs) - Math.min(...xs) + PITCH + 4, d = KEYS.rows.length * PITCH + 4;
    const board = ctx.board = new THREE.Mesh(new THREE.BoxGeometry(w, 1.6, d), pm);
    board.renderOrder = -1;  // drawn before the keys' depth pre-pass, so fading keys blend over it
    const local = new THREE.Vector3((Math.max(...xs) + Math.min(...xs)) / 2, -0.85, (KEYS.rows.length / 2 - 0.5 - hr) * PITCH);
    board.position.copy(root.position).add(local);
    ctx.group.add(board);
    renderer.compile(scene, camera);  // build the shaders now, not on the first visible frame
  }
  ctx.target = on ? 1 : 0;
  if (instant) ctx.opacity = ctx.target;
}
function stepContext(dt) {
  if (!ctx.group) return;
  if (ctx.opacity !== ctx.target) {
    const step = dt / (cfg.video?.contextFade ?? 1.2);
    ctx.opacity = Math.abs(ctx.target - ctx.opacity) <= step ? ctx.target : ctx.opacity + Math.sign(ctx.target - ctx.opacity) * step;
  }
  const ease = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  const keys = ease((ctx.opacity - 0.3) / 0.7), board = ease(ctx.opacity / 0.3);  // keys first, then the board
  ctx.group.visible = board > 0.005;
  ctx.keys.visible = keys > 0.005;
  for (const m of ctx.mats) m.opacity = keys * (m.userData.orig?.opacity ?? 1);
  const bm = ctx.board.material, fading = board < 1;
  bm.opacity = board;
  if (bm.transparent !== fading) { bm.transparent = fading; bm.needsUpdate = true; }
}
function contextBox() {
  return ctx.group ? boxAt(0).union(new THREE.Box3().setFromObject(ctx.group)) : boxAt(0);
}

// ── callouts: a label with a leader line on each highlighted piece; the pieces glow in their part color ──
const _cb = new THREE.Box3(), _cv = new THREE.Vector3();
// Labels persist across beats: a new one fades in where it belongs, a dropped one fades out, and all of
// them glide (eased) to their spots, so nothing pops or jumps as parts move or labels are added.
let callouts = [], leaving = [];
const SVGNS = 'http://www.w3.org/2000/svg';
function clearCallouts() { callouts = []; leaving = []; $('tw-callouts').innerHTML = '<svg></svg>'; if (TU) TU.tagNotes = {}; }
function renderCallouts(items) {
  const box = $('tw-callouts'), svg = box.querySelector('svg') || box.appendChild(document.createElementNS(SVGNS, 'svg'));
  const keyOf = it => it.nodes.join('+') + '|' + (it.label || '');
  const want = items.map(keyOf);
  for (const c of callouts) {
    if (want.includes(c.key)) continue;
    // A dropped label keeps riding on its piece while it fades and shrinks away, so it never freezes mid-air.
    for (const el of [c.dot, c.tag, c.path]) el.classList.add('out');
    leaving.push(c);
    setTimeout(() => { for (const el of [c.dot, c.tag, c.path]) el.remove(); leaving = leaving.filter(l => l !== c); }, 650);
  }
  callouts = items.map(it => callouts.find(c => c.key === keyOf(it)) || (() => {
    const p = partById[it.part];
    const dot = Object.assign(document.createElement('span'), { className: 'tw-callout-dot pending' });
    const tag = Object.assign(document.createElement('span'), { className: 'tw-callout-tag pending', innerHTML: `<i></i>${esc(it.label || p.name)}` });
    const path = document.createElementNS(SVGNS, 'path');
    path.setAttribute('class', 'pending'); path.style.stroke = p.color;
    dot.style.setProperty('--hue', p.color); tag.style.setProperty('--hue', p.color);
    svg.appendChild(path); box.append(dot, tag);
    return { key: keyOf(it), it, dot, tag, path, lx: null, ly: null };
  })());
}
function stepCallouts(now, dt = 0.016) {
  const show = callouts.length && root && (S.mode === 'video' ? V?.started && !V.ended && !V.interrupted : S.mode === 'tutor');
  $('tw-callouts').hidden = !show;
  if (!show) return;
  const w = stage.clientWidth, h = stage.clientHeight, sr = safeRect();
  // Where each piece is on screen, then label slots: stacked top to bottom in the order of the pieces.
  // In the tutor the dot sits on a visible point of the piece itself (the middle of a part's box can be empty
  // space, like between the two contact leaves); the video keeps its approved box-centre anchors.
  const spots = callouts.map(c => {
    const a = S.mode === 'tutor' ? surfaceAnchor(c, now) : null;
    if (a) _cv.copy(a);
    else { _cb.makeEmpty(); for (const name of c.it.nodes) if (nodes[name]) _cb.expandByObject(nodes[name].obj); _cb.getCenter(_cv); }
    _cv.project(camera);
    return { c, x: (_cv.x + 1) / 2 * w, y: (1 - _cv.y) / 2 * h };
  });
  // One side for all labels; the left while a question card covers the right of the stage.
  // Labels that are already up keep their side, so adding one never sends the whole stack across the screen.
  const placedSide = callouts.find(c => c.lx !== null && c.right !== undefined);
  const right = !(S.mode === 'tutor' && TU?.card) && (placedSide ? placedSide.right : spots.reduce((a, s) => a + s.x, 0) / spots.length < w * 0.55);
  const order = [...spots].sort((a, b) => a.y - b.y);
  let floor = sr.y0 + 18, prevH = 34;
  const offX = Math.min(150, w * 0.2);
  for (const s of order) {
    const th = s.c.tag.offsetHeight || 34;  // a label with a handwritten note under it is taller
    floor += Math.max(0, (th - 34) / 2 + (prevH - 34) / 2);
    s.ty = Math.max(floor, s.y - Math.min(80, h * 0.12));
    // A label still fading out keeps its spot until it's gone: aim new and moving labels past it, so they glide
    // into free space instead of sliding underneath it.
    const tw = s.c.tag.offsetWidth || 120, tx = s.x + (right ? 1 : -1) * offX;
    const x0 = right ? tx : tx - tw, x1 = right ? tx + tw : tx;
    for (let guard = 0; guard < 8; guard++) {
      const L = leaving.find(l => l.lx !== null && Math.abs(s.ty - l.ly) < (th + (l.tag.offsetHeight || 34)) / 2 + 8 &&
        x0 < (l.right ? l.lx + (l.tag.offsetWidth || 120) : l.lx) && x1 > (l.right ? l.lx : l.lx - (l.tag.offsetWidth || 120)));
      if (!L) break;
      s.ty = L.ly + ((L.tag.offsetHeight || 34) + th) / 2 + 8;
    }
    floor = s.ty + 44; prevH = th;
  }
  const lift = Math.max(0, order[order.length - 1].ty - (sr.y1 - 18));  // keep the stack inside the safe area
  const ease = REDUCED ? 1 : Math.min(1, dt * 7);
  for (const s of spots) {
    const c = s.c, tx = s.x + (right ? 1 : -1) * Math.min(150, w * 0.2), ty = s.ty - lift;
    if (c.lx === null) { c.lx = tx; c.ly = ty; } else { c.lx += (tx - c.lx) * ease; c.ly += (ty - c.ly) * ease; }
    c.right = right; c.sx = s.x; c.sy = s.y; c.ty = ty;
    c.dot.style.transform = `translate(${s.x}px, ${s.y}px) scale(var(--tw-pop))`;
    if (c.dot.classList.contains('pending')) requestAnimationFrame(() => [c.dot, c.tag, c.path].forEach(el => el.classList.remove('pending')));
  }
  for (const c of leaving) {  // fading out: the dot and leader follow the piece; the label stays where it was
    _cb.makeEmpty(); for (const name of c.it.nodes) if (nodes[name]) _cb.expandByObject(nodes[name].obj);
    _cb.getCenter(_cv).project(camera);
    c.sx = (_cv.x + 1) / 2 * w; c.sy = (1 - _cv.y) / 2 * h;
    c.dot.style.transform = `translate(${c.sx}px, ${c.sy}px) scale(var(--tw-pop))`;
  }
  // No label ever covers another: a last check against each label's real box. Fading labels hold still; any label
  // that would still touch one (or another label) is moved clear, down, or up when that runs off the stage.
  const boxes = [...leaving, ...callouts].filter(c => c.lx !== null).map(c => {
    const tw = c.tag.offsetWidth || 120, th = c.tag.offsetHeight || 34;
    return { c, x0: c.right ? c.lx : c.lx - tw, x1: c.right ? c.lx + tw : c.lx, h: th, y: c.ly, rank: leaving.includes(c) ? c.ly : c.ty };
  });
  // Fading labels first (they hold still), then the rest in the order of where they're heading, so a label
  // gliding up past another is never held back behind it (which froze stacks in the wrong order).
  boxes.sort((a, b) => (leaving.includes(b.c) - leaving.includes(a.c)) || a.rank - b.rank);
  const placed = [], GAP = 8;
  for (const b of boxes) {
    for (let guard = 0; guard < 12; guard++) {
      const hit = placed.find(p => b.x0 < p.x1 && b.x1 > p.x0 && Math.abs(b.y - p.y) < (b.h + p.h) / 2 + GAP);
      if (!hit) break;
      const down = hit.y + (hit.h + b.h) / 2 + GAP, up = hit.y - (hit.h + b.h) / 2 - GAP;
      b.y = down + b.h / 2 <= h - 8 ? down : up;
    }
    placed.push(b);
    b.c.ly = b.y;
  }
  for (const c of [...callouts, ...leaving]) {
    if (c.lx === null) continue;
    c.tag.style.transform = `translate(${c.lx}px, ${c.ly}px) translate(${c.right ? '0' : '-100%'}, -50%) scale(var(--tw-pop))`;
    c.path.setAttribute('d', `M${c.sx},${c.sy} L${c.lx},${c.ly}`);
  }
  // Glow: a slow pulse in each part's color; a fast flicker while current is flowing.
  const fast = S.cue?.current;
  const k = REDUCED ? 0.16 : fast ? 0.12 + 0.16 * Math.abs(Math.sin(now / 70)) : 0.1 + 0.12 * (0.5 + 0.5 * Math.sin(now / 280));
  const byNode = new Map(callouts.flatMap(c => c.it.nodes.map(n => [n, partById[c.it.part]._color])));
  for (const m of meshes) { const col = byNode.get(m.userData.node); if (col) for (const mat of mats(m)) mat.emissive.copy(col).multiplyScalar(k); }
}

// A callout's anchor on the piece's surface: of a spread of points sampled from its meshes, the one nearest the
// middle of the piece on screen that the camera can actually see (see-through and cut-away parts don't hide it).
// Chosen again a few times a second as things move; in between it rides along with the mesh.
const _ray = new THREE.Raycaster(), _rv = new THREE.Vector3(), _rc = new THREE.Vector3(), _anch = new THREE.Vector3();
function surfaceAnchor(c, now) {
  if (!c.cands) {
    const own = meshes.filter(m => c.it.nodes.includes(m.userData.node));
    const total = own.reduce((s, m) => s + (m.geometry.attributes.position?.count || 0), 0);
    const stride = Math.max(1, Math.floor(total / 60));
    c.cands = [];
    for (const m of own) {
      const pos = m.geometry.attributes.position; if (!pos) continue;
      for (let i = 0; i < pos.count; i += stride) c.cands.push({ mesh: m, local: new THREE.Vector3().fromBufferAttribute(pos, i) });
    }
    c.own = new Set(own);
  }
  if (!c.cands.length) return null;
  if (!c.anchor || now - (c.anchorAt || 0) > 250) { c.anchor = pickAnchor(c) || c.anchor; c.anchorAt = now; }
  return c.anchor && c.anchor.mesh.localToWorld(_anch.copy(c.anchor.local));
}
function pickAnchor(c) {
  _cb.makeEmpty();
  for (const m of c.own) _cb.expandByObject(m);
  const centre = _cb.getCenter(_rc).clone().project(camera);
  const scored = c.cands.map(k => {
    const p = k.mesh.localToWorld(_rv.copy(k.local)).clone(), s = p.clone().project(camera);
    return { k, p, d: Math.hypot(s.x - centre.x, (s.y - centre.y) / (camera.aspect || 1)) };
  }).sort((a, b) => a.d - b.d);
  const cutList = new Set(cfg.video?.cutParts || ['upper_housing', 'lower_housing', 'keycap']);
  const blocks = m => m.visible && !c.own.has(m) && !(cutOn && cutList.has(m.userData.part)) && mats(m).some(x => x.opacity >= 0.5);
  for (const { k, p } of scored.slice(0, 14)) {
    const dir = p.clone().sub(camera.position), dist = dir.length();
    _ray.set(camera.position, dir.normalize()); _ray.far = dist - 1e-4 * dist;
    if (!_ray.intersectObjects(meshes, false).some(hit => blocks(hit.object))) return k;
  }
  return scored[0]?.k;
}

function buildVideo() {
  $('tw-vlen').textContent = clock(V.total);
  $('tw-vticks').innerHTML = V.scenes.slice(1).map(sc => `<i style="left:${sc.start / V.total * 100}%"></i>`).join('');
  $('tw-player').classList.add('fresh');
  const toggle = () => V.playing ? vPause() : vPlay();
  $('tw-vplay').addEventListener('click', toggle);
  $('tw-resume').addEventListener('click', vPlay);
  $('tw-vscrub').addEventListener('input', e => {
    const was = V.playing || !V.started;
    vSeek(e.target.value / 1000 * V.total);
    if (was) vPlay(); else stepVideo(0);
  });
  $('tw-chapters').addEventListener('click', e => { const b = e.target.closest('.tw-chap'); if (b) seekScene(+b.dataset.k); });
  $('tw-end-explore').addEventListener('click', () => setMode('explore'));
  $('tw-end-quiz').addEventListener('click', () => setMode(QUIZ));
  $('tw-end-replay').addEventListener('click', () => { vSeek(0); vPlay(); });
  document.addEventListener('keydown', e => {
    if (S.mode === 'video' && e.key === ' ' && !['INPUT', 'BUTTON'].includes(e.target.tagName)) { e.preventDefault(); toggle(); }
  });
  syncPlayer(); renderChapters();
}

// ── tutor: a voice agent that quizzes the learner and drives the model ──
// cfg.tutor (built from devices/<device>/tutor.json with --tutor) = { agentId, tab, sdk, intro, pieces:
// [{ id, node, label, aliases, view, cut }] }. The agent runs on ElevenLabs Agents (scripts/tutor_agent.py
// sets up its prompt, voice and tools). While it talks it calls the client tools below, which reuse the
// video's cues (focus + callouts, explode, cutaway, camera, press); the page tells it what the learner clicks.
const TU = cfg.tutor ? {
  conv: null, status: 'idle', mode: 'connecting', finding: null, current: 0, results: [], muted: false, typed: false,
  log: [], clicks: [], asked: new Set(), tagNotes: {},
  reply: null, cps: 14,  // the reply being spoken (its text and the moves waiting for their words); speaking pace, chars/s
} : null;
function quizzing() { return S.mode === 'check' || (S.mode === 'tutor' && !!TU?.finding); }
const TUTOR_SDK = 'https://cdn.jsdelivr.net/npm/@elevenlabs/client@1.37.1/+esm';

// Names the agent may use for things on the model: part ids and names, named pieces (cfg.tutor.pieces), and
// the video's caption terms ("gold leaves" -> contacts). Matching ignores case, spaces, "the" and plurals.
const normName = s => String(s ?? '').toLowerCase().replace(/^\s*the\s+/, '').replace(/[^a-z0-9]/g, '');
const tutorNames = (() => {
  if (!TU) return null;
  const m = new Map(), add = (name, item) => { const k = normName(name); if (k && !m.has(k)) m.set(k, item); };
  for (const pc of cfg.tutor.pieces || []) {
    const it = { node: pc.node, part: pc.part, label: pc.label, view: pc.view, cut: pc.cut, frame: pc.frame };
    for (const n of [pc.id, pc.label, ...(pc.aliases || [])]) add(n, it);
  }
  for (const p of parts) for (const n of [p.id, p.name]) add(n, { part: p.id });
  for (const [pid, phrases] of Object.entries(cfg.video?.terms || {})) for (const ph of phrases) add(ph, { part: pid });
  return m;
})();
function resolveNames(list) {
  const names = (Array.isArray(list) ? list : String(list ?? '').split(/,|;|\band\b|\+/)).map(s => String(s).trim()).filter(Boolean);
  const items = [], unknown = [];
  for (const n of names) {
    const k = normName(n), it = tutorNames.get(k) || tutorNames.get(k.replace(/e?s$/, '')) || tutorNames.get(k + 's');
    if (it && !items.includes(it)) items.push(it); else if (!it) unknown.push(n);
  }
  return { items, unknown };
}
const itemName = it => it.label || partById[it.part || nodes[it.node]?.part]?.name || it.node;
const tutorVocab = () => [...parts.map(p => p.id), ...(cfg.tutor.pieces || []).map(pc => pc.id)].join(', ');
const toNum = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const toBool = v => v === true || /^(true|yes|1|on)$/i.test(String(v ?? ''));
const clamp01 = v => Math.max(0, Math.min(1, v));

// A tutor cue is a video cue: whatever isn't given carries over from what's on screen now.
function tutorCue(c) {
  // While a question is open the learner is looking for a part: highlight without ghosting the rest.
  // A press held part-way keeps its gauge up (unless the force graph is showing it).
  applyCue({ focus: [], explode: explodeGoal(), minFrame: cfg.tutor.minFrame ?? 0.3, ...(TU.finding ? { ghost: false } : {}),
    ...(S.action?.hold && !TU.graph ? { gauge: true } : {}), ...c });
}
const tutorActionId = () => cfg.tutor.action || cfg.actions?.[0]?.id;
const hasPulls = () => Object.keys(S.pull).length > 0;
// Put the switch back together (if it isn't) and then do something with it.
function assembled(go) {
  if (explodeGoal() > 0.05 || hasPulls()) { clearPulls(800); tutorCue({ focus: focusNow(), explode: 0, cut: !!S.cue?.cut }); setTimeout(go, REDUCED ? 0 : 950); }
  else go();
}
const focusNow = () => (S.cue?.focus || []);

// Camera directions the tutor can ask for by name (glTF axes: Y up, +Z towards the default viewer).
const VIEWS = { front: [0.25, 0.35, 1], back: [-0.25, 0.35, -1], left: [-1, 0.3, 0.12], right: [1, 0.3, 0.12],
  side: [-1, 0.3, -0.12], top: [0.12, 1, 0.3], below: [0.5, -0.85, 0.9], angle: null };
const asFocus = it => it.node ? { node: it.node, label: it.label } : { part: it.part, label: it.label };
const partOfItem = it => it.part || nodes[it.node]?.part || cfg.parts.find(p => (p.nodes || []).includes(it.node))?.id;
const isBlank = v => v === undefined || v === null || v === '';

// Each tool takes the agent's parameters (an object) and returns a short sentence (the agent doesn't wait for it).
const tutorTools = {
  show_parts({ parts: names, view, explode, cutaway } = {}) {
    const { items, unknown } = resolveNames(names);
    if (!items.length) return `Nothing shown: unknown name ${unknown.join(', ')}. Use one of: ${tutorVocab()}.`;
    let ex = isBlank(explode) ? null : clamp01(toNum(explode, 0));
    let cut = isBlank(cutaway) ? null : toBool(cutaway);
    if (cut) ex = 0;                                   // a cutaway only makes sense on the assembled switch
    if (ex === null) ex = explodeGoal();
    if (cut === null) cut = ex < 0.1 && !Object.keys(S.pull).length && items.some(it => it.cut || (cfg.tutor.inside || []).includes(it.part));
    const dir = VIEWS[String(view ?? '').toLowerCase()] || items.find(it => it.view)?.view;
    // A piece can ask to be framed with its neighbours (the leg with the contacts it holds apart).
    const framed = [...new Set([...items, ...items.flatMap(it => it.frame ? resolveNames(it.frame).items : [])])];
    clearMarks(); endChallenge();
    tutorCue({ focus: items.map(asFocus), frame: framed.map(asFocus), explode: ex, cut, ...(dir ? { view: dir } : {}) });
    pulseItems(items);
    TU.lastShow = performance.now();
    // Showing the answer to the open question (after it's found, or to reveal it) closes the question.
    const ans = tutorAnswer();
    if (ans && items.length <= 2 && items.some(it => partOfItem(it) === ans)) closeQuestion();
    return `Showing ${items.map(itemName).join(', ')}${cut ? ' with the housing cut open' : ''}.` + (unknown.length ? ` Unknown: ${unknown.join(', ')}.` : '');
  },
  // Lift parts out of the assembled switch on their own. Parts stacked further out the same way (the housing and
  // keycap above the spring) lift with them, so the pulled part comes free instead of passing through them.
  pull_out({ parts: names, amount } = {}) {
    const { items, unknown } = resolveNames(names);
    const pids = [...new Set(items.map(partOfItem).filter(Boolean))];
    if (!pids.length) return `Nothing pulled out: unknown name ${unknown.join(', ')}.`;
    const a = clamp01(toNum(amount, 0.8)), map = {};
    for (const pid of pids) {
      const off = new THREE.Vector3(...(partById[pid].explode || [0, 0, 0])), len = off.length();
      if (!len) continue;
      map[pid] = Math.max(map[pid] ?? 0, a);
      const dir = off.clone().divideScalar(len);
      for (const q of parts) if (q.id !== pid && new THREE.Vector3(...(q.explode || [0, 0, 0])).dot(dir) >= len - 1e-6) map[q.id] = Math.max(map[q.id] ?? 0, a);
    }
    for (const pid of Object.keys(S.pull)) if (!(pid in map)) map[pid] = 0;  // anything pulled before goes back
    clearMarks(); endChallenge(); releasePress();
    pullParts(map);
    const shown = items.filter(it => pids.includes(partOfItem(it)));
    tutorCue({ focus: shown.map(asFocus), explode: 0, cut: false });
    pulseItems(shown);
    TU.lastShow = performance.now();
    return a < 0.05 ? 'Put back.' : `Pulled out ${shown.map(itemName).join(', ')}.`;
  },
  take_apart({ amount } = {}) {
    const ex = clamp01(toNum(amount, 0.7));
    clearPulls(); clearMarks(); endChallenge(); releasePress();
    TU.lastShow = performance.now();
    tutorCue({ focus: focusNow(), explode: ex, cut: false, ...(focusNow().length ? {} : { camera: 'home' }) });
    return ex < 0.05 ? 'The switch is put back together.' : `The switch is taken apart (${Math.round(ex * 100)}%).`;
  },
  // stop_at (mm): press down to that point and hold it there (to ask what happens next); the next press_key
  // carries on from there to the bottom and back up.
  press_key({ speed, times, stop_at } = {}) {
    const id = tutorActionId(), def = actionById[id];
    if (!def) return 'This model has no press animation.';
    TU.lastShow = performance.now();
    if (TU.challenge) endChallenge();
    const stopMm = isBlank(stop_at) ? null : toNum(stop_at, null);
    if (stopMm !== null && def.readout) {
      const mm = Math.max(0, Math.min(def.gauge?.max ?? 4, stopMm));
      assembled(() => animatePress(travelT(def, mm), 1700));
      return `Pressing the key down to ${mm} mm and holding it there.`;
    }
    if (S.action?.hold) {
      const from = S.action.t;
      animatePress(1, Math.max(700, (1 - from) * def.duration * (cfg.tutor.slow ?? 1.5) * 1000), releasePress);
      return 'Carrying on with the press from where it was held.';
    }
    const real = /real|fast|quick|full/i.test(String(speed ?? '')), n = Math.max(1, Math.min(5, Math.round(toNum(times, real ? 3 : 1))));
    assembled(() => real ? tutorTaps(id, n) : tutorSlowPress(id, n));
    return real ? `Pressing the key ${n} time${n > 1 ? 's' : ''} at real speed.` : `Pressing the key slowly${def.gauge ? '; a gauge shows travel and force' : ''}.`;
  },
  // An arrow drawn on the model: from a part in a direction (motion, force), or from one part to another (current).
  draw_arrow({ part, to, direction, label, moving } = {}) {
    const a = resolveNames([part]).items[0];
    if (!a) return `No arrow: unknown name ${part}.`;
    const b = isBlank(to) ? null : resolveNames([to]).items[0];
    const dir = DIRS[String(direction ?? '').toLowerCase()] || (b ? null : DIRS.up);
    addArrow({ a, b, dir, label: isBlank(label) ? '' : String(label).slice(0, 40), moving: toBool(moving) });
    TU.lastShow = performance.now();
    return `Drew an arrow ${b ? `from the ${itemName(a)} to the ${itemName(b)}` : `${direction || 'up'} from the ${itemName(a)}`}.`;
  },
  show_graph({ show } = {}) {
    const on = isBlank(show) ? true : toBool(show);
    setGraph(on);
    TU.lastShow = performance.now();
    return on ? 'The force graph is showing; it follows the key as it moves.' : 'Graph hidden.';
  },
  show_card({ question, options, answer, kind } = {}) {
    const k = /predict/i.test(kind) ? 'predict' : /true|false/i.test(kind) ? 'true_false' : 'check';
    let opts = Array.isArray(options) ? options : String(options ?? '').split(/\s*[|;\n]\s*/);
    opts = opts.map(o => String(o).trim()).filter(Boolean).slice(0, 4);
    if (k === 'true_false' && opts.length < 2) opts = ['True', 'False'];
    if (!question || opts.length < 2) return 'No card: it needs a question and two to four options.';
    showCard({ question: String(question), opts, answer: isBlank(answer) ? null : String(answer), kind: k });
    return 'The card is showing; the learner will tap an answer or say it, and you will be told which.';
  },
  start_challenge({ kind, prompt } = {}) {
    const k = /assembl|build|order|put/i.test(kind) ? 'assemble' : 'press';
    startChallenge(k, isBlank(prompt) ? null : String(prompt));
    TU.lastShow = performance.now();
    return k === 'assemble' ? 'The learner is rebuilding the switch; you will be told when they finish.'
      : 'The learner is pressing the key with a slider; you will be told where they stopped.';
  },
  show_keyboard() {
    clearPulls(); clearMarks(); endChallenge(); releasePress(); hideCard();
    tutorCue({ focus: [], explode: 0, cut: false, context: true, camera: 'wide', view: [0.3, 0.9, 1] });
    TU.lastShow = performance.now();
    return 'Showing the switch in a keyboard, among its neighbours.';
  },
  // Handwriting on the screen: under a part's label (the part is highlighted if it isn't already), or on the stage.
  write_note({ text, part } = {}) {
    const note = String(text ?? '').trim().slice(0, 80);
    if (!note) return 'Nothing written.';
    const it = isBlank(part) ? null : resolveNames([part]).items[0];
    TU.lastShow = performance.now();
    if (!it) { boardNote(note); return 'Written on the screen.'; }
    const pid = partOfItem(it);
    const has = () => callouts.find(c => it.node ? c.it.nodes.includes(it.node) && c.it.nodes.length === 1 : c.it.part === pid);
    if (!has()) tutorCue({ ...(S.cue || {}), focus: [...focusNow(), asFocus(it)], camera: 'stay' });
    const c = has();
    if (!c) { boardNote(note); return 'Written on the screen.'; }
    c.tag.querySelector('.tw-note')?.remove();
    const em = Object.assign(document.createElement('em'), { className: 'tw-note', textContent: note });
    em.style.setProperty('--dur', `${Math.min(2.2, 0.35 + note.length * 0.045)}s`);
    c.tag.appendChild(em);
    return `Wrote "${note}" by the ${itemName(it)}.`;
  },
  reset_view() {
    clearPulls(); clearMarks(); endChallenge(); releasePress(); hideCard(); setGraph(false);
    tutorCue({ focus: [], explode: 0, cut: false, camera: 'home' });
    return 'Showing the whole switch, assembled.';
  },
  ask_learner_to_find({ question_number, question } = {}) {
    const n = Math.max(1, Math.round(toNum(question_number, TU.results.filter(Boolean).length + 1)));
    if (TU.finding?.n === n) return 'ok';
    TU.finding = { n, question: String(question || cfg.checks?.[n - 1]?.prompt || 'Find the part') };
    TU.current = n; TU.asked.add(n);
    renderTutorQuiz(); hideTip();
    // Like the Quiz: every question starts from the whole switch, opened up, nothing highlighted. A reply's tool
    // calls all arrive as it starts, so if this same reply just showed something ("You got it, the spring...
    // next question"), keep that on screen until the tutor stops talking, then open the overview.
    // Moves are timed to their words, so the question's view opens the moment the question is asked. (Typed chats,
    // paced only roughly, still keep a just-shown answer up until the reply has been read.)
    if (TU.typed && performance.now() - (TU.lastShow || 0) < 3000) {
      TU.pendingOverview = true;
      clearTimeout(TU.overviewTimer);
      TU.overviewTimer = setTimeout(() => tutorOverview('after the reply that asked it'), 4500);
    } else tutorOverview();
    return 'The learner can now click a part on the model; you will be told what they clicked. They may answer out loud instead.';
  },
  record_answer({ question_number, correct } = {}) {
    const n = Math.max(1, Math.round(toNum(question_number, TU.current || 1)));
    if (TU.results[n - 1] === undefined) TU.results[n - 1] = toBool(correct) ? 'ok' : 'no';  // the first answer is the score
    TU.current = n;
    if (toBool(correct)) TU.finding = null;  // a wrong answer leaves the question open for another try
    renderTutorQuiz();
    const right = TU.results.filter(r => r === 'ok').length, done = TU.results.filter(Boolean).length, total = cfg.checks?.length || done;
    return `Recorded. ${right} of ${done} right so far` + (done >= total ? '; that was the last question.' : '.');
  },
};

// The open question's answer, when it's one of the lesson's own quiz questions.
const tutorAnswer = () => TU?.finding ? cfg.checks?.[TU.finding.n - 1]?.answer : null;
function tutorOverview(why = 'question opened') {
  clearTimeout(TU.overviewTimer); TU.pendingOverview = false;
  if (S.mode !== 'tutor') return;
  syncLog({ kind: 'reset', name: 'question overview', why });
  clearPulls(); clearMarks(); endChallenge(); releasePress(); hideCard(); setGraph(false);
  tutorCue({ focus: [], explode: cfg.checkExplode ?? 0.6, cut: false, camera: 'home' });
}

// Notes written on the stage itself (no part): up to three, newest last; they fade when the shot changes.
function boardNote(text) {
  const box = $('tw-bnotes'), el = Object.assign(document.createElement('div'), { className: 'tw-bnote', textContent: text });
  el.style.setProperty('--dur', `${Math.min(2.4, 0.4 + text.length * 0.05)}s`);
  box.appendChild(el);
  while (box.children.length > 3) box.firstElementChild.remove();
}
function clearBoardNotes() {
  for (const el of $('tw-bnotes').children) { el.classList.add('out'); setTimeout(() => el.remove(), 400); }
}
function closeQuestion() { if (!TU.finding) return; TU.finding = null; renderTutorQuiz(); }

// Marks are tied to the shot they were made in: notes on the stage and arrows go when the tutor shows something
// else. A question card goes too, once the reply that put it up is over (the learner has had their go).
function clearMarks() {
  clearBoardNotes(); clearArrows();
  if (TU.card && TU.card.reply !== TU.reply) hideCard();
}

// ── following what the tutor says: every part it names is labelled as it says it ──
// The tutor's own moves set up the shot; on top of that, anything it names that isn't already highlighted is added
// (with its label), so the screen always shows what's being talked about even when it forgets to point. Naming
// three or more parts on the closed switch opens it up so they can all be seen. Labels added this way last until
// the next reply's.
function autoShow(items) {
  if (S.mode !== 'tutor' || TU.challenge || cfg.tutor.autoLabel === false) return;
  const rid = TU.reply?.id;
  const nodesOf = f => f.node ? [f.node] : partById[f.part]?.nodes || [];
  const cur = focusNow().filter(f => !f.auto || f.auto === rid), have = new Set(cur.flatMap(nodesOf)), add = [];
  for (const it of items) {
    const f = { ...asFocus(it), auto: rid };
    if (!nodesOf(f).length || nodesOf(f).every(n => have.has(n))) continue;
    add.push(f); nodesOf(f).forEach(n => have.add(n));
  }
  if (!add.length && cur.length === focusNow().length) return;
  let focus = [...cur, ...add];
  if (focus.length > 6) focus = focus.slice(-6);
  const named = new Set(focus.map(f => f.part || nodes[f.node]?.part));
  const open = named.size >= 3 && explodeGoal() < 0.3 && !S.cue?.cut && !hasPulls() && !S.action && !S.cue?.context;
  tutorCue({ ...(S.cue || {}), focus, frame: undefined, ...(open ? { explode: 0.6, camera: 'home' } : { camera: 'stay' }) });
}

// ── a press held part-way, or driven by hand ──
// The press action's progress t is set directly (an "external" action, as in the video); travelT finds the t on
// the way down where the travel readout shows a given number of millimetres.
function travelT(def, mm) {
  const keys = def.readout?.keys; if (!keys) return 0;
  const peak = keys.reduce((b, k) => k[1] > b[1] ? k : b, keys[0])[0];
  let best = 0, bd = Infinity;
  for (let i = 0; i <= 240; i++) { const t = peak * i / 240, d = Math.abs(evalKeys(keys, t) - mm); if (d < bd) { bd = d; best = t; } }
  return best;
}
function holdPress(t) {
  const def = actionById[tutorActionId()]; if (!def) return;
  if (!S.action?.ext || S.action.def !== def) S.action = { def, ext: true, t: 0, fired: new Set(), quiet: true };
  S.action.t = t; S.action.hold = true;
  gaugePinned = !!def.gauge && !TU.graph;
  if (gaugePinned) $('tw-gauge').hidden = false;
}
function animatePress(to, ms, then) {
  TU.pressAnim = { from: S.action?.ext ? S.action.t : 0, to, start: performance.now(), ms: REDUCED ? 1 : ms, then };
}
function stepPressAnim(now) {
  const P = TU.pressAnim; if (!P) return;
  const u = Math.min(1, (now - P.start) / P.ms), e = u * u * (3 - 2 * u);
  holdPress(P.from + (P.to - P.from) * e);
  if (u >= 1) { TU.pressAnim = null; P.then?.(); }
}
function releasePress() {
  TU.pressAnim = null;
  if (S.action?.ext) S.action = null;
  gaugePinned = false; $('tw-gauge').hidden = true;
}
// Where the press is now (0..1 of the action), whichever way it's being driven.
function actionT(now) {
  const A = S.action; if (!A) return null;
  return A.ext ? A.t : Math.min(1, (now - A.start) / (A.dur * 1000));
}

// ── arrows on the model ──
const DIRS = { up: [0, 1, 0], down: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0], forward: [0, 0, 1], back: [0, 0, -1], in: [0, 0, -1], out: [0, 0, 1] };
const SVGNS2 = 'http://www.w3.org/2000/svg';
function addArrow({ a, b, dir, label, moving }) {
  TU.arrows ||= [];
  // Light part colours (gold, sky) are hard to read on the light stage: shafts and words are drawn darker.
  const hue = partById[partOfItem(a)]?.color || 'var(--tw-accent)', color = `color-mix(in srgb, ${hue} 78%, #1d1d1f)`, ink = `color-mix(in srgb, ${hue} 50%, #1d1d1f)`;
  const g = document.createElementNS(SVGNS2, 'g'), shaft = document.createElementNS(SVGNS2, 'path'), head = document.createElementNS(SVGNS2, 'path');
  shaft.setAttribute('class', `shaft${moving ? ' moving' : ''}`); shaft.setAttribute('pathLength', '1'); shaft.style.stroke = color;
  head.setAttribute('class', 'head'); head.style.fill = color;
  g.append(shaft, head);
  let text = null;
  if (label) { text = document.createElementNS(SVGNS2, 'text'); text.textContent = label; text.style.fill = ink; g.append(text); }
  $('tw-arrows').append(g);
  TU.arrows.push({ a, b, dir, g, shaft, head, text });
  while (TU.arrows.length > 3) TU.arrows.shift().g.remove();
}
function clearArrows() {
  for (const ar of TU.arrows || []) { ar.g.classList.add('out'); setTimeout(() => ar.g.remove(), 400); }
  TU.arrows = [];
}
const _ab = new THREE.Box3(), _av = new THREE.Vector3();
function itemCenter(it, out) {
  _ab.makeEmpty();
  for (const n of it.node ? [it.node] : partById[partOfItem(it)]?.nodes || []) if (nodes[n]) _ab.expandByObject(nodes[n].obj);
  return _ab.isEmpty() ? null : _ab.getCenter(out);
}
function toScreen(v) {
  const p = v.clone().project(camera);
  return [(p.x + 1) / 2 * stage.clientWidth, (1 - p.y) / 2 * stage.clientHeight];
}
function stepArrows() {
  if (!TU.arrows?.length) return;
  for (const ar of TU.arrows) {
    const c = itemCenter(ar.a, new THREE.Vector3()); if (!c) continue;
    let p0 = toScreen(c), p1, near = false;
    if (ar.b) {
      const d = itemCenter(ar.b, _av); if (!d) continue;
      p1 = toScreen(d);
      // Parts close together on screen: point from one toward the other, at a readable length.
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy);
      if (L < 110) { near = true; const ux = L ? dx / L : 0, uy = L ? dy / L : 1; p0 = [p0[0] + ux * 12, p0[1] + uy * 12]; p1 = [p0[0] + ux * 100, p0[1] + uy * 100]; }
    } else {
      const size = _ab.getSize(new THREE.Vector3()).length() || 1;
      const q = toScreen(c.clone().add(new THREE.Vector3(...ar.dir).multiplyScalar(size)));
      const dx = q[0] - p0[0], dy = q[1] - p0[1], L = Math.hypot(dx, dy) || 1;
      p0 = [p0[0] + dx / L * 16, p0[1] + dy / L * 16];   // start just off the part, so it stays visible
      p1 = [p0[0] + dx / L * 90, p0[1] + dy / L * 90];
    }
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    if (ar.b && !near) { p0 = [p0[0] + ux * 14, p0[1] + uy * 14]; p1 = [p1[0] - ux * 14, p1[1] - uy * 14]; }
    const bend = ar.b ? 0.18 * L : 0, mx = (p0[0] + p1[0]) / 2 - uy * bend, my = (p0[1] + p1[1]) / 2 + ux * bend;
    ar.shaft.setAttribute('d', `M${p0[0]},${p0[1]} Q${mx},${my} ${p1[0]},${p1[1]}`);
    // Arrowhead along the curve's last stretch.
    const tx = p1[0] - mx, ty = p1[1] - my, tl = Math.hypot(tx, ty) || 1, hx = tx / tl, hy = ty / tl, s = 11;
    ar.head.setAttribute('d', `M${p1[0] + hx * 4},${p1[1] + hy * 4} L${p1[0] - hx * s - hy * s * 0.6},${p1[1] - hy * s + hx * s * 0.6} L${p1[0] - hx * s + hy * s * 0.6},${p1[1] - hy * s - hx * s * 0.6} Z`);
    if (ar.text) { ar.text.setAttribute('x', mx + (ar.b ? -uy : 1) * 14); ar.text.setAttribute('y', my + (ar.b ? ux : 0) * 14 + 6); }
  }
}

// ── the force graph: force against travel, from the press action's gauge data, with a dot that follows the key ──
function setGraph(on) {
  const def = actionById[tutorActionId()];
  on = on && !!def?.gauge?.force;
  if (on && TU.graph) { renderGraph(def); return; }  // asked for again: draw it again
  if (!!TU.graph === on) return;
  TU.graph = on;
  $('tw-graph').hidden = !on;
  if (on) { renderGraph(def); gaugePinned = false; $('tw-gauge').hidden = true; }
  else if (S.action?.hold) holdPress(S.action.t);  // the gauge takes over again
  fitView();
}
function renderGraph(def) {
  const g = def.gauge, pts = g.force, max = g.max, fmax = Math.max(...pts.map(p => p[1])) * 1.15;
  const X = mm => 34 + mm / max * 222, Y = f => 122 - f / fmax * 108;
  TU.graphXY = { X, Y };
  const ticks = Array.from({ length: Math.floor(max) + 1 }, (_, i) => `<text class="tick" x="${X(i)}" y="138" text-anchor="middle">${i}</text>`).join('');
  const fticks = [0, Math.round(fmax / 2 / 10) * 10, Math.floor(fmax / 10) * 10].map(f => `<text class="tick" x="28" y="${Y(f) + 3}" text-anchor="end">${f}</text>`).join('');
  const marks = [[g.mark, g.markLabel || ''], [max, 'Bottom out']].map(([mm, l]) => `<line class="mark" x1="${X(mm)}" x2="${X(mm)}" y1="14" y2="122"/>
    <text class="mark-label" x="${X(mm) - 4}" y="22" text-anchor="end">${esc(l.replace(/^Contacts close at.*/i, 'Contacts close'))}</text>`).join('');
  $('tw-graph-svg').innerHTML = `<line class="axis" x1="34" y1="122" x2="258" y2="122"/><line class="axis" x1="34" y1="12" x2="34" y2="122"/>
    ${ticks}${fticks}<text class="tick" x="258" y="149" text-anchor="end">travel (mm)</text><text class="tick" x="4" y="10">${esc(g.forceUnit || 'gf')}</text>
    ${marks}<polyline class="curve" pathLength="1" points="${pts.map(([mm, f]) => `${X(mm)},${Y(f)}`).join(' ')}"/>
    <circle class="dot" id="tw-graph-dot" r="5" cx="${X(0)}" cy="${Y(pts[0][1])}"/>`;
}
function stepGraph(now) {
  if (!TU.graph) return;
  const def = actionById[tutorActionId()], g = def.gauge, t = actionT(now);
  const travel = t === null || S.action?.def !== def ? 0 : evalKeys(def.readout.keys, t), force = evalLinear(g.force, travel);
  const dot = $('tw-graph-dot'); if (!dot) return;
  dot.setAttribute('cx', TU.graphXY.X(travel)); dot.setAttribute('cy', TU.graphXY.Y(force));
  $('tw-graph-read').textContent = `${travel.toFixed(1)} mm · ${Math.round(force)} ${g.forceUnit || 'gf'}`;
}

// ── question cards ──
function showCard({ question, opts, answer, kind }) {
  TU.card = { question, opts, answer, kind, chosen: null, reply: TU.reply };
  const el = $('tw-qcard'); el.classList.remove('out'); el.hidden = false;
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  $('tw-qcard-kick').textContent = { predict: 'Predict', true_false: 'True or false' }[kind] || 'Quick check';
  $('tw-qcard-q').textContent = question;
  $('tw-qcard-opts').innerHTML = opts.map((o, i) => `<button class="tw-qopt" data-i="${i}"><b>${'ABCD'[i]}</b><span>${esc(o)}</span></button>`).join('');
  fitView();
}
function cardMatches(o, i, ans) {
  const a = normSay(ans);
  return normSay(o) === a || a === 'abcd'[i] || (a.length > 3 && normSay(o).includes(a));
}
function pickCard(i) {
  const C = TU.card; if (!C || C.chosen !== null) return;
  C.chosen = i;
  const btns = [...$('tw-qcard-opts').children];
  btns.forEach(b => { b.disabled = true; });
  if (C.answer) btns.forEach((b, k) => { if (cardMatches(C.opts[k], k, C.answer)) b.classList.add('ok'); else if (k === i) b.classList.add('no'); });
  else btns[i].classList.add('picked');
  tutorSend(`I chose "${C.opts[i]}".`, true);
  tutorLog('you', `(chose ${C.opts[i]})`);
}
function hideCard() {
  if (!TU.card) return;
  TU.card = null;
  const el = $('tw-qcard'); el.classList.add('out');
  setTimeout(() => { if (!TU.card) { el.hidden = true; el.classList.remove('out'); fitView(); } }, 380);
}

// ── hands-on challenges ──
// press: the learner drags the key down with a slider and says where they think it registers.
// assemble: the switch comes apart and the learner clicks the parts back in the order they go together.
function startChallenge(kind, prompt) {
  clearMarks(); hideCard(); endChallenge();
  const def = actionById[tutorActionId()];
  if (kind === 'press' && def?.readout) {
    TU.challenge = { kind };
    $('tw-chal-kick').textContent = 'Your turn';
    $('tw-chal-text').textContent = prompt || 'Drag to press the key down. Stop where you think the keyboard registers the press, then choose Done.';
    $('tw-chal-press').hidden = false; $('tw-chal-count').textContent = '';
    const max = def.gauge?.max ?? 4;
    $('tw-chal-range').max = Math.round(max * 10); $('tw-chal-range').value = 0; $('tw-chal-mm').textContent = '0.0 mm';
    assembled(() => { holdPress(travelT(def, $('tw-chal-range').value / 10)); tutorCue({ ...(S.cue || {}), focus: [], camera: 'home', gauge: true }); });
  } else {
    const groups = cfg.tutor.assembly || [...parts].sort((p, q) => (p.explode?.[1] ?? 0) - (q.explode?.[1] ?? 0)).map(p => [p.id]);
    TU.challenge = { kind: 'assemble', groups, gi: 0, placed: new Set(), wrong: 0, total: groups.flat().length };
    $('tw-chal-kick').textContent = 'Your turn';
    $('tw-chal-text').textContent = prompt || 'Rebuild the switch: click the parts in the order they go together, starting from the bottom.';
    $('tw-chal-press').hidden = true; renderChallengeCount();
    releasePress();
    pullParts(Object.fromEntries(parts.map(p => [p.id, 1])), 1200);
    // An angle that shows every piece (parts pushed back, like the contacts, hide behind the base from the front).
    tutorCue({ focus: [], explode: 0, cut: false, camera: 'home', ghost: false, view: cfg.tutor.assemblyView || [1, 0.9, -0.8] });
  }
  $('tw-chal').hidden = false;
}
function renderChallengeCount(note = '', bad = false) {
  const C = TU.challenge;
  $('tw-chal-count').textContent = note || `${C.placed.size} of ${C.total} in place`;
  $('tw-chal-count').classList.toggle('no', bad);
}
function challengeClick(pid) {
  const C = TU.challenge;
  if (!pid || C.placed.has(pid)) return;
  const group = C.groups[C.gi] || [];
  if (group.includes(pid)) {
    C.placed.add(pid);
    pullParts({ [pid]: 0 }, 700); pulseItems([{ part: pid }]);
    if (group.every(p => C.placed.has(p))) C.gi++;
    renderChallengeCount();
    if (C.placed.size >= C.total) {
      tutorSend(`I rebuilt the switch with ${C.wrong} wrong click${C.wrong === 1 ? '' : 's'}.`, true);
      tutorLog('you', '(rebuilt the switch)');
      setTimeout(() => endChallenge(), 900);
    }
  } else {
    C.wrong++;
    renderChallengeCount(`Not yet: the ${partById[pid].name} goes on later.`, true);
    pulseItems([{ part: pid }]);
    try { TU.conv?.sendContextualUpdate?.(`While rebuilding, the learner clicked the ${partById[pid].name} too early.`); } catch {}
  }
}
function endChallenge() {
  if (!TU?.challenge) return;
  const C = TU.challenge; TU.challenge = null;
  $('tw-chal').hidden = true;
  if (C.kind === 'assemble' && C.placed.size < C.total) clearPulls(900);
}

// ── pulses: whatever the tutor names glows in its colour as the word is spoken ──
// Two bright pulses (~1.4 s), then it settles back (into the steady glow if it's highlighted, or the ghosted look).
const PULSE_MS = 1400;
function pulseItems(items) {
  const now = performance.now();
  for (const it of items) for (const n of it.node ? [it.node] : partById[it.part]?.nodes || []) S.pulse.set(n, now);
  applyLook();
}
// The words the tutor might say for each thing on the model, longest first: piece labels and aliases (just that
// piece), then part names and the video's caption terms (the whole part).
let termCache = null;
const tutorTerms = () => termCache ??= (() => {
  const out = [];
  for (const pc of cfg.tutor.pieces || []) for (const w of [pc.label, ...(pc.aliases || [])]) out.push([normSay(w), { node: pc.node, part: pc.part, label: pc.label }]);
  for (const p of parts) out.push([normSay(p.name), { part: p.id }]);
  for (const [pid, list] of Object.entries(cfg.video?.terms || {})) for (const w of list) out.push([normSay(w), { part: pid }]);
  return out.filter(([w]) => w).sort((a, b) => b[0].length - a[0].length);
})();
// Where each term falls in a reply's text (whole words; a longer term claims its words first).
function termHits(said) {
  const hits = [], taken = new Array(said.length).fill(false);
  for (const [w, it] of tutorTerms()) {
    const re = new RegExp(`\\b${w.replace(/ /g, ' ')}s?\\b`, 'g');
    let m;
    while ((m = re.exec(said))) {
      if (taken.slice(m.index, m.index + m[0].length).some(Boolean)) continue;
      for (let k = m.index; k < m.index + m[0].length; k++) taken[k] = true;
      hits.push({ i: m.index, it });
    }
  }
  return hits.sort((a, b) => a.i - b.i);
}
function stepPulse(now) {
  if (!S.pulse.size) return;
  let ended = false;
  for (const [n, t0] of S.pulse) if (now - t0 > PULSE_MS) { S.pulse.delete(n); ended = true; }
  if (ended) applyLook();
  for (const m of meshes) {
    const t0 = S.pulse.get(m.userData.node); if (t0 === undefined) continue;
    const u = (now - t0) / PULSE_MS, p = partById[m.userData.part];
    const k = REDUCED ? 0.25 : 0.38 * Math.pow(Math.sin(u * Math.PI * 2), 2) * (1 - u * 0.4);  // two pulses, easing off
    for (const mat of mats(m)) mat.emissive.copy(p._color).multiplyScalar(Math.max(0.12, k));
  }
}

// ── timing moves to the words ──
// The agent's tool calls all arrive as its reply starts. A call with `at` (a few words from the reply) waits until
// the voice gets there, like the video's word-timed beats: the reply's text streams in ahead of the audio, so the
// page knows where the phrase falls, and estimates when it's spoken from when the voice started and the speaking
// pace (measured on each reply). Anything still waiting when the reply ends runs then; an interruption drops it.
const TIMED = new Set(['show_parts', 'pull_out', 'take_apart', 'press_key', 'write_note', 'reset_view', 'ask_learner_to_find',
  'draw_arrow', 'show_graph', 'show_card', 'start_challenge', 'show_keyboard']);
const normSay = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function replyFor(create = true) {
  if ((!TU.reply || TU.reply.done) && create) {
    TU.reply = { id: TU.replyN = (TU.replyN || 0) + 1, text: '', speechStart: null, pending: TU.carry || [], started: false, done: false };
    TU.carry = null; TU.stream = '';
  }
  return TU.reply;
}
// Sync log (teardown.tutor.state.sync): every screen change the tutor makes, why it happened, and for word-timed
// ones the words heard at that moment and when they were heard, for checking that the screen follows the voice.
function syncLog(e) { (TU.sync ||= []).push({ t: performance.now(), ...e }); if (TU.sync.length > 600) TU.sync.shift(); }
function runTool(name, params, why = 'immediate', heard = null) {
  trace(`run ${name}`);
  syncLog({ kind: 'move', name, why, at: params?.at, heard: heard?.words, heardAt: heard?.t, params });
  // Asking a question hands the model to the learner: drop moves still waiting from the reply that asked it.
  if (name === 'ask_learner_to_find' && TU.reply?.pending.length) { trace(`dropped ${TU.reply.pending.map(p => p.name).join(', ')}`); TU.reply.pending = TU.reply.pending.filter(p => p.name === 'ask_learner_to_find' && p.params === params); }
  try { const r = tutorTools[name](params || {}); console.debug('[tutor] tool', name, params, '→', r); return r; }
  catch (err) { console.warn('[tutor] tool failed', name, err); return `Error: ${err.message}`; }
}
// A short trace of conversation events, for checking timing in the console: teardown.tutor.state.trace
function trace(what) { (TU.trace ||= []).push([Math.round(performance.now()), what]); if (TU.trace.length > 4000) TU.trace.shift(); }
// A reply can come in several pieces (the agent answers, then carries on with more moves and words); they all
// play as one turn, so they share one timeline. A move that arrives after the text so far is complete belongs to
// words still to come: it's only looked for in text that arrives after it (`from`), and only given up on once a
// later piece has finished (`after`).
// What goes back to the agent is just "ok" (anything more, it may read out: "the card is showing…"), except for
// names it got wrong, so it can correct them.
function scheduleTool(name, params) {
  trace(`tool ${name}${params?.at ? ` @"${params.at}"` : ''}`);
  const names = [].concat(params?.parts ?? [], params?.part ?? []).filter(v => !isBlank(v));
  if (names.length && !resolveNames(names).items.length) return `Unknown name ${names.join(', ')}. Use one of: ${tutorVocab()}.`;
  if (!TIMED.has(name)) { runTool(name, params, 'record'); return 'ok'; }
  // Tidying up (hiding the graph, putting a part back) adds nothing to the screen: no need to wait for words.
  const tidy = (name === 'show_graph' && !isBlank(params?.show) && !toBool(params.show)) || (name === 'pull_out' && toNum(params?.amount, 1) < 0.05);
  if (tidy) { runTool(name, params, 'tidy'); return 'ok'; }
  // Every move waits for the words that announce it, whether or not it says which (`at`).
  queueMove(name, params);
  return 'ok';
}
function queueMove(name, params) {
  // A move sent part-way through a piece can be for that piece's words or the next piece's (the agent often writes
  // a sentence, sends the moves, then writes the sentences they go with): it gives up on finding its words only
  // once a piece after the current one has finished.
  const R = replyFor(), pieces = R.pieces || 0;
  R.pending.push({ name, params, at: isBlank(params?.at) ? '' : normSay(params.at), t0: performance.now(),
    from: R.textDone ? normSay(R.text).length : 0, after: R.textDone ? pieces : pieces + 1,
    // On the spoken timeline: only words heard from now on (a move is always for words still to come).
    alAt: R.al ? R.al.times.findIndex(t => t > performance.now()) : 0 });
  if (R.al && R.pending.at(-1).alAt < 0) R.pending.at(-1).alAt = R.al.said.length;
}
// Where the `at` words fall in the reply. The agent sometimes words it differently from its plan ("this steel
// coil" for "this steel spring"): once all the text is in, settle for the longest run of its words that was said
// (a single word only if it's a real one, four letters or more).
// Where a move belongs in what's said. The agent plans its `at` words before it writes the sentence and often
// words it differently ("At the top is the keycap" for "The keycap is the cap your finger presses"), so:
// 1. its exact words; 2. for a move about a part, that part's name (show the keycap when "keycap" is said);
// 3. for a question, the question's own words; 4. a run of two or more of its words with a real word in it.
// Only once everything has been said: 5. any single real word of it.
const STOP = new Set(['the', 'and', 'that', 'this', 'with', 'from', 'into', 'your', 'when', 'then', 'next', 'there', 'here', 'its', 'it', 'is', 'are', 'a', 'an', 'of', 'to', 'on', 'in', 'at', 'as', 'by', 'up', 'we', 'you', 'lets', 'let', 's', 'now']);
function moveTerms(p) {
  if (p.terms) return p.terms;
  const P = p.params || {}, names = [].concat(P.parts ?? [], P.part ?? []).filter(v => !isBlank(v));
  const items = names.length ? resolveNames(names).items : [];
  p.terms = [];
  for (const it of items) {
    const pid = partOfItem(it);
    for (const [w, e] of tutorTerms()) if (it.node ? e.node === it.node : (!e.node && e.part === pid)) p.terms.push(w);
  }
  return p.terms;
}
// Words that announce a move, by tool, when its own `at` words aren't said: nothing appears before the tutor says
// what it's showing. A question or card is announced by its own question; a note by what it says.
const NUMW = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ANNOUNCE = {
  take_apart: ['apart', 'separate', 'open it up', 'spread', 'take it apart', 'take the switch apart'],
  press_key: ['goes down', 'go down', 'squeeze', 'is held', 'held', 'hold', 'holding', 'carry on', 'press', 'presses', 'pressing', 'watch it', 'watch the'],
  show_graph: ['graph', 'chart', 'force'],
  show_keyboard: ['keyboard', 'every key', 'each key'],
  reset_view: ['back together', 'whole switch', 'put it back', 'assembled'],
  start_challenge: ['your turn', 'challenge', 'rebuild', 'put it back together', 'drag', 'slider', 'try it'],
};
function moveAnchors(p) {
  if (p.anchors) return p.anchors;
  const P = p.params || {}, out = [...(ANNOUNCE[p.name] || [])];
  const phrases = [];
  if (p.name === 'ask_learner_to_find') {
    const n = Math.round(toNum(P.question_number, 0));
    if (n) out.unshift(`question ${NUMW[n] || n}`, `question ${n}`, `${ORD[n] || ''} question`.trim());
    phrases.push(normSay(P.question));
  }
  if (p.name === 'show_card') phrases.push(normSay(P.question), 'on screen', 'card', 'predict', 'true or false');
  if (p.name === 'write_note') phrases.push(normSay(P.text));
  if (p.name === 'draw_arrow' && P.label) phrases.push(normSay(P.label));
  // Runs of two or more words (with a real word in them) from those phrases.
  for (const ph of phrases) {
    const w = ph.split(' ').filter(Boolean);
    for (let n = w.length; n >= 2; n--) for (let s = 0; s + n <= w.length; s++) {
      const sub = w.slice(s, s + n);
      if (sub.some(x => x.length >= 4 && !STOP.has(x))) out.push(sub.join(' '));
    }
    // A short note or label ("pushes back") is also announced by its main words alone ("pushes the key back").
    if (w.length <= 3) for (const x of w) if (x.length >= 4 && !STOP.has(x)) out.push(x);
  }
  return (p.anchors = out.filter(Boolean));
}
function moveIndex(p, said, from, done, full = '') {
  const at = (s, w) => { const re = new RegExp(`\\b${w}s?\\b`, 'g'); re.lastIndex = from; const m = re.exec(s); return m ? m.index : -1; };
  let i = p.at ? said.indexOf(p.at, from) : -1;
  if (i >= 0) return i;
  // Its exact words are in what the agent wrote but not heard yet: wait for them (not a loosely related word).
  if (p.at && !done && full && full.includes(p.at)) return -1;
  // A move about a part fires on that part's name (other words of its phrase can come too early: "below it...");
  // a note or an arrow's label on its own words first ("45 grams"), then the part's name.
  const terms = moveTerms(p), first = arr => { const h = arr.map(w => at(said, w)).filter(k => k >= 0); return h.length ? Math.min(...h) : -1; };
  const own = p.name === 'write_note' || (p.name === 'draw_arrow' && p.params?.label);
  if (own) {
    i = first(moveAnchors(p)); if (i >= 0) return i;
    // Its words are coming later in the reply (the agent has written them): wait for them, not the part's name.
    if (!done && full && moveAnchors(p).some(w => new RegExp(`\\b${w}s?\\b`).test(full))) return -1;
  }
  i = first(terms); if (i >= 0) return i;
  if (terms.length && !done) return -1;
  // Otherwise on the words that announce it, whichever is said first.
  if (!own) { i = first(moveAnchors(p)); if (i >= 0) return i; }
  const runs = p.at ? [p.at] : [];
  for (const phrase of runs) {
    const w = phrase.split(' ');
    for (let n = w.length - 1; n >= 2; n--) for (let s = 0; s + n <= w.length; s++) {
      const sub = w.slice(s, s + n);
      if (!sub.some(x => x.length >= 4 && !STOP.has(x))) continue;
      i = at(said, sub.join(' ')); if (i >= 0) return i;
    }
  }
  if (!done) return -1;
  for (const x of p.at.split(' ')) if (x.length >= 4 && !STOP.has(x)) { i = at(said, x); if (i >= 0) return i; }
  return -1;
}
function findSaid(said, at, textDone, from = 0) {
  const i = said.indexOf(at, from);
  if (i >= 0 || !textDone) return i;
  const w = at.split(' ');
  for (let n = w.length - 1; n >= 1; n--) for (let s = 0; s + n <= w.length; s++) {
    const sub = w.slice(s, s + n).join(' ');
    if (n === 1 && sub.length < 4) continue;
    const re = new RegExp(`\\b${sub}\\b`, 'g'); re.lastIndex = from;
    const m = re.exec(said);
    if (m) return m.index;
  }
  return -1;
}
// ── the voice's own timing ──
// On the WebSocket voice connection the SDK reports each chunk of audio as it starts playing, with the time of
// every character in it (onAudioAlignmentPlayback). That's the exact spoken timeline: the reply's spoken text
// (normalized like normSay) and, for each of its characters, the moment it's heard. Moves and labels fire on it.
function tutorAligned(e) {
  const al = e?.alignment || e; if (!al?.chars?.length) return;
  TU.alignSeen = true;
  clearTimeout(TU.finishTimer);
  const R = replyFor(), A = (R.al ||= { said: '', times: [] }), base = performance.now();
  trace(`audio ${al.chars.length}ch: "${al.chars.join('').slice(0, 40)}"`);
  al.chars.forEach((ch, i) => {
    const c = String(ch).toLowerCase(), t = base + (al.char_start_times_ms?.[i] ?? 0);
    if (/[a-z0-9]/.test(c)) { A.said += c; A.times.push(t); }
    else if (A.said && !A.said.endsWith(' ')) { A.said += ' '; A.times.push(t); }
  });
  R.speechStart ??= base;
}
// Moves and labels against the spoken timeline: a move's words are looked for in what's been (or is about to be)
// heard since the move arrived, and it fires the moment the first of them is heard.
// The word in a move's phrase that it should land on: the part it's about ("keycap" in "on top is the keycap"),
// else the words that announce it ("question one", "graph", "apart"), else the phrase's last real word.
function keyOffset(p, phrase) {
  for (const w of [...moveTerms(p), ...moveAnchors(p)]) { const m = new RegExp(`\\b${w}s?\\b`).exec(phrase); if (m) return m.index; }
  const real = [...phrase.matchAll(/\b[a-z0-9]+\b/g)].filter(m => m[0].length >= 4 && !STOP.has(m[0]));
  return real.length ? real.at(-1).index : 0;
}
// Where a move lands in what the agent wrote (the normalized reply text): its exact words (at their key word),
// or, reworded, the words that announce it. A move sent after some words looks first at the words after it.
function locateMove(p, llm, done) {
  const from = Math.min(p.from || 0, llm.length);
  for (const f of from ? [from, 0] : [0]) {
    const i = p.at ? llm.indexOf(p.at, f) : -1;
    if (i >= 0) return i + keyOffset(p, p.at);
    const k = moveIndex(p, llm, f, done, llm);
    if (k >= 0) return k;
    if (!done) return -1;   // more text may still come: only look back once it's all in
  }
  return -1;
}
// "Question two" (or "the second question") opens that quiz question the moment it's heard, with the lesson's
// own wording in the panel: the agent doesn't send a move for it (a move sent after its words arrived late, and
// the agent filled the gap by reading out "(waiting for the learner's answer)"). Only the next unanswered question,
// or a later one, opens; one already answered ("you got question one right") or already open doesn't.
const QNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
function questionHits(said) {
  const out = [], re = /\bquestion (one|two|three|four|five|six|seven|eight|[1-8])\b|\b(first|second|third|fourth|fifth|sixth) question\b/g;
  let m; while ((m = re.exec(said))) { const w = m[1] || m[2]; out.push({ i: m.index, n: QNUM[w] || +w }); }
  return out;
}
function heardQuestion(n, why, heard) {
  const list = cfg.checks || [];
  if (!list[n - 1] || TU.results[n - 1] !== undefined || TU.finding?.n === n) return;
  const next = list.findIndex((_, k) => TU.results[k] === undefined) + 1;
  if (!next || n < next) return;
  runTool('ask_learner_to_find', { question_number: n, question: list[n - 1].prompt }, why, heard);
}

// The text says *what* will be heard and in what order; the audio timings say *when*. A move fires the moment
// its key word is heard (or straight away, if the agent sent it after those words had already played).
function stepAligned(R, now) {
  const A = R.al, llmSaid = normSay(R.text);
  // Everything the agent wrote has reached the audio (give or take a few characters of spelling).
  const caughtUp = R.textDone && A.said.length >= llmSaid.length - 6;
  R.pending = R.pending.filter(p => {
    // All the words this move could belong to are in: a later piece has finished, or nothing new has come for 3 s
    // (the agent's next piece usually follows within about 2 s). The end of one piece's audio isn't the end.
    const done = R.textDone && ((R.pieces || 0) > p.after || now - (R.lastStop || now) > 3000);
    const X = locateMove(p, llmSaid, done);
    const earlierWaiting = R.pending.indexOf(p) > 0 && R.pending.slice(0, R.pending.indexOf(p)).some(q => !q.fired);
    if (X < 0) {
      // Never announced (all the words are in and none of them say it): it goes just after the move before it
      // (a press that goes with the graph), in the order the agent sent them; with nothing before it, at the end.
      if (done && !p.carried && !earlierWaiting && R.lastFire && now >= R.lastFire + 400) { p.fired = true; runTool(p.name, p.params, 'not announced: right after the move before it'); R.lastFire = now; return false; }
      if (now - p.t0 > 60000) { p.fired = true; runTool(p.name, p.params, 'timeout'); return false; }
      return true;   // still never said when the reply ends: it runs then (finishReply)
    }
    const kw = (llmSaid.slice(X).match(/^[a-z0-9]+/) || [''])[0];
    if (A.said.length < X + kw.length - 2 && !caughtUp) return true;   // the audio hasn't reached it yet
    // The same word in the spoken text, nearest the same place (the two texts match but for small differences).
    let j = -1, best = 1e9;
    if (kw) { const re = new RegExp(`\\b${kw}`, 'g'); let m; while ((m = re.exec(A.said))) { const d = Math.abs(m.index - X); if (d < best && d <= 60) { best = d; j = m.index; } } }
    if (j < 0) j = Math.min(X, A.times.length - 1);
    if (now < A.times[j] - 80) return true;
    p.fired = true; R.lastFire = now;
    runTool(p.name, p.params, 'word', { words: A.said.slice(j, j + 28), t: A.times[j] });
    return false;
  });
  if (R.qLen !== A.said.length) { R.qhits = questionHits(A.said); R.qLen = A.said.length; }
  R.qdone ??= new Set();
  for (const q of R.qhits) if (!R.qdone.has(q.i) && now >= A.times[q.i] - 60) { R.qdone.add(q.i); heardQuestion(q.n, 'heard "question"', { words: A.said.slice(q.i, q.i + 24), t: A.times[q.i] }); }
  // Names are found in what the agent wrote, then timed on the audio by their first word, so "circuit board" is
  // labelled as "circuit" is heard rather than once "board" arrives.
  if (R.hitsLen !== llmSaid.length) { R.hits = termHits(llmSaid); R.hitsLen = llmSaid.length; }
  R.pulsed ??= new Set();
  const spoken = h => {
    if (h.j !== undefined) return h.j;
    const w = (llmSaid.slice(h.i).match(/^[a-z0-9]+/) || [''])[0];
    if (!w || A.said.length < h.i + w.length - 2) return -1;
    let j = -1, best = 1e9; const re = new RegExp(`\\b${w}`, 'g'); let m;
    while ((m = re.exec(A.said))) { const d = Math.abs(m.index - h.i); if (d < best && d <= 60) { best = d; j = m.index; } }
    if (j >= 0) h.j = j;
    return j;
  };
  const due = R.hits.filter(h => { if (R.pulsed.has(h.i)) return false; const j = spoken(h); return j >= 0 && now >= A.times[j] - 60; });
  if (due.length) {
    // While a question is open nothing is labelled or pulsed by name: reading out "which part keeps the contacts
    // apart" must not point at the contacts. Only the learner's clicks and the tutor's deliberate moves show parts.
    const quiet = !!TU.finding;
    due.forEach(h => { R.pulsed.add(h.i); syncLog({ kind: 'label', name: h.it.label || partById[h.it.part || nodes[h.it.node]?.part]?.name, why: quiet ? 'not shown: question open' : 'word', heard: A.said.slice(h.j, h.j + 20), heardAt: A.times[h.j] }); });
    if (!quiet) { pulseItems(due.map(h => h.it)); autoShow(due.map(h => h.it)); }
  }
}

function stepReply(now) {
  const R = TU.reply;
  if (!R || R.done) return;
  if (!TU.typed && R.al) return stepAligned(R, now);
  if (!TU.typed && TU.alignSeen) return;  // the voice's timing will come with the audio: wait for it
  const start = R.speechStart ?? (TU.typed ? R.textStart : null);
  if (start == null) return;
  const elapsed = (now - start) / 1000, said = normSay(R.text), cps = TU.typed ? 22 : TU.cps;
  R.pending = R.pending.filter(p => {
    // The text this move belongs to has all arrived: the piece after it has finished, or the words stopped coming
    // a moment ago and nothing more followed.
    const done = R.textDone && ((R.pieces || 0) > p.after || now - (R.lastStop || now) > 1500);
    const i = moveIndex(p, said, p.from, done, said);
    // Not in the text (yet): wait for more text, but not forever.
    if (i < 0) { if (done || now - p.t0 > 12000) { runTool(p.name, p.params, 'never said (typed)'); return false; } return true; }
    if (elapsed + 0.15 < i / cps) return true;  // its words haven't been spoken yet
    runTool(p.name, p.params, 'word (typed, reading pace)', { words: said.slice(i, i + 28) });
    return false;
  });
  // Every part or piece the tutor names pulses as it's said.
  R.qdone ??= new Set();
  for (const q of questionHits(said)) if (!R.qdone.has(q.i) && q.i / cps <= elapsed + 0.1) { R.qdone.add(q.i); heardQuestion(q.n, 'question (typed)', { words: said.slice(q.i, q.i + 24) }); }
  if (R.hitsLen !== said.length) { R.hits = termHits(said); R.hitsLen = said.length; }
  R.pulsed ??= new Set();
  const due = R.hits.filter(h => !R.pulsed.has(h.i) && h.i / cps <= elapsed + 0.1);
  if (due.length) { due.forEach(h => R.pulsed.add(h.i)); if (!TU.finding) { pulseItems(due.map(h => h.it)); autoShow(due.map(h => h.it)); } }
  // Typed chats have no "stopped speaking" moment: call the reply finished once it's had time to be read.
  if (TU.typed && R.textDone && !R.pending.length && elapsed > said.length / cps + 1.5) replyQuiet(R);
}
function finishReply(interrupted = false) {
  const R = TU.reply;
  if (!R || R.done) return;
  trace(`reply end${interrupted ? ' (interrupted)' : ''}, ${R.pending.length} waiting`);
  R.done = true;
  if (!TU.typed && R.speechStart != null && !interrupted) {  // learn the voice's pace from the reply just spoken
    const dur = (performance.now() - R.speechStart) / 1000, n = normSay(R.text).length;
    if (dur > 2 && n > 40) TU.cps = Math.max(9, Math.min(22, TU.cps * 0.6 + (n / dur) * 0.4));
  }
  // Cut short (the agent replaced the reply with its next piece, or the learner spoke): moves still waiting carry
  // into the next reply and appear when their words come there; if they never do, they're dropped, not shown.
  if (interrupted) { TU.carry = R.pending.filter(p => !p.carried).map(p => ({ ...p, carried: true, from: 0, after: -1, t0: performance.now() })); R.pending = []; return; }
  // Moves never announced: ones carried over from a cut-short reply are dropped; the rest run now, in order.
  const left = R.pending.filter(p => !p.carried);
  R.pending.filter(p => p.carried).forEach(p => syncLog({ kind: 'move', name: p.name, why: 'dropped: never announced', params: p.params }));
  left.forEach((p, k) => setTimeout(() => runTool(p.name, p.params, 'leftover at reply end'), k * 500));
  R.pending = [];
  replyQuiet(R);
}
// The tutor has finished a reply. If a question is still open (a wrong answer and a hint), open the model back
// up with nothing highlighted, so the learner can see every part for the next try.
function replyQuiet(R) {
  if (R.quiet) return;
  R.quiet = true;
  setTimeout(() => { if (TU.finding && !TU.reply?.pending.length && focusNow().length && TU.reply === R) tutorOverview('after a hint, for the next try'); }, 1200);
}

function tutorSlowPress(id, n) {
  const def = actionById[id], dur = def.duration * (cfg.tutor.slow ?? 1.5);
  for (let i = 0; i < n; i++) setTimeout(() => play(id, { duration: dur, quiet: true }), i * (dur * 1000 + 400));
}
function tutorTaps(id, n) {
  if (!TU.clicks.length && cfg.video?.sfx?.click) TU.clicks = [0, 1, 2].map(() => Object.assign(new Audio(cfg.video.sfx.click), { preload: 'auto' }));
  for (let i = 0; i < n; i++) setTimeout(() => {
    play(id, { duration: 0.16, quiet: true, gauge: false });
    const a = TU.clicks[i % TU.clicks.length];
    if (a) setTimeout(() => { a.currentTime = 0; a.play().catch(() => {}); }, 55);
  }, i * 550);
}

// The learner clicked the model. Answering a question: tell the agent what they clicked (it judges and replies).
// Otherwise: highlight it and let the agent know, so "what's this one?" makes sense to it.
function tutorClick(pid) {
  if (!pid) return;
  const p = partById[pid];
  if (TU.challenge?.kind === 'assemble') return challengeClick(pid);
  if (TU.challenge) return;
  if (TU.pendingOverview) { clearTimeout(TU.overviewTimer); TU.pendingOverview = false; }  // the learner is already answering
  tutorCue({ ...(S.cue || {}), focus: [{ part: pid }], frame: undefined, camera: 'stay' });
  if (!TU.conv) return;
  if (TU.finding) {
    // The agent judges the answer; the question stays open for another try until the right part is found.
    if (pid === tutorAnswer()) closeQuestion();
    hideTip();
    tutorLog('you', `(clicked the ${p.name})`);
    tutorSend(`I clicked the ${p.name}.`, true);
  } else {
    try { TU.conv.sendContextualUpdate?.(`The learner clicked the ${p.name} (${p.id}) on the model; it is highlighted now.`); } catch {}
  }
}

function tutorSend(text, silentLog = false) {
  if (!TU.conv || !text.trim()) return;
  if (TU.typed) finishReply();  // typing ends the previous reply: run whatever it still had waiting
  if (!silentLog) tutorLog('you', text);
  TU.typedEcho.add(text);  // the agent echoes typed messages back as the learner's; don't log them twice
  try { TU.conv.sendUserMessage(text); } catch (err) { console.warn('[tutor] send failed', err); }
}

// Part names in the tutor's words get their part colour, as in the video's captions.
const tutorTermRe = TU ? (() => {
  const phrases = [];
  for (const p of parts) phrases.push([p.name, p.id]);
  for (const [pid, list] of Object.entries(cfg.video?.terms || {})) for (const ph of list) phrases.push([ph, pid]);
  for (const pc of cfg.tutor.pieces || []) { const pid = pc.part || nodes[pc.node]?.part || cfg.parts.find(p => (p.nodes || []).includes(pc.node))?.id; if (pid) phrases.push([pc.label, pid]); }
  phrases.sort((a, b) => b[0].length - a[0].length);
  const byText = new Map(phrases.map(([ph, pid]) => [ph.toLowerCase(), pid]));
  const re = new RegExp(`\\b(${phrases.map(([ph]) => ph.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})s?\\b`, 'gi');
  return { re, byText };
})() : null;
function colorTerms(text) {
  // The voice model's stage directions ([calm], [short pause]) aren't spoken; keep them out of the caption.
  text = String(text).replace(/\[[^\]]{1,30}\]\s*/g, '');
  return esc(text).replace(tutorTermRe.re, m => {
    const pid = tutorTermRe.byText.get(m.toLowerCase()) || tutorTermRe.byText.get(m.toLowerCase().replace(/s$/, ''));
    return pid ? `<span class="term" style="--hue:${partById[pid].color}">${m}</span>` : m;
  });
}

function tutorLog(who, text) {
  const log = $('tw-tut-log'), el = document.createElement('div');
  el.className = `tw-tut-msg ${who}`;
  el.innerHTML = who === 'ai' ? `<small>${esc(cfg.tutor.name || "Tutor")}</small>${colorTerms(text)}` : who === 'you' ? esc(text) : esc(text);
  log.appendChild(el);
  el.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
  TU.log.push([who, text]);
  return el;
}
function tutorCaption(text, streaming = false) {
  const cap = $('tw-tcap'), fresh = !TU.capLive;  // a new line fades in; a streaming line just grows
  TU.capLive = streaming;
  if (!streaming && cap.dataset.text === text) return;  // the final text of a reply that already streamed in
  cap.dataset.text = text;
  cap.innerHTML = colorTerms(text);
  $('tw-tsay').hidden = !text || S.mode !== 'tutor';  // the grey box at the foot of the panel
  if (fresh) { cap.classList.remove('enter'); void cap.offsetWidth; cap.classList.add('enter'); }
  $('tw-tsay').scrollTop = $('tw-tsay').scrollHeight;
}

function renderTutorQuiz() {
  const list = cfg.checks || [], n = list.length;
  $('tw-tut-steps').hidden = !n;
  if (n) {
    // No number is lit until the tutor asks its first question.
    $('tw-tut-steps').innerHTML = stepper(n, TU.asked.size ? Math.max(0, (TU.current || 1) - 1) : -1, null, false, TU.results);
    const right = TU.results.filter(r => r === 'ok').length, done = TU.results.filter(Boolean).length;
    $('tw-tut-steps').setAttribute('aria-label', `${done} of ${n} questions answered, ${right} right`);
    $('tw-tut-score').hidden = done < n;
    if (done >= n) $('tw-tut-score').innerHTML = `<b>${right} of ${n}</b>right on the first try`;
  }
  // The questions asked so far (each appears as its number lights up): the open one highlighted, answered ones
  // marked with their answer. Questions still to come aren't shown.
  TU.askedText ||= {};
  if (TU.finding) TU.askedText[TU.finding.n] = TU.finding.question;
  $('tw-tut-qs').innerHTML = list.map((q, k) => {
    if (!TU.asked.has(k + 1)) return '';
    const r = TU.results[k], now = TU.finding?.n === k + 1;
    const text = TU.askedText[k + 1] || q.prompt, ans = partById[q.answer];
    return `<div class="tw-tut-qrow${now ? ' now' : ''}">
      <span class="tw-step${r ? ` done ${r}` : now ? ' on' : ''}">${r ? MARK[r] : k + 1}</span>
      <span class="tw-tut-qtext"><span>${esc(text)}</span>${r && !now ? `<small style="--hue:${ans.color}"><i></i>${esc(ans.name)}</small>` : ''}</span></div>`;
  }).join('');
  $('tw-tfind').hidden = !TU.finding || S.mode !== 'tutor';
  applyLook();
}

function setTutorState(mode, label) {
  if (mode === 'listening' && TU.mode === 'speaking' && TU.pendingOverview && !TU.typed) tutorOverview('after the reply that asked it');
  TU.mode = mode;
  $('tw-tbar').dataset.mode = mode;
  $('tw-tstate').textContent = label || { idle: '', connecting: 'Connecting', listening: TU.typed ? 'Your turn' : 'Listening', speaking: 'Speaking' }[mode] || '';
}

function tutorError(msg) {
  $('tw-tut-error').hidden = !msg;
  $('tw-tut-error').textContent = msg || '';
}

async function tutorStart(typed = false) {
  if (TU.conv || TU.status === 'connecting') return;
  if (!cfg.tutor.agentId) return tutorError('The tutor isn’t set up yet: this build has no agent ID (run scripts/tutor_agent.py).');
  tutorError(null);
  TU.status = 'connecting'; TU.typed = typed; TU.results = []; TU.current = 0; TU.finding = null; TU.asked = new Set(); TU.askedText = {}; TU.reply = null;
  $('tw-tut-log').innerHTML = ''; $('tw-tcap').innerHTML = ''; $('tw-tcap').dataset.text = ''; $('tw-tsay').hidden = true; TU.log = []; TU.capLive = false;
  $('tw-tut-intro').hidden = true; $('tw-tut-live').hidden = false; $('tw-tbar').hidden = false;
  $('tw-tmic').hidden = typed;
  setTutorState('connecting'); renderTutorQuiz(); fitView();
  // Clicks inside the start gesture unlock audio on Safari for the press clicks later.
  if (cfg.video?.sfx?.click && !TU.clicks.length) TU.clicks = [0, 1, 2].map(() => Object.assign(new Audio(cfg.video.sfx.click), { preload: 'auto' }));
  for (const a of TU.clicks) { a.play().then(() => a.pause()).catch(() => {}); }
  try {
    const sdk = await import(cfg.tutor.sdk || TUTOR_SDK);
    const Conversation = sdk.Conversation || sdk.default?.Conversation;
    const tools = Object.fromEntries(Object.keys(tutorTools).map(name => [name, async params => scheduleTool(name, params)]));
    const session = {
      agentId: cfg.tutor.agentId,
      clientTools: tools,
      onConnect: () => { TU.status = 'live'; setTutorState('listening'); },
      onDisconnect: details => {
        if (details?.reason === 'error' && TU.status !== 'idle') tutorError('The conversation dropped. Start again to pick up where you left off.');
        tutorStopped();
      },
      onError: (message, ctx) => { console.warn('[tutor] error', message, ctx); },
      onModeChange: ({ mode }) => {
        trace(`mode ${mode}`);
        if (mode === 'speaking') { clearTimeout(TU.finishTimer); const R = replyFor(); if (R.speechStart == null) R.speechStart = performance.now(); }
        // The audio can run dry for a moment between pieces of one reply: only call the reply over once it stays quiet.
        else if (!TU.typed) { clearTimeout(TU.finishTimer); TU.finishTimer = setTimeout(() => finishReply(), 2000); }
        if (TU.status === 'live') setTutorState(mode === 'speaking' ? 'speaking' : 'listening');
      },
      onInterruption: () => finishReply(true),
      onMessage: msg => tutorMessage(msg),
      onAgentChatResponsePart: part => tutorPart(part),
    };
    // Typing: a text-only conversation (no microphone, no voice). Voice: WebRTC.
    // Voice runs on the WebSocket connection: it's the one that reports when each word is actually heard.
    if (typed) session.textOnly = true; else session.connectionType = cfg.tutor.connection || 'websocket';
    session.onAudioAlignmentPlayback = e => tutorAligned(e);
    TU.conv = await Conversation.startSession(session);
    if (TU.status === 'connecting') { TU.status = 'live'; setTutorState('listening'); }
  } catch (err) {
    console.warn('[tutor] could not start', err);
    TU.conv = null; TU.status = 'idle';
    $('tw-tut-intro').hidden = false; $('tw-tut-live').hidden = true; setTutorState('idle'); fitView();
    const denied = /permission|notallowed|denied/i.test(`${err?.name} ${err?.message}`);
    const msg = denied ? 'Your microphone is blocked for this page. Allow it in the browser, or choose Type instead.'
      : `Couldn’t reach the tutor (${err?.message || err}). Check your connection and try again.`;
    tutorError(msg); tutorCaption(msg);
  }
}

// The agent's reply streams in as parts ({ type: 'start' | 'delta' | 'stop', text, response_id }), which caption
// it on the stage as it's generated (just ahead of the voice); onMessage then brings the final text for the log.
// onMessage gets { role: 'agent' | 'user', message }: the learner's spoken words arrive as they were heard.
function tutorPart(part) {
  if (!part) return;
  trace(`part ${part.type}${part.text ? ` ${part.text.length}ch` : ''}`);
  // The agent often sends its tool calls in a first, wordless response and its words in a second one: a reply
  // only counts as started (and finished) once it has text, so the moves wait for the words that follow them.
  // A later piece of the same turn carries on the same reply (its words follow on in the caption and the timeline).
  if (part.type === 'start') {
    const R = replyFor(); R.started = true; R.textDone = false; R.pieceFrom = R.text.length;
    if (R.text && !/\s$/.test(R.text)) { R.text += ' '; TU.stream = (TU.stream || '') + ' '; }
    if (!R.text) TU.stream = '';
    if (TU.typed) setTutorState('speaking', 'Replying');
  } else if (part.type === 'delta' && part.text) {
    TU.stream = (TU.stream || '') + part.text; tutorCaption(TU.stream, true);
    const R = replyFor(); R.textStart ??= performance.now(); R.text += part.text;
  } else if (part.type === 'stop') {
    // Only a piece with words counts (a wordless one just carried moves for the words still to come).
    const R = TU.reply;
    if (R?.text) { R.textDone = true; R.lastStop = performance.now(); if (R.text.trim().length > (R.pieceFrom ?? 0)) R.pieces = (R.pieces || 0) + 1; }
    if (TU.typed && R?.text) setTutorState('listening');
  }
}
function tutorMessage(msg) {
  const text = msg?.message ?? msg?.text ?? '';
  const who = (msg?.role ?? msg?.source) === 'user' ? 'you' : 'ai';
  trace(`message ${who} ${text.length}ch`);
  if (!text) return;
  if (who === 'you') { if (!TU.typedEcho?.has(text)) tutorLog('you', text); return; }
  // A piece of a longer reply: the caption already holds the whole reply so far (streamed), so keep it.
  if (!TU.stream || !TU.stream.includes(text.trim())) tutorCaption(text);
  tutorLog('ai', text);
}

async function tutorEnd() {
  const c = TU.conv; TU.conv = null;
  try { await c?.endSession(); } catch {}
  tutorStopped();
}
function tutorStopped() {
  if (!TU) return;
  TU.conv = null; TU.status = 'idle'; TU.finding = null; TU.pendingOverview = false; clearTimeout(TU.overviewTimer);
  setTutorState('idle'); $('tw-tfind').hidden = true;  // the bar stays, with the tutor's last line and Talk again
  $('tw-tut-intro').hidden = false;
  $('tw-tut-live').hidden = !TU.asked.size;  // keep the questions and score visible after it ends
  if (TU.reply) { TU.reply.pending = []; TU.reply.done = true; }
  hideCard(); endChallenge();  // nothing left to answer them
  $('tw-tut-go').lastChild.textContent = 'Start conversation';
  fitView(); applyLook();
}

function tutorEnter() {
  // The tutor starts from the whole switch, opened up like the Quiz overview, nothing highlighted.
  S.vfocus = null; clearCallouts(); setCut(false); gaugePinned = false; $('tw-gauge').hidden = true;
  S.pull = {}; $('tw-bnotes').innerHTML = '';
  // The switch starts assembled; the tutor takes it apart as it talks.
  tweenExplode(0); if (root) home(900, 0);
  setAutoRotate(false);
  $('tw-detail').hidden = true;
  if (TU.status === 'idle') setTutorState('idle');
  $('tw-tsay').hidden = !$('tw-tcap').dataset.text;
  renderTutorQuiz();
}
function tutorLeave() {
  $('tw-detail').hidden = false; $('tw-tsay').hidden = true;
  if (TU.conv || TU.status === 'connecting') tutorEnd();
  $('tw-tfind').hidden = true;
  hideCard(); endChallenge(); setGraph(false); releasePress(); clearArrows();
  S.vfocus = null; S.cue = null; clearCallouts(); setCut(false); setContext(false, true);
  S.pull = {}; $('tw-bnotes').innerHTML = '';
}

function buildTutor() {
  $('tw-tut-text').textContent = cfg.tutor.intro || 'Your tutor asks you a few questions out loud and takes the model apart as you talk. Ask it anything along the way.';
  // The tutor's name (cfg.tutor.name) on the panel title and the box with its words.
  if (cfg.tutor.name) { $('tw-tut-title').textContent = `Quiz with ${cfg.tutor.name}`; $('tw-tsay-name').textContent = cfg.tutor.name; $('tw-tinput').placeholder = `Ask ${cfg.tutor.name} anything`; }
  $('tw-tut-go').addEventListener('click', () => tutorStart(false));
  $('tw-tut-type').addEventListener('click', () => tutorStart(true));
  $('tw-tend').addEventListener('click', () => tutorEnd());
  $('tw-tmic').addEventListener('click', () => {
    TU.muted = !TU.muted;
    try { TU.conv?.setMicMuted?.(TU.muted); } catch {}
    $('tw-tmic').setAttribute('aria-pressed', TU.muted);
    $('tw-tmic').setAttribute('aria-label', TU.muted ? 'Unmute microphone' : 'Mute microphone');
    $('tw-tmic-label').textContent = TU.muted ? 'Unmute' : 'Mute';
  });
  TU.typedEcho = new Set();
  $('tw-tform').addEventListener('submit', e => {
    e.preventDefault();
    const box = $('tw-tinput'), text = box.value.trim(); if (!text) return;
    box.value = ''; tutorSend(text);
  });
  $('tw-qcard-opts').addEventListener('click', e => {
    const b = e.target.closest('.tw-qopt'); if (!b) return;
    pickCard(+b.dataset.i);
    const C = TU.card; setTimeout(() => { if (TU.card === C) hideCard(); }, 7000);
  });
  // Moves follow the voice even when the browser slows the drawing loop (a background tab, a hidden pane).
  setInterval(() => { if (TU.conv && TU.status === 'live') stepReply(performance.now()); }, 40);
  $('tw-chal-range').addEventListener('input', e => {
    const def = actionById[tutorActionId()], mm = e.target.value / 10;
    $('tw-chal-mm').textContent = `${mm.toFixed(1)} mm`;
    TU.pressAnim = null; holdPress(travelT(def, mm));
  });
  $('tw-chal-done').addEventListener('click', () => {
    const mm = $('tw-chal-range').value / 10;
    endChallenge();
    tutorLog('you', `(stopped at ${mm.toFixed(1)} mm)`);
    tutorSend(`I stopped the key at ${mm.toFixed(1)} mm.`, true);
  });
}

// What the tutor put on screen that moves with the model: a press it's driving, arrows, the graph's dot.
function stepTutorVisuals(now) {
  if (!TU || S.mode !== 'tutor') return;
  stepPressAnim(now); stepArrows(); stepGraph(now);
  // A question card sits on the right, below the gauge or graph when one is up, so they never overlap.
  if (TU.card) {
    const sr = stage.getBoundingClientRect(), above = ['tw-gauge', 'tw-graph'].map(id => $(id)).filter(el => !el.hidden);
    const top = Math.max(64, ...above.map(el => el.getBoundingClientRect().bottom - sr.top + 12));
    $('tw-qcard').style.top = `${Math.round(top)}px`;
  }
}

// The orb follows the voice: the tutor's loudness while it speaks, the learner's while it listens.
function stepTutor(now) {
  stepTutorVisuals(now);
  if (!TU?.conv || TU.status !== 'live') return;
  stepReply(now);  // also on its own timer (buildTutor), so timing holds when the page draws less often
  let v = 0;
  try { v = TU.mode === 'speaking' ? TU.conv.getOutputVolume() : TU.typed ? 0 : TU.conv.getInputVolume(); } catch {}
  TU.lvl = (TU.lvl || 0) + ((Math.min(1, v * 2.2) || 0) - (TU.lvl || 0)) * 0.35;
  $('tw-orb').style.setProperty('--lvl', TU.lvl.toFixed(3));
}

// ── loop ─────────────────────────────────────────────────────────────────
let lastFrame = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - (lastFrame || now)) / 1000); lastFrame = now;
  if (document.hidden || !root) return;
  stepExplode(now);
  stepPull(now); stepSlide(now);
  updateDeltas(now);
  applyTransforms();
  stepFly(now);
  stepVideo(dt);
  stepMusicTail(now);
  stepContext(dt);
  stepLook(dt);
  stepViewOffset(dt);
  controls.update(dt);  // real seconds, so auto-rotate speed doesn't depend on the display's refresh rate
  stepCut();
  renderer.render(scene, camera);
  stepCallouts(now, dt);
  stepPulse(now);
  stepTutor(now);
}

buildPanel();
loadModel();
requestAnimationFrame(loop);
window.teardown = { cfg, S, camera, controls, select, deselect, play, setExplode, tweenExplode, home, framePart, setMode, goTour, answer, video: V, ctx, boxAt, focusItems, seek: t => { vSeek(t); vPlay(); },
  tutor: TU && { state: TU, tools: tutorTools, start: tutorStart, end: tutorEnd, send: tutorSend, click: tutorClick } };
