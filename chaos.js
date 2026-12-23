// 連鎖反應：怒氣條和暴走、會發瘋的設備（事務機、冰箱、滅火器、飲水機、零食架、螢幕、電話）、灑水、黃昏、收尾。
// 用一般 <script> 載入，只有 createChaos 一個全域函式。要在 buildOffice 之後建立，第一次 step 時才去找物件。
//
// 不自己算傷害：要打壞東西都透過 breaking.strike。燈只改既有那兩盞的亮度和顏色，不增減，shader 不必重編。
// 粒子、雨、積水都在顯示卡上算，CPU 只負責把新的一顆寫進去。
function createChaos({ THREE, RAPIER, world, scene, breaking, effects, hud, on = () => {} }) {
const TUNE = {
  frenzyTime: 6,                                   // 暴走幾秒
  boost: { power: 1.6, reach: 1.35, speed: 1.35 }, // 暴走時的倍率
  gain: { hit: 0.0035, smash: 0.007, mass: 0.0006, person: 0.05 },   // 怒氣：打到、打壞、打壞的東西每公斤、打到同事
  drain: 0.012,                                    // 怒氣每秒退多少
  fastest: 0.09,                                   // 每秒最多漲多少：一棒掃爛整桌也不會瞬間滿
  // 砸掉多少比例時發生、收拾到剩多少才算恢復（之後可以再發生一次）。兩個數字要分開，不然會在同一點來回跳
  rainAt: 0.45, rainOff: 0.25, rainTime: 20, eveningAt: 0.7, eveningOff: 0.4, finaleAt: 0.85, finaleOff: 0.4,
};
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = list => list[Math.random() * list.length | 0];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const times = (rate, dt) => Math.floor(rate * dt + Math.random());   // 每秒 rate 次，換算成這一格做幾次
const pal = (...hex) => hex.map(c => new THREE.Color(c));
const BRIGHT = [0xff4f5e, 0xffa62b, 0xffe14d, 0x4fd17a, 0x3fb4ff, 0xa66bff, 0xff7ac0];
const WALLS = (8 << 16) | 1, WALLS_AND_PROPS = (8 << 16) | 3;        // 和 game.html 的碰撞群組一致：以碎片的身分去撞
let clock = 0;

// ---- 粒子：寫進去之後就不用管，位置由顯示卡用公式算（有阻力的拋物線） ----
// shape：0 柔邊的霧、1 紙片、2 小圓點、3 平貼地面的圈
const PUFFS = 1000, STRIDE = 20;
const puffData = new THREE.InstancedInterleavedBuffer(new Float32Array(PUFFS * STRIDE), STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
const quad = new THREE.PlaneGeometry(1, 1);
const instancedQuad = n => {
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(quad.index); g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
  g.instanceCount = n;
  return g;
};
const puffShape = instancedQuad(PUFFS);
['aPos', 'aVel', 'aSize', 'aCol', 'aLook'].forEach((name, i) => puffShape.setAttribute(name, new THREE.InterleavedBufferAttribute(puffData, 4, i * 4)));
const time = { value: 0 };                                   // 所有 shader 共用的時鐘
const puffs = new THREE.Mesh(puffShape, new THREE.ShaderMaterial({
  uniforms: { time }, transparent: true, depthWrite: false,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: `
    attribute vec4 aPos, aVel, aSize, aCol, aLook;           // 位置+出生時間、速度+壽命、起訖大小+阻力+重力、顏色+不透明度、發亮+形狀+轉速
    uniform float time;
    varying vec2 vUv;
    varying vec4 vCol;
    varying vec2 vLook;
    void main() {
      float age = time - aPos.w, t = age / aVel.w;
      vUv = uv * 2.0 - 1.0; vCol = aCol; vLook = aLook.xy;
      if (aVel.w <= 0.0 || age < 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      float k = aSize.z, g = aSize.w, e = (1.0 - exp(-k * age)) / k;
      vec3 p = aPos.xyz + aVel.xyz * e;
      p.y = max(0.04, p.y + g / k * (e - age));
      float size = mix(aSize.x, aSize.y, 1.0 - pow(1.0 - t, 3.0)), a = aLook.z * age + aPos.x * 40.0, c = cos(a), s = sin(a);
      vCol.a *= 1.0 - t * t * t;
      vec2 q = position.xy * size;
      if (aLook.y > 2.5) { gl_Position = projectionMatrix * viewMatrix * vec4(p + vec3(q.x, 0.0, -q.y), 1.0); return; }
      if (aLook.y > 0.5 && aLook.y < 1.5) {                  // 紙片：左右擺，邊飄邊翻面
        if (p.y > 0.05) p.x += sin(age * 2.6 + aPos.z * 9.0) * 0.22;
        q *= vec2(0.75, 0.25 + 0.75 * abs(cos(a * 1.3)));
        vCol.rgb *= 0.78 + 0.22 * abs(cos(a * 1.3));
      }
      vec4 mv = viewMatrix * vec4(p, 1.0);
      mv.xy += mat2(c, s, -s, c) * q;
      gl_Position = projectionMatrix * mv;
      vec4 closer = projectionMatrix * vec4(mv.xy, mv.z + size * 0.5, 1.0);   // 深度拉近一點，才不會被地板切出直線
      gl_Position.z = closer.z / closer.w * gl_Position.w;
    }`,
  fragmentShader: `
    varying vec2 vUv;
    varying vec4 vCol;
    varying vec2 vLook;
    void main() {
      float d = length(vUv), a = vCol.a;
      if (vLook.y < 0.5) { a *= max(0.0, 1.0 - d); a *= 1.6 - 0.6 * a; }
      else if (vLook.y > 2.5) a *= smoothstep(0.3, 0.0, abs(d - 0.7));
      else if (vLook.y > 1.5) a *= smoothstep(1.0, 0.5, d);
      if (a < 0.004) discard;
      gl_FragColor = vec4(vCol.rgb, 1.0);
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vLook.x));
    }`,
}));
puffs.frustumCulled = false;
puffs.renderOrder = 5;
scene.add(puffs);
let nextPuff = 0, puffEnd = 0.4;                             // 開頭 0.4 秒什麼都先畫一次（看不見的），shader 編好了之後才不會頓
function puff(r, x, y, z, vx = 0, vy = 0, vz = 0) {
  const d = puffData.array, i = nextPuff++ % PUFFS * STRIDE, c = pick(r.colors), life = rnd(r.life[0], r.life[1]);
  d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = clock;
  d[i + 4] = vx; d[i + 5] = vy; d[i + 6] = vz; d[i + 7] = life;
  const q = rnd(0.75, 1.3);
  d[i + 8] = r.size[0] * q; d[i + 9] = r.size[1] * q; d[i + 10] = r.drag; d[i + 11] = r.fall;
  d[i + 12] = c.r; d[i + 13] = c.g; d[i + 14] = c.b; d[i + 15] = r.alpha;
  d[i + 16] = r.glow || 0; d[i + 17] = r.shape || 0; d[i + 18] = r.spin ? rnd(-r.spin, r.spin) : 0;
  puffData.needsUpdate = true;
  puffEnd = Math.max(puffEnd, clock + life);
}
const MIST = { life: [1.2, 2.4], size: [0.2, 1.3], drag: 2.4, fall: -0.4, alpha: 0.42, colors: pal(0xffffff, 0xf2f6f8), spin: 0.5 };
const FOAM = { life: [0.3, 0.7], size: [0.08, 0.32], drag: 3, fall: 1, alpha: 0.7, colors: pal(0xffffff, 0xfff1d6, 0xf3d9b0) };
const WATER = { life: [0.7, 1.2], size: [0.09, 0.05], drag: 0.25, fall: 14, alpha: 0.85, shape: 2, colors: pal(0xcdeefb, 0x9bd6ef, 0xf4fcff) };
const SHEET = { life: [2.6, 4], size: [0.27, 0.27], drag: 2.1, fall: 3, alpha: 1, shape: 1, spin: 3, colors: pal(0xffffff, 0xf6f1e4, 0xe8eff6) };
const CONFETTI = { life: [6, 8.5], size: [0.12, 0.12], drag: 1.9, fall: 2.3, alpha: 1, shape: 1, spin: 5, colors: pal(...BRIGHT) };
const EMBER = { life: [0.4, 0.9], size: [0.09, 0.02], drag: 1.2, fall: -2.5, alpha: 1, glow: 0.8, shape: 2, colors: pal(0xffd257, 0xff8a1c, 0xff5a1f) };
const AURA = { life: [0.16, 0.2], size: [1.9, 2.1], drag: 1, fall: 0, alpha: 0.05, glow: 0.85, colors: pal(0xff8a2a) };
const SHOCK = { life: [0.34, 0.36], size: [0.6, 6], drag: 1, fall: 0, alpha: 0.45, glow: 0.5, shape: 3, colors: pal(0xffc168) };
const ARC = { life: [0.16, 0.3], size: [0.13, 0.03], drag: 3, fall: 0, alpha: 1, glow: 0.8, shape: 2, colors: pal(0xffffff, 0xa9dcff, 0x3f9dff) };
const RING = { life: [0.45, 0.5], size: [0.15, 1.1], drag: 1, fall: 0, alpha: 0.8, shape: 3, colors: pal(0xffd23c) };
const MOTE = { life: [4, 7], size: [0.05, 0.03], drag: 0.1, fall: 0.02, alpha: 0.55, glow: 0.7, shape: 0, colors: pal(0xffe2b0, 0xffc98a) };

// ---- 地板：找出 office.js 的地板，雨滴只落在上面，積水直接借用它的形狀 ----
const floors = [], tris = [], rooms = [];
scene.traverse(o => { if (o.isMesh && o.geometry.type === 'ShapeGeometry') floors.push(o); });
let area = 0;
for (const f of floors) {
  f.updateMatrixWorld();
  const p = f.geometry.attributes.position, idx = f.geometry.index.array, box = new THREE.Box3().setFromObject(f), at = i => new THREE.Vector3().fromBufferAttribute(p, idx[i]).applyMatrix4(f.matrixWorld);
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
    area += Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / 2;
    tris.push({ a, b, c, upTo: area });
  }
  if ((box.max.x - box.min.x) * (box.max.z - box.min.z) > 8) rooms.push(box.getCenter(new THREE.Vector3()));
}
const DROPS = 1500, spots = new Float32Array(DROPS * 4);
for (let i = 0; i < DROPS && tris.length; i++) {
  const r = Math.random() * area, { a, b, c } = tris.find(t => t.upTo >= r);
  let u = Math.random(), v = Math.random();
  if (u + v > 1) { u = 1 - u; v = 1 - v; }
  spots.set([a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v, Math.random(), Math.random()], i * 4);
}
const rainAmount = { value: 0 }, wet = { value: 0 };
const rainShape = instancedQuad(DROPS);
rainShape.setAttribute('spot', new THREE.InstancedBufferAttribute(spots, 4));
const rain = new THREE.Mesh(rainShape, new THREE.ShaderMaterial({   // 一滴的一生：前七成往下掉，後三成是地上的水花
  uniforms: { time, amount: rainAmount }, transparent: true, depthWrite: false,
  vertexShader: `
    attribute vec4 spot;
    uniform float time, amount;
    varying vec2 vUv;
    varying vec2 vLook;
    float hash(float n) { return fract(sin(n) * 43758.5453); }
    void main() {
      float c = time * (1.5 + spot.z * 0.5) + spot.w * 9.0, f = fract(c), n = floor(c);
      vec3 p = vec3(spot.x + (hash(n + spot.w * 91.0) - 0.5) * 0.4, 0.03, spot.y + (hash(n * 1.7 + spot.z * 57.0) - 0.5) * 0.4);
      vUv = uv * 2.0 - 1.0;
      if (f < 0.7) {
        p.y = 4.6 * (1.0 - f / 0.7) + (position.y + 0.5) * 0.55;
        p += vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * position.x * 0.016;
        vLook = vec2(0.55, 0.0);
      } else {
        float k = (f - 0.7) / 0.3;
        p += vec3(position.x, 0.0, -position.y) * (0.06 + 0.24 * k);
        vLook = vec2(0.85 * (1.0 - k), 1.0);
      }
      gl_Position = spot.z < amount ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
    }`,
  fragmentShader: `
    varying vec2 vUv;
    varying vec2 vLook;
    void main() {
      float a = vLook.y > 0.5 ? smoothstep(0.3, 0.0, abs(length(vUv) - 0.7)) : (1.0 - vUv.y * vUv.y) * (1.0 - 0.5 * abs(vUv.x));
      gl_FragColor = vec4(0.84, 0.93, 1.0, a * vLook.x);
    }`,
}));
rain.frustumCulled = false;
rain.renderOrder = 4;
scene.add(rain);
// 濕掉的地板：變深一點、倒映天花板的燈、雨滴打出漣漪
const wetMat = new THREE.ShaderMaterial({
  uniforms: { time, wet, rain: rainAmount }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: `
    varying vec2 at;
    void main() {
      vec4 p = modelMatrix * vec4(position, 1.0);
      at = p.xz;
      gl_Position = projectionMatrix * viewMatrix * p;
    }`,
  fragmentShader: `
    uniform float time, wet, rain;
    varying vec2 at;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    float drops(vec2 p, float rate) {
      vec2 i = floor(p);
      float t = time * rate + hash(i) * 7.0, n = floor(t), f = t - n;
      vec2 c = vec2(hash(i + n * 0.37), hash(i + n * 0.71 + 3.0)) * 0.5 + 0.25;
      return smoothstep(0.05, 0.0, abs(length(p - i - c) - f * 0.24)) * (1.0 - f);
    }
    void main() {
      float m = wet * smoothstep(0.25, 0.6, noise(at * 1.1) * 0.6 + noise(at * 3.7) * 0.15 + wet * 0.5 - 0.1);
      if (m < 0.004) discard;
      float ring = (drops(at * 2.2, 1.3) + drops(at * 3.1 + 7.0, 1.7)) * rain;
      vec2 wave = vec2(noise(at * 5.0 + time * 0.6), noise(at * 5.0 + 9.0 - time * 0.5)) - 0.5;
      vec2 up = at + (at - cameraPosition.xz) * 3.0 / cameraPosition.y + wave * 0.35 + ring * 0.2;
      vec2 g = abs(fract(up / vec2(2.4, 1.7)) - 0.5);
      float lamp = smoothstep(0.24, 0.12, g.x) * smoothstep(0.14, 0.05, g.y);
      gl_FragColor = vec4((vec3(1.0, 0.96, 0.88) * lamp * 0.3 + vec3(0.85, 0.95, 1.0) * ring * 0.4) * m, 0.24 * m);
    }`,
});
const pools = floors.map(f => {
  const m = new THREE.Mesh(f.geometry, wetMat);
  m.position.copy(f.position).setY(f.position.y + 0.003); m.quaternion.copy(f.quaternion);
  m.renderOrder = -2;
  scene.add(m);
  return m;
});

// ---- 警示燈：每個房間天花板垂下一顆，光束慢慢轉（每秒 0.3 圈，掃過同一點一秒不到一次） ----
const dome = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.13, 0.14, 12), new THREE.MeshBasicMaterial({ color: 0xe8352c }), Math.max(1, rooms.length));
const fan = [], fanColor = [];
for (const flip of [0, Math.PI]) for (let i = 0; i < 8; i++) {
  const a = flip + (i - 4) * 0.09, b = a + 0.09, glow = k => 0.8 * (1 - Math.abs(k - 4) / 4);
  fan.push(0, 0, 0, Math.sin(b) * 3.4, 0, Math.cos(b) * 3.4, Math.sin(a) * 3.4, 0, Math.cos(a) * 3.4);
  const mid = (glow(i) + glow(i + 1)) / 2;
  fanColor.push(mid, mid * 0.2, mid * 0.15, 0, 0, 0, 0, 0, 0);
}
const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
const beams = new THREE.InstancedMesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(fan, 3)).setAttribute('color', new THREE.Float32BufferAttribute(fanColor, 3)), beamMat, dome.count);
beams.renderOrder = 4;
for (const m of [dome, beams]) { m.frustumCulled = false; scene.add(m); }

