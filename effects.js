// 打擊特效：閃光、碎片、火花、水、灰塵、牆上的裂痕。只負責畫面，不碰物理引擎。
// 用一般 <script> 載入，和 office.js 一樣，點兩下 html 就能開。
//
// 碎片分兩份：飛行中的每一格都算（live），落定的寫進另一個 mesh 就不再動（rest），滿了從最舊的開始換。
// solids（可省略）是 office.js 的 onSolid 收到的 { x, z, w, d, rot } 陣列，給了碎片就會被牆擋住。
// cutaway（可省略）是 buildOffice 回傳的那份：牆在哪裡變透明，牆上的裂痕就跟著消失。
function createEffects({ THREE, scene, solids = [], cutaway = { hero: { value: new THREE.Vector3() }, glsl: 'bool cutWall(vec3 p) { return false; }' } }) {
const GRAVITY = 14, WALL_H = 1.3;                             // 牆畫出來的高度，裂痕不能貼到空中
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pick = list => list[Math.random() * list.length | 0];
const pal = (...hex) => hex.map(c => new THREE.Color(c));

// ---- 牆的平面圖：10 公分一格，碎片查一下就知道有沒有撞牆 ----
const CELL = 0.1, SIDE = 560, EDGE = -31, grid = new Uint8Array(SIDE * SIDE);
const cellOf = v => Math.floor((v - EDGE) / CELL);
const wallAt = (x, z) => grid[cellOf(z) * SIDE + cellOf(x)];                // 0 = 沒有牆，其他是 solids 的編號 + 1
function clear(x0, z0, x1, z1) {                              // 兩點之間有沒有隔著牆
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.08);
  for (let i = 1; i <= n; i++) if (wallAt(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n)) return false;
  return true;
}
solids.forEach(({ x, z, w, d, rot }, n) => {
  const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2 + 0.05, hd = d / 2 + 0.05, r = Math.hypot(hw, hd);
  for (let j = cellOf(z - r); j <= cellOf(z + r); j++) for (let i = cellOf(x - r); i <= cellOf(x + r); i++) {
    const dx = EDGE + (i + 0.5) * CELL - x, dz = EDGE + (j + 0.5) * CELL - z;
    if (Math.abs(dx * c - dz * s) <= hw && Math.abs(dx * s + dz * c) <= hd) grid[j * SIDE + i] = n + 1;
  }
});

// ---- 貼圖：全部畫在同一張，一格 256 ----
const BLOB = 0, SMOKE = 1, RING = 2, STAR = 3, CRACK = 4, SCUFF = 5, SCRATCH = 6, STAIN = 7, PUDDLE = 8, TOON = 9, CELLS = 10;
const atlas = drawAtlas();
function drawAtlas() {
  const c = document.createElement('canvas'); c.width = 256 * CELLS; c.height = 256;
  const g = c.getContext('2d');
  const cell = (n, draw) => { g.save(); g.translate(n * 256 + 128, 128); draw(); g.restore(); };
  const soft = (x, y, r, a, rgb = '255,255,255') => {
    const f = g.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, `rgba(${rgb},${a})`); f.addColorStop(0.45, `rgba(${rgb},${a * 0.55})`); f.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = f; g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  // 不規則的一灘：繞一圈，半徑隨機起伏
  const splat = (r, wobble, fill) => {
    const n = 14, pts = Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, q = r * rnd(1 - wobble, 1); return [Math.cos(a) * q, Math.sin(a) * q]; });
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    g.beginPath(); g.moveTo(...mid(pts[n - 1], pts[0]));
    pts.forEach((p, i) => g.quadraticCurveTo(...p, ...mid(p, pts[(i + 1) % n])));
    g.closePath(); g.fillStyle = fill; g.fill();
  };
  const stroke = (width, color, ...pts) => {
    g.lineWidth = width; g.strokeStyle = color; g.beginPath();
    pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
  };
  g.lineCap = g.lineJoin = 'round';
  cell(BLOB, () => soft(0, 0, 120, 1));
  cell(SMOKE, () => { soft(0, 0, 100, 0.55); for (let i = 0; i < 40; i++) { const a = i * 2.4, r = Math.sqrt(i / 40) * 74; soft(Math.cos(a) * r, Math.sin(a) * r, rnd(24, 48), rnd(0.2, 0.55)); } });
  cell(RING, () => {
    const f = g.createRadialGradient(0, 0, 84, 0, 0, 124);
    f.addColorStop(0, 'rgba(255,255,255,0)'); f.addColorStop(0.6, 'rgba(255,255,255,.35)'); f.addColorStop(0.86, 'rgba(255,255,255,1)'); f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f; g.fillRect(-128, -128, 256, 256);
  });
  cell(STAR, () => {
    soft(0, 0, 60, 1);
    g.fillStyle = '#fff'; g.beginPath();
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = i % 2 ? 26 : i % 4 ? 78 : 122; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.fill();
  });
  cell(CRACK, () => {
    splat(30, 0.5, 'rgba(120,112,104,.75)');                  // 中間掉漆，往外裂
    for (let i = 0; i < 9; i++) {
      let a = i / 9 * Math.PI * 2 + rnd(-0.25, 0.25), x = 0, y = 0, w = 7;
      const steps = 3 + Math.random() * 3 | 0;
      for (let k = 0; k < steps; k++) {
        const nx = x + Math.cos(a) * 24, ny = y + Math.sin(a) * 24;
        stroke(w, 'rgba(58,54,52,.95)', [x, y], [nx, ny]);
        if (Math.random() < 0.45) { const b = a + rnd(0.6, 1.1) * (Math.random() < 0.5 ? -1 : 1); stroke(w * 0.6, 'rgba(58,54,52,.8)', [nx, ny], [nx + Math.cos(b) * 20, ny + Math.sin(b) * 20]); }
        x = nx; y = ny; a += rnd(-0.5, 0.5); w *= 0.72;
      }
    }
  });
  cell(SCUFF, () => { for (let i = 0; i < 26; i++) { const y = rnd(-44, 44), x = rnd(-90, 0); stroke(rnd(3, 11), `rgba(70,64,60,${rnd(0.15, 0.4)})`, [x, y], [x + rnd(30, 100), y + rnd(-10, 10)]); } });
  cell(SCRATCH, () => { for (let i = 0; i < 9; i++) { const y = rnd(-50, 50), x = rnd(-112, -40); stroke(rnd(2, 6), `rgba(74,58,44,${rnd(0.45, 0.85)})`, [x, y], [x + rnd(60, 150), y + rnd(-16, 16)]); } });
  cell(STAIN, () => { soft(0, 0, 118, 0.8); for (let i = 0; i < 30; i++) { const a = rnd(0, 7), r = rnd(30, 108); soft(Math.cos(a) * r, Math.sin(a) * r, rnd(5, 18), 0.9); } });
  cell(PUDDLE, () => {                                        // 顏色直接畫進去：深色邊、淺色水面、反光
    splat(116, 0.24, 'rgba(78,140,176,.62)');
    g.globalCompositeOperation = 'source-atop';
    soft(8, 10, 104, 0.8, '176,218,236');
    for (const [x, y, w, a] of [[-62, -34, 15, 0.95], [-30, -62, 10, 0.95], [30, 52, 8, 0.8], [-6, -20, 5, 0.6]]) stroke(w, `rgba(255,255,255,${a})`, [x, y], [x + 40, y - 14]);
  });
  cell(TOON, () => {                                         // 漫畫的五角星
    g.lineWidth = 26; g.strokeStyle = g.fillStyle = '#fff'; g.beginPath();
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, r = i % 2 ? 46 : 104; g.lineTo(Math.sin(a) * r, -Math.cos(a) * r); }
    g.closePath(); g.stroke(); g.fill();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---- 緩衝區：只上傳有改的範圍，還沒上傳就先把範圍擴大 ----
function buffer(cap, n) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * n), n).setUsage(THREE.DynamicDrawUsage);
  a.range = { start: 0, count: 0 };
  return a;
}
function mark(a, first, items) {
  const start = first * a.itemSize, count = items * a.itemSize, r = a.range;
  if (a.updateRanges.length) {
    const end = Math.max(r.start + r.count, start + count);
    r.start = Math.min(r.start, start); r.count = end - r.start;
  } else { r.start = start; r.count = count; a.updateRanges.push(r); }
  a.needsUpdate = true;
}
function instanced(geometry, material, cap) {
  const m = new THREE.InstancedMesh(geometry, material, cap);
  m.instanceMatrix = buffer(cap, 16);
  m.instanceColor = buffer(cap, 3);
  m.count = 0;
  m.frustumCulled = false;
  scene.add(m);
  return m;
}
const slotIn = p => p.n < p.cap ? p.n++ : (p.spill = (p.spill + 1) % p.cap);       // 滿了就蓋掉舊的
const paint = (a, i, c, k) => { a[i] = c.r * k; a[i + 1] = c.g * k; a[i + 2] = c.b * k; };

