// 破壞系統：物件的剛體、耐打程度、受損、碎裂、碎片回收都在這裡。
// 用一般 <script> 載入，只有 createBreaking 一個全域函式。
//
// 流程：strike()（被棒子打）和 readImpacts()（撞到東西）→ hurt() 扣血
//        還沒壞 → wound()：掉一個零件、斷一截、或打凹
//        壞了   → 排進 doomed，每格最多碎幾個 → shatterProp()：換成一堆碎片
// 碎片先是有物理的（live，最多 LIVE 塊），滿了就把最舊、已經停下來的變成純擺設（scrap），留在地上。
// 收拾（cleanup.js 用）：每個物件開場時留一份原稿（first），restore() 照原稿放回原位；同一個 rec 一直用下去，不會換成新的。
// 紙屑大戰：hold() 之後什麼都打不壞，重的東西也推不動
// scraps：地上的碎片最多留幾塊，沒給就是 6000
function createBreaking({ THREE, RAPIER, world, scene, groups, scraps, on = () => {} }) {
const LIVE = 260, SCRAP = scraps ?? 6000;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// hp：撐得住幾棒（一棒大約扣 1）。frail：每 1 公尺／秒的撞擊速度扣多少。from：比這慢的碰撞不算傷。cut：碎成什麼。
const KIND = {
  glass:   { hp: () => 0.7, frail: 0.6, from: 2, cut: cutGlass },
  ceramic: { hp: () => 0.75, frail: 0.4, from: 2, cut: cutGlass },
  screen:  { hp: () => 1.1, frail: 0.45, from: 1.2, cut: cutScreen },
  plant:   { hp: m => 0.75 + m * 0.02, frail: 0.25, from: 2, cut: cutPlant },
  paper:   { hp: m => 0.75 + m * 0.03, frail: 0.1, from: 3, cut: cutPaper },
  plastic: { hp: m => 0.9 + m * 0.04, frail: 0.15, from: 2, cut: cutPlastic },
  soft:    { hp: m => 1.1 + m * 0.05, frail: 0.08, from: 2.5, cut: cutSoft },
  wood:    { hp: m => clamp(1.3 + m * 0.07, 1.3, 3.5), frail: 0.12, from: 2, cut: cutWood },
  metal:   { hp: m => clamp(0.9 + m * 0.065, 1, 3.5), frail: 0.07, from: 2.5, cut: cutMetal },
};

// ---- 碎片的形狀：每種一個 InstancedMesh，單位大小，靠矩陣拉成需要的尺寸（y 是厚度） ----
function prism(points) {                                       // 多邊形（x、z 平面，逆時針）拉出 1 單位厚
  const pos = [], v = (i, y) => pos.push(points[i][0], y, points[i][1]);
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(points.map(p => new THREE.Vector2(...p)), [])) {
    v(a, 0.5); v(c, 0.5); v(b, 0.5); v(a, -0.5); v(b, -0.5); v(c, -0.5);
  }
  points.forEach((_, i) => { const j = (i + 1) % points.length; v(i, 0.5); v(j, 0.5); v(j, -0.5); v(i, 0.5); v(j, -0.5); v(i, -0.5); });
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
function warp(g, f) {                                          // 逐點移動
  const p = g.attributes.position, v = vec();
  for (let i = 0; i < p.count; i++) { f(v.fromBufferAttribute(p, i)); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}
const triangle = prism([[-1 / 3, -1 / 3], [2 / 3, -1 / 3], [-1 / 3, 2 / 3]]);
const SHAPES = {
  box: new THREE.BoxGeometry(1, 1, 1),
  plank: prism([[-0.5, -0.5], [0.42, -0.5], [0.5, -0.32], [0.36, -0.15], [0.47, 0.02], [0.3, 0.2], [0.5, 0.36], [0.38, 0.5], [-0.5, 0.5]]),   // 一端是斷口
  splinter: prism([[-0.5, 0], [-0.1, -0.5], [0.5, 0.1], [0.05, 0.5]]),
  bent: warp(new THREE.BoxGeometry(1, 1, 1, 5, 1, 3), v => { v.y += 1.8 * Math.sin(v.x * 4 + v.z * 2.5) + 1.2 * v.x * v.z; }),
  clump: warp(new THREE.IcosahedronGeometry(0.56, 1), v => v.multiplyScalar(0.86 + 0.2 * Math.sin(v.x * 23 + v.y * 31 + v.z * 17))),
  shard: triangle,
  glass: triangle,
};
const solidMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
const glassMat = new THREE.MeshStandardMaterial({ roughness: 0.15, transparent: true, opacity: 0.55 });
const pools = {}, piles = {};                                  // 還在動的每格整份重傳，所以和停下來的分開放
for (const [name, geometry] of Object.entries(SHAPES)) for (const [group, cap] of [[pools, LIVE], [piles, SCRAP]]) {
  const mesh = new THREE.InstancedMesh(geometry, name === 'glass' ? glassMat : solidMat, cap);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = name !== 'glass';
  mesh.receiveShadow = true;
  scene.add(mesh);
  group[name] = { mesh, free: [] };
}

// ---- 切割：把一個方塊 { c: 中心, s: 尺寸, color } 切成碎片規格，放進 out ----
const byLength = s => [0, 1, 2].sort((a, b) => s[b] - s[a]);   // [最長軸, 中間軸, 最薄軸]
const mix = (color, other, k) => new THREE.Color(color).lerp(new THREE.Color(other), k).getHex();
function putBox(out, shape, { c, s, color }, flip = false) {
  const [a, b, t] = byLength(s), local = new THREE.Matrix4(), e = local.elements, sign = flip ? -1 : 1;
  e.fill(0); e[15] = 1;
  e[a] = s[a] * sign; e[4 + t] = s[t]; e[8 + b] = s[b] * sign;
  if (local.determinant() < 0) e[8 + b] *= -1;
  out.push({ shape, c, local, half: s.map(v => v / 2), color, area: s[a] * s[b], long: s[a] });
}
function putTri(out, shape, { c, color }, [a, b, t], thick, A, B, C) {
  const g = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3], local = new THREE.Matrix4(), e = local.elements;
  e.fill(0); e[15] = 1; e[4 + t] = thick;
  const edges = (p, q) => { e[a] = p[0] - A[0]; e[b] = p[1] - A[1]; e[8 + a] = q[0] - A[0]; e[8 + b] = q[1] - A[1]; };
  edges(B, C);
  if (local.determinant() < 0) edges(C, B);
  const center = [...c], half = [0, 0, 0], reach = i => Math.max(...[A, B, C].map(p => Math.abs(p[i] - g[i])));
  center[a] += g[0]; center[b] += g[1];
  half[a] = reach(0) * 0.6; half[b] = reach(1) * 0.6; half[t] = thick / 2;
  out.push({ shape, c: center, local, half, color, area: Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])) / 2, long: 2 * Math.max(reach(0), reach(1)) });
}
const hollow = s => Math.min(...s) > 0.12;
function faces(box, t) {                                       // 厚的東西當成空心的箱子：拆成六片板
  if (!hollow(box.s)) return [box];
  return [0, 1, 2].flatMap(i => [-1, 1].map(side => {
    const c = [...box.c], s = [...box.s];
    c[i] += side * (s[i] - t) / 2; s[i] = t;
    return { c, s, color: box.color };
  }));
}
function split(box, axis, n) {                                 // 沿一個軸切成 n 段，長短不一
  const cuts = [0, ...Array.from({ length: n - 1 }, (_, i) => (i + 1 + rand(-0.25, 0.25)) / n), 1];
  return cuts.slice(1).map((end, i) => {
    const c = [...box.c], s = [...box.s];
    c[axis] += ((cuts[i] + end) / 2 - 0.5) * box.s[axis]; s[axis] *= end - cuts[i];
    return { c, s, color: box.color };
  });
}
function planks(out, box, n) { split(box, byLength(box.s)[0], n).forEach((q, i) => putBox(out, 'plank', q, i > 0 && (i === n - 1 || Math.random() < 0.5))); }
function cutWood(out, box) {
  for (const f of faces(box, 0.03)) planks(out, f, Math.max(...f.s) > 0.35 ? 2 : 1);   // 只斷成兩大塊，之後還能再打斷
  const [a] = byLength(box.s), raw = mix(box.color, 0xf0d6a8, 0.45);
  for (let i = Math.min(4, Math.round(box.s[a] * 4)); i > 0; i--) {   // 細長的木刺
    const len = rand(0.18, 0.42), c = box.c.map((v, k) => v + rand(-0.4, 0.4) * box.s[k]);
    out.push({ shape: 'splinter', c, local: new THREE.Matrix4().makeRotationY(rand(0, 6.3)).scale(vec(len, 0.022, rand(0.03, 0.06))), half: [len * 0.3, 0.011, len * 0.3], color: raw, area: len * 0.05, long: len });
  }
}
function cutGlass(out, box, at, clear) {                       // 從打中的地方往外裂的三角片
  const thick = hollow(box.s);
  for (const f of faces(box, 0.025)) {
    const axes = byLength(f.s), [a, b, t] = axes, sa = f.s[a] / 2, sb = f.s[b] / 2;
    const p = thick ? [rand(-0.5, 0.5) * sa, rand(-0.5, 0.5) * sb] : [clamp(at[a] - f.c[a], -0.7 * sa, 0.7 * sa), clamp(at[b] - f.c[b], -0.7 * sb, 0.7 * sb)];
    const rim = [], corners = [[-sa, -sb], [sa, -sb], [sa, sb], [-sa, sb]];
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % 4], n = thick ? 1 : clamp(Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.55), 1, 3);
      for (let k = 0; k < n; k++) { const m = k && (k + rand(-0.3, 0.3)) / n; rim.push([from[0] + (to[0] - from[0]) * m, from[1] + (to[1] - from[1]) * m]); }
    });
    const inner = rim.map(e => { const k = thick ? 0 : rand(0.2, 0.55); return [p[0] + (e[0] - p[0]) * k, p[1] + (e[1] - p[1]) * k]; });
    const shape = clear ? 'glass' : 'shard', depth = Math.max(0.012, f.s[t] * (thick ? 1 : 0.5));
    rim.forEach((e, i) => {
      const j = (i + 1) % rim.length;
      putTri(out, shape, f, axes, depth, e, rim[j], inner[i]);
      if (!thick) putTri(out, shape, f, axes, depth, inner[i], rim[j], inner[j]);
    });
  }
}
function cutScreen(out, box, at) {
  if (Math.max(...box.s) < 0.3) return putBox(out, 'box', box);
  const [, , t] = byLength(box.s), s = [...box.s], skin = [...box.s];
  skin[t] = 0.02; s[t] = Math.max(0.02, s[t] * 0.6);
  cutGlass(out, { c: box.c, s: skin, color: mix(box.color, 0x5b7488, 0.45) }, at);
  planks(out, { c: box.c, s, color: box.color }, 2);
}
function cutMetal(out, box) {
  for (const f of faces(box, 0.025)) { const [a] = byLength(f.s); for (const q of split(f, a, f.s[a] > 0.8 ? 2 : 1)) putBox(out, 'bent', q); }
  if (hollow(box.s)) for (let i = 0; i < 3; i++)               // 裡面的機件
    putBox(out, i ? 'box' : 'clump', { c: box.c.map((v, k) => v + rand(-0.3, 0.3) * box.s[k]), s: [rand(0.12, 0.22), rand(0.06, 0.14), rand(0.1, 0.18)], color: 0x3b4046 });
}
function cutPlastic(out, box) { for (const f of faces(box, 0.02)) planks(out, f, Math.max(...f.s) > 0.25 ? 2 : 1); }
function cells(box, size, most) {                              // 切成一格一格
  return [0, 1, 2].reduce((list, axis) => list.flatMap(q => split(q, axis, clamp(Math.round(box.s[axis] / size), 1, most))), [box]);
}
function cutSoft(out, box) {
  const [a, b] = byLength(box.s);
  if (box.s[a] > box.s[b] * 4) return putBox(out, 'bent', box);
  for (const q of cells(box, 0.22, 3)) putBox(out, 'clump', { ...q, s: q.s.map(v => Math.max(v, 0.05) * 1.1) });
}
function cutPaper(out, box) {
  const [, , t] = byLength(box.s);
  for (const q of cells(box, 0.16, 3)) { q.s[t] = Math.min(q.s[t], 0.014); putBox(out, 'bent', q); }
}
function cutPlant(out, box, at) {
  const { r, g, b } = new THREE.Color(box.color);
  if (g > r && g > b) for (const q of cells(box, 0.2, 2)) putBox(out, 'clump', q); else cutGlass(out, box, at);
}