// ---- 飲料罐 ----
const CANS = 8, up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
const canMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.055, 0.055, 0.19, 10), new THREE.MeshStandardMaterial({ roughness: 0.35 }), CANS);
canMesh.castShadow = true; canMesh.frustumCulled = false;
const cans = Array.from({ length: CANS }, (_, i) => { canMesh.setColorAt(i, new THREE.Color(BRIGHT[i % 5])); return { on: false, down: false, t: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), bite: 0, kills: 0 }; });   // down：已經躺在地上，等人掃
scene.add(canMesh);
let nextCan = 0, sodaAt = -1;

// ---- 打東西：一律交給 breaking.strike ----
const nowhere = { x: 0, y: 0, z: 0 }, from = { x: 0, y: 0, z: 0 }, toward = { x: 0, y: 0, z: 0 };
const beam = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), tmpM = new THREE.Matrix4();
let own = false, only = null, quota = 0;                      // own：現在這一下是連鎖反應打的，不算怒氣
function blocked(o, at) {
  if (only) return o !== only;
  if (!o.debris && (!o.parts || quota <= 0)) return true;      // 同事由別的檔案處理；一次最多波及幾樣，不然會頓
  Object.assign(beam.origin, from);
  beam.dir.x = at.x - from.x; beam.dir.y = at.y - from.y; beam.dir.z = at.z - from.z;
  if (Math.hypot(beam.dir.x, beam.dir.z) > 0.3 && world.castRay(beam, 0.95, true, undefined, WALLS)) return true;
  if (!o.debris) quota--;
  return false;
}
function strike(x, y, z, facing, reach, power, lift) {
  from.x = x; from.y = y + 0.1; from.z = z;
  own = true;
  breaking.strike({ origin: from, facing, side: 1, power, reach, lift, blocked });
  own = false;
}
function boom(x, y, z, reach, power, most) {                  // 往四面八方炸開
  quota = most;
  strike(x, y, z, nowhere, reach, power, 0.45);
  on({ type: 'chaos', id: 'shock', pos: { x, y, z }, radius: reach, power });
}
function poke(rec, dx, dz, power, kill) {                     // 只打這一個
  if (rec.broken || rec.doom) return;
  if (kill) rec.hp = 0.01;
  const m = rec.box.mid;
  toward.x = dx; toward.z = dz; only = rec;
  strike(m.x - dx * 0.9, m.y, m.z - dz * 0.9, toward, rec.radius + 0.05, power, 0.45);
  only = null;
}
const pop = (kind, color, x, y, z, s) => effects.play({ type: 'break', kind, fx: [], pos: { x, y, z }, dir: nowhere, strength: 0.8, size: { x: s, y: s, z: s }, color, mass: 1 });   // 借用特效灑一把會留在地上的

