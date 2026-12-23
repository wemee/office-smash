// 同事收拾辦公室：分區、派工、進度，還有掉在地上的掃把和紙箱。
// 用一般 <script> 載入，只有 createCleanup 一個全域函式。人物怎麼走、什麼姿勢在 people.js；東西怎麼復原在 breaking.js 的 restore()。
//
// 流程：開場把所有東西分區 → survey() 看每一區現在缺什麼 → dispatch() 派人 → DUTY[工作]() 每格做一點
// 一區做到哪一步不另外記，都從現況看出來：有垃圾就要掃，有壞的就要一箱新的，只是移位就扶正。所以誰半路跑掉，別人都能接著做
// 工作記在 p.job：sweep 掃地、carry 搬紙箱、pelt 丟紙屑、rage 發火、boss 師父指揮
//
// step() 要在 breaking.step() 之後叫。solids：牆｜boxes、propMat：office.js 做模型的函式｜cue(ev)：只播音效
function createCleanup({ THREE, scene, solids, boxes, propMat, breaking, people, weapons, effects, chaos, rush, cue = () => {} }) {
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = list => list[Math.random() * list.length | 0];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2, UP = vec(0, 1, 0);

// ---- 手感：想調整先改這裡。兩個數字一組的是 [發洩, 衝分]，時間都是秒、距離都是公尺 ----
const TUNE = {
  quiet: [15, 5],           // 一區安靜多久才開始收
  away: 4,                  // 主角離這麼近的區先不收
  sweepers: 5, least: 2,    // 掃地的最多幾人、有垃圾時至少幾人（都不算瘦的）
  carriers: 5,              // 搬紙箱的最多幾人
  pelters: 4, ragers: 3,    // 丟紙屑的、發火的最多幾人
  gap: [1.5, 1],            // 全部的人合起來，隔多久丟一顆紙屑
  range: [3, 7],            // 離主角多近到多遠才丟
  nerve: 3, shy: 2.5,       // 主角走到多近，收拾的人、丟紙屑的人會跑
  rest: 4, patience: 30,    // 工作被打斷之後，多久才有人接手。主角站在那裡不走、一直嚇跑人的區，每次加倍，最多等這麼久
  smashes: 3, rage: 20,     // 同一區第幾次被砸會發火、氣多久
  circle: [2, 3],           // 掃一圈多久
  tidy: 0.15, stock: 0.06,  // 扶正、換新，每件隔多久
  carry: [2.5, 3.2],        // 搬紙箱走多快
  walk: 2.4, chase: 3.2,    // 掃地的、空手去拿箱子的走多快；發火的追多快
  hold: 1.5,                // 主角離要放的位置這麼近就先等
  hop: 3,                   // 移位超過這麼遠就直接消失再出現，不用跳回去
  specks: 3,                // 剩幾片碎屑還算掃乾淨了，可以搬箱子來
  moved: 0.3, tilted: 0.5,  // 離原位多遠、歪多少（弧度）算要扶正
  most: 3,                  // 每格最多放幾件，太多會頓
  limit: 40,                // 一個步驟最多做多久，超過就換人
  near: 4.5,                // 瘦的只掃離師父這麼近的
};
// 拿新箱子的地方：大門內側、另一間的毛玻璃門內側、分析三的鐵門內側
const DOORWAYS = [[2.6, -3.9], [1.2, -9.9], [10.6, -4.1]];

const { CELL, W, N, cellAt, cellX, cellZ, walls, planned, reached, WALL } = people.grid;
const { big, slim } = people, crew = people.list.filter(p => !p.duo);
const furious = [];                                           // 第三次被砸的區，等派工時挑人發火
let clock = 0, px = 0, pz = 0, hx = 0, hz = 0, lastSmash = -99, made = 0, swept = 0, raged = 0;
const mode = () => rush.on ? 1 : 0;
for (const p of people.list) p.tired = p.sore = p.grudge = 0;  // tired：走不到，先別派｜sore：剛被打過，比較想丟紙屑｜grudge：發火到什麼時候

// ---- 分區 ----
function wallBetween(ax, az, bx, bz) {                        // 開場時物理引擎還沒跑，不能用射線，自己算線段有沒有穿過牆
  for (const { x, z, w, d, rot } of solids) {
    const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2 - 0.02, hd = d / 2 - 0.02;
    const u0 = (ax - x) * c - (az - z) * s, v0 = (ax - x) * s + (az - z) * c, u1 = (bx - x) * c - (bz - z) * s, v1 = (bx - x) * s + (bz - z) * c;
    let t0 = 0, t1 = 1;
    for (const [a, b, h] of [[u0, u1, hw], [v0, v1, hd]]) {
      const k = b - a;
      if (Math.abs(k) < 1e-6) { if (Math.abs(a) > h) t1 = -1; continue; }
      const p = (-h - a) / k, q = (h - a) / k;
      t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
    }
    if (t0 < t1) return true;
  }
  return false;
}
const REACH = 1.8, SPACING = 1.5, GRID = 2;                   // 一區多大、兩個大件離多近就算同一區、沒有大件的地方用幾公尺的格子
const zones = [], items = breaking.props.slice(), bottom = rec => rec.first.box.mid.y - rec.first.box.half.y, top = rec => rec.first.box.mid.y + rec.first.box.half.y;
function newZone(x, z) {
  const zone = { id: zones.length, x, z, items: [], cells: [], mess: 0, broken: 0, need: 0, was: 0, last: -99, hold: 0, fails: 0, scares: 0, smashes: 0, mended: true, struck: false,   // struck：收好之後，主角又來砸過
        sweeper: null, carrier: null, crate: null, worker: null };
  zones.push(zone);
  return zone;
}
const nearestZone = (list, x, z, most) => {
  let best = null, near = most;
  for (const o of list) { const d = Math.hypot(o.x - x, o.z - z); if (d < near && !wallBetween(o.x, o.z, x, z)) { near = d; best = o; } }
  return best;
};
for (const rec of items.filter(r => !r.first.anchored && r.mass >= 10 && bottom(r) < 0.3 && Math.max(r.first.box.half.x, r.first.box.half.z) >= 0.28).sort((a, b) => b.mass - a.mass)) {
  const { x, z } = rec.first.box.mid;
  if (!nearestZone(zones, x, z, SPACING)) newZone(x, z);
}
const zoneOf = new Map(), under = new Map(), onTop = new Map(), hubs = zones.length;
items.sort((a, b) => bottom(a) - bottom(b));                  // 由低到高：先桌子，再桌上的東西
for (const rec of items) {
  const { mid } = rec.first.box, low = bottom(rec);
  let base = null;
  if (low > 0.15 && !rec.first.anchored) for (const o of items) {   // 它放在誰上面
    if (o === rec || Math.abs(top(o) - low) > 0.07 && !(o.first.anchored && Math.abs(o.first.box.mid.y - mid.y) < 0.3)) continue;
    const b = o.first.box;
    if (Math.abs(b.mid.x - mid.x) < b.half.x + 0.03 && Math.abs(b.mid.z - mid.z) < b.half.z + 0.03 && (!base || o.mass > base.mass)) base = o;
  }
  if (base) { under.set(rec, base); if (!onTop.has(base)) onTop.set(base, []); onTop.get(base).push(rec); }
  const zone = base && zoneOf.get(base) || nearestZone(zones.slice(0, hubs), mid.x, mid.z, REACH) || nearestZone(zones.slice(hubs), mid.x, mid.z, GRID * 0.75) || newZone(mid.x, mid.z);
  zoneOf.set(rec, zone); zone.items.push(rec);
}
// 每一格地板屬於哪一區：從東西的位置往外擴散，不穿牆。離什麼都很遠的空地自成一區，牆裡面和室外的最後補上
const zoneAt = new Int16Array(N).fill(-1);
function spill(open, most) {
  const queue = [], far = new Int16Array(N);
  for (let i = 0; i < N; i++) if (zoneAt[i] >= 0) queue.push(i);
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    if (far[i] >= most) continue;
    for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < N && zoneAt[j] < 0 && open(j)) { zoneAt[j] = zoneAt[i]; far[j] = far[i] + 1; queue.push(j); }
  }
}
for (const [rec, zone] of zoneOf) { const i = cellAt(rec.first.box.mid.x, rec.first.box.mid.z); if (zoneAt[i] < 0) zoneAt[i] = zone.id; }
spill(j => walls[j] !== WALL, Math.round(2.2 / CELL));
for (let i = 0, wide = zones.length; i < N; i++) {
  if (zoneAt[i] >= 0 || !reached[i]) continue;
  const x = cellX(i), z = cellZ(i), cx = x + GRID / 2 - CELL / 2, cz = z + GRID / 2 - CELL / 2, roomy = reached[cellAt(cx, cz)] && !wallBetween(x, z, cx, cz);
  zoneAt[i] = (nearestZone(zones.slice(wide), x, z, GRID) ?? newZone(roomy ? cx : x, roomy ? cz : z)).id;
}
spill(() => true, 9999);
// 收拾的人可以站的格子：走得到、東西都歸位之後也是空的，由近到遠
const walkable = [];
for (let i = 0; i < N; i++) if (reached[i] && planned[i] < 2) walkable.push(i);
for (const zone of zones) {
  const far = i => Math.hypot(cellX(i) - zone.x, cellZ(i) - zone.z), sorted = list => list.sort((a, b) => far(a) - far(b));
  const close = walkable.filter(i => far(i) < 2.4 && !wallBetween(cellX(i), cellZ(i), zone.x, zone.z)), roomy = close.filter(i => !planned[i]);
  zone.cells = sorted(roomy.length > 3 ? roomy : close);
  if (!zone.cells.length) zone.cells = sorted(walkable.slice()).slice(0, 6);   // 走不進去的地方：站在最近的格子遠遠地收
}
const doorways = DOORWAYS.map(([x, z]) => ({ x, z, cells: walkable.filter(i => !planned[i] && Math.hypot(cellX(i) - x, cellZ(i) - z) < 0.9) })).filter(d => d.cells.length);