// ---- 碎片 ----
const live = [], scrap = [];                                    // 都是舊的在前面
const perched = [], falling = [];                               // scrap 裡停在別的東西上面的、正在往下掉的
const tmpM = new THREE.Matrix4(), tmpV = vec(), tmpQ = new THREE.Quaternion(), ONE = vec(1, 1, 1), tint = new THREE.Color(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
let clock = 0, brokenCount = 0, awakeCount = 0;

const slotIn = pool => (pool.free.length ? pool.free.pop() : pool.mesh.count++);
function touch(attr, slot) { attr.addUpdateRange(slot * attr.itemSize, attr.itemSize); attr.needsUpdate = true; }   // piles 只上傳有改的
function place(p, t, r) {
  tmpM.compose(tmpV.copy(t), tmpQ.copy(r), ONE).multiply(p.local).toArray(p.pool.mesh.instanceMatrix.array, p.slot * 16);
  p.pool.mesh.instanceMatrix.needsUpdate = true;
}
function release(p) {
  const m = p.pool.mesh.instanceMatrix;
  ZERO.toArray(m.array, p.slot * 16);
  if (p.pool === pools[p.shape]) m.needsUpdate = true; else touch(m, p.slot);
  p.pool.free.push(p.slot);
}
function discard(p) { p.gone = true; release(p); }
function retire(i) {                                           // 物理碎片 → 純擺設
  const [p] = live.splice(i, 1);
  const y = p.body.translation().y;
  if (y > 0.12) (p.body.isSleeping() ? perched : falling).push(p);   // 還在半空中就讓它自己落地
  world.removeRigidBody(p.body);
  p.body = null; p.y = y; p.drop = 0;
  if (scrap.length >= SCRAP) discard(scrap.shift());
  const from = p.pool.mesh, pile = piles[p.shape], to = pile.mesh, slot = slotIn(pile);
  for (const name of ['instanceMatrix', 'instanceColor']) {
    const n = from[name].itemSize;
    for (let k = 0; k < n; k++) to[name].array[slot * n + k] = from[name].array[p.slot * n + k];
    touch(to[name], slot);
  }
  release(p);
  p.pool = pile; p.slot = slot;
  scrap.push(p);
}
function makeRoom() {
  let i = live.findIndex(p => p.still > 0.3);
  if (i < 0) i = live.findIndex(p => p.y < 0.2);
  retire(Math.max(i, 0));
}
// 把規格變成會飛的碎片。pose：原物件的位置和角度；at：從哪裡炸開（世界座標）
function spawn(specs, pose, { vel, spin, at, burst, mass, kind, most = 22 }) {
  if (live.length > LIVE * 0.8) most = Math.ceil(most * 0.6);  // 場面很亂時少切幾塊
  const list = specs.filter(s => s.long > 0.07).sort((a, b) => b.area - a.area).slice(0, most);
  const total = list.reduce((v, s) => v + s.area, 0), offset = vec(), out = vec(), v = vec();
  for (const s of list) {
    if (live.length >= LIVE) makeRoom();
    offset.fromArray(s.c).applyQuaternion(pose.q);
    const pos = { x: pose.p.x + offset.x, y: Math.max(0.02, pose.p.y + offset.y), z: pose.p.z + offset.z };
    out.set(pos.x - at.x, (pos.y - at.y) * 0.5, pos.z - at.z).normalize().multiplyScalar(burst * rand(0.4, 1.1));
    v.crossVectors(spin, offset).add(vel).add(out);
    v.x += rand(-0.6, 0.6); v.y += burst * rand(0.15, 0.6); v.z += rand(-0.6, 0.6);
    v.clampLength(0, 13); v.y = Math.min(v.y, 7);              // 牆高 6 公尺，不能飛出去
    const m = clamp(mass * s.area / total, 0.15, 8), wild = 9 / (0.4 + s.long);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(pose.q)
      .setLinvel(v.x, v.y, v.z).setAngvel({ x: rand(-wild, wild), y: rand(-wild, wild), z: rand(-wild, wild) })
      .setLinearDamping(0.15).setAngularDamping(0.7).setCcdEnabled(true));
    world.createCollider(RAPIER.ColliderDesc.cuboid(...s.half.map(h => Math.max(0.012, h * 0.92))).setMass(m).setFriction(0.6).setRestitution(0.15)
      .setCollisionGroups(groups.debris).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(m * 90), body);
    const pool = pools[s.shape], slot = slotIn(pool);
    const p = { debris: true, kind, shape: s.shape, pool, slot, local: s.local, half: s.half, long: s.long, color: s.color, mass: m, body,
      radius: s.long / 2, v: v.clone(), w: 0, x: pos.x, y: pos.y, z: pos.z, born: clock, still: 0, slowed: false, quiet: 0 };
    body.userData = p;
    pool.mesh.setColorAt(slot, tint.setHex(s.color).multiplyScalar(rand(0.86, 1.06)));
    pool.mesh.instanceColor.needsUpdate = true;
    place(p, pos, pose.q);
    live.push(p);
  }
}
function snap(p, vel, at) {                                    // 大塊的碎片再打一次會斷成兩截
  const specs = [], box = { c: [0, 0, 0], s: p.half.map(h => h * 2), color: p.color }, shape = p.shape === 'box' ? 'plank' : p.shape;
  split(box, byLength(box.s)[0], 2).forEach((q, i) => putBox(specs, shape, q, i > 0));
  const pose = { p: vec().copy(p.body.translation()), q: new THREE.Quaternion().copy(p.body.rotation()) };
  live.splice(live.indexOf(p), 1);
  world.removeRigidBody(p.body);
  discard(p);
  spawn(specs, pose, { vel, spin: vec(), at, burst: 2.5, mass: p.mass, kind: p.kind });
}