// ---- 會落地的碎片 ----
const S = 17, X = 0, Y = 1, Z = 2, VX = 3, VY = 4, VZ = 5, YAW = 6, TILT = 7, WYAW = 8, WTILT = 9, SX = 10, SY = 11, SZ = 12, DRAG = 13, BOUNCE = 14, FALL = 15, GLINT = 16;
function debris(geometry, material, cap, restCap) {
  return { add: addDebris, geometry, cap, n: 0, spill: 0, dirty: false, data: new Float32Array(cap * S),
    live: instanced(geometry, material, cap), rest: instanced(geometry, material, restCap), restCap, settled: 0 };
}
function addDebris(r, x, y, z, vx, vy, vz, scale, color) {
  const k = slotIn(this), i = k * S, d = this.data, q = scale * rnd(0.5, 1.4);
  d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = vx; d[i + 4] = vy; d[i + 5] = vz;
  d[i + YAW] = rnd(0, 6.28); d[i + TILT] = rnd(0, 6.28); d[i + WYAW] = rnd(-5, 5); d[i + WTILT] = rnd(6, 16);
  d[i + SX] = r.size[0] * q * rnd(0.7, 1.3); d[i + SY] = r.size[1]; d[i + SZ] = r.size[2] * q * rnd(0.7, 1.3);
  d[i + DRAG] = r.drag || 0.3; d[i + BOUNCE] = r.bounce ?? 0.35;
  d[i + FALL] = r.fall ? r.fall * rnd(0.7, 1.4) : 0;          // 大於 0：飄落的最高速度（紙、葉子、棉花）
  d[i + GLINT] = r.glint || 0;
  paint(this.live.instanceColor.array, k * 3, color, rnd(0.8, 1.15));
  this.dirty = true;
}
function stepDebris(p, dt) {
  if (!p.n) return;
  const d = p.data, M = p.live.instanceMatrix.array, C = p.live.instanceColor.array;
  for (let k = p.n - 1; k >= 0; k--) {
    const i = k * S, fall = d[i + FALL], drag = Math.max(0, 1 - d[i + DRAG] * dt);
    let vx = d[i + VX] * drag, vz = d[i + VZ] * drag, vy = d[i + VY] - GRAVITY * dt;
    let yaw = d[i + YAW] + d[i + WYAW] * dt, tilt = d[i + TILT] + d[i + WTILT] * dt, swing = 0;
    if (fall) {
      vy *= drag;
      if (vy < -fall) vy = -fall;
      if (vy < 0) swing = Math.cos(tilt * 0.35) * 1.3;        // 左右擺著飄下來
    }
    const sa = Math.sin(yaw), ca = Math.cos(yaw), lean = swing ? Math.sin(tilt * 0.35) * 0.7 : tilt;
    let sb = Math.sin(lean), cb = Math.cos(lean);
    const x = d[i], z = d[i + 2];
    let nx = x + (vx + sa * swing) * dt, y = d[i + 1] + vy * dt, nz = z + (vz + ca * swing) * dt, done = false;
    if (!wallAt(x, z) && (wallAt(nx, nz) || wallAt((x + nx) / 2, (z + nz) / 2))) {   // 中點也看，飛快的才不會跳過整道牆
      const hitX = wallAt(nx, z), hitZ = wallAt(x, nz);
      if (hitX || !hitZ) { vx *= -0.4; nx = x; }
      if (hitZ || !hitX) { vz *= -0.4; nz = z; }
    }
    const low = d[i + SY] * 0.5 + Math.abs(sb) * d[i + SZ] * 0.5;
    if (y < low) {
      if (fall) { done = true; }
      else if (vy < -1.1 && d[i + BOUNCE] > 0) {
        y = low; vy *= -d[i + BOUNCE] * rnd(0.6, 1.2); vx = vx * 0.65 + rnd(-0.4, 0.4); vz = vz * 0.65 + rnd(-0.4, 0.4);
        if (d[i + GLINT] && Math.random() < 0.35) glint(nx, y + 0.03, nz);
      } else {                                                // 貼著地滑一段再停
        if (d[i + WTILT]) { d[i + WTILT] = 0; d[i + WYAW] *= 0.3; tilt = rnd(-0.3, 0.3) * (d[i + GLINT] ? 1.3 : 0.4); sb = Math.sin(tilt); cb = Math.cos(tilt); }
        y = d[i + SY] * 0.5 + Math.abs(sb) * d[i + SZ] * 0.5;
        const grip = Math.max(0, 1 - 7 * dt); vy = 0; vx *= grip; vz *= grip;
        done = vx * vx + vz * vz < 0.03;
      }
      if (fall) { const t = rnd(-0.06, 0.06); sb = Math.sin(t); cb = Math.cos(t); y = rnd(0.008, 0.035); }
    } else if (d[i + GLINT] && Math.random() < dt * 1.6) glint(nx, y, nz);
    d[i] = nx; d[i + 1] = y; d[i + 2] = nz; d[i + 3] = vx; d[i + 4] = vy; d[i + 5] = vz; d[i + YAW] = yaw; d[i + TILT] = tilt;
    const o = k * 16, sx = d[i + SX], sy = d[i + SY], sz = d[i + SZ];
    M[o] = ca * sx; M[o + 1] = 0; M[o + 2] = -sa * sx;
    M[o + 4] = sa * sb * sy; M[o + 5] = cb * sy; M[o + 6] = ca * sb * sy;
    M[o + 8] = sa * cb * sz; M[o + 9] = -sb * sz; M[o + 10] = ca * cb * sz;
    M[o + 12] = nx; M[o + 13] = y; M[o + 14] = nz; M[o + 15] = 1;
    if (!done) continue;
    // 落定：抄到 rest，再用最後一片補這個位子
    const slot = p.settled++ % p.restCap, RM = p.rest.instanceMatrix, RC = p.rest.instanceColor, last = --p.n;
    for (let j = 0; j < 16; j++) RM.array[slot * 16 + j] = M[o + j];
    for (let j = 0; j < 3; j++) RC.array[slot * 3 + j] = C[k * 3 + j];
    mark(RM, slot, 1); mark(RC, slot, 1);
    p.rest.count = Math.min(p.settled, p.restCap);
    if (k !== last) { d.copyWithin(i, last * S, last * S + S); M.copyWithin(o, last * 16, last * 16 + 16); C.copyWithin(k * 3, last * 3, last * 3 + 3); p.dirty = true; }
  }
  p.live.count = p.n;
  if (p.n) mark(p.live.instanceMatrix, 0, p.n);
  if (p.n && p.dirty) mark(p.live.instanceColor, 0, p.n);
  p.dirty = false;
}
const paperShape = new THREE.PlaneGeometry(1, 1, 1, 2).rotateX(-Math.PI / 2);
paperShape.attributes.position.setY(2, 0.03); paperShape.attributes.position.setY(3, 0.03);      // 中間微微拱起
paperShape.computeVertexNormals();
const shard = debris(new THREE.CylinderGeometry(0.6, 0.6, 1, 3), new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.05 }), 1000, 14000);
const chunk = debris(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), 1000, 14000);
const sheet = debris(paperShape, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 600, 8000);