// ---- 現在缺什麼 ----
const { restore, stash, strayed, apart } = breaking;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), hero = z => Math.hypot(z.x - px, z.z - pz);
const moving = rec => rec.awake && rec.v.lengthSq() > 0.0025; // 還在滾。兩張桌子互相頂著、微微抖個不停的不算
const drift = rec => rec.popping ? [0, 0] : strayed(rec);     // 正在跳回去的：剛體已經在原位了，只有畫面還在路上
function need(rec) {                                          // 0 不用動、1 扶正、2 換新
  if (rec === weapons.holding || chaos.busy(rec)) return 0;   // 主角拿著、正在發瘋的先別碰
  if (rec.broken) return rec.away ? 1 : 2;
  if (rec.doom) return 0;
  if (rec.popping) return 0;
  if (rec.wounds || chaos.spent(rec) || rec.anchored !== rec.first.anchored || rec.hp < rec.full * 0.75) return 2;
  if (moving(rec) || rec.tries > 3) return 0;                   // 還在滾；放了好幾次都站不穩的就算了，等下次被打再說
  const [far, tilt] = drift(rec);
  return far > TUNE.moved || tilt > TUNE.tilted ? 1 : 0;
}
function settled(rec) {                                       // 可以在它上面放東西了
  if (rec.broken) return false;
  const [far, tilt] = drift(rec);
  return rec.anchored === rec.first.anchored && far < 0.1 && tilt < 0.15;
}
function adrift(rec) {                                        // 只偏了一點點：不值得專程來，但人都到了就順便擺正
  if (rec.broken || moving(rec) || rec.tries > 3 || rec.popping || rec.doom || rec.anchored || rec === weapons.holding || chaos.busy(rec)) return false;
  const [far, tilt] = strayed(rec);
  return (far > 0.02 || tilt > 0.04) && !people.list.some(p => p.sitting && dist(p, rec.box.mid) < 0.5);
}
function stuck(rec) {                                         // 底下那張桌子正被主角拿著、還在滾、或怎麼放都站不穩：現在來也沒用
  const base = under.get(rec);
  return !!base && !settled(base) && !need(base) && (base === weapons.holding || chaos.busy(base) || moving(base) || base.tries > 3);
}
function survey() {
  for (const zone of zones) {
    zone.broken = zone.need = 0;
    for (const rec of zone.items) { const n = need(rec); if (n && !stuck(rec)) { zone.need++; if (n === 2) zone.broken++; } else if (rec.tries && clock - rec.placed > 5 && settled(rec)) rec.tries = 0; }
    if (zone.broken > zone.was && !zone.carrier) zone.last = Math.max(zone.last, clock - 1);   // 又多壞了：重新等安靜。只看壞掉的，不然抖來抖去的桌子會一直重等
    zone.was = zone.broken;
    if (zone.crate?.broken) zone.crate = null;
    if (zone.mended && zone.broken && zone.struck) { zone.mended = false; if (++zone.smashes >= TUNE.smashes) { zone.smashes = 0; furious.push(zone); } }
  }
}
function onEvent(ev) {
  if (ev.kind === 'person' || ev.crate || ev.type !== 'break' && ev.type !== 'hit') return;
  const zone = zoneOf.get(ev.of) ?? zones[zoneAt[cellAt(ev.pos.x, ev.pos.z)]];   // of：碎掉的是哪一件，可能是別區滾過來的
  zone.last = lastSmash = clock;
  if (hero(ev.pos) < 7 && !(zone.carrier && hero(zone) > TUNE.away)) zone.struck = true;   // 主角在附近才算他砸的，收拾時自己摔壞的不算
  for (const rec of zone.items) rec.tries = 0;
}