// ---- 物件 ----
const props = [], doomed = [];
const HEAVY = 9;                                               // 超過幾公斤算重：紙屑大戰時固定不動，也擋得住人。椅子剛好 9 公斤，不算
let sturdy = false;                                            // 紙屑大戰：東西都打不壞，見 hold()

function addCollider(rec, { c, s }) {
  return world.createCollider(RAPIER.ColliderDesc.cuboid(s[0] / 2, s[1] / 2, s[2] / 2).setTranslation(c[0], c[1], c[2])
    .setDensity(rec.density).setFriction(0.5).setRestitution(0.1).setCollisionGroups(groups.prop)
    .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(rec.mass * 45), rec.body);
}
const toBox = ([x, y, z, w, h, d, color]) => ({ c: [x, y + h / 2, z], s: [w, h, d], color, collider: null });
function embody(rec) {                                         // 照原稿做一份新的剛體、碰撞和零件，放在原位
  const { first, home } = rec, desc = first.anchored ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic().setSleeping(true);
  rec.body = world.createRigidBody(desc.setTranslation(home.x, home.y, home.z).setRotation(first.turn)
    .setLinearDamping(0.2).setAngularDamping(0.8).setCcdEnabled(true));   // CCD：飛再快也不會穿牆
  rec.anchored = first.anchored;
  rec.parts = first.parts.map(toBox);
  for (const box of first.hull.map(toBox)) {
    const collider = addCollider(rec, box);
    const part = rec.parts.find(p => !p.collider && p.c.every((v, i) => Math.abs(v - box.c[i]) < 0.01 && Math.abs(p.s[i] - box.s[i]) < 0.01));
    if (part) part.collider = collider;                        // 這個零件掉了，碰撞也要跟著拿掉
  }
  rec.big = rec.parts.reduce((a, b) => (b.s[0] * b.s[1] * b.s[2] > a.s[0] * a.s[1] * a.s[2] ? b : a));
  rec.hp = rec.full; rec.wounds = 0; rec.owner = rec.doom = null; rec.broken = false;
  rec.body.userData = rec;
}
function add({ mesh, parts, hull = parts, mass, anchored = false, opacity = 1, kind = 'wood', fx = [], locked = false }) {
  const rec = { mesh, body: null, mass, anchored, locked, awake: false, home: mesh.position.clone(), kind: KIND[kind] ? kind : 'wood', fx, hp: 0, full: 0, broken: false,
    away: false, fresh: false,                                 // away：好好的，只是先收起來（這時 broken 也是 true）｜fresh：剛換新的，還沒壞過
    first: { geometry: mesh.geometry, turn: mesh.quaternion.clone(), parts, hull, anchored, box: { mid: vec(), half: vec() } },
    clear: opacity < 1, parts: null, density: mass / hull.reduce((v, p) => v + p[3] * p[4] * p[5], 0),
    v: vec(), w: vec(), wounds: 0, left: false, quiet: 0, doom: null, owner: null, box: { mid: vec(), half: vec() } };
  rec.style = KIND[rec.kind];
  rec.full = rec.style.hp(mass);
  embody(rec);
  rec.color = new THREE.Color(rec.big.color).getHex();
  const lo = [0, 1, 2].map(i => Math.min(...rec.parts.map(p => p.c[i] - p.s[i] / 2))), hi = [0, 1, 2].map(i => Math.max(...rec.parts.map(p => p.c[i] + p.s[i] / 2)));
  rec.mid = vec(...lo.map((v, i) => (v + hi[i]) / 2)); rec.ext = vec(...lo.map((v, i) => (hi[i] - v) / 2));
  rec.radius = rec.ext.length();
  bounds(rec);
  rec.first.box.mid.copy(rec.box.mid); rec.first.box.half.copy(rec.box.half);
  props.push(rec);
  return rec;
}