// ---- 火花和水柱：沿著飛行方向拉長的細條，時間到就消失 ----
const K = 14, LIFE = 6, FULL = 7, WIDTH = 8, HOP = 9, CR = 10, CG = 11, CB = 12, WET = 13;
const streak = { add: addStreak, cap: 800, n: 0, spill: 0, data: new Float32Array(800 * K), live: instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 800) };
function addStreak(r, x, y, z, vx, vy, vz, scale, color) {
  const i = slotIn(this) * K, d = this.data;
  d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = vx; d[i + 4] = vy; d[i + 5] = vz;
  d[i + LIFE] = d[i + FULL] = rnd(r.life[0], r.life[1]); d[i + WIDTH] = r.width * rnd(0.6, 1.3); d[i + HOP] = r.bounce || 0; d[i + WET] = r.steady ? 1 : 0;
  d[i + CR] = color.r; d[i + CG] = color.g; d[i + CB] = color.b;
}
function stepStreaks(dt) {
  const p = streak, d = p.data, M = p.live.instanceMatrix.array, C = p.live.instanceColor.array;
  if (!p.n) return;
  for (let k = p.n - 1; k >= 0; k--) {
    const i = k * K;
    let vx = d[i + 3], vy = d[i + 4] - GRAVITY * dt, vz = d[i + 5], x = d[i] + vx * dt, y = d[i + 1] + vy * dt, z = d[i + 2] + vz * dt;
    d[i + LIFE] -= dt;
    if (wallAt(x, z) && !wallAt(d[i], d[i + 2])) { vx *= -0.4; vz *= -0.4; x = d[i]; z = d[i + 2]; }
    if (y < 0.02) {
      y = 0.02;
      if (d[i + HOP] > 0) { vy *= -d[i + HOP] * rnd(0.5, 1.2); vx = vx * 0.7 + rnd(-0.6, 0.6); vz = vz * 0.7 + rnd(-0.6, 0.6); }
      else { if (Math.random() < 0.3) puff(BLOB, x, 0.05, z, 0.06, 0.3, 0.22, 0.75, foam, 0); d[i + LIFE] = 0; }
    }
    const o = k * 16;
    if (d[i + LIFE] <= 0) {
      const last = --p.n;
      if (k !== last) { d.copyWithin(i, last * K, last * K + K); M.copyWithin(o, last * 16, last * 16 + 16); C.copyWithin(k * 3, last * 3, last * 3 + 3); }
      continue;
    }
    d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = vx; d[i + 4] = vy; d[i + 5] = vz;
    const v = Math.hypot(vx, vy, vz) || 1, h = Math.hypot(vx, vz), t = d[i + LIFE] / d[i + FULL];
    const ax = vx / v, ay = vy / v, az = vz / v, rx = h > 1e-4 ? vz / h : 1, rz = h > 1e-4 ? -vx / h : 0;
    const w = d[i + WIDTH] * (0.35 + 0.65 * t), len = w + Math.min(0.42, v * 0.035);
    M[o] = rx * w; M[o + 1] = 0; M[o + 2] = rz * w;
    M[o + 4] = ay * rz * w; M[o + 5] = (az * rx - ax * rz) * w; M[o + 6] = -ay * rx * w;
    M[o + 8] = ax * len; M[o + 9] = ay * len; M[o + 10] = az * len;
    M[o + 12] = x; M[o + 13] = y; M[o + 14] = z; M[o + 15] = 1;
    const wet = d[i + WET];                                   // 火花由黃變橘紅，水和電弧不變色
    C[k * 3] = d[i + CR]; C[k * 3 + 1] = d[i + CG] * (wet || 0.35 + 0.65 * t); C[k * 3 + 2] = d[i + CB] * (wet || t);
  }
  p.live.count = p.n;
  if (p.n) { mark(p.live.instanceMatrix, 0, p.n); mark(p.live.instanceColor, 0, p.n); }
}

// ---- 面向鏡頭的柔邊圖：灰塵、煙、閃光、光點 ----
// 同一個材質用 add 混合兩種畫法：0 = 蓋上去（灰塵），1 = 疊加發亮（閃光）
const P = 14, S0 = 6, S1 = 7, AGE = 8, SPAN = 9, ALPHA = 10, SLOW = 11, SPIN = 12, RISE = 13;
const quad = new THREE.PlaneGeometry(1, 1), spriteShape = new THREE.InstancedBufferGeometry();
spriteShape.setIndex(quad.index); spriteShape.setAttribute('position', quad.attributes.position); spriteShape.setAttribute('uv', quad.attributes.uv);
const sprite = { add: addSprite, cap: 600, n: 0, spill: 0, data: new Float32Array(600 * P), pos: buffer(600, 4), col: buffer(600, 4), misc: buffer(600, 3) };
spriteShape.setAttribute('aPos', sprite.pos); spriteShape.setAttribute('aCol', sprite.col); spriteShape.setAttribute('aMisc', sprite.misc);
spriteShape.instanceCount = 0;
const spriteMesh = new THREE.Mesh(spriteShape, new THREE.ShaderMaterial({
  uniforms: { map: { value: atlas } }, transparent: true, depthWrite: false,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: `
    attribute vec4 aPos;
    attribute vec4 aCol;
    attribute vec3 aMisc;
    varying vec2 vUv;
    varying vec4 vCol;
    varying float vAdd;
    void main() {
      float c = cos(aMisc.x), s = sin(aMisc.x);
      vUv = vec2((uv.x + aMisc.y) / ${CELLS}.0, uv.y);
      vCol = aCol;
      vAdd = aMisc.z;
      vec4 mv = modelViewMatrix * vec4(aPos.xyz, 1.0);
      mv.xy += mat2(c, s, -s, c) * position.xy * aPos.w;
      gl_Position = projectionMatrix * mv;
      // 深度往鏡頭拉近一點，才不會被地板切出一條直線；灰塵只拉一點點，不然會蓋住人和飛起來的碎片
      vec4 closer = projectionMatrix * vec4(mv.xy, mv.z + aPos.w * (aMisc.y == ${SMOKE}.0 ? 0.15 : 0.5), 1.0);
      gl_Position.z = closer.z / closer.w * gl_Position.w;
    }`,
  fragmentShader: `
    uniform sampler2D map;
    varying vec2 vUv;
    varying vec4 vCol;
    varying float vAdd;
    void main() {
      float a = texture2D(map, vUv).a * vCol.a;
      if (a < 0.004) discard;
      gl_FragColor = vec4(vCol.rgb, 1.0);
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vAdd));
    }`,
}));
spriteMesh.frustumCulled = false;
spriteMesh.renderOrder = 5;
scene.add(spriteMesh);