// ---- 掃地：五種垃圾都問一遍。有人在掃的區，掃把轉過去的那一塊就清掉，飛進掃把裡 ----
const counts = new Int32Array(zones.length);
function visit(x, y, z, color, size) {
  const id = zoneAt[cellAt(x, z)];
  if (id === undefined) return true;                          // 位置壞掉的碎片（NaN）：直接丟掉，不然每格都會出錯
  const p = zones[id].sweeper;
  if (p && p.job.stage === 'sweep') {
    const { from, turned } = p.job, a = (Math.atan2(x - p.x, z - p.z) - from) % TAU;
    if ((a < 0 ? a + TAU : a) <= turned) { swept++; fling(x, y, z, color, size, p); return true; }
  }
  counts[id]++;
  return false;
}
function count(look = visit) {
  counts.fill(0);
  for (const from of [breaking, weapons, effects, chaos, people]) from.litter(look);
  if (look === visit) for (const zone of zones) zone.mess = counts[zone.id];
}
const MOTES = 260, motes = Array.from({ length: MOTES }, () => ({ p: null, x: 0, y: 0, z: 0, size: 0, t: 0 })), tmpM = new THREE.Matrix4(), tint = new THREE.Color(), v1 = vec(), q1 = new THREE.Quaternion();
const dust = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.4, 1), new THREE.MeshStandardMaterial({ roughness: 0.9 }), MOTES);
for (let i = 0; i < MOTES; i++) { dust.setMatrixAt(i, tmpM.makeScale(0, 0, 0)); dust.setColorAt(i, tint); }
dust.frustumCulled = false; dust.visible = false;
scene.add(dust);
let nextMote = 0, flying = 0;
function fling(x, y, z, color, size, p) {
  const i = nextMote % MOTES, m = motes[i];
  if (m.p) return;                                            // 滿了就直接消失
  nextMote++; flying++;
  Object.assign(m, { p, x, y, z, size: clamp(size, 0.05, 0.16), t: 0 });
  dust.setColorAt(i, tint.setHex(typeof color === 'function' ? color() : color));
  dust.instanceColor.needsUpdate = true;
}
function stepMotes(dt) {
  dust.visible = flying > 0;
  if (!flying) return;
  motes.forEach((m, i) => {
    if (!m.p) return;
    m.t += dt / 0.42;
    if (m.t >= 1) { m.p = null; flying--; tmpM.makeScale(0, 0, 0); }
    else {
      const k = m.t * m.t, tx = m.p.x + Math.sin(m.p.yaw) * 0.8, tz = m.p.z + Math.cos(m.p.yaw) * 0.8, s = m.size * (1 - 0.6 * k);
      tmpM.makeRotationY(m.t * 9 + i).scale(v1.set(s, s, s)).setPosition(m.x + (tx - m.x) * k, m.y + (0.06 - m.y) * k + 0.25 * Math.sin(m.t * Math.PI), m.z + (tz - m.z) * k);
    }
    dust.setMatrixAt(i, tmpM);
  });
  dust.instanceMatrix.needsUpdate = true;
}