// 物件目前佔的範圍（世界座標，中心和半徑）
const rot = new THREE.Matrix4();
function bounds(rec) {
  const { box } = rec, e = rot.makeRotationFromQuaternion(tmpQ.copy(rec.body.rotation())).elements, { x, y, z } = rec.ext;
  box.half.set(Math.abs(e[0]) * x + Math.abs(e[4]) * y + Math.abs(e[8]) * z, Math.abs(e[1]) * x + Math.abs(e[5]) * y + Math.abs(e[9]) * z, Math.abs(e[2]) * x + Math.abs(e[6]) * y + Math.abs(e[10]) * z);
  box.mid.copy(rec.mid).applyMatrix4(rot).add(rec.body.translation());
  return box;
}
const apart = (a, b, gap) => Math.abs(a.mid.x - b.mid.x) > a.half.x + b.half.x + gap || Math.abs(a.mid.z - b.mid.z) > a.half.z + b.half.z + gap || Math.abs(a.mid.y - b.mid.y) > a.half.y + b.half.y + gap;

function free(rec) {
  const { mesh, body } = rec;
  if (rec.home.distanceToSquared(mesh.position) > 1e-4) { body.setTranslation(mesh.position, true); body.setRotation(mesh.quaternion, true); }   // 被同事或主角推開的門只有畫面在動：從開著的位置飛出去，不要先跳回門框
  rec.anchored = false; body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
}
function onWall(box) {                                         // 自己就掛在牆上，不靠別的東西撐
  let found = false;
  world.intersectionsWithShape(box.mid, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Cuboid(box.half.x + 0.06, box.half.y, box.half.z + 0.06),
    c => { const b = c.parent(); found = !!b && b.isFixed() && !b.userData; return !found; });
  return found;
}
function wakeAround(rec) {                                     // 它離開或碎掉了：靠著它、疊在上面的都要跟著動
  rec.left = true;
  const { mid, half } = rec.box;
  for (const p of props) {
    if (p === rec || p.awake || apart(rec.box, p.box, 0.06)) continue;
    if (!p.anchored) { p.body.wakeUp(); continue; }
    if (sturdy) continue;                                      // 掛著的東西不會因為旁邊的椅子被推走就掉下來
    const bottom = p.box.mid.y - p.box.half.y, onTop = Math.abs(bottom - mid.y - half.y) < 0.06;
    if (bottom > 0.15 && (onTop || !onWall(p.box))) free(p);
  }
}

function emit(type, rec, pos, dir, strength, more) {
  let size;
  if (rec.debris) size = { x: rec.half[0] * 2, y: rec.half[1] * 2, z: rec.half[2] * 2 };
  else { const { half } = rec.box; size = { x: half.x * 2, y: half.y * 2, z: half.z * 2 }; }
  on({ type, kind: rec.kind, fx: rec.debris ? [] : rec.fx, pos: { x: pos.x, y: pos.y, z: pos.z }, dir: { x: dir.x, y: dir.y, z: dir.z }, strength: clamp(strength), size, color: rec.color, mass: rec.mass, ...more });
}