// 直接放一張：cell 種類、位置、起訖大小、秒數、不透明度、顏色、發亮程度
function puff(cell, x, y, z, s0, s1, life, alpha, color, add, vx = 0, vy = 0, vz = 0, slow = 0, rise = 0) {
  const k = slotIn(sprite), i = k * P, d = sprite.data, m = k * 3, c = k * 4;
  d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = vx; d[i + 4] = vy; d[i + 5] = vz;
  d[i + S0] = s0; d[i + S1] = s1; d[i + AGE] = 0; d[i + SPAN] = life; d[i + ALPHA] = alpha; d[i + SLOW] = slow; d[i + RISE] = rise;
  d[i + SPIN] = cell === SMOKE ? rnd(-0.6, 0.6) : 0;
  sprite.misc.array[m] = rnd(0, 6.28); sprite.misc.array[m + 1] = cell; sprite.misc.array[m + 2] = add;
  paint(sprite.col.array, c, color, 1);
}
const HAZE = 150;                                             // 同時最多幾團灰塵，再多就是一片霧，什麼都看不到
let smoke = 0;
function addSprite(r, x, y, z, vx, vy, vz, scale, color) {
  if (r.cell === undefined && smoke++ >= HAZE) return;
  const q = rnd(0.7, 1.3) * (0.45 + 0.55 * scale);
  puff(r.cell ?? SMOKE, x, Math.max(y, 0.12), z, r.grow[0] * q, r.grow[1] * q, rnd(r.life[0], r.life[1]), r.alpha, color, r.glow || 0, vx, vy, vz, r.drag || 2.5, r.rise || 0);
}
const glint = (x, y, z) => puff(STAR, x, y, z, rnd(0.18, 0.4), 0.02, rnd(0.09, 0.2), 1, white, 0.6);
function stepSprites(dt) {
  const p = sprite, d = p.data, A = p.pos.array, C = p.col.array, M = p.misc.array;
  spriteShape.instanceCount = p.n;
  smoke = 0;
  if (!p.n) return;
  for (let k = p.n - 1; k >= 0; k--) {
    const i = k * P, a = k * 4, m = k * 3, t = (d[i + AGE] += dt) / d[i + SPAN];
    if (t >= 1) {
      const last = --p.n;
      if (k !== last) { d.copyWithin(i, last * P, last * P + P); A.copyWithin(a, last * 4, last * 4 + 4); C.copyWithin(a, last * 4, last * 4 + 4); M.copyWithin(m, last * 3, last * 3 + 3); }
      continue;
    }
    const slow = Math.max(0, 1 - d[i + SLOW] * dt), x = d[i] + d[i + 3] * dt, z = d[i + 2] + d[i + 5] * dt;
    d[i + 3] *= slow; d[i + 4] = d[i + 4] * slow + d[i + RISE] * dt; d[i + 5] *= slow;
    if (!wallAt(x, z) || wallAt(d[i], d[i + 2])) { d[i] = x; d[i + 2] = z; }        // 灰塵碰到牆就停在牆邊
    d[i + 1] = Math.max(0.03, d[i + 1] + d[i + 4] * dt);
    const wide = d[i + S0] + (d[i + S1] - d[i + S0]) * (1 - (1 - t) ** 3), dusty = M[m + 1] === SMOKE;           // 一開始漲得快，後面慢
    if (dusty) smoke++;
    A[a] = d[i]; A[a + 1] = dusty ? Math.max(d[i + 1], wide * 0.2) : d[i + 1]; A[a + 2] = d[i + 2]; A[a + 3] = wide;   // 越大離地越高，才不會被地板切掉
    C[a + 3] = d[i + ALPHA] * (1 - t * t);
    M[m] += d[i + SPIN] * dt;
  }
  spriteShape.instanceCount = p.n;
  if (p.n) { mark(p.pos, 0, p.n); mark(p.col, 0, p.n); mark(p.misc, 0, p.n); }
}

// ---- 貼在地上和牆上的痕跡 ----
const DECALS = 900, decalShape = new THREE.PlaneGeometry(1, 1), decalCell = buffer(DECALS, 2);
decalShape.setAttribute('aCell', decalCell);
const decals = instanced(decalShape, new THREE.ShaderMaterial({
  uniforms: { map: { value: atlas }, uHero: cutaway.hero }, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  vertexShader: `
    attribute vec2 aCell;
    varying vec2 vUv;
    varying vec4 vCol;
    varying vec3 vAt;
    void main() {
      vUv = vec2((uv.x + aCell.x) / ${CELLS}.0, uv.y);
      vCol = vec4(instanceColor, aCell.y);
      vAt = (instanceMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(vAt, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D map;
    varying vec2 vUv;
    varying vec4 vCol;
    varying vec3 vAt;
    ${cutaway.glsl}
    void main() {
      gl_FragColor = texture2D(map, vUv) * vCol;
      if (gl_FragColor.a < 0.01 || cutWall(vAt)) discard;
      #include <colorspace_fragment>
    }`,
}), DECALS);
decals.renderOrder = -1;
let decalCount = 0;
// normal 是 null 就貼地上。number 給舊的編號就改那一張（水漥變大用）
function decal(cell, x, y, z, normal, angle, w, h, color, alpha, number = decalCount++) {
  const slot = number % DECALS, M = decals.instanceMatrix.array, o = slot * 16, c = Math.cos(angle), s = Math.sin(angle);
  const nx = normal ? normal.x : 0, nz = normal ? normal.z : 0;
  // 先定出沒轉過的右和上，再轉 angle：地上是 (1,0,0)、(0,0,-1)，牆上是水平方向和正上方
  const rx = normal ? nz : 1, rz = normal ? -nx : 0, uy = normal ? 1 : 0, uz = normal ? 0 : -1;
  M[o] = rx * c * w; M[o + 1] = uy * s * w; M[o + 2] = (rz * c + uz * s) * w;
  M[o + 4] = -rx * s * h; M[o + 5] = uy * c * h; M[o + 6] = (uz * c - rz * s) * h;
  M[o + 8] = nx; M[o + 9] = normal ? 0 : 1; M[o + 10] = nz;
  M[o + 12] = x + nx * 0.012; M[o + 13] = normal ? y : 0.006; M[o + 14] = z + nz * 0.012; M[o + 15] = 1;
  paint(decals.instanceColor.array, slot * 3, color, 1);
  decalCell.array[slot * 2] = cell; decalCell.array[slot * 2 + 1] = alpha;
  mark(decals.instanceMatrix, slot, 1); mark(decals.instanceColor, slot, 1); mark(decalCell, slot, 1);
  decals.count = Math.min(decalCount, DECALS);
  return number;
}