// ---- 放回原位：啵一聲冒出來，或是自己跳回去 ----
const pops = [];
const poof = (b, size) => effects.poof(b.x, b.y, b.z, size);
function lift(rec) {                                          // 要搬動它之前，先把還放在它上面的收起來，不然會懸空掉下去摔壞。之後照順序放回
  for (const o of onTop.get(rec) ?? []) {
    if (o.broken || o.doom || o === weapons.holding || chaos.busy(o) || apart(o.box, rec.box, 0.1)) continue;
    lift(o); stash(o);
  }
}
function place(rec, fresh) {
  if (!rec.broken && drift(rec)[0] > 0.02) lift(rec);
  const { mesh } = rec, was = rec.broken, from = mesh.position.clone(), turn = mesh.quaternion.clone(), far = from.distanceTo(rec.home);
  if (!restore(rec, fresh)) return false;
  rec.tries = (rec.tries ?? 0) + 1; rec.placed = clock;
  if (fresh) { made++; chaos.renew(rec); }
  people.refresh();
  const old = pops.findIndex(p => p.rec === rec);
  if (old >= 0) pops.splice(old, 1);
  rec.popping = true;
  if (fresh || was || far > TUNE.hop) {
    if (!was && far > TUNE.hop) poof(from, 0.4);
    if (rec.radius > 0.3) poof(rec.box.mid, Math.min(1, rec.radius));
    mesh.scale.setScalar(0.01);
    pops.push({ rec, t: 0, from: null });
  } else if (far > 0.05 || turn.angleTo(rec.first.turn) > 0.1) { mesh.position.copy(from); mesh.quaternion.copy(turn); pops.push({ rec, t: 0, from, turn }); }
  else rec.popping = false;
  cue({ type: 'chaos', id: 'plop', pos: rec.home });
  return true;
}
function stepPops(dt) {
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i], { rec } = p, { mesh } = rec, now = rec.broken ? rec.home : rec.body.translation();
    p.t += dt / (p.from ? 0.34 : 0.26);
    if (p.t >= 1 || rec.broken || rec === weapons.holding || rec.home.distanceTo(v1.copy(now)) > 0.05) {   // 播完了，或放到一半又被打：變回正常大小，畫面跟回剛體
      mesh.scale.setScalar(1);
      if (!rec.broken) { mesh.position.copy(now); mesh.quaternion.copy(rec.body.rotation()); }
      rec.popping = false;
      pops.splice(i, 1);
    } else if (p.from) {
      const k = p.t * p.t * (3 - 2 * p.t);
      mesh.position.lerpVectors(p.from, rec.home, k); mesh.position.y += 0.35 * Math.sin(p.t * Math.PI);
      mesh.quaternion.slerpQuaternions(p.turn, rec.first.turn, k);
    } else { const k = p.t - 1; mesh.scale.setScalar(1 + 2.7 * k * k * k + 1.7 * k * k); }   // 衝過頭一點再縮回來
  }
}
const gapTo = (b, x, z) => Math.hypot(Math.max(0, Math.abs(x - b.mid.x) - b.half.x), Math.max(0, Math.abs(z - b.mid.z) - b.half.z));
function roomFor(rec, patience) {                             // 原位現在空不空。patience：等了多久，等太久就不管同事和滾來滾去的東西（主角永遠要等）
  const b = rec.first.box;
  if (gapTo(b, px, pz) < TUNE.hold) return false;
  if (b.mid.y - b.half.y < 1.4) for (const p of people.list) {
    if (p.job || p.sitting || gapTo(b, p.x, p.z) > 0.2) continue;
    if (people.calm(p) && !p.duo && p.state !== 'go') { people.wander(p); }   // 請他讓開
    if (patience < (p.rag ? 6 : 2.5)) return false;
  }
  for (const o of breaking.props.slice()) {
    if (o === rec || o.anchored || apart(o.box, b, -0.03)) continue;
    if (o === weapons.holding) return false;
    if (o.crate) { if (o !== zoneOf.get(rec).crate) { poof(o.box.mid, 0.5); breaking.remove(o); } continue; }
    if (drift(o)[0] < (apart(o.first.box, b, -0.03) ? 0.02 : 0.12) || people.list.some(p => p.sitting && dist(p, o.box.mid) < 0.5)) continue;   // 本來就擺得這麼近，或是有人坐著
    if (moving(o) && patience < 2.5 || chaos.busy(o)) return false;
    poof(o.box.mid, 0.4); lift(o); stash(o);                           // 從別區滾過來的：先收起來，輪到它那一區再放回去
  }
  breaking.litter((x, y, z) => Math.abs(x - b.mid.x) < b.half.x + 0.05 && Math.abs(y - b.mid.y) < b.half.y + 0.05 && Math.abs(z - b.mid.z) < b.half.z + 0.05);
  return true;
}
let budget = 0;
function nextItem(zone, job, all) {                           // 放下一件。回傳 done 沒有了、wait 現在不能放、ok 放了一件。all：連要換新的也放
  let answer = 'done';
  for (const rec of zone.items) {
    const n = need(rec);
    if (n === 2 && !all || !n && ((job.did.get(rec) ?? 0) > 2 || !adrift(rec))) continue;
    const base = under.get(rec);
    if (base && !settled(base)) { if (need(base) === 1 || all && need(base)) answer = 'wait'; continue; }
    if (!roomFor(rec, job.wait)) { answer = 'wait'; continue; }
    if (place(rec, n === 2)) { job.did.set(rec, (job.did.get(rec) ?? 0) + 1); if (n === 2) job.made = true; return 'ok'; }
  }
  return answer;
}