// ---- 受損的外觀 ----
// 第一次受損時把模型的大三角形切細，之後才凹得下去；同時記下每個點屬於哪個零件
function soften(rec) {
  const src = rec.mesh.geometry, names = Object.keys(src.attributes).sort((a, b) => (b === 'position') - (a === 'position'));   // 位置排最前面
  const read = i => names.flatMap(n => { const a = src.attributes[n]; return Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k)); });
  const gap = ({ c, s }, p) => {                               // 離零件表面多遠
    const x = Math.abs(p[0] - c[0]) - s[0] / 2, y = Math.abs(p[1] - c[1]) - s[1] / 2, z = Math.abs(p[2] - c[2]) - s[2] / 2;
    return Math.abs(Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(Math.max(x, y, z), 0));
  };
  const count = src.index ? src.index.count : src.attributes.position.count, stack = [], done = [];
  rec.owner = [];
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => read(src.index ? src.index.getX(i + k) : i + k)), mid = [0, 1, 2].map(k => (a[k] + b[k] + c[k]) / 3);
    let owner = rec.parts[0], best = Infinity;
    for (const part of rec.parts) { const d = gap(part, mid); if (d < best) { best = d; owner = part; } }
    stack.push([a, b, c, owner]);
  }
  const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), half = (p, q) => p.map((v, i) => (v + q[i]) / 2);
  while (stack.length) {
    const [a, b, c, owner] = stack.pop(), ab = far(a, b), bc = far(b, c), ca = far(c, a), m = Math.max(ab, bc, ca);
    if (m < 0.22 || done.length > 4000) { done.push(a, b, c); rec.owner.push(owner, owner, owner); continue; }
    if (m === ab) { const h = half(a, b); stack.push([a, h, c, owner], [h, b, c, owner]); }
    else if (m === bc) { const h = half(b, c); stack.push([a, b, h, owner], [a, h, c, owner]); }
    else { const h = half(c, a); stack.push([a, b, h, owner], [h, b, c, owner]); }
  }
  const g = new THREE.BufferGeometry();
  let from = 0;
  for (const n of names) {
    const size = src.attributes[n].itemSize, data = new Float32Array(done.length * size);
    done.forEach((v, i) => { for (let k = 0; k < size; k++) data[i * size + k] = v[from + k]; });
    g.setAttribute(n, new THREE.BufferAttribute(data, size));
    from += size;
  }
  rec.mesh.geometry = g;                                       // src 就是原稿，留著復原用
}
function reshape(rec, f) {
  if (!rec.owner) soften(rec);
  let i = 0;
  warp(rec.mesh.geometry, v => f(v, rec.owner[i++]));
  rec.mesh.geometry.attributes.position.needsUpdate = true;
}
const toLocal = (rec, p) => vec().copy(p).sub(rec.body.translation()).applyQuaternion(new THREE.Quaternion().copy(rec.body.rotation()).invert());
function dent(rec, at, dir, amount) {                          // 打中的地方凹進去，整個歪一點
  const p = toLocal(rec, at), d = vec().copy(dir).applyQuaternion(new THREE.Quaternion().copy(rec.body.rotation()).invert());
  const r = 0.25 + rec.radius * 0.35, deep = Math.min(0.17, rec.radius * 0.3) * clamp(amount, 0.4, 1.1), floor = rec.mid.y - rec.ext.y;
  reshape(rec, v => {
    const k = Math.max(0, 1 - v.distanceTo(p) / r), push = deep * k * k * (3 - 2 * k) + deep * 0.35 * (v.y - floor) / (2 * rec.ext.y);
    const crumple = k * deep * 0.35 * Math.sin(v.x * 37 + v.y * 29 + v.z * 41);
    v.x += d.x * push + crumple; v.y += d.y * push - Math.abs(crumple) * 0.6; v.z += d.z * push + crumple;
  });
}
function lose(rec, part, at, vel) {                            // 整個零件掉下來
  if (part.collider) { world.removeCollider(part.collider, true); part.collider = null; }
  rec.parts.splice(rec.parts.indexOf(part), 1);
  reshape(rec, (v, owner) => { if (owner === part) v.fromArray(part.c); });
  chip(rec, part, at, vel);
}
function chop(rec, part, at, vel) {                            // 從靠近打中的那一端斷掉一截
  const [a] = byLength(part.s), p = toLocal(rec, at).toArray(), side = p[a] < part.c[a] ? -1 : 1, loss = part.s[a] * rand(0.2, 0.32);
  const edge = part.c[a] + side * (part.s[a] / 2 - loss), chunk = { c: [...part.c], s: [...part.s], color: part.color };
  chunk.c[a] = edge + side * loss / 2; chunk.s[a] = loss;
  part.c[a] -= side * loss / 2; part.s[a] -= loss;
  const old = part.collider;
  part.collider = addCollider(rec, part);
  world.removeCollider(old, true);
  reshape(rec, (v, owner) => {
    const past = (v.getComponent(a) - edge) * side;
    if (owner === part && past > -0.02) v.setComponent(a, edge + side * 0.05 * Math.sin((v.x + v.y + v.z - v.getComponent(a)) * 43));
  });
  chip(rec, chunk, at, vel);
  for (const other of rec.parts.filter(q => q !== part && (q.c[a] - edge) * side > 0)) lose(rec, other, at, vel);   // 裝在那一截上的也掉
}
const poseOf = rec => ({ p: vec().copy(rec.body.translation()), q: new THREE.Quaternion().copy(rec.body.rotation()) });
function chip(rec, box, at, vel) {
  const specs = [], share = box.s[0] * box.s[1] * box.s[2] * rec.density;
  rec.style.cut(specs, box, toLocal(rec, at).toArray(), rec.clear);
  spawn(specs, poseOf(rec), { vel, spin: vec(), at, burst: 2, mass: clamp(share, 0.5, 6), kind: rec.kind, most: 5 });
}
function wound(rec, at, dir, amount) {
  const { kind, big } = rec, vel = vec().copy(rec.v).multiplyScalar(0.5).addScaledVector(dir, 1.5), p = toLocal(rec, at), first = rec.wounds++ === 0;
  if (kind === 'metal' || kind === 'screen' || kind === 'ceramic' || kind === 'glass') dent(rec, at, dir, amount);
  const colliders = rec.parts.filter(q => q.collider).length;
  const small = rec.parts.filter(q => q !== big && (!q.collider || colliders > 1));
  const near = small.length && small.reduce((a, b) => (p.distanceTo(tmpV.fromArray(a.c)) < p.distanceTo(vec(...b.c)) ? a : b));
  if (near && kind !== 'screen' && (first || !big.collider)) lose(rec, near, at, vel);
  else if (big.collider && (kind === 'wood' || kind === 'plastic')) chop(rec, big, at, vel);
  else if (!near && kind !== 'metal') dent(rec, at, dir, amount);
}

// ---- 扣血與碎裂 ----
function hurt(rec, amount, at, dir, strength, push) {          // 回傳 true = 這一下打壞了
  if (sturdy || rec.broken || rec.doom || amount <= 0) return false;
  rec.hp -= amount;
  if (rec.hp <= 0) { rec.doom = { at: vec().copy(at), dir: vec().copy(dir), strength, push }; doomed.push(rec); return true; }
  if (amount > 0.3 && rec.radius > 0.14) wound(rec, at, dir, amount);   // 太小的東西看不出來
  return false;
}
function shatterProp(rec) {
  const { at, dir, strength, push } = rec.doom, specs = [], local = toLocal(rec, at).toArray();
  wakeAround(rec);
  emit('break', rec, bounds(rec).mid, dir, strength, { fresh: rec.fresh, crate: !!rec.crate, of: rec });   // 衝分時，剛換新的分數比較高，紙箱另外算
  for (const part of rec.parts) rec.style.cut(specs, part, local, rec.clear);
  const pose = poseOf(rec), vel = vec().copy(rec.v).multiplyScalar(0.65).addScaledVector(dir, push);
  rec.broken = true; rec.hp = 0; rec.awake = false;
  props.splice(props.indexOf(rec), 1);
  world.removeRigidBody(rec.body);
  rec.mesh.removeFromParent();
  dropModel(rec);
  rec.owner = null; rec.fresh = false;
  brokenCount++;
  spawn(specs, pose, { vel, spin: rec.w, at, burst: 2 + 3.5 * strength, mass: rec.mass, kind: rec.kind });
}
function dropModel(rec) { if (rec.mesh.geometry !== rec.first.geometry) { rec.mesh.geometry.dispose(); rec.mesh.geometry = rec.first.geometry; } }   // 換回原稿
function flushDoomed(most) { for (; most > 0 && doomed.length; most--) shatterProp(doomed.shift()); }