// ---- 真的會照亮周圍的燈：固定 3 盞，沒用到時亮度是 0，不增減燈數，shader 就不必重編 ----
const lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffffff, 0, 9, 2); scene.add(l); return l; });
let lit = 9;                                                  // 上一次閃光是幾秒前：一秒最多亮三次，連續砸的時候畫面才不會一直閃
function flash(x, y, z, color, power) {
  if (lit > 0.05 && lit < 0.34) return;
  if (lit >= 0.34) lit = 0;
  let l = lights[0];
  for (const o of lights) if (o.intensity < l.intensity) l = o;
  if (power < l.intensity) return;
  l.position.set(x, y + 0.5, z); l.color.copy(color); l.intensity = power;
}

// ---- 配方 ----
// n 是基準數量，會乘上物件大小和力道。fly 往揮棒方向、spread 往四周、up 往上的速度。own = 用物件本身顏色的比例
const white = new THREE.Color(0xffffff), foam = new THREE.Color(0xd8eef8), own = new THREE.Color();
const FIRE = pal(0xfff3b0, 0xffc23a, 0xff8a1c), ARC = pal(0xffffff, 0xa9dcff, 0x3f9dff, 0xd8f0ff), HOT = pal(0xffb43a)[0], COLD = pal(0x8fd0ff)[0], YELLOW = pal(0xffd23c)[0];
const DUST = pal(0xfffbf2, 0xf4ebdb, 0xe2d6c0), PAPER = pal(0xffffff, 0xf6f1e4, 0xe8eff6, 0xfff6c9);
const LEAF = pal(0x3f8f35, 0x5fae3f, 0x2f6e2c, 0x8dbb4a), SOIL = pal(0x4a3323, 0x5e4430, 0x35251a), WOOD = pal(0xe0b984, 0xc99a63, 0xf0d6ab);
const dust = (n, more) => ({ pool: sprite, n, grow: [0.25, 1.1], life: [0.7, 1.7], alpha: 0.62, fly: 1.2, spread: 2, up: 0.9, colors: DUST, ...more });
const CHIPS = { pool: chunk, n: 35, size: [0.05, 0.025, 0.07], fly: 3.2, spread: 2.4, up: 3, colors: PAPER, own: 1 };
const SPARKS = { pool: streak, n: 70, life: [0.35, 1.1], width: 0.021, bounce: 0.5, fly: 5, spread: 4, up: 4, colors: FIRE };
const ZAP = { pool: streak, n: 90, life: [0.12, 0.5], width: 0.017, bounce: 0.4, fly: 3.4, spread: 6.5, up: 5, colors: ARC, steady: true };
const SHEETS = { pool: sheet, n: 25, size: [0.16, 1, 0.23], drag: 1.7, fall: 1.1, fly: 4, spread: 4.6, up: 8.5, least: 0.45, colors: PAPER };
const LEAVES = { pool: sheet, n: 70, size: [0.075, 1, 0.12], drag: 1.8, fall: 1.4, fly: 3, spread: 4, up: 6.5, least: 0.4, colors: LEAF };
const BREAK = {
  glass: [
    { pool: shard, n: 130, size: [0.1, 0.012, 0.13], fly: 4.2, spread: 2.6, up: 2.4, bounce: 0.32, colors: pal(0xc8eef6, 0xe9fbff, 0x9ad6e4, 0x6fb9cc), glint: 1 },
    { pool: chunk, n: 60, size: [0.025, 0.012, 0.03], fly: 5, spread: 3.2, up: 3, colors: pal(0xe9fbff, 0xb5e2ee) },
    { pool: sprite, cell: STAR, n: 26, grow: [0.45, 0.05], life: [0.1, 0.4], alpha: 1, glow: 0.6, fly: 4, spread: 2.5, up: 2.5, drag: 1, colors: pal(0xffffff, 0xd6f6ff) },
    dust(5, { alpha: 0.35 })],
  screen: [
    ZAP, { pool: shard, n: 100, size: [0.08, 0.012, 0.1], fly: 3.4, spread: 2.4, up: 3, colors: pal(0x16181c, 0x2b3038, 0x7fa8c4), glint: 1 },
    CHIPS, { pool: sprite, n: 26, grow: [0.25, 1.0], life: [0.8, 1.9], alpha: 0.6, fly: 0.6, spread: 0.7, up: 1.6, rise: 0.8, colors: pal(0x4a4d52, 0x63666b, 0x85888c) }],
  wood: [
    { pool: chunk, n: 75, size: [0.035, 0.022, 0.24], fly: 3.8, spread: 2.8, up: 3.4, colors: WOOD, own: 0.55 },
    { pool: chunk, n: 60, size: [0.025, 0.012, 0.03], fly: 3, spread: 3, up: 3.6, colors: WOOD }, dust(6)],
  metal: [
    SPARKS, { pool: chunk, n: 34, size: [0.07, 0.016, 0.1], fly: 3.4, spread: 2.6, up: 3, bounce: 0.45, colors: pal(0x8c9298, 0xb7bcc1), own: 0.7 }, dust(9)],
  plastic: [
    { pool: shard, n: 55, size: [0.08, 0.02, 0.1], fly: 3.6, spread: 2.6, up: 3.2, bounce: 0.45, colors: PAPER, own: 1 }, CHIPS, dust(7)],
  paper: [SHEETS, { ...SHEETS, n: 12, size: [0.06, 1, 0.09] }, dust(5)],
  ceramic: [
    { pool: shard, n: 95, size: [0.09, 0.028, 0.1], fly: 3.4, spread: 2.8, up: 3.2, bounce: 0.38, colors: pal(0xffffff, 0xf1f1ec, 0xd9dad6), own: 0.3, glint: 0.3 },
    { pool: chunk, n: 60, size: [0.028, 0.018, 0.03], fly: 3.6, spread: 3.2, up: 3.6, colors: pal(0xffffff, 0xe6e6e0) }, dust(12, { colors: pal(0xffffff, 0xe9e6e0) })],
  soft: [
    { pool: chunk, n: 60, size: [0.085, 0.06, 0.1], drag: 2.2, fall: 2.6, fly: 3.2, spread: 3, up: 4.6, colors: pal(0xfbf6e8, 0xf1e6cb, 0xffffff) },
    { pool: sheet, n: 26, size: [0.1, 1, 0.14], drag: 2, fall: 2, fly: 3, spread: 2.6, up: 4, colors: PAPER, own: 1 }, { ...CHIPS, n: 26 }, dust(7)],
  plant: [LEAVES, { pool: chunk, n: 90, size: [0.035, 0.025, 0.04], fly: 2.6, spread: 2.6, up: 2.8, bounce: 0.15, colors: SOIL }, dust(8, { colors: pal(0x8a745c, 0xa8927a) })],
};
const FX = {
  water: [{ pool: streak, n: 80, life: [0.6, 1.4], width: 0.024, steady: true, fly: 2.4, spread: 3.2, up: 5, colors: pal(0xcdeefb, 0x9bd6ef, 0xf4fcff) }],
  sparks: [ZAP],
  paper: [{ ...SHEETS, n: 20 }],
  dust: [dust(14, { grow: [0.4, 1.4], life: [0.5, 1.3], alpha: 0.35, spread: 4.6, up: 0.5, floor: 0.2 }), dust(5, { grow: [0.4, 1.4], life: [0.6, 1.4], alpha: 0.35, up: 2.4 })],
  leaves: [LEAVES],
};
const CLOUD = dust(26, { grow: [0.5, 1.9], life: [0.8, 2], alpha: 0.5, spread: 4.6, up: 0.6, floor: 0.2 });     // 只有冰箱、鐵櫃這種大傢伙才揚起一大團
const LAND = dust(12, { grow: [0.18, 0.75], life: [0.4, 0.95], alpha: 0.45, fly: 0.3, spread: 2.4, up: 0.4, floor: 0.2 });
const PLASTER = { pool: chunk, n: 40, size: [0.035, 0.02, 0.04], fly: 0, spread: 1.6, up: 1.2, colors: pal(0xffffff, 0xeceae4) };
// 打到同事：漫畫星星和幾滴汗，沒有碎屑
const DAZED = { pool: sprite, cell: TOON, n: 7, grow: [0.42, 0.2], life: [0.45, 0.8], alpha: 1, fly: 2.2, spread: 2.6, up: 3, drag: 2.6, colors: pal(0xffd23c, 0xffe98a, 0xff9a3c) };
const SWEAT = { pool: streak, n: 12, life: [0.35, 0.7], width: 0.034, steady: true, fly: 1.5, spread: 2.6, up: 4.5, colors: pal(0x9bdcff, 0xd8f3ff) };
// 跳起來砸地板：一圈灰貼著地面往外滾，加上地板的碎渣
const ROLL = dust(30, { grow: [0.3, 1.15], life: [0.45, 0.95], alpha: 0.6, drag: 3.2 });
const CRUMBS = { pool: chunk, n: 34, size: [0.05, 0.02, 0.06], up: 3.6, bounce: 0.3, colors: pal(0xe0b984, 0xc99a63, 0xb9a48a, 0x8f8a84) };
const JET = { pool: streak, n: 1, life: [0.8, 1.6], width: 0.026, steady: true, fly: 0, spread: 2.2, up: 8, least: 0.6, colors: FX.water[0].colors };