// ---- 會發瘋的設備 ----
// office.js 如果給了 tag 就用 tag，沒有就靠材質、重量和噴出來的東西認
function typeOf({ tag, kind, mass, fx }) {
  const has = f => fx.includes(f);
  if (tag) return tag;
  if (kind === 'metal' && mass >= 40 && has('sparks') && has('paper')) return 'copier';
  if (kind === 'metal' && mass >= 14 && has('sparks') && has('water')) return 'fridge';
  if (kind === 'plastic' && mass >= 20 && has('water')) return 'dispenser';
  if (kind === 'metal' && mass === 5 && has('dust')) return 'extinguisher';
  if (kind === 'wood' && mass >= 30 && has('paper')) return 'shelf';
  if (kind === 'plastic' && mass < 1.2 && has('sparks')) return 'phone';
}
// 每種回傳 true = 演完了。p.t 是開始之後幾秒；物件還沒壞時 rec.box.mid 會跟著動
const ACTS = {
  copier(p, dt) {                                             // 抖 5 秒、狂噴紙，然後爆掉
    const { rec } = p, m = rec.box.mid, top = m.y + (rec.broken ? 0 : rec.box.half.y);
    for (let n = times(34, dt); n > 0; n--) puff(SHEET, m.x + rnd(-0.2, 0.2), top, m.z + rnd(-0.2, 0.2), rnd(-3.4, 3.4), rnd(3, 8), rnd(-3.4, 3.4));
    if (p.t >= p.next) { p.next += 1.6; pop('paper', 0xffffff, m.x, top + 0.1, m.z, 0.35); }
    if (rec.broken) return p.t > 1.5;                         // 一棒就爛的：只噴一下
    if (p.t < 5) {
      rec.hp = 99;                                             // 發瘋時打不死
      rec.mesh.scale.y = 1 + 0.07 * Math.sin(p.t * 38);
      if ((p.beat -= dt) <= 0) { p.beat = 0.13; rec.body.applyImpulse({ x: rnd(-0.9, 0.9) * rec.mass, y: 1.1 * rec.mass, z: rnd(-0.9, 0.9) * rec.mass }, true); }
      return false;
    }
    rec.mesh.scale.y = 1;
    boom(m.x, m.y, m.z, 1.5, 5, 6);
    poke(rec, 0, 0, 8, true);
    return true;
  },
  fridge({ rec }) {                                           // 爆開，飲料罐當火箭
    const m = rec.box.mid;
    boom(m.x, 0.8, m.z, 1.5, 5, 6);
    for (let n = 14; n > 0; n--) puff(MIST, m.x, m.y, m.z, rnd(-3, 3), rnd(0, 3), rnd(-3, 3));
    for (let n = rec.mass >= 40 ? CANS : CANS / 2; n > 0; n--) {
      const c = cans[nextCan++ % CANS], a = rnd(0, 6.28);
      c.on = true; c.down = false; c.t = rnd(-0.3, 0.3); c.bite = 0; c.kills = 0;
      c.p.set(m.x, rnd(0.5, 1.1), m.z); c.v.set(Math.cos(a) * 9, rnd(-1, 4), Math.sin(a) * 9);
    }
    on({ type: 'chaos', id: 'soda', pos: { x: m.x, y: m.y, z: m.z } });
    return true;
  },
  extinguisher(p, dt, player) {                               // 邊轉邊噴，到處亂飛
    const { rec } = p, m = rec.box.mid;
    if (p.t === 0) p.angle = Math.atan2(m.z - player.z, m.x - player.x);
    const c = Math.cos(p.angle), s = Math.sin(p.angle);
    for (let n = times(rec.broken ? 40 : 75, dt); n > 0; n--) puff(MIST, m.x, m.y, m.z, -c * 4 + rnd(-1.5, 1.5), rnd(0, 1.5), -s * 4 + rnd(-1.5, 1.5));
    if (rec.broken) return p.t > 1.2;
    if (p.t > 3.2) { poke(rec, 0, 0, 7, true); return true; }
    const v = rec.body.linvel(), k = ease(9, dt);
    p.beat -= dt;
    if (p.beat <= 0 && v.x * c + v.z * s < 2) { p.angle += rnd(1.8, 4.4); p.beat = 0.25; }   // 撞到東西就換方向
    p.angle += Math.sin(p.t * 5) * 2 * dt;
    rec.hp = 99;
    rec.body.setLinvel({ x: v.x + (c * 7 - v.x) * k, y: v.y + ((0.9 + 0.4 * Math.sin(p.t * 4) - m.y) * 5 - v.y) * k, z: v.z + (s * 7 - v.z) * k }, true);
    rec.body.setAngvel({ x: 4, y: 17, z: 5 }, true);
    return false;
  },
  dispenser(p, dt) {                                          // 噴泉，水壓慢慢沒了
    const { rec } = p, m = rec.box.mid, top = rec.broken ? 0.5 : m.y + rec.box.half.y, force = 1 - 0.6 * p.t / 7;
    for (let n = times(120, dt); n > 0; n--) puff(WATER, m.x, top, m.z, rnd(-1.8, 1.8), rnd(5.5, 8) * force, rnd(-1.8, 1.8));
    return p.t > 7;
  },
  shelf(p) {                                                  // 糖果一把一把爆出來
    const m = p.rec.box.mid;
    if (p.t === 0) boom(m.x, 0.7, m.z, 1.7, 5, 6);
    if (p.t >= p.next) { pop('plastic', BRIGHT[p.count % BRIGHT.length], m.x + rnd(-0.5, 0.5), rnd(0.4, 1), m.z + rnd(0, 0.3), 0.5); p.next += 0.1; p.count++; }
    return p.count >= 9;
  },
};
const AT_ONCE = new Set(['copier', 'extinguisher', 'dispenser']);   // 被打到就發作；其他的要壞掉才發作
const pieces = [], phones = [], fired = {};
let total = 0, destroyed = 0, peak = 0, count = 0;           // destroyed：現在毀了幾成，收拾好會往下掉｜peak：最高到過幾成
const worth = rec => Math.min(1, 0.25 + rec.mass / 20);       // 杯子也算，但不必為了最後幾個杯子找半天
function scan() {
  for (const rec of breaking.props) {
    total += worth(rec);
    const type = typeOf(rec);
    if (type === 'phone') phones.push(rec);
    else if (ACTS[type]) {
      if (type === 'copier' || type === 'extinguisher') rec.hp = 99;   // 蓄力重擊也不會一下就爛，一定先發瘋
      pieces.push({ type, rec, hp: rec.hp, state: 0, t: 0, next: 0, beat: 0, count: 0, angle: 0 });
    }
  }
}
function renew(rec) {                                         // 換了新的（cleanup.js 用）：設備可以再發瘋一次
  const p = pieces.find(p => p.rec === rec);
  if (p) { p.state = p.t = p.next = p.beat = p.count = p.angle = 0; rec.hp = p.hp; }
}
function stepPieces(dt, player) {
  for (const p of pieces) {
    if (p.rec.away) continue;                                  // 只是先收起來，不是壞掉
    if (p.state === 0 && (p.rec.broken || AT_ONCE.has(p.type) && p.rec.hp < p.hp - 0.15)) { p.state = 1; fired[p.type] = (fired[p.type] || 0) + 1; }
    else if (p.state !== 1) continue;
    if (ACTS[p.type](p, dt, player)) p.state = 2;
    p.t += dt;
  }
}