// ---- 揮棒 ----
const ball = new RAPIER.Ball(1), NO_TURN = { x: 0, y: 0, z: 0, w: 1 };
const FULL = 5, GRAZE = 0.35;                                  // 一棒只有最近的幾樣吃滿傷害，其他的照樣飛出去，但多半還活著
// most：最多推動幾樣（震波用），近的和重的優先；地上的碎片另外算，也是這個數量
function strike({ origin, facing, side, power, reach, lift, most = Infinity, blocked = () => false }) {
  if (sturdy) return { hits: 0, broken: 0, weight: 0 };
  ball.radius = reach;
  const center = { x: origin.x + facing.x * 0.9, y: origin.y - 0.1, z: origin.z + facing.z * 0.9 }, found = new Map();
  world.intersectionsWithShape(center, NO_TURN, ball, c => {   // 這裡只收集，查詢途中不能動剛體
    const o = c.parent()?.userData;
    if (o && !found.has(o)) found.set(o, c);
    return true;
  });
  const near = [], list = [], left = [most, most];
  for (const [o, c] of found) {
    const at = c.projectPoint(center, true).point, far = Math.hypot(at.x - center.x, at.y - center.y, at.z - center.z);
    near.push({ o, mid: c.translation(), at, rank: most < Infinity ? far - Math.sqrt(o.mass) * 0.15 : far });
  }
  near.sort((a, b) => a.rank - b.rank);
  for (const t of near) {                                      // 先排好再查有沒有隔著牆，名額滿了就不用查
    const i = t.o.debris ? 1 : 0;
    if (left[i] <= 0 || blocked(t.o, t.mid)) continue;
    if (t.o.kind !== 'person') left[i]--;                      // 布偶的手腳由 people.js 處理，不佔名額
    list.push(t);
  }
  let hits = 0, broken = 0, heavy = 0, thuds = 0, full = FULL;
  for (const { o, mid, at } of list) {
    const d = vec(mid.x - origin.x, mid.y - origin.y, mid.z - origin.z).normalize();
    const v = power * Math.min(1, (10 / o.mass) ** 0.6) * rand(0.85, 1.15);
    const dir = vec(facing.x + d.x * 0.6 - facing.z * side * 0.35, 0, facing.z + d.z * 0.6 + facing.x * side * 0.35).normalize();
    if (o.debris) {                                            // 地上的碎片：掃飛，大塊的再打斷
      if (!o.body) continue;                                   // 前面的東西碎掉時，剛好被回收了
      const vel = vec(dir.x * v * 0.8, lift * v * rand(0.5, 1.2), dir.z * v * 0.8);
      if (o.long > 0.3) { hits++; heavy += o.mass; if (thuds++ < 2) emit('hit', o, at, dir, 0.3 + o.long * 0.3); }
      if (o.long > 0.5 && o.shape !== 'shard' && o.shape !== 'glass' && Math.random() < 0.7) { snap(o, vel, at); continue; }
      o.body.setLinvel(vel, true);
      o.body.setAngvel({ x: rand(-9, 9), y: rand(-9, 9), z: rand(-9, 9) }, true);
      o.v.copy(vel); o.still = 0;
      continue;
    }
    if (!o.left) wakeAround(o);
    if (o.anchored) free(o);
    const j = v * o.mass, spin = () => (Math.random() - 0.5) * j * 0.12;
    o.body.applyImpulse({ x: dir.x * j, y: lift * j, z: dir.z * j }, true);
    o.body.applyTorqueImpulse({ x: spin() + dir.z * j * 0.05, y: spin(), z: spin() - dir.x * j * 0.05 }, true);
    o.w.copy(o.body.angvel()).clampLength(0, 14);              // 小東西轉動慣量很小，不限制會變成陀螺
    o.body.setAngvel(o.w, true);
    o.v.copy(o.body.linvel());
    const share = full-- > 0 ? 1 : GRAZE;
    hits++; heavy += o.mass * share;
    const strength = clamp(0.55 + o.mass / 90) * clamp(power / 9, 0.3, 1);
    emit('hit', o, at, dir, strength);
    const front = d.x * facing.x + d.z * facing.z > 0.5 ? 1 : 0.55;   // 正前方最痛，旁邊的多半是被掃飛
    if (hurt(o, power / 9 * front * share * rand(0.9, 1.15), at, dir, strength, 1)) broken++;
  }
  flushDoomed(3);
  return { hits, broken, weight: hits ? clamp(0.1 + Math.sqrt(heavy) / 18 + broken * 0.06) : 0 };
}

// 震波掃過之後，外圈的小東西原地跳一下：不扣血，from～to 是離中心多遠，越遠跳得越低
function rattle({ x, y = 0, z, from, to, speed, most = 24, blocked = () => false }) {
  if (sturdy) return 0;
  const list = [];
  for (const o of props) {
    if (o.anchored || o.doom || o.mass > 4) continue;
    const { mid } = o.box, far = Math.hypot(mid.x - x, mid.z - z);
    if (far > from && far < to && mid.y > y - 0.3 && mid.y < y + 2) list.push({ o, far });
  }
  list.sort((a, b) => a.far - b.far);
  let n = 0;
  for (const { o, far } of list) {
    if (n >= most) break;
    if (blocked(o, o.box.mid)) continue;
    const v = o.body.linvel(), up = speed * (1 - 0.6 * (far - from) / (to - from)) * rand(0.7, 1.1);
    if (v.y > up) continue;
    o.body.setLinvel({ x: v.x + rand(-0.4, 0.4), y: up, z: v.z + rand(-0.4, 0.4) }, true);
    o.body.setAngvel({ x: rand(-3, 3), y: rand(-3, 3), z: rand(-3, 3) }, true);
    n++;
  }
  return n;
}