// ---- 紙箱：放在地上的是真的物件，打得爛。固定幾個輪流用 ----
const KRAFT = 0xc49a6a, BOX = [[0, 0, 0, 0.46, 0.36, 0.38, KRAFT], [0, 0.36, 0, 0.463, 0.003, 0.07, 0xe6d3a8], [0.1, 0.1, 0.191, 0.17, 0.12, 0.003, 0xf4f1ea]];
const crates = Array.from({ length: 12 }, () => {
  const mesh = new THREE.Mesh(boxes(BOX), propMat(1));
  mesh.position.y = -5;                                       // 先放在地板下，馬上就收掉
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  breaking.add({ mesh, parts: BOX, hull: [[0, 0, 0, 0.46, 0.36, 0.38]], mass: 6, kind: 'paper', fx: ['paper', 'dust'] });
  const rec = breaking.props[breaking.props.length - 1];
  Object.assign(rec, { crate: true, zone: null, claim: null, born: 0, fuse: 0 });
  breaking.remove(rec);
  return rec;
});
function putCrate(x, y, z, yaw, zone = null) {
  let rec = crates.find(c => c.broken);
  if (!rec) { rec = crates.filter(c => c !== weapons.holding).reduce((a, b) => (b.born < a.born ? b : a)); breaking.remove(rec); }
  if (rec.zone?.crate === rec) rec.zone.crate = null;
  rec.home.set(x, y, z); rec.first.turn.setFromAxisAngle(UP, yaw);
  restore(rec, true);
  Object.assign(rec, { fresh: false, zone, claim: null, born: clock, fuse: 0 });
  if (zone) zone.crate = rec;
  return rec;
}
function dropCrate({ hit, x, y, z, yaw, v }) {
  const rec = putCrate(x, Math.max(0.02, y), z, yaw);
  if (hit) { rec.body.setLinvel({ x: v.x * 0.9 + rand(-1, 1), y: Math.max(v.y, 2.5) + 1, z: v.z * 0.9 + rand(-1, 1) }, true); rec.fuse = clock + 0.45; }   // 被打飛的一定會摔爛
  else rec.body.setLinvel({ x: 0, y: -0.5, z: 0 }, true);
  rec.body.setAngvel({ x: rand(-4, 4) * (hit ? 2 : 0.3), y: rand(-3, 3), z: rand(-4, 4) * (hit ? 2 : 0.3) }, true);
}
function takenCrate() {                                       // 主角拿走的紙箱就是他的了：不收掉，也不能再拆
  const rec = weapons.holding;
  if (!rec?.crate) return;
  if (rec.zone?.crate === rec) rec.zone.crate = null;
  Object.assign(rec, { zone: null, claim: null, fuse: 0, born: clock });
}
function stepCrates() {
  for (const rec of crates) {
    if (rec.broken || rec === weapons.holding) continue;
    if (rec.fuse && clock > rec.fuse) { rec.fuse = 0; breaking.smash(rec); }
    else if (rec.claim && rec.claim.job?.crate !== rec) rec.claim = null;
    else if (!rec.claim && clock - rec.born > 25 && !(rec.zone && (rec.zone.need || rec.zone.carrier))) { poof(rec.box.mid, 0.5); breaking.remove(rec); }   // 沒有人要的
  }
}
// 掉在地上的掃把：只是擺設，躺幾秒就收走
const BROOM = [[0, 0, 0, 0.35, 0.1, 0.07, 0xf3d24b], [0, 0.1, 0, 0.36, 0.07, 0.08, 0x3f8fc4], [0, 0.17, 0, 0.035, 1.1, 0.035, 0xe0a63a]], broomModel = boxes(BROOM);
const brooms = Array.from({ length: 8 }, () => { const mesh = new THREE.Mesh(broomModel, propMat(1)); mesh.castShadow = true; mesh.visible = false; scene.add(mesh); return { mesh, t: 9, v: vec(), spin: 0, yaw: 0 }; });
let nextBroom = 0;
function dropBroom({ hit, x, y, z, yaw, v }) {
  const b = brooms[nextBroom++ % brooms.length];
  b.mesh.position.set(x, Math.max(0.1, y - 0.5), z); b.mesh.visible = true;
  b.v.set(v.x * 0.6, hit ? 3.5 : 0.5, v.z * 0.6); b.t = 0; b.yaw = yaw; b.spin = hit ? rand(6, 12) : 0;
}
function stepBrooms(dt) {
  for (const b of brooms) {
    const { mesh, v } = b, pos = mesh.position;
    if (!mesh.visible) continue;
    b.t += dt;
    v.y -= 14 * dt;
    if (walls[cellAt(pos.x + v.x * dt, pos.z + v.z * dt)] === WALL) v.x = v.z = 0;
    pos.addScaledVector(v, dt);
    if (pos.y < 0.05) { pos.y = 0.05; v.set(0, 0, 0); b.spin = 0; }
    b.yaw += b.spin * dt;
    mesh.quaternion.setFromAxisAngle(UP, b.yaw).multiply(q1.setFromAxisAngle(v1.set(1, 0, 0), Math.min(1, b.t / 0.4) * Math.PI / 2));   // 往前倒平
    mesh.scale.setScalar(clamp((8 - b.t) * 3, 0.01, 1));
    if (b.t > 8) mesh.visible = false;
  }
}

