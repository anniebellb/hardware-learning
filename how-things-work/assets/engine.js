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

const S = {
  explode: 0, explodeTween: null,
  selected: null, preview: null, hover: null,
  hidden: new Set(), xray: false,
  mode: 'explore', tour: 0,
  check: { i: 0, tries: 0, firstTry: 0, solved: false },
  action: null, fly: null, hintGone: false,
};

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
  if (S.mode !== 'video') { const lift = h * (cfg.camera?.lift ?? 0.05); return { x0: 0, x1: w, y0: -lift, y1: h - lift }; }
  const sr = stage.getBoundingClientRect(), edge = id => { const el = $(id); return el.hidden ? null : el.getBoundingClientRect(); };
  const g = edge('tw-gauge'), pl = edge('tw-player');
  const y0 = g ? g.bottom - sr.top + 12 : 20, y1 = pl ? pl.top - sr.top - 12 : h - 20;
  return { x0: 20, x1: w - 20, y0, y1: Math.max(y0 + h * 0.3, y1) };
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

function applyTransforms(explode = S.explode) {
  for (const [name, n] of Object.entries(nodes)) {
    n.obj.position.copy(n.pos).addScaledVector(n.off, explode);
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
  if (A.ext && !gaugePinned) { /* in the video, readouts only show where the scene asks for the gauge */ }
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
  const VF = S.mode === 'video' && S.vfocus?.nodes.size ? S.vfocus : null;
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
    for (const mat of mats(m)) {
      const o = mat.userData.orig;
      mat.userData.goal = ghost ? Math.min(o.opacity, near ? 0.3 : focus || VF ? GHOST : XRAY) : o.opacity;
      if (ghost && !mat.transparent) { mat.transparent = true; mat.depthWrite = false; mat.needsUpdate = true; }
      mat.emissive.copy(o.emissive);
      if (p && inFocus) mat.emissive.copy(p._color).multiplyScalar(0.14);
      else if (p && S.hover === pid && !ghost && S.mode !== 'check') mat.emissive.copy(p._color).multiplyScalar(0.12);
      else if (p && S.hover === pid && S.mode === 'check') mat.emissive.setScalar(0.12);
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
  applyTransforms(explode);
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
  const pad = (cfg.camera?.padding ?? 1.35) * (S.mode === 'video' ? 1.08 : 1);  // a little air for the callout labels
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
  if (pid && S.mode !== 'check') showTip(partById[pid], e); else hideTip();
});
canvas.addEventListener('pointerleave', () => { S.hover = null; applyLook(); hideTip(); });
canvas.addEventListener('pointerup', e => {
  if (!down || e.button !== 0) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
  if (moved > 5) return;
  const pid = pick(e);
  if (S.mode === 'check') return answer(pid);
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
function play(id, { duration } = {}) {
  const def = actionById[id]; if (!def || !root) return;
  S.action = { def, dur: duration || def.duration, start: performance.now(), fired: new Set() };
  document.querySelectorAll('.tw-action').forEach(b => b.classList.toggle('on', b.dataset.id === id));
  $('tw-readout').hidden = !def.readout || !!def.gauge;
  $('tw-gauge').hidden = !def.gauge;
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
  for (const m of ['video', 'try', 'explore', 'tour', 'check']) $(`tw-${m}`).hidden = m !== mode;
  stage.classList.toggle('tw-in-video', mode === 'video');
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
  $('tw-badge').hidden = mode === 'video';
  deselect(); hideTip();
  if (mode === 'tour') goTour(0);
  if (mode === 'check') startCheck();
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

  const modes = [...(V ? [['video', 'Video']] : []), ...(cfg.challenges?.length ? [['try', 'Try it']] : []), ['explore', 'Explore'], ...(cfg.tour?.length ? [['tour', 'Tour']] : []), ...(cfg.checks?.length ? [['check', 'Quiz']] : [])];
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
  acts.addEventListener('click', e => { const b = e.target.closest('.tw-action'); if (b) { learnerTookOver(); play(b.dataset.id); } });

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
  V.cue = c;
  const ex = c.explode ?? explodeGoal(), items = focusItems(c.focus), ms = k => instant ? 0 : k;
  setAutoRotate(!!c.spin && !REDUCED);
  if (instant) setExplode(ex); else tweenExplode(ex);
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
    else frameBox(boxAt(ex, null, frame.flatMap(it => it.nodes)), c.view || partById[frame[0].part].view || null, ms(c.cameraMs ?? 1200), boxAt(ex));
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
let callouts = [];
const SVGNS = 'http://www.w3.org/2000/svg';
function clearCallouts() { callouts = []; $('tw-callouts').innerHTML = '<svg></svg>'; }
function renderCallouts(items) {
  const box = $('tw-callouts'), svg = box.querySelector('svg') || box.appendChild(document.createElementNS(SVGNS, 'svg'));
  const keyOf = it => it.nodes.join('+') + '|' + (it.label || '');
  const want = items.map(keyOf);
  for (const c of callouts) {
    if (want.includes(c.key)) continue;
    for (const el of [c.dot, c.tag, c.path]) { el.classList.add('out'); setTimeout(() => el.remove(), 400); }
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
  const show = S.mode === 'video' && V?.started && !V.ended && !V.interrupted && callouts.length && root;
  $('tw-callouts').hidden = !show;
  if (!show) return;
  const w = stage.clientWidth, h = stage.clientHeight, sr = safeRect();
  // Where each piece is on screen, then label slots: stacked top to bottom in the order of the pieces.
  const spots = callouts.map(c => {
    _cb.makeEmpty();
    for (const name of c.it.nodes) if (nodes[name]) _cb.expandByObject(nodes[name].obj);
    _cb.getCenter(_cv).project(camera);
    return { c, x: (_cv.x + 1) / 2 * w, y: (1 - _cv.y) / 2 * h };
  });
  const right = spots.reduce((a, s) => a + s.x, 0) / spots.length < w * 0.55;  // one side for all labels
  const order = [...spots].sort((a, b) => a.y - b.y);
  let floor = sr.y0 + 18;
  for (const s of order) {
    s.ty = Math.max(floor, s.y - Math.min(80, h * 0.12));
    floor = s.ty + 44;
  }
  const lift = Math.max(0, order[order.length - 1].ty - (sr.y1 - 18));  // keep the stack inside the safe area
  const ease = REDUCED ? 1 : Math.min(1, dt * 7);
  for (const s of spots) {
    const c = s.c, tx = s.x + (right ? 1 : -1) * Math.min(150, w * 0.2), ty = s.ty - lift;
    if (c.lx === null) { c.lx = tx; c.ly = ty; } else { c.lx += (tx - c.lx) * ease; c.ly += (ty - c.ly) * ease; }
    c.dot.style.transform = `translate(${s.x}px, ${s.y}px)`;
    c.tag.style.transform = `translate(${c.lx}px, ${c.ly}px) translate(${right ? '0' : '-100%'}, -50%)`;
    c.path.setAttribute('d', `M${s.x},${s.y} L${c.lx},${c.ly}`);
    if (c.dot.classList.contains('pending')) requestAnimationFrame(() => [c.dot, c.tag, c.path].forEach(el => el.classList.remove('pending')));
  }
  // Glow: a slow pulse in each part's color; a fast flicker while current is flowing.
  const fast = V.cue?.current;
  const k = REDUCED ? 0.16 : fast ? 0.12 + 0.16 * Math.abs(Math.sin(now / 70)) : 0.1 + 0.12 * (0.5 + 0.5 * Math.sin(now / 280));
  const byNode = new Map(callouts.flatMap(c => c.it.nodes.map(n => [n, partById[c.it.part]._color])));
  for (const m of meshes) { const col = byNode.get(m.userData.node); if (col) for (const mat of mats(m)) mat.emissive.copy(col).multiplyScalar(k); }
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
  $('tw-end-quiz').addEventListener('click', () => setMode('check'));
  $('tw-end-replay').addEventListener('click', () => { vSeek(0); vPlay(); });
  document.addEventListener('keydown', e => {
    if (S.mode === 'video' && e.key === ' ' && !['INPUT', 'BUTTON'].includes(e.target.tagName)) { e.preventDefault(); toggle(); }
  });
  syncPlayer(); renderChapters();
}

// ── loop ─────────────────────────────────────────────────────────────────
let lastFrame = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - (lastFrame || now)) / 1000); lastFrame = now;
  if (document.hidden || !root) return;
  stepExplode(now);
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
}

buildPanel();
loadModel();
requestAnimationFrame(loop);
window.teardown = { cfg, S, camera, controls, select, deselect, play, setExplode, tweenExplode, home, framePart, setMode, goTour, answer, video: V, ctx, boxAt, focusItems, seek: t => { vSeek(t); vPlay(); } };