// ---- 撞擊 ----
const eventQueue = new RAPIER.EventQueue(true);
const touches = Array.from({ length: 256 }, () => ({ c1: 0, c2: 0, force: 0 }));
const normal = vec(), point = vec();
const pace = o => (o ? o.v.length() + (o.debris ? 0 : o.w.length() * o.radius * 0.6) : 0);
function readImpacts(dt) {
  let n = 0;
  eventQueue.drainContactForceEvents(e => { if (n < touches.length) { const t = touches[n++]; t.c1 = e.collider1(); t.c2 = e.collider2(); t.force = e.totalForceMagnitude(); } });
  if (clock < 0.5) return;
  const list = [];
  for (let i = 0; i < n; i++) {                                // 先全部讀完，再動手改
    const c1 = world.getCollider(touches[i].c1), c2 = world.getCollider(touches[i].c2), a = c1?.parent()?.userData, b = c2?.parent()?.userData;
    if (!a && !b) continue;
    const swap = pace(b) > pace(a), mover = swap ? b : a, other = swap ? a : b;
    // 撞擊前的相對速度：靠著、壓著、被人擠著的都接近 0，不算撞擊
    const speed = pace(mover) < 1 ? 0 : other ? tmpV.copy(mover.v).sub(other.v).length() + pace(mover) - mover.v.length() : pace(mover);
    if (speed < 1.2) continue;
    if (!other && !(swap ? c1 : c2).parent().isFixed()) continue;   // 撞到人不算
    const impulse = touches[i].force * dt, strength = clamp(speed / 9) * (0.3 + 0.7 * Math.min(1, Math.sqrt(mover.mass / 40))) * clamp(impulse / mover.mass / 1.5);
    list.push({ mover, other, speed, impulse, strength, c1, c2, swap, pos: null, normal: null });
  }
  list.sort((x, y) => y.strength - x.strength).length = Math.min(list.length, 40);
  for (const t of list) {
    point.copy(t.mover.body.translation());
    normal.set(0, 1, 0);
    world.contactPair(t.c1, t.c2, (m, flipped) => {
      if (!m.numSolverContacts()) return;
      point.copy(m.solverContactPoint(0));
      normal.copy(m.normal()).multiplyScalar(flipped !== t.swap ? 1 : -1);   // 由被撞的指向撞過來的
    });
    t.pos = point.clone(); t.normal = normal.clone();
  }
  let lands = 0;
  for (const { mover, other, speed, impulse, strength, pos, normal } of list) {
    const dir = vec().copy(mover.v.lengthSq() > 0.01 ? mover.v : normal.clone().negate()).normalize();   // 原地打轉的沒有行進方向，就當作往被撞的東西去
    if (strength > 0.09 && lands < 10 && clock > mover.quiet && !mover.broken && !mover.gone) {
      lands++; mover.quiet = clock + 0.12;
      emit('land', mover, pos, dir, strength, { surface: other ? 'prop' : Math.abs(normal.y) > 0.6 ? 'floor' : 'wall', normal: { x: normal.x, y: normal.y, z: normal.z } });
    }
    const before = vec().copy(mover.v);
    for (const [o, by] of [[mover, other], [other, mover]]) {
      if (!o || o.debris || o.broken) continue;
      const jolt = Math.min(impulse / o.mass, speed * (1 + Math.min(2.5, by ? by.mass / o.mass / 2 : 0)));   // 被重的東西壓到更痛
      const broke = hurt(o, Math.min(1.5, (jolt - o.style.from) * o.style.frail), pos, o === mover ? dir.clone().negate().lerp(normal, 0.5).normalize() : dir, clamp(0.3 + jolt / 10), o === mover ? 0 : speed * 0.3);
      if (broke && o === other && !mover.debris && !mover.doom) mover.body.setLinvel(before.multiplyScalar(0.6), true);   // 撞破之後繼續往前飛
    }
  }
}

// CCD 擋得住快速飛行，擋不住「一出生就卡在牆裡」：中心點這一格真的穿過牆，就放回原位往回彈；掉到地板下也撈回來
const beam = new RAPIER.Ray(vec(), vec()), plumb = new RAPIER.Ray(vec(), vec(0, -1, 0));
function keepInside(from, to, body) {
  if (to.y < 0) {
    const t = body.translation(), v = body.linvel();
    body.setTranslation({ x: t.x, y: t.y - to.y + 0.04, z: t.z }, true);
    body.setLinvel({ x: v.x, y: 0, z: v.z }, true);
    return true;
  }
  beam.origin.copy(from).setY(1); beam.dir.copy(to).sub(from).setY(0);   // 只看水平方向，地板交給物理引擎
  if (beam.dir.lengthSq() < 1e-5) return false;
  if (!world.castRay(beam, 1, true, RAPIER.QueryFilterFlags.ONLY_FIXED, undefined, undefined, undefined, c => !c.parent().userData)) return false;
  const t = body.translation(), v = body.linvel();
  body.setTranslation({ x: t.x - beam.dir.x, y: t.y, z: t.z - beam.dir.z }, true);
  body.setLinvel({ x: -v.x * 0.3, y: v.y, z: -v.z * 0.3 }, true);
  return true;
}