// ---- 工作：每格做一點。人走到了 p.state 會變成 toil ----
const yawTo = (p, o) => Math.atan2(o.x - p.x, o.z - p.z), cell = i => ({ x: cellX(i), z: cellZ(i) }), there = p => p.state === 'toil';
const safe = o => hero(o) > TUNE.nerve + 0.5;                 // 離主角夠遠，不會一到就嚇跑
function stand(zone, p) {                                     // 站在這區的哪裡：離中心近、沒人站、不用繞太遠
  let best = null, low = Infinity;
  zone.cells.slice(0, 24).forEach((i, n) => {
    const c = cell(i), score = n * 0.15 + 0.35 * dist(c, p) + (people.taken(c.x, c.z, p) ? 6 : 0) + (safe(c) ? 0 : 50);
    if (score < low) { low = score; best = c; }
  });
  return zone.fails >= 3 ? { x: p.x, z: p.z } : best;         // 一直走不到：就站在原地遠遠地收，才不會有永遠收不完的區
}
function go(p, stage, spot, yaw, act, speed) { p.job.stage = stage; p.job.at = clock; p.job.wait = 0; p.job.checked = false; people.send(p, spot.x, spot.z, yaw, act, speed); }
function doorway(p, zone) {                                   // 從哪個門口拿：順路，而且主角不在旁邊
  let best = null, low = Infinity;
  for (const d of doorways) { const score = dist(p, d) + dist(d, zone) + (hero(d) < TUNE.away ? 100 - hero(d) : 0); if (score < low) { low = score; best = d; } }
  const free = best.cells.map(cell).filter(c => !people.taken(c.x, c.z, p));
  return free.length ? pick(free) : cell(best.cells[0]);
}
const DUTY = {
  sweep(p, job, dt) {
    const { zone } = job;
    if (!job.stage) { p.tool = 'broom'; const c = stand(zone, p); return go(p, 'walk', c, yawTo(c, zone), 'sweep', TUNE.walk * (p === slim ? 1.2 : 1)); }
    if (!there(p)) return;
    if (job.stage === 'walk') { Object.assign(job, { stage: 'sweep', at: clock, from: p.yaw, turned: 0, time: rand(...TUNE.circle) }); if (Math.random() < 0.5) people.say(p, 'sweep'); }
    job.turned = Math.min(TAU, job.turned + TAU * dt / job.time);
    p.goal.yaw = job.from + job.turned;
    cue({ type: 'chaos', id: 'broom', pos: p });
    if (job.turned < TAU) return;
    count();
    effects.wipe((x, z) => zoneAt[cellAt(x, z)] === zone.id);
    zone.fails = zone.scares = 0;
    finish(p);
  },
  carry(p, job, dt) {
    const { zone } = job, pace = TUNE.carry[mode()];
    const bring = () => { const c = stand(zone, p); go(p, 'bring', c, yawTo(c, zone), 'tidy', p.tool ? pace : TUNE.walk); };
    if (!job.stage) {
      if (!zone.broken || zone.crate) return bring();         // 只要扶正，或是上一個人的箱子還在
      const left = crates.find(c => !c.broken && c !== weapons.holding && !c.zone && !c.claim && !c.fuse && !c.awake && Math.min(dist(c.box.mid, p), dist(c.box.mid, zone)) < 7 && hero(c.box.mid) > TUNE.nerve);
      if (left) { left.claim = p; job.crate = left; return go(p, 'pickup', left.box.mid, yawTo(p, left.box.mid), 'unpack', TUNE.walk); }   // 別人掉在路上、還沒破的
      const d = doorway(p, zone);
      return go(p, 'fetch', d, Math.PI, 'unpack', TUNE.walk);
    }
    if (!there(p)) return;
    job.wait += dt;
    if (job.stage === 'fetch' || job.stage === 'pickup') {
      if (job.wait < 0.45) return;
      if (job.crate) { if (job.crate.broken || job.crate === weapons.holding) { job.crate = null; job.stage = ''; return; } breaking.remove(job.crate); job.crate = null; }
      p.tool = 'box';
      cue({ type: 'chaos', id: 'parcel', pos: p });
      if (Math.random() < 0.5) people.say(p, 'haul');
      return bring();
    }
    if (job.stage === 'bring') {
      if (p.tool === 'box') {                                 // 放下箱子：旁邊找一格空的，不要壓到待會要放回來的家具
        const side = zone.cells.map(cell).find(c => dist(c, p) > 0.45 && dist(c, p) < 1 && !people.taken(c.x, c.z, p)) ?? p;
        p.tool = null;
        putCrate(side.x, 0.01, side.z, yawTo(p, side), zone);
        cue({ type: 'chaos', id: 'parcel', pos: side });
        if (side !== p) p.goal.yaw = yawTo(p, side);
      }
      job.stage = 'tidy'; job.next = 0.2;
    }
    if (job.stage === 'unpack' && !zone.crate && zone.broken) { people.say(p, 'crash'); job.stage = ''; return; }   // 箱子被打爛了，回去再拿一箱
    p.goal.act = job.stage;
    for (job.next -= dt; job.next <= 0 && budget > 0; ) {
      const all = job.stage === 'unpack', what = nextItem(zone, job, all);
      if (what === 'ok') { budget--; job.next += all ? TUNE.stock : TUNE.tidy; job.at = clock; job.wait = 0; continue; }
      job.next = 0.2;
      if (what === 'wait') return;
      if (!all) {
        survey();
        if (zone.broken) { job.stage = zone.crate ? 'unpack' : ''; return; }
      }
      if (zone.crate) { poof(zone.crate.box.mid, 0.5); breaking.remove(zone.crate); zone.crate = null; }
      if (job.made) { zone.mended = true; zone.struck = false; people.say(p, 'fresh'); }
      zone.fails = zone.scares = 0;
      return finish(p);
    }
  },
  pelt(p, job, dt) { aim(p, job, dt, TUNE.walk + 0.3); },
  rage(p, job, dt) { aim(p, job, dt, TUNE.chase); if (clock > job.shout) { job.shout = clock + rand(3, 5); people.yell(p, 'rage', 0.8, 1); } },
  boss(p, job) {                                              // 插腰站在旁邊，指來指去
    const { zone } = job;
    if (!job.stage) { const c = pick(zone.cells.slice(0, 16).map(cell).filter(c => !people.taken(c.x, c.z, p) && dist(c, zone) > 0.7)) ?? stand(zone, p); return go(p, 'walk', c, yawTo(c, zone), 'boss', 1.9); }
    if (!there(p)) return;
    if (job.stage === 'walk') { job.stage = 'talk'; job.at = clock; job.until = clock + rand(8, 13); job.shout = clock + 0.6; }
    if (clock > job.shout) {
      job.shout = clock + rand(4, 7);
      people.say(p, 'boss');
      if (dist(slim, p) < 5 && !slim.rag) job.reply = clock + 2;
      p.goal.yaw = yawTo(p, zone.sweeper ?? zone.carrier ?? zone) + rand(-0.3, 0.3);
    }
    if (job.reply && clock > job.reply) { job.reply = 0; people.say(slim, 'bossed'); }
    if (clock > job.until || clock - job.at > 3 && !zone.mess && !zone.need && !zone.sweeper && !zone.carrier) finish(p);
  },
};
function lookout(p) {                                         // 丟紙屑的位置：離主角剛好、中間沒牆、不用跑太遠
  let best = null, low = Infinity;
  for (let n = 0; n < 60; n++) {
    const c = cell(pick(walkable)), d = hero(c);
    if (d < TUNE.range[0] + 0.5 || d > TUNE.range[1] - 0.8 || dist(c, p) >= low || people.taken(c.x, c.z, p) || people.walled(c.x, c.z, px, pz)) continue;
    low = dist(c, p); best = c;
  }
  return best;
}
function aim(p, job, dt, speed) {
  if (clock > job.until) return finish(p);
  const d = hero(p), clear = d > TUNE.range[0] && d < TUNE.range[1] && !people.walled(p.x, p.z, px, pz);
  if (there(p)) {
    job.at = clock;
    job.lost = clear ? 0 : job.lost + dt;
    if (clear && Math.random() < dt * 2.5 && people.lob(p)) {
      const tidy = people.list.find(o => o.job?.kind === 'sweep' && dist(o, p) < 5);
      if (tidy && Math.random() < 0.5) people.say(tidy, 'stop');
    }
  }
  if (job.stage && (!there(p) || job.lost < 0.6)) return;
  const c = lookout(p);
  if (!c) { if (job.stage) job.lost = -1; else { p.tired = clock + 2; finish(p); } return; }   // 現在沒有好位置，等一下再找
  job.lost = 0;
  go(p, 'walk', c, 0, 'aim', speed);
}