// ---- 飲料罐：自己算飛行，用射線找牆和小東西 ----
const canPos = new THREE.Vector3(), canDir = new THREE.Vector3(), canTurn = new THREE.Quaternion();
function stepCans(dt) {
  let moved = false;
  cans.forEach((c, i) => {
    if (!c.on) return;
    moved = true;
    c.t += dt; c.bite -= dt;
    const rocket = c.t < 3;
    if (rocket) {                                             // 一邊漏氣一邊亂轉
      c.v.applyAxisAngle(up, rnd(-9, 9) * dt); c.v.y += rnd(-25, 25) * dt;
      c.v.setLength(c.v.length() + (10 - c.v.length()) * ease(5, dt));
      for (let n = times(45, dt); n > 0; n--) puff(FOAM, c.p.x, c.p.y, c.p.z, -c.v.x * 0.25 + rnd(-0.5, 0.5), rnd(0, 0.8), -c.v.z * 0.25 + rnd(-0.5, 0.5));
    } else c.v.y -= 14 * dt;
    const speed = c.v.length();
    canDir.copy(c.v).divideScalar(speed || 1);
    Object.assign(beam.origin, { x: c.p.x, y: c.p.y, z: c.p.z }); Object.assign(beam.dir, { x: canDir.x, y: canDir.y, z: canDir.z });
    const hit = world.castRayAndGetNormal(beam, speed * dt + 0.1, true, undefined, WALLS_AND_PROPS), rec = hit?.collider?.parent()?.userData;
    if (hit) {
      tmpV.copy(hit.normal);
      if (tmpV.lengthSq() < 0.5) { if (!rec) c.v.negate(); else c.p.addScaledVector(c.v, dt); }   // 出生時就卡在別的東西裡：穿過去
      else {
        c.p.addScaledVector(canDir, Math.max(0, hit.timeOfImpact - 0.08));
        c.v.addScaledVector(tmpV, -2 * Math.min(0, c.v.dot(tmpV)));
        if (rocket) { c.v.applyAxisAngle(up, rnd(-0.5, 0.5)); if (clock - sodaAt > 0.15) { sodaAt = clock; on({ type: 'chaos', id: 'soda', pos: { x: c.p.x, y: c.p.y, z: c.p.z } }); } }
        else c.v.multiplyScalar(0.45);
      }
      if (rocket && rec?.parts && c.bite <= 0 && c.kills < 4 && rec.mass < 8) { c.bite = 0.3; c.kills++; poke(rec, canDir.x, canDir.z, 5, rec.mass < 3); }
    } else c.p.addScaledVector(c.v, dt);
    if (c.p.y > 2.2) { c.p.y = 2.2; c.v.y = -Math.abs(c.v.y); }
    if (c.p.y < 0.06) { c.p.y = 0.06; c.v.y = Math.abs(c.v.y) * 0.4; if (!rocket) c.v.multiplyScalar(0.7); }
    if (!rocket && c.p.y < 0.09 && c.v.length() < 0.8 || c.t > 6) { c.on = false; c.down = true; c.p.y = 0.055; canDir.set(Math.cos(c.t * 9), 0, Math.sin(c.t * 9)); }
    canMesh.setMatrixAt(i, tmpM.compose(canPos.copy(c.p), canTurn.setFromUnitVectors(up, canDir), one));
  });
  if (moved) canMesh.instanceMatrix.needsUpdate = true;
}