// ---- 收拾：放回原位、先收起來、清掉地上的碎片。都要在 step() 之後叫，不要在查詢或讀撞擊的途中叫 ----
function rouse(rec) {                                          // 它要被搬走了：靠著它、疊在上面的醒過來。固定的東西不動
  for (const p of props) if (p !== rec && !p.anchored && !apart(rec.box, p.box, 0.06)) p.body.wakeUp();
}
function restore(rec, fresh) {                                 // fresh：整個換新的；不然只是搬回原位，傷痕留著
  const { mesh, home, first } = rec, gone = rec.broken;
  if (rec.doom && !gone) return false;                         // 正要碎掉，等它碎完
  if (!gone) { if (strayed(rec)[0] > 0.02) rouse(rec); props.splice(props.indexOf(rec), 1); }
  if (fresh || gone && !rec.away) {
    if (!gone || rec.away) world.removeRigidBody(rec.body);
    dropModel(rec);
    embody(rec);
    rec.fresh = true;
  } else {
    const { body } = rec;
    if (rec.away) body.setEnabled(true);
    rec.broken = false; rec.anchored = first.anchored;
    if (!rec.wounds) rec.hp = Math.max(rec.hp, rec.full);      // 事務機那些是 99，不要反而變少
    body.setBodyType(first.anchored ? RAPIER.RigidBodyType.Fixed : RAPIER.RigidBodyType.Dynamic, false);
    body.setTranslation(home, false); body.setRotation(first.turn, false);
    if (!first.anchored) { body.setLinvel({ x: 0, y: 0, z: 0 }, false); body.setAngvel({ x: 0, y: 0, z: 0 }, false); body.sleep(); }
  }
  rec.away = rec.left = rec.awake = rec.tossed = false; rec.quiet = 0;
  rec.v.set(0, 0, 0); rec.w.set(0, 0, 0);
  mesh.position.copy(home); mesh.quaternion.copy(first.turn); mesh.scale.set(1, 1, 1);
  if (gone) scene.add(mesh);
  bounds(rec);
  props.push(rec);
  return true;
}
function stash(rec) {                                          // 好好的東西先收起來：擋到別人的位子，等輪到它再放回去
  if (rec.broken || rec.doom) return;
  rouse(rec);
  rec.broken = rec.away = true; rec.awake = false;
  props.splice(props.indexOf(rec), 1);
  rec.body.setEnabled(false);
  rec.mesh.removeFromParent();
}
function remove(rec) {                                         // 整個拿掉，不會再回來（紙箱用）
  if (rec.broken) return;
  rouse(rec);
  rec.broken = true; rec.awake = false;
  props.splice(props.indexOf(rec), 1);
  const i = doomed.indexOf(rec);
  if (i >= 0) doomed.splice(i, 1);
  world.removeRigidBody(rec.body);
  rec.mesh.removeFromParent();
  dropModel(rec);
}
function strayed(rec) {                                        // 離原位多遠、歪了多少：[公尺, 弧度]。被推開的門只有畫面在動，不算
  if (rec.first.anchored && rec.anchored) return [0, 0];
  return [rec.home.distanceTo(rec.mesh.position), rec.first.turn.angleTo(rec.mesh.quaternion)];
}
function shift(rec, x, z, turn = 0) {                         // 開打前挪家具：搬到 (x, z)、轉 turn，桌上的東西跟著走。要在 hold() 之前
  const { mid, half } = rec.box, { x: x0, z: z0 } = rec.home, spin = new THREE.Quaternion().setFromAxisAngle(vec(0, 1, 0), turn);
  const load = props.filter(o => o !== rec && !o.anchored && o.box.mid.y - o.box.half.y > mid.y + half.y - 0.05 && Math.abs(o.box.mid.x - mid.x) < half.x && Math.abs(o.box.mid.z - mid.z) < half.z);
  for (const o of [rec, ...load]) {
    const to = vec(o.home.x - x0, 0, o.home.z - z0).applyQuaternion(spin);
    o.home.set(x + to.x, o.home.y, z + to.z); o.mesh.position.copy(o.home); o.mesh.quaternion.premultiply(spin);
    o.body.setTranslation(o.home, false); o.body.setRotation(o.mesh.quaternion, false);
    bounds(o);
  }
}
// 紙屑大戰：桌子、櫃子要當掩護，不會壞也不會被推走。輕的照樣推得動、會掉下桌。
// 另外補上看不見的擋板，只擋紙屑：桌子底下補滿（不然滾進去撿不到），玻璃和鎖住的門加高到跟牆一樣（畫面上只有 1.3 公尺，牆的碰撞是 6 公尺）。門的還要擋人，不然對著它跳就翻過去了
function hold() {
  const TALL = 6, board = (rec, x, y, z, w, h, d, stops = 8) => world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y + h / 2, z).setDensity(0).setCollisionGroups((2 << 16) | stops), rec.body);   // stops：擋誰，8 是紙屑，再加 4 主角、16 倒地的人。掛在它自己的剛體上，打到的人才認得出是哪一件
  sturdy = true;
  for (const rec of props) {
    const { box, home, mid, ext } = rec;
    if (!rec.anchored && rec.mass > HEAVY) { rec.body.setBodyType(RAPIER.RigidBodyType.Fixed, false); rec.body.sleep(); }   // 不要動 anchored：收拾和地圖會以為它是牆上的東西
    if (rec.locked || rec.anchored && rec.clear) { const top = mid.y + ext.y; board(rec, mid.x, top, mid.z, ext.x * 2, TALL - home.y - top, ext.z * 2, rec.locked ? 8 | 4 | 16 : 8); }
    else if (rec.mass > HEAVY && box.mid.y - box.half.y < 0.3) {
      for (const { c, s } of rec.parts) { const gap = home.y + c[1] - s[1] / 2; if (gap > 0.05 && s[0] > 0.3 && s[2] > 0.3) board(rec, c[0], -home.y, c[2], s[0], gap, s[2]); }
    }
  }
}
function litter(visit) {                                       // 每一塊地上的碎片問一次 visit(x, y, z, 顏色, 大小)，回傳 true 就清掉
  let n = 0;
  for (const p of scrap) if (visit(p.x, p.y, p.z, p.color, p.long)) discard(p); else scrap[n++] = p;
  scrap.length = n;
  for (let i = live.length - 1; i >= 0; i--) {
    const p = live[i];
    if (!visit(p.x, p.y, p.z, p.color, p.long)) continue;
    live.splice(i, 1);
    world.removeRigidBody(p.body);
    p.body = null;
    discard(p);
  }
}

function step(dt) {
  clock += dt;
  readImpacts(dt);
  flushDoomed(3);
  awakeCount = 0;
  for (const p of props) {
    if (p.anchored) continue;
    const awake = !p.body.isSleeping();
    if (awake || p.awake) {
      point.copy(p.box.mid);
      if (keepInside(point, bounds(p).mid, p.body)) bounds(p);
      const t = p.body.translation();
      p.mesh.position.copy(t); p.mesh.quaternion.copy(p.body.rotation());
      p.v.copy(p.body.linvel()); p.w.copy(p.body.angvel());
      if (!p.left && p.home.distanceToSquared(t) > 0.01) wakeAround(p);
    }
    p.awake = awake;
    if (awake) awakeCount++;
  }
  for (const p of live) {
    if (p.body.isSleeping()) { p.still = 9; continue; }
    let t = p.body.translation();
    if (keepInside(p, t, p.body)) t = p.body.translation();
    p.v.set((t.x - p.x) / dt, (t.y - p.y) / dt, (t.z - p.z) / dt);
    p.still = p.v.lengthSq() < 0.04 ? p.still + dt : 0;
    p.x = t.x; p.y = t.y; p.z = t.z;
    place(p, t, p.body.rotation());
    awakeCount++;
    if (!p.slowed && clock - p.born > 1.5) { p.slowed = true; p.body.setLinearDamping(1.2); p.body.setAngularDamping(3); }   // 讓它快點停下來
  }
  for (let n = Math.min(12, perched.length); n > 0; n--) {      // 輪流檢查：底下的桌子不見了就掉下來
    const p = perched.shift();
    if (p.gone) continue;
    plumb.origin.set(p.x, p.y, p.z);
    const held = world.castRay(plumb, p.long / 2 + 0.08, true, undefined, undefined, undefined, undefined, c => { const b = c.parent(); return !b.isKinematic() && !b.userData?.debris; });
    (held ? perched : falling).push(p);
  }
  for (let i = falling.length - 1; i >= 0; i--) {
    const p = falling[i], rest = Math.max(0.012, Math.min(...p.half));
    p.drop += 14 * dt;
    const y = Math.max(rest, p.y - p.drop * dt);
    if (!p.gone) { p.pool.mesh.instanceMatrix.array[p.slot * 16 + 13] = y; touch(p.pool.mesh.instanceMatrix, p.slot); }
    p.y = y;
    if (p.gone || y === rest) { falling[i] = falling[falling.length - 1]; falling.pop(); }
  }
}

return {
  props, add, strike, rattle, step, eventQueue, restore, stash, remove, strayed, litter, apart, shift, hold,
  heavy: rec => rec.mass > HEAVY,
  smash(rec) { hurt(rec, 99, rec.box.mid, { x: 0, y: -1, z: 0 }, 0.6, 0.5); },   // 直接打爛
  // 還在原位的家具、玻璃和門會擋人；被打亂的和碎片不會（人卡住時用）。查詢途中剛體是鎖住的，位置要從 mesh 拿
  inPlace(collider) {
    const q = collider.parent()?.userData;
    return !q || !q.debris && (q.anchored || q.home.distanceTo(q.mesh.position) < 0.15);
  },
  stats: () => ({ props: props.length, broken: brokenCount, debris: live.length, awake: awakeCount, scrap: scrap.length }),
};
}
