// Browser test helpers: load with  await import('/amd-am5/dev/test-helpers.js')
const sleep = ms => new Promise(r => setTimeout(r, ms));
const e = () => window.__am5;
const V = (x, y, z) => new (e().camera.position.constructor)(x, y, z);
const scr = (x, y, z) => { const E = e(); const v = V(x, y, z).project(E.camera); const r = E.renderer.domElement.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; };
const fire = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0, isPrimary: true }));
const clickAt = async (x, y) => { fire(e().renderer.domElement, 'pointerdown', x, y); fire(window, 'pointerup', x, y); };
const clickWorld = (x, y, z) => clickAt(...scr(x, y, z));
const aw = n => { const v = e().anchors[n].getWorldPosition(V(0, 0, 0)); return [v.x, v.y, v.z]; };
const tray = name => [...document.querySelectorAll('[aria-label="Parts tray"] button')].find(b => b.textContent.includes(name));
const btn = text => [...document.querySelectorAll('button')].find(b => b.textContent.includes(text));
const path = async (x0, y0, x, y, el) => { for (let k = 1; k <= 6; k++) { fire(window, 'pointermove', x0 + (x - x0) * k / 6, y0 + (y - y0) * k / 6); await sleep(30); } fire(window, 'pointerup', x, y); };
const dragTo = async (name, wx, wy, wz) => { const b = tray(name); const r = b.getBoundingClientRect(); fire(b, 'pointerdown', r.left + 20, r.top + 20); await sleep(50); const [x, y] = scr(wx, wy, wz); await path(r.left + 20, r.top + 20, x, y); };
const dragScene = async (from, to) => { const [a, b] = scr(...from); fire(e().renderer.domElement, 'pointerdown', a, b); await sleep(40); const [x, y] = scr(...to); await path(a, b, x, y); };
const fb = () => document.querySelector('[aria-live]').textContent;
const step = () => document.querySelector('h3')?.textContent;
const idle = async () => { for (let i = 0; i < 80; i++) { await sleep(250); if (!e().tweens.length) { await sleep(400); return; } } };
const settle = async () => { for (let i = 0; i < 80; i++) { await sleep(250); const c = e().cam, g = e().goal; if (Math.abs(c.dist - g.dist) < 1 && Math.abs(c.theta - g.theta) < 0.01 && c.target.distanceTo(g.target) < 0.5 && !e().tweens.length) { await sleep(200); return; } } };
window.T = { sleep, scr, clickWorld, clickAt, dragTo, dragScene, fb, step, fire, tray, btn, aw, idle, settle };