function litter(visit) {                                      // 收拾用：躺在地上的飲料罐，每個問一次 visit(x, y, z, 顏色, 大小)，回傳 true 就清掉
  cans.forEach((c, i) => {
    if (!c.down || !visit(c.p.x, c.p.y, c.p.z, BRIGHT[i % 5], 0.15)) return;
    c.down = false;
    canMesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
    canMesh.instanceMatrix.needsUpdate = true;
  });
}

// ---- 螢幕連環短路：壞掉一台，電弧跳到旁邊，最多再帶走 3 台 ----
const chain = { left: 0, wait: 0, x: 0, y: 0, z: 0 };
function nextScreen(x, z, reach) {
  let best = null, far = reach * reach;
  for (const r of breaking.props) {
    if (r.kind !== 'screen' || r.doom) continue;
    const d = (r.box.mid.x - x) ** 2 + (r.box.mid.z - z) ** 2;
    if (d < far) { far = d; best = r; }
  }
  return best;
}
function zap(rec, x, y, z) {
  const m = rec.box.mid;
  for (let i = 0; i <= 18; i++) { const k = i / 18, w = Math.sin(k * Math.PI) * 0.16; puff(ARC, x + (m.x - x) * k + rnd(-w, w), y + (m.y - y) * k + w * 2 + rnd(-w, w), z + (m.z - z) * k + rnd(-w, w)); }
  poke(rec, 0, 0, 5, true);
}
function stepChain(dt) {
  chain.wait -= dt;
  if (!chain.left || chain.wait > 0) return;
  const { x, y, z } = chain, rec = nextScreen(x, z, 2.6);
  if (!rec) { chain.left = 0; chain.wait = 4; return; }
  chain.left--;
  chain.wait = chain.left ? 0.55 : 4;                          // 間隔拉開，閃光才不會太密
  chain.x = rec.box.mid.x; chain.y = rec.box.mid.y; chain.z = rec.box.mid.z;
  fired.chain = (fired.chain || 0) + 1;
  zap(rec, x, y, z);
}