let bx = 0, by = 0, bz = 0;                                   // 這次爆開的中心，已經從牆裡退出來
function leaveWall() {                                        // 中心點在牆的格子裡：本來在牆的哪一側，就往那一側推出去
  for (let i = 0; i < 4 && wallAt(bx, bz); i++) {
    const { x, z, w, d, rot } = solids[wallAt(bx, bz) - 1], c = Math.cos(rot), s = Math.sin(rot);
    let u = (bx - x) * c - (bz - z) * s, v = (bx - x) * s + (bz - z) * c;
    const gapU = w / 2 - Math.abs(u), gapV = d / 2 - Math.abs(v);
    if (Math.min(w, d) > 0.3 ? gapU < gapV : w < d) u = Math.sign(u) * (w / 2 + 0.13);     // 柱子走最近的一面，牆只走薄的那個方向
    else v = Math.sign(v) * (d / 2 + 0.13);
    bx = x + u * c + v * s; bz = z - u * s + v * c;
  }
}
const wallNormal = { x: 0, y: 0, z: 0 }, still = { x: 0, y: 0, z: 0 }, dot = { x: 0.05, y: 0.05, z: 0.05 };
// 撒一把：amount 是數量倍率，force 是速度倍率，scale 是碎片大小倍率
function burst(r, dir, size, amount, force, scale) {
  const p = r.pool, count = Math.round(r.n * amount * (1 - 0.7 * p.n / p.cap));     // 場面越滿撒越少
  for (let i = 0; i < count; i++) {
    let x = bx + rnd(-0.45, 0.45) * size.x, z = bz + rnd(-0.45, 0.45) * size.z;
    if (!clear(bx, bz, x, z)) { x = bx; z = bz; }
    const y = Math.max(0.06, by + rnd(-0.45, 0.45) * size.y) * (r.floor ? rnd(r.floor, 1) : 1);
    const a = rnd(0, 6.283), h = Math.sqrt(Math.random()) * r.spread, f = r.fly * rnd(0.25, 1.25);
    p.add(r, x, y, z, (dir.x * f + Math.cos(a) * h) * force, (dir.y * f * 0.5 + r.up * rnd(r.least || 0.15, 1.25)) * force, (dir.z * f + Math.sin(a) * h) * force,
      scale, r.own && Math.random() < r.own ? own : pick(r.colors));
  }
}

// ---- 會持續一陣子的：漏水、漏電 ----
const leaks = Array.from({ length: 12 }, () => ({ type: '', t: 0, span: 0, x: 0, y: 0, z: 0, k: 1, wait: 0, puddle: 0, angle: 0, wide: 0, px: 0, pz: 0 }));
let nextLeak = 0;
function leak(type, span, k) {
  const e = leaks[nextLeak++ % leaks.length];
  e.type = type; e.t = 0; e.span = span; e.x = bx; e.y = by; e.z = bz; e.k = k; e.wait = 0;
  if (type !== 'water') return;
  e.angle = rnd(0, 6.28); e.puddle = decal(PUDDLE, bx, 0, bz, null, e.angle, 0.1, 0.1, white, 0.9);
  e.wide = 0.9 + 1.3 * k; e.px = bx; e.pz = bz;               // 水漥離牆太近就往房間裡挪，挪不開就縮小，不會流到牆外
  for (let n = 0, hit = 1; n < 14 && hit; n++) {
    let sx = 0, sz = 0;
    hit = 0;
    for (let a = 0; a < 6.28; a += 0.52) { const c = Math.cos(a), s = Math.sin(a); if (!clear(e.px, e.pz, e.px + c * e.wide / 2, e.pz + s * e.wide / 2)) { sx -= c; sz -= s; hit++; } }
    const l = Math.hypot(sx, sz) || 1, x = e.px + sx / l * 0.08, z = e.pz + sz / l * 0.08;
    if (hit) { e.wide *= 0.96; if (!wallAt(x, z)) { e.px = x; e.pz = z; } }
  }
}
function stepLeak(e, dt) {
  e.t += dt; e.wait -= dt;
  const t = e.t / e.span;
  if (t >= 1) { e.type = ''; return; }
  bx = e.x; by = e.y; bz = e.z;
  if (e.type === 'water') {
    const force = (1 - t * 0.75) * (0.75 + 0.35 * e.k) * (0.85 + 0.15 * Math.sin(e.t * 23));       // 水壓慢慢沒了
    while (e.wait <= 0) { e.wait += 0.005; burst(JET, still, dot, 1, force, 1); }
    if (Math.random() < dt * 14) puff(SMOKE, bx, by + rnd(0.2, 0.9), bz, 0.3, 0.9, 0.5, 0.3, foam, 0, rnd(-0.5, 0.5), 0.6, rnd(-0.5, 0.5), 1);
    if (decalCount - e.puddle < DECALS) { const r = e.wide * Math.sqrt(t); decal(PUDDLE, e.px, 0, e.pz, null, e.angle, r, r * 0.85, white, 0.9, e.puddle); }
  } else if (e.wait <= 0) {
    e.wait = rnd(0.05, 0.26);
    burst(ZAP, still, dot, rnd(0.08, 0.2), rnd(0.5, 1), 1);
    puff(STAR, bx, by, bz, rnd(0.5, 1), 0.1, 0.09, 1, ARC[1], 0.7);
    flash(bx, by, bz, COLD, rnd(4, 9));
  }
}