// ---- 派工 ----
function assign(p, kind, zone = null, more) {
  if (p.tool !== 'broom' || kind !== 'sweep') p.tool = null;
  p.job = { kind, zone, stage: '', at: clock, wait: 0, next: 0, did: new Map(), made: false, crate: null, lost: 0, shout: 0, until: 0, reply: 0, ...more };
  p.nerve = kind === 'pelt' || kind === 'rage' ? TUNE.shy : TUNE.nerve;
  if (kind === 'sweep') zone.sweeper = p; else if (kind === 'carry') zone.carrier = p;
  DUTY[kind](p, p.job, 0);                                    // 馬上出發：不要留一格「有工作但還沒動」的空窗，那時被打飛會亂掉
}
function leave(p, hold) {                                     // 離開這份工作，那一區幾秒後才能再派人
  const { zone, kind } = p.job;
  if (zone && kind !== 'boss') { if (zone.sweeper === p) zone.sweeper = null; if (zone.carrier === p) zone.carrier = null; zone.worker = p; zone.hold = Math.max(zone.hold, clock + hold); }
  p.job = null;
}
function backOff(p) {                                         // 被主角嚇跑，或是得從主角旁邊擠過去：同一區一次比一次等得久，主角走開才重新算
  const { zone, kind } = p.job;
  leave(p, zone && kind !== 'boss' ? Math.min(TUNE.patience, TUNE.rest * 2 ** zone.scares++) : 0);
}
function pastHero(p) {                                        // 找好的路會不會從主角面前經過
  let x = p.x, z = p.z;
  for (let i = 0; i < p.path.length; i += 2) {
    const dx = p.path[i] - x, dz = p.path[i + 1] - z, k = clamp(((px - x) * dx + (pz - z) * dz) / (dx * dx + dz * dz || 1)), cx = x + dx * k, cz = z + dz * k;
    if (Math.hypot(cx - px, cz - pz) < p.nerve + 0.1 && !people.walled(cx, cz, px, pz)) return true;
    x = p.path[i]; z = p.path[i + 1];
  }
  return false;
}
let due = 0;
function finish(p) { leave(p, 0); due = Math.min(due, 0.05); } // 做完了，馬上看有沒有下一件
function giveUp(p) { if (p.job.zone) p.job.zone.fails++; leave(p, 1.5); p.tired = clock + 6; people.release(p); }
function letGo(p) {                                           // 自己把工具丟在地上
  if (!p.tool) return;
  (p.tool === 'box' ? dropCrate : dropBroom)({ hit: false, x: p.x + Math.sin(p.yaw) * 0.4, y: 0.6, z: p.z + Math.cos(p.yaw) * 0.4, yaw: p.yaw, v: { x: 0, y: 0, z: 0 } });
  p.tool = null;
}
function anger(zone) {                                        // 同一區第三次了：正在收的人發火，沒有就挑最近的
  if (crew.filter(p => p.grudge > clock).length >= TUNE.ragers) return;
  const calm = p => p && !p.duo && !p.rag && !(p.grudge > clock) && (people.busy(p) || people.calm(p));
  const p = [zone.carrier, zone.sweeper, zone.worker].find(calm) ?? crew.filter(calm).sort((a, b) => dist(a, zone) - dist(b, zone))[0];
  if (!p) return;
  if (p.job) leave(p, TUNE.rest);
  letGo(p);
  raged++; p.grudge = clock + TUNE.rage;
  assign(p, 'rage', null, { until: p.grudge });
}
const ready = p => !p.rag && !p.job && clock > p.tired && safe(p) && (people.busy(p) || people.calm(p) && p.fear < 0.35 || (p.state === 'duck' || p.state === 'angry') && p.t > 2.5 && p.fear < 0.5 && hero(p) > 6);
const seen = z => Math.abs(z.x - px) < 7 && z.z - pz > -7 && z.z - pz < 3.5;   // 主角的畫面上看得到
const eager = p => (p.brave || p.thrower ? 3 : 0) + (p.sore > clock ? 8 : 0);   // 多想丟紙屑
function dispatch() {
  survey();
  for (const zone of furious.splice(0)) anger(zone);
  const quiet = TUNE.quiet[mode()], ripe = z => !z.sweeper && !z.carrier && clock > z.hold && clock - z.last > quiet && hero(z) > TUNE.away && z.cells.slice(0, 24).some(i => safe(cell(i)));
  const dirty = zones.filter(z => z.mess && ripe(z)), needy = zones.filter(z => z.need && z.mess <= TUNE.specks && ripe(z));
  const doing = kind => crew.filter(p => p.job?.kind === kind), idle = crew.filter(ready);
  for (const p of idle.slice()) if (p.grudge > clock) { idle.splice(idle.indexOf(p), 1); assign(p, 'rage', null, { until: p.grudge }); }   // 被打斷了，氣還沒消
  const hire = (kind, list) => {                              // 看得到的區先收，再看誰最近
    let who = null, zone = null, low = Infinity;
    for (const z of list) if (!z.sweeper && !z.carrier) for (const p of idle) {
      const score = dist(p, z) - (seen(z) ? 8 : 0) - Math.min(8, (clock - z.last) * 0.05) + eager(p);
      if (score < low) { low = score; who = p; zone = z; }
    }
    if (!who) return false;
    idle.splice(idle.indexOf(who), 1);
    assign(who, kind, zone);
    return true;
  };
  let sweeping = doing('sweep').length, carrying = doing('carry').length;
  const free = () => dirty.some(z => !z.sweeper && !z.carrier);
  while (sweeping < TUNE.least && free()) {                   // 至少要有兩個人在掃：沒人有空就從丟紙屑的調
    if (!idle.length) { const p = doing('pelt')[0]; if (!p) break; leave(p, 0); idle.push(p); }
    if (!hire('sweep', dirty)) break;
    sweeping++;
  }
  while (sweeping < TUNE.sweepers && hire('sweep', dirty)) sweeping++;
  while (carrying < TUNE.carriers && hire('carry', needy)) carrying++;
  if (clock - lastSmash < 12) for (let n = doing('pelt').length; n < TUNE.pelters; n++) {
    const p = idle.filter(p => hero(p) < 14).sort((a, b) => hero(a) - eager(a) - hero(b) + eager(b))[0];
    if (!p) break;
    idle.splice(idle.indexOf(p), 1);
    assign(p, 'pelt', null, { until: clock + rand(10, 16) });
  }
  // 師父：挑一區站在旁邊指揮，最好是有人在收、或等人掃的，瘦的才有得掃
  if (ready(big)) {
    let zone = null, low = Infinity;
    for (const z of zones) {
      if (!(z.sweeper || z.carrier || dirty.includes(z) || needy.includes(z)) || hero(z) < TUNE.away) continue;
      const score = dist(big, z) - (seen(z) ? 5 : 0) - (z.sweeper || z.carrier ? 3 : 0) - (z.mess ? 4 : 0) + (z === big.beat ? 5 : 0);
      if (score < low) { low = score; zone = z; }
    }
    if (zone) { big.beat = zone; assign(big, 'boss', zone); }
  }
  if (!big.rag && (big.job || people.calm(big)) && (ready(slim) || slim.state === 'stick' && !slim.rag && !slim.job && clock > slim.tired && safe(slim))) {
    const zone = dirty.filter(z => !z.sweeper && dist(z, big) < TUNE.near).sort((a, b) => dist(a, big) - dist(b, big))[0];
    if (zone) assign(slim, 'sweep', zone);
  }
  for (const p of people.list) if (!p.job && people.busy(p)) people.release(p);   // 沒有下一件了，回去過自己的生活
}