// ---- 電話：隔一陣子挑一支附近的響兩聲，直到全部被砸爛。太常響會很煩 ----
const call = { rec: null, t: 0, wait: 25, rings: 0 };
function stepPhones(dt, player) {
  const { rec } = call;
  if (!rec) {
    if ((call.wait -= dt) > 0) return;
    call.wait = rnd(40, 70);
    let seen = 0;
    for (const r of phones) if (!r.broken && Math.hypot(r.box.mid.x - player.x, r.box.mid.z - player.z) < 8 && Math.random() * ++seen < 1) call.rec = r;
    call.t = call.rings = 0;
    return;
  }
  const ringing = call.t < 2.4 && !rec.broken;
  if (ringing && call.t >= call.rings * 1.2) {
    call.rings++;
    const { x, y, z } = rec.box.mid;
    on({ type: 'chaos', id: 'phone', pos: { x, y, z } });
    fired.phone = (fired.phone || 0) + 1;
    for (let i = 0; i < 2; i++) puff(RING, x, y + 0.12 + i * 0.12, z);
  }
  if (!rec.broken) {                                          // 只動模型，不吵醒物理引擎
    const p = rec.body.translation(), buzz = ringing && call.t % 1.2 < 0.75 ? 1 : 0;
    rec.mesh.position.set(p.x, p.y + buzz * 0.03 * Math.abs(Math.sin(call.t * 34)), p.z);
    rec.mesh.quaternion.copy(rec.body.rotation()).multiply(tmpQ2.setFromAxisAngle(up, buzz * 0.18 * Math.sin(call.t * 47)));
  }
  call.t += dt;
  if (!ringing) call.rec = null;
}

// ---- 灑水、警示燈、黃昏 ----
const hemi = scene.children.find(o => o.isHemisphereLight), sun = scene.children.find(o => o.isDirectionalLight);
const day = { sky: hemi.color.clone(), ground: hemi.groundColor.clone(), hemi: hemi.intensity, sunColor: sun.color.clone(), sun: sun.intensity, back: scene.background.clone() };
const [DUSK_SKY, DUSK_GROUND, DUSK_SUN, DUSK_BACK, RED, WARM] = pal(0xffdcb6, 0xc09c8a, 0xffac66, 0x8d7078, 0xff5a4a, 0xffa050);
let rainLeft = 0, rained = false, sunset = false, evening = 0, dusk = 0, turn = 0, tick = 0, heat = 0, relight = false, finaleT = -1, sprinkled = 0;
function stepWeather(dt, player) {
  if (!rained && destroyed >= TUNE.rainAt) { rained = true; rainLeft = TUNE.rainTime; fired.sprinkler = (fired.sprinkler || 0) + 1; }
  else if (rained && !rainLeft && destroyed < TUNE.rainOff) rained = false;
  rainLeft = Math.max(0, rainLeft - dt);
  const goal = rainLeft > 0 ? 1 : 0;
  rainAmount.value += clamp(goal - rainAmount.value, -dt / 1.5, dt / 0.7);
  wet.value += clamp(goal - wet.value, -dt / 45, dt / 5);     // 地板要一陣子才乾
  if (goal) {
    turn += dt * 0.3 * Math.PI * 2;
    if ((tick -= dt) <= 0) {
      tick += 0.25;
      on({ type: 'chaos', id: 'sprinkler', pos: { x: player.x, y: 2.4, z: player.z } });
      let near = rooms[0] || player;
      for (const r of rooms) if (Math.hypot(r.x - player.x, r.z - player.z) < Math.hypot(near.x - player.x, near.z - player.z)) near = r;
      on({ type: 'chaos', id: 'alarm', pos: { x: near.x, y: 2.4, z: near.z } });
    }
    sprinkled += dt;
    if (sprinkled > 3.5) { sprinkled = 0; const rec = nextScreen(player.x, player.z, 7); if (rec) zap(rec, rec.box.mid.x, 2.6, rec.box.mid.z); }   // 淋到水的螢幕一台一台短路
  }
  const k = rainAmount.value, first = clock < 0.4;
  rain.visible = k > 0 || first;
  for (const m of pools) m.visible = wet.value > 0.01 || first;
  dome.visible = beams.visible = k > 0 || first;
  if (k > 0) {
    beamMat.opacity = 0.5 * k;
    tmpQ.setFromAxisAngle(up, turn);
    for (let i = 0; i < rooms.length; i++) {
      tmpV.set(rooms[i].x, 2.4 + 4 * (1 - k) ** 2, rooms[i].z);
      beams.setMatrixAt(i, tmpM.compose(tmpV, tmpQ, one));
      tmpV.y += 0.06;
      dome.setMatrixAt(i, tmpM.compose(tmpV, tmpQ, one));
    }
    beams.instanceMatrix.needsUpdate = dome.instanceMatrix.needsUpdate = true;
  }
  // 黃昏：先輕輕閃 3 秒，再慢慢變暖。收拾得差不多了再慢慢變回白天
  if (!sunset && destroyed >= TUNE.eveningAt) { sunset = true; evening = 0; fired.evening = (fired.evening || 0) + 1; }
  else if (sunset && destroyed < TUNE.eveningOff) { sunset = false; evening = 0; }
  if (sunset) evening += dt;
  if (evening > 2) dusk += (1 - dusk) * ease(0.5, dt);
  else if (!sunset && dusk) dusk = dusk < 0.004 ? 0 : dusk * (1 - ease(0.2, dt));
  if (dusk > 0.05) for (let n = times(16 * dusk, dt); n > 0; n--) puff(MOTE, player.x + rnd(-7, 7), rnd(0.3, 2.4), player.z + rnd(-5, 4), rnd(-0.15, 0.15), rnd(0, 0.12), rnd(-0.15, 0.15));
  heat += ((frenzyLeft > 0 ? 1 : 0) - heat) * ease(6, dt);
  if (heat < 0.01 && frenzyLeft <= 0) heat = 0;
  if (!(k || evening || dusk || heat || relight)) return;
  relight = k > 0 || heat > 0 || dusk > 0;                                // 最後再算一次，才會完全回到原本的樣子
  const flicker = evening > 0 && evening < 3 ? 1 - 0.3 * Math.sin(evening / 3 * Math.PI) * (0.5 + 0.3 * Math.sin(evening * 9) + 0.2 * Math.sin(evening * 5.3)) : 1;   // 最快 1.4 Hz
  const red = k * (0.5 + 0.5 * Math.cos(turn * 2)) * 0.2;
  hemi.color.copy(day.sky).lerp(DUSK_SKY, dusk).lerp(WARM, heat * 0.35).lerp(RED, red);
  hemi.groundColor.copy(day.ground).lerp(DUSK_GROUND, dusk).lerp(RED, red);
  hemi.intensity = day.hemi * (1 - 0.1 * dusk) * (1 - 0.12 * k) * flicker;
  sun.color.copy(day.sunColor).lerp(DUSK_SUN, dusk).lerp(WARM, heat * 0.3);
  sun.intensity = day.sun * (1 - 0.05 * dusk) * (1 - 0.2 * k) * flicker;
  scene.background.copy(day.back).lerp(DUSK_BACK, dusk * 0.85);
}