// ---- 砸地板：event 的 type 是 'slam'，reach 是震波多大，pos.y 是踩著的高度（桌上就只有灰，沒有裂痕） ----
const CRACKS = 7, cracks = [];                                // 地板裂痕最多幾個，再多舊的就淡掉，不然滿地都是
const drawCrack = e => decal(CRACK, e.x, 0, e.z, null, e.angle, e.wide, e.wide, white, e.alpha, e.number);
function slam({ pos: { x, y, z }, reach = 2, strength = 1 }) {
  const n = ROLL.n * (0.6 + 0.2 * reach);
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.283 + rnd(-0.1, 0.1), c = Math.cos(a), s = Math.sin(a), v = reach * ROLL.drag * rnd(0.7, 1.05);
    addSprite(ROLL, x + c * 0.25, y + rnd(0.1, 0.25), z + s * 0.25, c * v, rnd(0.1, 0.5), s * v, 0.5 + 0.2 * reach, pick(ROLL.colors));
    if (i < CRUMBS.n * strength) chunk.add(CRUMBS, x + c * rnd(0.1, 0.5), y + 0.06, z + s * rnd(0.1, 0.5), c * rnd(0.6, 2.8), CRUMBS.up * rnd(0.4, 1.3) * strength, s * rnd(0.6, 2.8), 1, pick(CRUMBS.colors));
  }
  puff(BLOB, x, y + 0.15, z, reach * 0.7, reach * 0.25, 0.11, 0.9, white, 0.6);
  flash(x, y + 0.1, z, HOT, 7 * strength);
  if (y > 0.1) return;
  let wide = reach * (0.6 + 0.25 * strength);
  for (let a = 0; a < 6.28; a += 0.52) while (wide > 0.5 && !clear(x, z, x + Math.cos(a) * wide * 0.42, z + Math.sin(a) * wide * 0.42)) wide *= 0.9;   // 會畫到牆的另一邊就縮小
  const e = { x, z, angle: rnd(0, 6.28), wide, alpha: 0.95, number: undefined };
  e.number = drawCrack(e);
  cracks.push(e);
}
function fadeCracks(dt) {
  for (let i = cracks.length - CRACKS - 1; i >= 0; i--) {
    const e = cracks[i];
    e.alpha = Math.max(0, e.alpha - dt * 0.7);
    if (decalCount - e.number <= DECALS) drawCrack(e); else e.alpha = 0;                      // 那個位子已經給別的痕跡用了就別動它
    if (!e.alpha) cracks.splice(i, 1);
  }
}

// ---- 收拾（cleanup.js 用） ----
// 落定的碎屑每片問一次 visit(x, y, z, 顏色, 大小)，回傳 true 就清掉。清掉的縮成 0、放到地板下，之後照樣輪流蓋掉
// 這裡最多好幾萬片，所以顏色給的是函式，要用到才算
const GONE = -9, hue = new THREE.Color();
let dyes = null, nth = 0;
const dye = () => hue.setRGB(dyes[nth], dyes[nth + 1], dyes[nth + 2], THREE.LinearSRGBColorSpace).getHex();
function litter(visit) {
  for (const p of [shard, chunk, sheet]) {
    const { instanceMatrix: RM, instanceColor: RC, count } = p.rest, M = RM.array;
    dyes = RC.array;
    for (let k = 0; k < count; k++) {
      const o = k * 16;
      if (M[o + 13] === GONE) continue;
      nth = k * 3;
      if (!visit(M[o + 12], M[o + 13], M[o + 14], dye, 0.08)) continue;
      M.fill(0, o, o + 12); M[o + 13] = GONE;
      mark(RM, k, 1);
    }
  }
}
// 地上的水漥、污漬、刮痕：test(x, z) 是 true 就擦掉。地板和牆上的裂痕留著
function wipe(test) {
  const M = decals.instanceMatrix.array;
  for (let k = 0; k < decals.count; k++) {
    const o = k * 16;
    if (M[o + 9] !== 1 || decalCell.array[k * 2] === CRACK || !decalCell.array[k * 2 + 1] || !test(M[o + 12], M[o + 14])) continue;
    decalCell.array[k * 2 + 1] = 0;                           // 不透明度
    mark(decalCell, k, 1);
  }
}
// 東西冒出來、紙箱消失：一小團灰加一圈
function poof(x, y, z, size) {
  bx = x; by = Math.max(0.08, y); bz = z;
  burst(LAND, still, dot, 0.35 + 0.4 * size, 0.6, 0.5 + 0.4 * size);
  puff(RING, bx, by, bz, 0.2, 0.5 + 0.9 * size, 0.2, 0.45, white, 0.1);
}