// ---- 每一格 ----
let nextCount = 0;
function step(dt, player) {
  clock += dt;
  ({ x: px, z: pz } = player.translation());
  people.volley.gap = TUNE.gap[mode()];
  for (const d of people.drops.splice(0)) (d.tool === 'box' ? dropCrate : dropBroom)(d);
  budget = TUNE.most;
  takenCrate();
  if (Math.hypot(px - hx, pz - hz) > 2) {                      // 主角換地方了：之前過不去的可以再試
    hx = px; hz = pz;
    for (const zone of zones) if (zone.scares) { zone.scares = 0; zone.hold = Math.min(zone.hold, clock + TUNE.rest); }
  }
  for (const p of people.list) {
    if (p.rag) p.sore = clock + 25;
    if (!p.job) continue;
    if (!people.busy(p)) { if (p.rag) leave(p, TUNE.rest); else backOff(p); continue; }   // 被打飛、嚇跑
    if (p.job.zone && p.state === 'haul' && !p.pending && !p.lost && !p.job.checked) {
      p.job.checked = true;
      if (pastHero(p)) { if (p.tool === 'box') letGo(p); backOff(p); p.tired = clock + 1; people.release(p); continue; }   // 不要硬從他面前過
    }
    if (p.state === 'haul' && p.lost || clock - p.job.at > TUNE.limit) { giveUp(p); continue; }
    DUTY[p.job.kind](p, p.job, dt);
  }
  const busy = zones.some(z => z.sweeper?.job.stage === 'sweep');
  if (clock > nextCount) { count(); nextCount = clock + (busy ? 0.1 : clock - lastSmash < 90 || zones.some(z => z.mess) ? 0.5 : 2); }
  if ((due -= dt) <= 0) { due = 0.25; dispatch(); }
  stepCrates(); stepMotes(dt); stepPops(dt); stepBrooms(dt);
}

// 全部馬上復原（在 Console 試、測試用）：垃圾清光，每一件都換新的放回原位
function reset() {
  count(() => true);
  effects.wipe(() => true);
  for (const rec of crates) breaking.remove(rec);
  for (const rec of items) { if (!rec.broken) stash(rec); }
  let n = 0;
  for (const rec of items) if (restore(rec, true)) { rec.fresh = false; rec.tries = 0; chaos.renew(rec); n++; }
  for (const zone of zones) { zone.mended = true; zone.struck = false; zone.smashes = zone.fails = zone.scares = zone.was = 0; zone.crate = null; }
  people.refresh();
  return n;
}

return {
  TUNE, zones, items, step, onEvent, reset, need,
  stats() {
    const jobs = {};
    for (const p of people.list) if (p.job) jobs[p.job.kind] = (jobs[p.job.kind] ?? 0) + 1;
    return { zones: zones.length, dirty: zones.filter(z => z.mess).length, mess: zones.reduce((n, z) => n + z.mess, 0), needy: zones.filter(z => z.need).length, need: zones.reduce((n, z) => n + z.need, 0),
      jobs, crates: crates.filter(c => !c.broken).length, made, swept, raged, failing: zones.filter(z => z.fails).map(z => [z.id, z.fails]) };
  },
};
}