// ---- 畫面上的字：怒氣條、暴走、邊緣的顏色、收尾橫幅。全部不擋滑鼠 ----
function el(css, text = '', parent = document.body) {
  const e = document.createElement('div');
  e.style.cssText = 'pointer-events:none;' + css;
  e.textContent = text;
  parent.append(e);
  return e;
}
const put = (e, key, v) => { if (e['_' + key] !== v) e.style[key] = e['_' + key] = v; };   // 沒變就不碰 DOM
const edge = el('position:fixed;inset:0;opacity:0;background:radial-gradient(ellipse at center,rgba(255,110,30,0) 58%,rgba(255,84,20,.45) 100%)');
const meter = el('display:flex;align-items:center;gap:10px;padding:5px 14px;background:rgba(255,255,255,.88);border-radius:999px;font-size:13px;font-weight:600;color:#5a3a2a', '', hud);
el('', '怒氣', meter);
const track = el('width:220px;height:8px;border-radius:5px;background:#e2ddd5;overflow:hidden', '', meter);
const fill = el('height:100%;border-radius:5px;background:linear-gradient(90deg,#ffc24a,#ff5a2a);transform-origin:left;transform:scaleX(0)', '', track);
const shout = el('position:fixed;left:50%;top:30%;font-size:88px;font-weight:900;letter-spacing:.06em;white-space:nowrap;color:#fff6df;text-shadow:0 4px 0 #c8400f,0 0 34px #ff6a1f;opacity:0', '暴走！');
shout.id = 'shout';
const banner = el('position:fixed;left:50%;top:64px;padding:12px 26px;background:rgba(255,255,255,.92);border-radius:14px;font-size:21px;font-weight:700;white-space:nowrap;color:#3a2f28;box-shadow:0 6px 24px rgba(0,0,0,.18);opacity:0');
banner.id = 'finale';                                        // 衝分時由 game.html 藏起來，不然會蓋到分數
const two = v => String(Math.round(v * 100) / 100);
let shoutT = 9;
function stepScreen(dt) {
  shoutT += dt;
  put(fill, 'transform', `scaleX(${two(frenzyLeft > 0 ? frenzyLeft / TUNE.frenzyTime : rage)})`);
  put(meter, 'boxShadow', frenzyLeft > 0 ? '0 0 22px #ff7a2a' : 'none');
  put(edge, 'opacity', two(Math.max(heat * (0.85 + 0.15 * Math.sin(clock * 7)), clamp((rage - 0.75) * 0.8))));
  put(shout, 'opacity', two(clamp(shoutT * 9) * clamp((1.25 - shoutT) * 4)));
  if (shoutT < 2) put(shout, 'transform', `translate(-50%,-50%) scale(${two(1 + 1.2 * Math.exp(-shoutT * 11) + shoutT * 0.06)}) rotate(-4deg)`);
  if (finaleT >= 0) { const k = clamp((finaleT - 0.4) * 2.5) * clamp(20 - finaleT); put(banner, 'opacity', two(k)); put(banner, 'transform', `translate(-50%,${two(-20 * (1 - k) ** 2)}px)`); }
}