// ---- 對外 ----
let flashes = 0;                                              // 一次打中一整排時，閃光最多疊 4 個，不然整片白
function impact(k, s, breaking) {
  if (flashes >= 4) return;
  const lead = flashes++ === 0, r = ((breaking ? 0.9 : 0.6) + 0.9 * s * (0.4 + 0.6 * k)) * (lead ? 1 : 0.55);   // 第一個最大，其他的陪襯
  puff(STAR, bx, by, bz, r * 1.5, r * 0.7, 0.13, 1, YELLOW, 0.1);
  puff(BLOB, bx, by, bz, r * 1.15, r * 0.4, 0.09, 1, white, 0.6);
  if (lead) puff(RING, bx, by, bz, r * 0.4, r * (breaking ? 2.2 : 1.7), breaking ? 0.24 : 0.2, 0.5, white, 0.2);
}
function play(ev) {
  if (ev.type === 'slam') return slam(ev);
  const { pos, size, surface, normal } = ev, dir = ev.dir || still, s = clamp(ev.strength || 0, 0, 1), fx = ev.fx || [];
  const k = clamp(Math.sqrt(Math.max(size.x * size.y, size.y * size.z, size.x * size.z)) || 0, 0.12, 1.4);     // 物件多大：杯子 0.12，冰箱 0.9，整片玻璃 1.3
  const amount = (0.22 + k * k * 0.8) * (0.55 + 0.45 * s), force = 0.65 + 0.5 * s, scale = 0.6 + 0.45 * k;
  bx = pos.x; by = Math.max(0.08, pos.y); bz = pos.z;
  if (surface === 'wall' && normal) for (let i = 0; i < 6 && wallAt(bx, bz); i++) { bx += normal.x * 0.1; bz += normal.z * 0.1; }
  else leaveWall();
  own.set(ev.color ?? 0xcccccc);

  if (ev.type === 'stomp') {                                  // 踩到頭：一圈小星星往旁邊噴
    puff(RING, bx, by, bz, 0.3, 1.5, 0.22, 0.7, white, 0.2);
    burst(DAZED, still, dot, 0.9, 0.9, 0.8); burst(SWEAT, still, dot, 0.6, 0.8, 1);
  } else if (ev.type === 'hit' && ev.kind === 'person') {
    impact(0.7, s, false);
    burst(DAZED, dir, dot, 0.5 + 0.5 * s, force, 1);
    burst(SWEAT, dir, dot, 1, force, 1);
    if (s > 0.5) flash(bx, by, bz, HOT, 4.5 * s);
  } else if (ev.type === 'hit') {
    impact(k, s, false);
    burst(CHIPS, dir, dot, 0.12 + 0.2 * s, force, 0.9);
    if (ev.kind === 'metal') burst(SPARKS, dir, dot, 0.15 + 0.25 * s, force, 1);
    if (ev.kind === 'screen') burst(ZAP, dir, dot, 0.15 + 0.2 * s, force, 1);
    if (ev.kind === 'glass') for (let i = 0; i < 6; i++) glint(bx + rnd(-0.3, 0.3), by + rnd(-0.3, 0.3), bz + rnd(-0.3, 0.3));
    if (ev.kind === 'plant') burst(LEAVES, dir, dot, 0.12, force, 1);
    if (fx.includes('paper')) burst(SHEETS, dir, dot, 0.08, force * 0.7, 1);
    burst(LAND, dir, dot, 0.2 + 0.3 * s, 0.6, 0.8);
    if (s > 0.5) flash(bx, by, bz, HOT, 4.5 * s);
  } else if (ev.type === 'break') {
    impact(k, s, true);
    for (const r of BREAK[ev.kind] || BREAK.plastic) burst(r, dir, size, amount, force, scale);
    for (const f of fx) if (FX[f]) for (const r of FX[f]) burst(r, dir, size, Math.max(0.5, amount), force, scale);
    if (ev.mass >= 28) burst(CLOUD, dir, size, 1, force, 1);
    if (fx.includes('water')) leak('water', 2 + 2 * clamp(k, 0, 1), clamp(k, 0.3, 1));
    if (fx.includes('sparks')) leak('sparks', rnd(1, 2), 1);
    if (ev.kind === 'screen') { flash(bx, by, bz, COLD, 11 + 12 * k); decal(STAIN, bx, 0, bz, null, rnd(0, 6), 0.7 * scale, 0.7 * scale, SOIL[2], 0.4); }
    else if (ev.kind === 'metal') flash(bx, by, bz, HOT, 5 + 8 * k);
    else if (ev.kind === 'plant') decal(STAIN, bx, 0, bz, null, rnd(0, 6), 1.1 * scale, scale, SOIL[1], 0.8);
    else if (k > 0.7) flash(bx, by, bz, white, 6 * k);
    // 大東西垮掉：貼著地面往外滾的一圈灰
    if (k > 0.55) { by = 0.15; burst(LAND, still, dot, 0.6 + k, 1.3, 1.4); }
  } else if (ev.type === 'land') {
    const heavy = clamp((ev.mass || 1) / 25, 0.15, 1);
    if (surface === 'wall' && normal) {
      burst(LAND, normal, dot, 0.6 * s, 0.7, 0.5 + s * 0.5);
      if (s < 0.2 || solids[wallAt(bx - normal.x * 0.1, bz - normal.z * 0.1) - 1]?.ghost) return;   // 樓梯口的隱形擋板不留裂痕
      burst(PLASTER, normal, dot, s * heavy, 1, 1);
      const w = 0.45 + 0.8 * s * (0.35 + 0.65 * heavy), len = Math.hypot(normal.x, normal.z);
      if (pos.y > WALL_H + 0.3 || len < 0.5) return;          // 牆只畫到 1.3 公尺，更高的地方沒有牆面可貼
      const flip = (dir.x * normal.x + dir.z * normal.z > 0 ? -1 : 1) / len;         // 法線一律朝向房間
      wallNormal.x = normal.x * flip; wallNormal.z = normal.z * flip;
      const y = clamp(pos.y, w * 0.4, WALL_H - w * 0.42);
      if (s * (0.5 + heavy) > 0.4) decal(CRACK, pos.x, y, pos.z, wallNormal, rnd(0, 6.28), w, w, white, 0.95);
      else decal(SCUFF, pos.x, y, pos.z, wallNormal, rnd(-0.5, 0.5), w, w * 0.6, white, 0.8);
    } else {
      by = Math.max(0.1, pos.y);
      burst(LAND, still, dot, (0.25 + 1.4 * heavy) * s, 0.6 + 0.9 * s, 0.4 + 0.5 * s + 0.5 * heavy);
      if (surface === 'floor' && s * heavy > 0.22 && ev.kind !== 'person') {
        const w = 0.45 + 0.75 * s * heavy;
        const len = Math.hypot(dir.x, dir.z) || 1, blocked = k => wallAt(pos.x + dir.x / len * w * k, pos.z + dir.z / len * w * k);
        if ([-0.65, -0.3, 0.3, 0.65].some(blocked)) return;     // 會畫到牆的另一邊就不畫
        decal(Math.random() < 0.6 ? SCRATCH : SCUFF, pos.x, 0, pos.z, null, Math.atan2(-dir.z, dir.x), w * 1.3, w * 0.8, white, 0.45 + 0.4 * s);
      }
    }
  }
}
function step(dt) {
  dt = clamp(dt || 0, 0, 0.05);
  flashes = 0; lit += dt;
  for (const e of leaks) if (e.type) stepLeak(e, dt);
  if (cracks.length > CRACKS) fadeCracks(dt);
  stepDebris(shard, dt); stepDebris(chunk, dt); stepDebris(sheet, dt);
  stepStreaks(dt); stepSprites(dt);
  for (const l of lights) if (l.intensity) l.intensity = l.intensity < 0.3 ? 0 : l.intensity * Math.exp(-13 * dt);
}
const stats = () => ({
  live: shard.n + chunk.n + sheet.n + streak.n + sprite.n,
  settled: shard.rest.count + chunk.rest.count + sheet.rest.count,
  decals: decals.count, cracks: cracks.length, leaks: leaks.filter(e => e.type).length,
  pools: { shard: shard.n, chunk: chunk.n, sheet: sheet.n, streak: streak.n, sprite: sprite.n },
});
return { play, step, stats, litter, wipe, poof };
}