// ---- 怒氣 ----
let rage = 0, ration = 0, frenzyLeft = 0, slowLeft = 0, slow = 1, waveIn = -1, waveAt = 0;
const wave = { x: 0, z: 0 };
function onEvent(ev) {                                        // 每個打中、打壞的事件都丟進來（on 送出去的 chaos 事件不用）
  if (ev.type === 'break' && ev.kind === 'screen' && !own && !chain.left && chain.wait <= 0) { chain.left = 3; chain.wait = 0.4; chain.x = ev.pos.x; chain.y = ev.pos.y; chain.z = ev.pos.z; }
  if (own || frenzyLeft > 0) return;
  const g = TUNE.gain, more = ev.type === 'hit' ? ev.kind === 'person' ? g.person : g.hit : ev.type === 'break' ? g.smash + Math.min(ev.mass, 50) * g.mass : 0, got = Math.min(more, ration);
  rage += got; ration -= got;
}
function blow(origin, facing) {                               // 每一棒打完、滅火器噴的時候呼叫；暴走時多一圈震波
  if (frenzyLeft <= 0 || clock < waveAt) return;
  waveAt = clock + 0.4;                                        // 光圈一秒最多兩次多，才不會變成閃光
  Object.assign(beam.origin, { x: origin.x, y: 0.9, z: origin.z }); Object.assign(beam.dir, { x: facing.x, y: 0, z: facing.z });
  const hit = world.castRay(beam, 0.8, true, undefined, WALLS), d = hit ? Math.max(0, hit.timeOfImpact - 0.2) : 0.8;   // 貼著牆揮時，震波從牆的這一邊開始
  wave.x = origin.x + facing.x * d; wave.z = origin.z + facing.z * d;
  waveIn = 0.05;
}
function stepRage(dt, player) {
  ration = Math.min(0.07, ration + TUNE.fastest * dt);
  if (frenzyLeft > 0) {
    frenzyLeft -= dt;
    for (let n = times(45, dt); n > 0; n--) { const a = rnd(0, 6.28); puff(EMBER, player.x + Math.cos(a) * 0.4, rnd(0.1, 1.5), player.z + Math.sin(a) * 0.4, Math.cos(a) * 0.8, rnd(0.6, 2), Math.sin(a) * 0.8); }
    for (let n = times(22, dt); n > 0; n--) puff(AURA, player.x, 0.95, player.z);
    if (frenzyLeft <= 0) { frenzyLeft = 0; rage = 0; }
  } else if (rage >= 1) {
    rage = 1; frenzyLeft = TUNE.frenzyTime; shoutT = 0; slow = 0.35; slowLeft = 0.1;
    fired.frenzy = (fired.frenzy || 0) + 1;
    puff(SHOCK, player.x, 0.3, player.z);
    on({ type: 'chaos', id: 'rage', pos: { x: player.x, y: 1, z: player.z } });
  } else rage = Math.max(0, rage - TUNE.drain * dt);
  if (waveIn >= 0 && (waveIn -= dt) < 0) { puff(SHOCK, wave.x, 0.25, wave.z); puff(SHOCK, wave.x, 0.9, wave.z); boom(wave.x, 0.8, wave.z, 2.3, 4.5, 6); }
}

// ---- 收尾 ----
const DESPAIR = ['全公司都快瘋了！', '這樣明天是要怎麼上班啦！', '收到一半又全毀了啦！', '我們到底在收什麼…', '總務說紙箱不夠用了！'];
let despair = 0;
function stepFinale(dt, player) {
  if (finaleT > 20 && destroyed < TUNE.finaleOff) finaleT = -1;   // 收拾得差不多了，再砸爛一次又會出現
  if (finaleT < 0) {
    if (destroyed < TUNE.finaleAt) return;
    banner.textContent = DESPAIR[despair++ % DESPAIR.length];
    finaleT = 0; slow = 0.25; slowLeft = 0.35; fired.finale = (fired.finale || 0) + 1;   // 遊戲時間 0.35 秒 ≈ 真實時間 1.4 秒
    on({ type: 'chaos', id: 'finale', pos: { x: player.x, y: 1.5, z: player.z } });
    BRIGHT.forEach((c, i) => pop('plastic', c, player.x + Math.cos(i * 0.9) * 0.2, 1.2, player.z + Math.sin(i * 0.9) * 0.2, 0.5));
  }
  finaleT += dt;
  if (finaleT < 2.6) for (let n = times(170, dt); n > 0; n--) puff(CONFETTI, player.x + rnd(-8, 8), rnd(3, 5.5), player.z + rnd(-6, 4), rnd(-1.5, 1.5), rnd(-1, 1), rnd(-1.5, 1.5));
}

// player：人物的剛體，或任何有 x、z 的位置
function step(dt, player) {
  if (!total) scan();
  const p = player.translation ? player.translation() : player;
  clock += dt; time.value = clock;
  if (count++ % 12 === 0) {
    let left = 0;
    for (const rec of breaking.props) if (!rec.crate) left += worth(rec);
    destroyed = Math.max(0, 1 - left / total);
    peak = Math.max(peak, destroyed);
  }
  if (slowLeft > 0 && (slowLeft -= dt) <= 0) slow = 1;
  stepCans(dt);
  stepRage(dt, p);
  stepPieces(dt, p);
  stepChain(dt);
  stepPhones(dt, p);
  stepWeather(dt, p);
  stepFinale(dt, p);
  stepScreen(dt);
  puffs.visible = clock < puffEnd;
}

return {
  onEvent, step, blow, renew, litter,
  busy: rec => pieces.some(p => p.rec === rec && p.state === 1),   // 正在發瘋或噴水，還不能收
  spent: rec => pieces.some(p => p.rec === rec && p.state === 2),  // 發瘋過了：就算看起來沒壞也要換新，才會再發一次
  get rage() { return rage; },
  get frenzy() { return frenzyLeft > 0; },
  get destroyed() { return destroyed; },
  get peak() { return peak; },
  get power() { return frenzyLeft > 0 ? TUNE.boost.power : 1; },
  get reach() { return frenzyLeft > 0 ? TUNE.boost.reach : 1; },
  get speed() { return frenzyLeft > 0 ? TUNE.boost.speed : 1; },
  get slow() { return slow; },                                // 建議的時間倍率：1 是正常
  stats: () => ({ destroyed, rage, frenzy: frenzyLeft, fired: { ...fired }, cans: cans.filter(c => c.on).length, puffsSpawned: nextPuff, rain: rainAmount.value, wet: wet.value, dusk,
    pieces: pieces.map(p => p.type + p.state).join(' '), phones: phones.filter(r => !r.broken).length }),
};
}
