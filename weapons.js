// 武器：球棒、大鐵鎚、鍵盤、滅火器、徒手。模型、手的姿勢、出手時機、抓起來丟、泡沫和鍵帽都在這裡。
// 用一般 <script> 載入，只有 createWeapons 一個全域函式。扣血和打飛交給 breaking.strike，同事則是 ctx.targets 裡有 strike() 的東西。
//
// on：和 breaking 一樣的事件｜feel(停頓秒數, 晃動, 往前推, 打到多重 0～1, 鏡頭往下沉)｜swish(強度)：揮動聲｜cue({ type: 'weapon', id, pos })：武器專用的音效
// 流程：press()／release()／snatch() 記下按鍵 → step() 決定何時出手（要在 world.step 之前叫）→ land() 打中的那一刻
// 跳躍攻擊：在空中出手 → stepDive()：舉高、最高點頓一下、往下砸 → 落地那一刻 crash()。上下怎麼動由 game.html 看 dive 決定
//        pose() 只擺姿勢，每個畫面叫一次；回傳身體和腳該怎麼動
function createWeapons({ THREE, RAPIER, world, scene, breaking, on = () => {}, feel = () => {}, swish = () => {}, cue = () => {} }) {

// ---- 手感：全部在這張表。時間是秒、距離是公尺 ----
// tip 裡的 {attack} 這類字，會由 game.html 換成玩家設定的鍵｜auto 是自動攻擊時的說明，不提按鍵
// hitAt 揮出後多久打中｜reach 身前那顆球的半徑｜power 打飛的速度（9 大約扣 1 滴血）｜damage 額外多扣的血
// lift 往上飛的比例｜hitStop 停頓：打到輕的、打到重的｜shake 鏡頭晃動倍率｜push 鏡頭往前推｜arc 往後拉的角度｜swish 揮動聲｜cue 專用音效｜wall 打到牆時是什麼材質的聲音
// dive：跳躍攻擊。power、damage、reach 是身前那一下，quake 是落地的震波（close 以內的人飛出去，再外面只是站不穩）
//       fall 往下砸的加速度｜stop 停頓｜sink 鏡頭往下沉｜rest 落地後幾秒不能動｜rush 往準星飛踢的速度｜caps 噴幾顆鍵帽｜foam 炸幾團泡沫
const LIST = [
  { name: '球棒', tip: '{attack} 揮棒　按住 {charge} 蓄力，跳起來再放開最重', auto: '球棒：什麼都能打，最順手', kind: 'sweep', swingTime: 0.28, hitAt: 0.09, reach: 1, power: 9, damage: 0, lift: 0.4,
    hitStop: [0.03, 0.11], shake: 1, push: 0.35, arc: 1.95, swish: 1, wall: 'wood',
    dive: { power: 18, damage: 2, reach: 1.1, lift: 0.35, quake: { reach: 2, close: 1.3, power: 6, damage: 0.4, lift: 1.1 }, fall: 80, stop: 0.13, shake: 0.85, push: 0.4, sink: 0.28, rest: 0.2 } },
  { name: '大鐵鎚', tip: '{attack} 重槌地板　按住 {charge} 蓄力，跳起來再放開最重', auto: '大鐵鎚：很慢，但一下震飛一圈', kind: 'slam', swingTime: 0.95, hitAt: 0.42, reach: 0.8, power: 10, damage: 1.7, lift: 0.4,
    hitStop: [0.07, 0.17], shake: 1.9, push: 0.45, swish: 0.6, cue: 'hammer', shock: { reach: 2.2, power: 7, lift: 1.1 },   // shock：震波，往四周推、往上拋
    dive: { power: 20, damage: 3.4, reach: 1, lift: 0.4, quake: { reach: 3.5, close: 2.4, power: 9, damage: 1.2, lift: 1.3 }, fall: 95, stop: 0.2, shake: 1, push: 0.45, sink: 0.45, rest: 0.26 } },
  { name: '鍵盤', tip: '{attack} 連打　按住 {charge} 蓄力，跳起來再放開最重', auto: '鍵盤：打得最快', kind: 'sweep', swingTime: 0.15, hitAt: 0.045, reach: 0.85, power: 4.5, damage: 0, lift: 0.4,
    hitStop: [0.01, 0.035], shake: 0.35, push: 0.1, arc: 1.35, swish: 0, cue: 'keyboard', wall: 'plastic', caps: 5,                         // caps：每一下噴幾顆鍵帽
    dive: { power: 9, damage: 0.5, reach: 1, lift: 0.4, quake: { reach: 1.8, close: 1, power: 4, damage: 0, lift: 1.1 }, fall: 80, stop: 0.09, shake: 0.65, push: 0.2, sink: 0.18, rest: 0.13, caps: 40 } },
  { name: '滅火器', tip: '按住 {attack} 噴，噴久了放手會飛走　{charge} 射出去', auto: '滅火器：噴一陣子就整支飛出去', kind: 'spray', range: 3.5, angle: 0.42, force: 26, longSpray: 1.5,   // force：每秒把輕的東西加速多少
    rocket: { time: [2.2, 3], speed: 11, reach: 0.5, power: 8, lift: 0.5 },
    dive: { power: 11, damage: 0.8, reach: 1, lift: 0.4, quake: { reach: 2.6, close: 1.7, power: 6, damage: 0.3, lift: 1.1 }, fall: 85, stop: 0.13, shake: 0.85, push: 0.3, sink: 0.3, rest: 0.24, foam: 70 } },
  { name: '徒手', tip: '{attack} 拿亮起來的東西，再按一次丟出去（沒亮就揮拳）　按住 {charge} 蓄力揮拳', auto: '徒手：撿到什麼就丟向同事', kind: 'fists', swingTime: 0.2, hitAt: 0.07, reach: 0.75, power: 5.5, damage: 0, lift: 0.35,
    hitStop: [0.02, 0.06], shake: 0.6, push: 0.18, swish: 0.3, wall: 'soft', maxMass: 60, throwSpeed: 13,
    kick: { kind: 'fists', swingTime: 0.32, hitAt: 0.12, reach: 0.9, power: 8.5, damage: 0, lift: 0.6, hitStop: [0.03, 0.09], shake: 0.9, push: 0.28, swish: 0.6, wall: 'soft' },
    dive: { power: 15, damage: 0, reach: 0.9, lift: 0.5, quake: { reach: 1.5, close: 0.8, power: 4, damage: 0, lift: 0.9 }, fall: 22, stop: 0.1, shake: 0.75, push: 0.4, sink: 0.15, rest: 0.16, rush: 9 } },
];
const CHARGE = { time: 0.8, boost: 2.5, spread: 1.05 };       // 蓄滿要幾秒、力道幾倍、左右各多掃幾弧度
const DIVE = { hang: 0.1, most: 24, rattle: 2.5, bounce: 2.6 };  // 跳躍攻擊共用：最高點頓幾秒｜震波最多推幾件（太多會卡）｜震波外面幾公尺內的小東西也跳一下、跳多快
const AIR = { speed: 1.4, far: 18 };                          // 跳起來丟東西：速度倍率（越快撞得越重）、最遠幾公尺（站著丟是 13）
const FAST = 26, FAST_UP = 8;                                           // 打飛的速度上限（超過的力道改成扣血）、往上飛的上限

const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const near = (k, dt) => 1 - Math.exp(-k * dt);                // 每格往目標靠近的比例，和畫面更新率無關

// 牆的碰撞只到 6 公尺高，蓋一片隱形天花板，東西才不會被槌出辦公室
world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 40), world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 6.3, 0)));

// ---- 模型：握把在原點附近，往 +z 伸出去 ----
const rig = new THREE.Group(), hands = new THREE.Group();     // rig 掛在人物身上；hands 是跟著揮動的部分
rig.position.y = 1.12;
hands.rotation.order = 'YXZ';
rig.add(hands);
const matte = color => new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
function part(parent, geometry, color, x, y, z) {
  const m = new THREE.Mesh(geometry, matte(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}
const box = (parent, w, h, d, color, x, y, z) => part(parent, new THREE.BoxGeometry(w, h, d), color, x, y, z);
const tube = (parent, r1, r2, length, color, x, y, z) => { const m = part(parent, new THREE.CylinderGeometry(r1, r2, length, 10), color, x, y, z); m.rotation.x = Math.PI / 2; return m; };

const arms = [-0.2, 0.2].map(x => {
  const pivot = new THREE.Group(), arm = box(pivot, 0.13, 0.5, 0.13, 0x2f6fde, 0, -0.25, 0);
  pivot.position.set(x, 0, 0.08);
  hands.add(pivot);
  return { pivot, x, arm, fist: box(pivot, 0.17, 0.17, 0.17, 0xf0c39b, 0, -0.52, 0) };
});
const models = LIST.map(() => { const g = new THREE.Group(); g.visible = false; hands.add(g); return g; });
tube(models[0], 0.075, 0.034, 1.05, 0xb0713a, 0, 0, 1);
box(models[1], 0.07, 0.07, 1.25, 0xb98a4e, 0, 0, 0.95);
box(models[1], 0.3, 0.34, 0.3, 0x3d444c, 0, 0, 1.55);
for (const y of [-0.22, 0.22]) box(models[1], 0.35, 0.12, 0.35, 0x868e96, 0, y, 1.55);
box(models[1], 0.31, 0.06, 0.31, 0xf0c22e, 0, 0, 1.55);
box(models[2], 0.36, 0.045, 0.86, 0x33383f, 0, 0, 0.98);
box(models[2], 0.02, 0.36, 0.02, 0x22262b, 0.05, -0.18, 0.52);   // 沒拔乾淨的線
const canister = parent => {
  tube(parent, 0.13, 0.13, 0.52, 0xd42a22, 0, 0, 0.68); tube(parent, 0.05, 0.12, 0.08, 0xb8211b, 0, 0, 0.98);
  tube(parent, 0.132, 0.132, 0.14, 0xf6f2e6, 0, 0, 0.66); tube(parent, 0.085, 0.035, 0.2, 0x22262b, 0, 0, 1.12);
  box(parent, 0.05, 0.05, 0.2, 0x22262b, 0, 0.12, 0.95);
};
canister(models[3]);

// 鍵盤上的鍵帽：打一下掉幾顆，過一會兒自己補滿
const capShape = new THREE.BoxGeometry(1, 1, 1), KEYS = 48, m4 = new THREE.Matrix4(), tint = new THREE.Color();
const CAP_COLORS = [0xf4f3ee, 0xf4f3ee, 0xf4f3ee, 0xd9dcdf, 0xd9dcdf, 0xe2574c, 0x4f9fd8, 0xf2b53b];
const capColor = () => CAP_COLORS[Math.random() * CAP_COLORS.length | 0];
const keysLeft = new THREE.InstancedMesh(capShape, new THREE.MeshStandardMaterial({ roughness: 0.6 }), KEYS);
Array.from({ length: KEYS }, (_, i) => i).sort(() => Math.random() - 0.5).forEach((slot, i) => {
  keysLeft.setMatrixAt(i, m4.makeScale(0.062, 0.035, 0.056).setPosition((slot % 4 - 1.5) * 0.078, 0.038, 0.61 + (slot >> 2) * 0.067));
  keysLeft.setColorAt(i, tint.setHex(capColor()));
});
keysLeft.frustumCulled = false;
models[2].add(keysLeft);

// 殘影：從現在的角度往回拉一條扇形，越舊越淡
const TRAIL = 22, trail = new THREE.Mesh(new THREE.BufferGeometry(),
  new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
trail.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((TRAIL + 1) * 6), 3));
trail.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array((TRAIL + 1) * 8).fill(1), 4));
trail.geometry.setIndex(Array.from({ length: TRAIL }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
trail.frustumCulled = false;
trail.renderOrder = 6;                                        // 畫在閃光上面，才看得出掃過去
trail.visible = false;
rig.add(trail);

// 柔邊圓點：蓄力的光和滅火器的霧共用
const dot = (() => {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = 128;
  const f = g.createRadialGradient(64, 64, 0, 64, 64, 62);
  f.addColorStop(0, 'rgba(255,255,255,1)'); f.addColorStop(0.5, 'rgba(255,255,255,.6)'); f.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = f; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xffa52e, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
glow.visible = false;
glow.renderOrder = 7;
hands.add(glow);
const glowing = models.map(g => g.children.filter(m => m.isMesh && !m.isInstancedMesh).map(m => m.material));

// 鐵鎚的震波：貼地擴散的一圈
const ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff3d6, transparent: true, depthWrite: false }));
ring.visible = false;
ring.renderOrder = 4;
scene.add(ring);
let ringAge = 1, ringSize = 1;

// ---- 小東西：鍵帽、泡沫塊、泡沫攤、霧。全部固定數量、重複使用 ----
function flock(geometry, material, cap) {
  const mesh = new THREE.InstancedMesh(geometry, material, cap);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, tint.set(0xffffff));
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
  const items = Array.from({ length: cap }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, room: 0, w: 0, h: 0, d: 0, turn: 0, spin: 0, age: 0, goal: 0 }));
  return { mesh, items, next: 0 };
}
function take(f) {                                            // 滿了就換掉最舊的
  const i = f.next;
  f.next = (i + 1) % f.items.length;
  f.mesh.count = Math.max(f.mesh.count, i + 1);
  f.items[i].on = true;
  return i;
}
const white = new THREE.MeshStandardMaterial({ color: 0xe6edf2, roughness: 1, emissive: 0x1c2226 });
const lump = new THREE.SphereGeometry(1, 14, 9), lp = lump.attributes.position;
for (let i = 0; i < lp.count; i++) { const k = 0.86 + 0.16 * Math.sin(lp.getX(i) * 7 + lp.getZ(i) * 9 + lp.getY(i) * 5); lp.setXYZ(i, lp.getX(i) * k, lp.getY(i) * k, lp.getZ(i) * k); }
lump.computeVertexNormals();
const caps = flock(capShape, new THREE.MeshStandardMaterial({ roughness: 0.6 }), 160), blobs = flock(lump, white, 110), foam = flock(lump, white, 170);
const euler = new THREE.Euler(), quat = new THREE.Quaternion(), pos = new THREE.Vector3(), scale = new THREE.Vector3();
function draw(f, i) {
  const b = f.items[i];
  m4.compose(pos.set(b.x, b.y, b.z), quat.setFromEuler(euler.set(b.turn, b.turn * 0.7, 0)), scale.set(b.w, b.h, b.d)).toArray(f.mesh.instanceMatrix.array, i * 16);
  f.mesh.instanceMatrix.needsUpdate = true;
}
function toss(f, x, y, z, vx, vy, vz, room, w, h, d) {
  const i = take(f), b = f.items[i];
  b.x = x; b.y = y; b.z = z; b.vx = vx; b.vy = vy; b.vz = vz; b.room = room; b.w = w; b.h = h; b.d = d; b.turn = rand(0, 6); b.spin = rand(-16, 16);
  return i;
}
function stepFlock(f, dt) {                                   // room 是撞牆前還能飛多遠，丟出來時就先算好
  for (let i = 0; i < f.mesh.count; i++) {
    const b = f.items[i];
    if (!b.on) continue;
    b.vy -= 14 * dt; b.room -= Math.hypot(b.vx, b.vz) * dt;
    if (b.room > 0) { b.x += b.vx * dt; b.z += b.vz * dt; } else if (f === caps) { b.vx *= -0.3; b.vz *= -0.3; b.room = 1; } else b.vx = b.vz = 0;
    b.y += b.vy * dt; b.turn += b.spin * dt;
    const floor = b.h / 2;
    if (b.y < floor) {
      b.y = floor;
      if (f === blobs) { b.on = false; b.w = b.h = b.d = 0; spread(b.x, b.z); }
      else if (b.vy > -1.2) { b.on = false; b.turn = 0; }
      else { b.vy *= -0.4; b.vx *= 0.6; b.vz *= 0.6; b.spin = rand(-12, 12); }
    }
    draw(f, i);
  }
}
function spread(x, z) {                                       // 泡沫落地：附近已經有一攤就讓它變大
  for (const b of foam.items) if (b.on && b.age < 38 && Math.hypot(b.x - x, b.z - z) < 0.26) { b.goal = Math.min(0.4, b.goal + 0.035); b.age = Math.min(b.age, 2); return; }
  const b = foam.items[take(foam)];
  b.x = x; b.y = 0; b.z = z; b.w = 0.05; b.goal = rand(0.14, 0.22); b.age = 0; b.turn = 0;
}
function stepFoam(dt) {
  for (let i = 0; i < foam.mesh.count; i++) {
    const b = foam.items[i];
    if (!b.on) continue;
    b.age += dt;
    const goal = b.age > 40 ? 0 : b.goal;                     // 四十秒後慢慢消掉
    if (Math.abs(goal - b.w) < 0.002) { if (!goal) { b.on = false; b.w = b.h = b.d = 0; draw(foam, i); } continue; }
    b.w += (goal - b.w) * near(goal ? 9 : 1.2, dt); b.h = b.w * 0.34; b.d = b.w * 0.9;
    draw(foam, i);
  }
}

function litter(visit) {                                       // 收拾用：停在地上的鍵帽和泡沫，每個問一次 visit(x, y, z, 顏色, 大小)，回傳 true 就清掉
  for (const f of [caps, foam]) for (let i = 0; i < f.mesh.count; i++) {
    const b = f.items[i];
    if (!b.w || f === caps && b.on) continue;
    if (f === caps) f.mesh.getColorAt(i, tint);
    if (!visit(b.x, b.y, b.z, f === caps ? tint.getHex() : 0xe6edf2, Math.max(0.06, b.w))) continue;
    b.on = false; b.w = b.h = b.d = 0;
    draw(f, i);
  }
}

const MIST = 340, mistData = Array.from({ length: MIST }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0, s1: 0, age: 0, life: 0, alpha: 0 })), mistShape = new THREE.InstancedBufferGeometry();
const sheet = new THREE.PlaneGeometry(1, 1), mistAt = new THREE.InstancedBufferAttribute(new Float32Array(MIST * 4), 4), mistFade = new THREE.InstancedBufferAttribute(new Float32Array(MIST), 1);
mistShape.setIndex(sheet.index); mistShape.setAttribute('position', sheet.attributes.position); mistShape.setAttribute('uv', sheet.attributes.uv);
mistShape.setAttribute('aPos', mistAt.setUsage(THREE.DynamicDrawUsage)); mistShape.setAttribute('aFade', mistFade.setUsage(THREE.DynamicDrawUsage));
mistShape.instanceCount = 0;
const mist = new THREE.Mesh(mistShape, new THREE.ShaderMaterial({
  uniforms: { map: { value: dot } }, transparent: true, depthWrite: false,
  vertexShader: `
    attribute vec4 aPos;
    attribute float aFade;
    varying vec2 vUv;
    varying float vFade;
    void main() {
      vUv = uv;
      vFade = aFade;
      vec4 mv = modelViewMatrix * vec4(aPos.xyz, 1.0);
      mv.xy += position.xy * aPos.w;
      mv.z += aPos.w * 0.4;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform sampler2D map;
    varying vec2 vUv;
    varying float vFade;
    void main() {
      float a = texture2D(map, vUv).a * vFade;
      if (a < 0.004) discard;
      gl_FragColor = vec4(0.97, 0.985, 1.0, a);
      #include <colorspace_fragment>
    }`,
}));
mist.frustumCulled = false;
mist.renderOrder = 5;
scene.add(mist);
let mistNext = 0, mistCount = 0;
function puff(x, y, z, vx, vy, vz, s0, s1, life, alpha) {
  const b = mistData[mistNext];
  mistNext = (mistNext + 1) % MIST;
  b.x = x; b.y = y; b.z = z; b.vx = vx; b.vy = vy; b.vz = vz; b.s0 = s0; b.s1 = s1; b.age = 0; b.life = life; b.alpha = alpha;
}
function stepMist(dt) {
  const slow = Math.exp(-3 * dt);
  let n = 0;
  for (const b of mistData) {
    if ((b.age += dt) >= b.life) continue;
    const t = b.age / b.life;
    b.x += b.vx * dt; b.y = Math.max(0.05, b.y + b.vy * dt); b.z += b.vz * dt;
    b.vx *= slow; b.vy = b.vy * slow + 0.25 * dt; b.vz *= slow;
    mistAt.setXYZW(n, b.x, b.y, b.z, b.s0 + (b.s1 - b.s0) * (1 - (1 - t) ** 3));
    mistFade.setX(n++, b.alpha * (1 - t * t));
  }
  mistShape.instanceCount = mistCount = n;
  if (n) mistAt.needsUpdate = mistFade.needsUpdate = true;
}

// ---- 查牆 ----
const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), WALLS = RAPIER.QueryFilterFlags.ONLY_FIXED;
const isWall = c => !c.parent().userData;                     // 沒被打過的門和玻璃也是固定的，但它們有 userData
let player = null, facing = null, targets = [], aim = null, sight = null, auto = false, rage = { power: 1, reach: 1, speed: 1, blow() {} };
// 自動攻擊挑目標時，門後面的不算（開著的也一樣），不然隔著玻璃就揮下去，先打爛的是門。人剛好站在門框裡時，那一扇不算
const isDoor = o => targets.some(t => t.isDoor?.(o)), isBarrier = c => { const o = c.parent().userData; return !o || isDoor(o) && gapTo(o, player.translation()) > 0.02; };
const isThing = c => { const b = c.parent(), o = b.userData; return b.handle !== player.handle && !(o && (o.debris || o === held)); };   // 泡沫和火箭會撞到的
function look(x, y, z, dx, dy, dz) { const { origin: o, dir: d } = ray; o.x = x; o.y = y; o.z = z; d.x = dx; d.y = dy; d.z = dz; return ray; }
function room(x, y, z, dx, dy, dz, most, test = isWall) {     // 往這個方向最多能走多遠
  const hit = world.castRay(look(x, y, z, dx, dy, dz), most, true, test === isThing ? undefined : WALLS, undefined, undefined, undefined, test);
  return hit ? hit.timeOfImpact : most;
}

// ---- 打 ----
const seen = new Set(), eye = { x: 0, y: 0, z: 0 }, tally = { hits: 0, weight: 0 };
const args = { origin: { x: 0, y: 0, z: 0 }, facing: { x: 0, y: 0, z: 0 }, side: 1, power: 0, reach: 0, lift: 0, blocked };
let extra = 0;                                                // 這一下額外扣的血
function blocked(o, at) {                                     // 隔著牆的、手上拿的、同一下已經打過的，都不算
  if (o && (o === held || seen.has(o))) return true;
  if (pilot && !dive && o && isDoor(o) && o.home.distanceTo(o.mesh.position) > 0.02) return true;   // 自動攻擊：正要穿過去的門已經推開了，揮不到。跳起來砸才算
  const dx = at.x - eye.x, dy = at.y - eye.y, dz = at.z - eye.z, dist = Math.hypot(dx, dy, dz) || 1;
  if (room(eye.x, eye.y, eye.z, dx / dist, dy / dist, dz / dist, dist) < dist - 0.15) return true;
  if (o) { seen.add(o); if (extra && o.parts && !o.broken) o.hp -= extra; }
  return false;
}
function blow(x, y, z, fx, fz, power, reach, lift) {
  args.origin.x = x; args.origin.y = y; args.origin.z = z; args.facing.x = fx; args.facing.z = fz;
  args.side = side; args.power = power; args.reach = reach; args.lift = Math.min(lift, FAST_UP / power);
  const add = r => { if (r) { tally.hits += r.hits; tally.weight = Math.max(tally.weight, r.weight); } };
  add(breaking.strike(args));
  extra = 0;
  for (const t of targets) add(t.strike(args));
}
const call = { type: 'weapon', id: '', pos: { x: 0, y: 0, z: 0 } };
function play(id, at = player.translation()) { call.id = id; call.pos.x = at.x; call.pos.y = 1; call.pos.z = at.z; cue(call); }
const chest = p => 0.9 + p.y * 0.6;                           // 出手的高度。站在桌上時低一點，桌上和旁邊的人都打得到
const event = (type, kind, x, y, z, more) => on({ type, kind, fx: [], pos: { x, y, z }, dir: { x: facing.x, y: 0, z: facing.z }, strength: 1, size: { x: 0.3, y: 0.3, z: 0.3 }, color: 0x868e96, mass: 5, ...more });

function land() {                                             // 打中的那一刻
  const w = act, p = player.translation(), f = facing, boost = (1 + (CHARGE.boost - 1) * load) * rage.power, power = Math.min(FAST, w.power * boost), reach = w.reach * (1 + 0.25 * load) * rage.reach, y = chest(p);
  seen.clear(); tally.hits = tally.weight = 0;
  eye.x = p.x; eye.y = y; eye.z = p.z;
  for (const a of load > 0.15 ? [0, -CHARGE.spread, CHARGE.spread] : [0]) {   // 蓄力的一擊：左右再各掃一次
    const c = Math.cos(a), s = Math.sin(a);
    extra = w.damage * boost + (w.power * boost - power) / 9;
    blow(p.x, y, p.z, f.x * c + f.z * s, f.z * c - f.x * s, power, reach, w.lift);
  }
  if (w.shock) {
    const d = Math.max(0, Math.min(1.25, room(p.x, 0.9, p.z, f.x, 0, f.z, 1.5) - 0.2)), x = eye.x = p.x + f.x * d, z = eye.z = p.z + f.z * d, big = (1 + 0.4 * load) * Math.sqrt(rage.reach);
    blow(x, y, z, 0, 0, w.shock.power * big, w.shock.reach * big, w.shock.lift);     // 沒有正前方 → 往四面八方推
    event('land', 'metal', x, p.y + 0.05, z, { mass: 60, surface: 'floor', normal: { x: 0, y: 1, z: 0 } });
    play('slam');
    ring.position.set(x, p.y + 0.06, z); ringAge = 0; ringSize = w.shock.reach * big;
    tally.hits++; tally.weight = Math.max(tally.weight, 0.35);                        // 槌到地板也算打中
  }
  seen.clear();
  if (!tally.hits) return hitWall(w);
  if (w.caps) popCaps(Math.round(w.caps * (1 + 3 * load)));
  const k = tally.weight;
  feel((w.hitStop[0] + (w.hitStop[1] - w.hitStop[0]) * k) * (1 + 0.4 * load), w.shake * (0.25 + 0.4 * k) * (1 + 0.5 * load), w.push * (0.3 + 0.7 * k) * (1 + 0.5 * load), k);
}

// ---- 跳躍攻擊 ----
// phase：up 還在往上、舉高 → hang 最高點頓一下 → down 往下砸 → rest 落地後站不起來。rush 是飛踢的水平速度
let dive = null;
function startDive(w, k) {
  face(diveRange(w));
  dive = { w, phase: 'up', left: 0, fall: w.dive.fall, rush: null, hit: false };
  swing = charging = -1; load = k; clicked = tapped = false; side = -side;
  swish(0.7);
}
function stepDive(dt, air, rising) {
  const d = dive.w.dive;
  dive.left -= dt;
  if (dive.phase === 'rest') { if (dive.left <= 0) { dive = null; load = 0; turn = tail = 0; } return; }
  if (!air) return crash();
  if (dive.phase === 'up' && !rising) { dive.phase = 'hang'; dive.left = DIVE.hang; }
  else if (dive.phase === 'hang' && dive.left <= 0) {
    dive.phase = 'down';
    face(diveRange(dive.w));
    if (d.rush) dive.rush = { x: facing.x * d.rush, z: facing.z * d.rush };
    play('dive');
  }
  if (dive.phase === 'down' && d.rush && !dive.hit) {         // 飛踢：半路上碰到就算踢中
    const p = player.nextTranslation();
    if (front(p, d)) { dive.hit = true; feel(d.stop, d.shake * 0.7, d.push, tally.weight); }
  }
}
function front(p, d) {                                        // 身前那一下，回傳有沒有打到
  const boost = (1 + (CHARGE.boost - 1) * load) * rage.power, power = Math.min(FAST, d.power * boost);
  seen.clear(); tally.hits = tally.weight = 0;
  eye.x = p.x; eye.y = chest(p); eye.z = p.z;
  for (const a of load > 0.15 ? [0, -CHARGE.spread, CHARGE.spread] : [0]) {   // 蓄力的一擊：左右再各掃一次
    const c = Math.cos(a), s = Math.sin(a), { x, z } = facing;
    extra = d.damage * boost + (d.power * boost - power) / 9;
    blow(p.x, eye.y, p.z, x * c + z * s, z * c - x * s, power, d.reach * (1 + 0.25 * load) * rage.reach, d.lift);
  }
  return tally.hits > 0;
}
function crash() {                                            // 落地的那一刻
  const { w } = dive, d = w.dive, q = d.quake, p = player.nextTranslation(), f = facing, big = (1 + 0.4 * load) * Math.sqrt(rage.reach), reach = q.reach * big;
  if (dive.hit) { seen.clear(); tally.hits = tally.weight = 0; } else front(p, d);
  const ahead = d.rush ? 0 : clamp(room(p.x, 0.9, p.z, f.x, 0, f.z, 1.5) - 0.2, 0, 1.1), x = eye.x = p.x + f.x * ahead, z = eye.z = p.z + f.z * ahead;
  args.most = DIVE.most * (1 + 0.5 * load); args.close = q.close * big;       // args 是大家共用的，用完要還原
  extra = q.damage * (1 + load) * rage.power;
  blow(x, eye.y, z, 0, 0, q.power * big, reach, q.lift);
  args.most = args.close = undefined;
  breaking.rattle({ x, y: p.y, z, from: reach * 0.8, to: reach + DIVE.rattle, speed: DIVE.bounce * big, blocked });
  seen.clear();
  event('slam', 'metal', x, p.y + 0.02, z, { reach, strength: Math.min(1, 0.45 + reach * 0.16) });
  ring.position.set(x, p.y + 0.06, z); ringAge = 0; ringSize = reach;
  if (d.caps) popCaps(Math.round(d.caps * (1 + load)), 5.5);
  if (d.foam) burst(x, p.y, z, d.foam, reach);
  feel(d.stop * (1 + 0.4 * load), d.shake * (1 + 0.5 * load), d.push, Math.max(0.5, tally.weight), d.sink * (1 + 0.4 * load));
  dive.phase = 'rest'; dive.left = d.rest; dive.rush = null;
}
function burst(x, y, z, n, reach) {                           // 滅火器砸在地上：一整圈泡沫和霧
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.283 + rand(-0.1, 0.1), dx = Math.cos(a), dz = Math.sin(a), far = room(x, 0.9, z, dx, 0, dz, reach + 0.6) - 0.15, v = rand(2.5, 7), r = rand(0.06, 0.13);
    toss(blobs, x, y + 0.3, z, dx * v, rand(1.5, 5), dz * v, far, r, r, r);
    const q = Math.min(rand(3, 9), far * 3);
    puff(x, y + 0.25, z, dx * q, rand(0, 1.2), dz * q, 0.3, rand(0.8, 1.5), rand(0.6, 1.1), 0.4);
  }
}
function hitWall(w) {                                         // 什麼都沒打到，但前面是牆或柱子：震一下，牆上留個裂痕
  const p = player.translation(), f = facing, hit = w.wall && world.castRayAndGetNormal(look(p.x, 0.9, p.z, f.x, 0, f.z), 1.5, true, WALLS, undefined, undefined, undefined, isWall);
  if (!hit) return;
  const t = hit.timeOfImpact, n = hit.normal;
  event('land', w.wall, p.x + f.x * t, 0.9, p.z + f.z * t, { strength: 0.6 * Math.min(1, w.shake), size: { x: 0.2, y: 0.2, z: 0.2 }, color: 0xf7f5f0, mass: 20, surface: 'wall', normal: { x: n.x, y: n.y, z: n.z } });
  feel(0.05 * Math.min(1, w.shake), 0.3 * Math.min(1, w.shake), -0.12 * Math.min(1, w.shake), 0);
}
function popCaps(n, fast = 0) {                               // fast：跳躍攻擊時往四面八方噴
  const p = player.translation(), f = facing, d = room(p.x, 1, p.z, f.x, 0, f.z, 1.1) - 0.15, x = p.x + f.x * d, z = p.z + f.z * d;
  for (; n > 0; n--) {
    const a = rand(0, 6.28), v = rand(0.8, 3.4) + fast * Math.random(), vx = Math.cos(a) * v + f.x * 1.2, vz = Math.sin(a) * v + f.z * 1.2, l = Math.hypot(vx, vz) || 1;
    const i = toss(caps, x, p.y + (fast ? 0.3 : rand(0.9, 1.2)), z, vx, rand(2.5, 5.5), vz, room(x, 1, z, vx / l, 0, vz / l, 6) - 0.08, Math.random() < 0.12 ? 0.26 : 0.075, 0.05, 0.075);   // 偶爾噴一顆空白鍵
    caps.mesh.setColorAt(i, tint.setHex(capColor()));
    caps.mesh.instanceColor.needsUpdate = true;
    keysLeft.count = keysLeft.count > 3 ? keysLeft.count - 1 : KEYS;
  }
}

// ---- 滅火器 ----
const cone = new RAPIER.Ball(1), NO_TURN = { x: 0, y: 0, z: 0, w: 1 }, sprayed = [], pushArgs = { origin: eye, facing: args.facing, range: 0, angle: 0, speed: 0, blocked };
let sprayTime = 0, dropWait = 0, pushWait = 0;
function spray(w, dt) {
  const p = player.translation(), f = facing, x = p.x + f.x * 0.45, z = p.z + f.z * 0.45, start = room(p.x, 1.05, p.z, f.x, 0, f.z, 1.15) - 0.05;
  sprayTime += dt; dropWait -= dt; pushWait -= dt;
  while (dropWait <= 0) {                                     // 一條射線同時決定一團泡沫和兩團霧能飛多遠
    dropWait += 1 / 60;
    const a = (rand(-1, 1) + rand(-1, 1)) * 0.5 * w.angle, c = Math.cos(a), s = Math.sin(a), dx = f.x * c + f.z * s, dz = f.z * c - f.x * s;
    const open = room(x, 1.05, z, dx, 0, dz, w.range + 0.6, isThing), gun = Math.min(0.72, Math.max(0, start - 0.45), open), far = Math.max(0, open - gun - 0.2);
    const nx = x + dx * gun, nz = z + dz * gun, v = rand(5, 8.5), r = rand(0.05, 0.1);
    if (Math.random() < 0.75) toss(blobs, nx, p.y + 1.08, nz, dx * v, rand(0.2, 1.8), dz * v, far, r, r, r);
    for (let i = 0; i < 2; i++) { const q = Math.min(rand(6, 11), far * 3); puff(nx, p.y + 1.08, nz, dx * q, rand(-1, 0.6), dz * q, 0.12, rand(0.6, 1.1), rand(0.4, 0.75), 0.27); }
  }
  if (pushWait > 0) return;
  const tick = 0.08;                                          // 推東西不用每格算
  pushWait = tick;
  rage.blow(p, f);                                            // 暴走時一邊噴一邊放震波；多久一圈由 chaos.js 管
  eye.x = p.x; eye.y = 1; eye.z = p.z; cone.radius = w.range / 2; sprayed.length = 0; seen.clear();
  world.intersectionsWithShape({ x: p.x + f.x * w.range / 2, y: chest(p), z: p.z + f.z * w.range / 2 }, NO_TURN, cone, c => { const o = c.parent()?.userData; if (o && o.mass && !o.anchored && !sprayed.includes(o)) sprayed.push(o); return sprayed.length < 60; });
  for (const o of sprayed) {
    if (!o.body || typeof o.body.applyImpulse !== 'function' || !o.body.isDynamic()) continue;
    const t = o.body.translation(), dx = t.x - p.x, dz = t.z - p.z, dist = Math.hypot(dx, dz) || 1;
    if ((dx * f.x + dz * f.z) / dist < Math.cos(w.angle) || dist > w.range || blocked(o, t)) continue;
    const j = o.mass * w.force * tick * Math.min(1, 8 / o.mass) * (1.15 - dist / w.range), v = o.body.linvel();
    if (v.x * f.x + v.z * f.z < 7) o.body.applyImpulse({ x: dx / dist * j, y: j * 0.12, z: dz / dist * j }, true);
  }
  sprayed.length = 0;
  args.facing.x = f.x; args.facing.z = f.z;
  pushArgs.range = w.range; pushArgs.angle = w.angle; pushArgs.speed = w.force * tick;
  for (const t of targets) t.spray?.(pushArgs);
}

// 飛出去的那一罐：自己算位置，每格用射線往前看，所以不會穿牆
const rocket = new THREE.Group(), rocketBody = new THREE.Group(), fly = { left: 0, x: 0, y: 0, z: 0, vy: 0, dir: 0, turn: 0, cool: 0, clang: 0, smoke: 0, roll: 0 };
canister(rocketBody);
rocketBody.position.z = -0.68;                                // 重心放在原點
rocket.add(rocketBody);
rocket.visible = false;
scene.add(rocket);
function launch() {
  face(8);
  const p = player.translation(), f = facing, d = Math.max(0, Math.min(0.6, room(p.x, 1, p.z, f.x, 0, f.z, 0.9) - 0.25));
  fly.left = rand(...LIST[3].rocket.time); fly.x = p.x + f.x * d; fly.y = p.y + 1.05; fly.z = p.z + f.z * d; fly.vy = rand(-1, 1.5);
  fly.dir = Math.atan2(f.x, f.z); fly.turn = 0; fly.cool = fly.clang = fly.smoke = 0;
  sprayTime = 0;
  flail(); play('throw');
  feel(0, 0.35, 0.25);
}
function stepRocket(dt) {
  if (fly.left <= 0) return;
  const w = LIST[3].rocket;
  fly.left -= dt; fly.cool -= dt; fly.clang -= dt; fly.smoke -= dt;
  if (Math.random() < 4 * dt) fly.turn = rand(-5, 5);
  fly.dir += fly.turn * dt;
  fly.vy += ((0.75 - fly.y) * 30 + rand(-60, 60)) * dt - fly.vy * 1.5 * dt;
  fly.y = clamp(fly.y + fly.vy * dt, 0.22, 1.7);
  let dx = Math.sin(fly.dir), dz = Math.cos(fly.dir), go = w.speed * dt;
  const hit = world.castRayAndGetNormal(look(fly.x, fly.y, fly.z, dx, 0, dz), go + 0.22, true, undefined, undefined, undefined, undefined, isThing);
  if (hit) {
    const b = hit.collider.parent(), wall = b.isFixed() && !b.userData, n = hit.normal, flat = Math.hypot(n.x, n.z);
    let bounce = wall || flat > 0.3 && Math.random() < 0.6;
    if (wall) {
      go = 0;
      if (fly.clang <= 0) { fly.clang = 0.12; event('land', 'metal', fly.x + dx * hit.timeOfImpact, fly.y, fly.z + dz * hit.timeOfImpact, { surface: 'wall', strength: 0.6, dir: { x: dx, y: 0, z: dz }, normal: { x: n.x, y: n.y, z: n.z } }); }
    } else if (fly.cool <= 0) {
      fly.cool = 0.09; seen.clear(); tally.hits = tally.weight = 0;
      eye.x = fly.x; eye.y = fly.y; eye.z = fly.z;
      blow(fly.x - dx * 0.75, fly.y + 0.1, fly.z - dz * 0.75, dx, dz, w.power, w.reach, w.lift);
      if (tally.hits) feel(0, 0.12, 0);
    } else bounce = false;
    if (bounce) {                                             // 鏡射，再加一點亂跳；保證是離開牆的方向
      const nx = flat > 0.01 ? n.x / flat : -dx, nz = flat > 0.01 ? n.z / flat : -dz, k = 2 * (dx * nx + dz * nz);
      dx -= k * nx; dz -= k * nz;
      fly.dir = Math.atan2(dx, dz) + rand(-0.4, 0.4); fly.turn = rand(-3, 3);
      const out = Math.sin(fly.dir) * nx + Math.cos(fly.dir) * nz;
      if (out < 0.2) fly.dir = Math.atan2(dx + nx * 0.5, dz + nz * 0.5);
    }
  }
  dx = Math.sin(fly.dir); dz = Math.cos(fly.dir);
  if (go) go = Math.min(go, Math.max(0, room(fly.x, fly.y, fly.z, dx, 0, dz, go + 0.1) - 0.05));   // 轉了方向，再確認一次前面不是牆
  fly.x += dx * go; fly.z += dz * go; fly.roll += 14 * dt;
  if (fly.smoke <= 0) { fly.smoke = 1 / 70; puff(fly.x - dx * 0.3, fly.y, fly.z - dz * 0.3, -dx * 1.5 + rand(-0.6, 0.6), rand(-0.3, 0.7), -dz * 1.5 + rand(-0.6, 0.6), 0.22, rand(0.7, 1.1), rand(0.5, 0.95), 0.55); if (Math.random() < 0.2) spread(fly.x, fly.z); }
  rocket.position.set(fly.x, fly.y, fly.z);
  rocket.rotation.set(clamp(-fly.vy * 0.12, -0.6, 0.6), fly.dir, fly.roll, 'YXZ');
  if (fly.left > 0) return;
  event('break', 'metal', fly.x, fly.y, fly.z, { strength: 0.6, color: 0xd42a22, spent: true });   // spent：是自己沒氣，不是東西被砸壞，衝分不算分
  for (let i = 0; i < 26; i++) { const a = rand(0, 6.28), v = Math.min(rand(1, 5), Math.max(0, room(fly.x, fly.y, fly.z, Math.cos(a), 0, Math.sin(a), 2) - 0.2) * 3); puff(fly.x, fly.y, fly.z, Math.cos(a) * v, rand(0, 2), Math.sin(a) * v, 0.3, rand(0.8, 1.5), rand(0.6, 1.1), 0.6); }
}

// ---- 抓起來、舉過頭、丟出去 ----
// held 是抓著的家具（breaking 的物件），buddy 是抓著的同事。拿著的家具改成 kinematic、關掉碰撞，放手時還原
let held = null, buddy = null, lifted = 0, groups = 0, clock = 0;
const from = new THREE.Vector3(), turnFrom = new THREE.Quaternion(), turnTo = new THREE.Quaternion(), extraTurn = new THREE.Quaternion(), center = new THREE.Vector3(), SIDE = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0);
// 挑東西：左鍵、E 和亮起來都問 choose()，所以亮的一定就是會拿到的。回傳 { o } 是東西、{ who } 是同事，都沒有就是 null
// 準星指著搆得到的就選那一個；沒指到（或沒有準星，sight 是 null）才從面前挑：hand 是徒手的左鍵，正前方有人就當作要揍他
const REACH = 1.15, SMALL = 0.25, SLACK = 0.035, STICKY = 0.06;  // 手多長｜多小的東西算小｜指小東西時可以偏多少｜準星動不到這麼多就不換（公尺）
const last = { o: null, x: 0, z: 0, px: 0, pz: 0 };           // 上次挑的東西，和那時的準星、人的位置
const back = new THREE.Quaternion(), org = new THREE.Vector3(), way = new THREE.Vector3();
function gapTo({ box: { mid, half } }, p) { return Math.hypot(Math.max(0, Math.abs(mid.x - p.x) - half.x), Math.max(0, Math.abs(mid.z - p.z) - half.z)); }
const within = (o, p, reach = REACH, most = LIST[4].maxMass) => gapTo(o, p) <= reach && o.mass <= most && !o.doom && !o.broken && o.box.mid.y - o.box.half.y <= p.y + 1.9;
function clear({ box: { mid } }, p) {                         // 中間有沒有隔牆
  const y = chest(p), dx = mid.x - p.x, dy = mid.y - y, dz = mid.z - p.z, l = Math.hypot(dx, dy, dz) || 1;
  return room(p.x, y, p.z, dx / l, dy / l, dz / l, l, pilot ? isBarrier : isWall) >= l - 0.15;
}
function sees(who) {                                          // 自動攻擊：中間有沒有隔著牆或門
  const p = player.translation(), dx = who.x - p.x, dz = who.z - p.z, l = Math.hypot(dx, dz) || 1;
  return room(p.x, 1, p.z, dx / l, 0, dz / l, l, isBarrier) >= l - 0.05;
}
function through(c, x, y, z) {                                // org、way 這條線穿過盒子的距離，沒穿過是 Infinity
  const x1 = (c[0] - x - org.x) / way.x, x2 = (c[0] + x - org.x) / way.x, y1 = (c[1] - y - org.y) / way.y, y2 = (c[1] + y - org.y) / way.y, z1 = (c[2] - z - org.z) / way.z, z2 = (c[2] + z - org.z) / way.z;
  const a = Math.max(0, Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2)), b = Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2));
  return a <= b ? a : Infinity;
}
function pointed(p) {                                         // 牆只畫 1.3 公尺高，所以這裡不管鏡頭和東西中間的牆，只看手搆不搆得到
  let o = null, near = Infinity, tiny = null, tinyAt = 0, off = Infinity, loose = null, looseOff = Infinity;
  for (const q of breaking.props) {
    if (!within(q, p)) continue;
    const m = q.mesh.position, { mid, ext } = q;
    back.copy(q.mesh.quaternion).invert();
    org.set(sight.origin.x - m.x, sight.origin.y - m.y, sight.origin.z - m.z).applyQuaternion(back);
    way.copy(sight.direction).applyQuaternion(back);
    const c = [mid.x, mid.y, mid.z], k = q.radius < SMALL ? SLACK : 0, whole = through(c, ext.x + k, ext.y + k, ext.z + k);
    if (whole === Infinity) continue;
    let t = Infinity;
    for (const { c, s } of q.parts) t = Math.min(t, through(c, s[0] / 2, s[1] / 2, s[2] / 2));
    if (t < near) { if (clear(q, p)) { near = t; o = q; } continue; }
    if (t < Infinity) continue;
    const d = pos.copy(mid).sub(org).cross(way).length();     // 沒正中，離中心多遠
    if (k) { if (d < off && clear(q, p)) { off = d; tiny = q; tinyAt = whole; } } else if (d < looseOff && clear(q, p)) { looseOff = d; loose = q; }
  }
  let who = null;
  for (const t of targets) { const hit = t.aimed?.({ sight, origin: p, reach: 1.3 }); if (hit && hit.t < near) { near = hit.t; who = hit.who; } }
  if (who) return { who };
  if (tiny && tinyAt < near + 0.02 && !(o && o.radius < SMALL)) o = tiny;   // 小東西稍微指偏也算，後面是桌子也一樣
  return (o ||= loose) && { o };
}
function choose(hand) {
  const p = player.translation(), f = facing;
  let pick = sight ? pointed(p) : null;
  if (!pick && !(hand && auto)) for (const t of targets) { const who = t.seek?.(hand ? { origin: p, facing: f, reach: 1.25, cone: 0.75 } : { origin: p, facing: f, reach: 1.3, ...pilot && { cone: around(), low: 9, sees } }); if (who) pick = { who }; }
  if (!pick || pilot && pick.who?.rag) { const o = nearest(p); if (o) pick = { o }; }
  if (pick?.o) {                                              // 準星在兩個東西中間抖的時候不要跳來跳去
    const { x, z } = aim ?? { x: p.x + f.x, z: p.z + f.z };
    if (pick.o !== last.o) {
      if (last.o && Math.hypot(x - last.x, z - last.z) < STICKY && Math.hypot(p.x - last.px, p.z - last.pz) < STICKY && within(last.o, p) && clear(last.o, p)) pick.o = last.o;
      else Object.assign(last, { o: pick.o, x, z, px: p.x, pz: p.z });
    }
  } else last.o = null;
  return pick;
}
function nearest(p, reach, most) {                            // 面前搆得到的東西裡挑一個
  const f = facing, cone = pilot ? around() : 0.3;
  let best = null, score = Infinity;
  for (const o of breaking.props) {
    if (!within(o, p, reach, most) || pilot && isDoor(o)) continue;   // 自動攻擊不挑門：走近自己會開，不要先打爛
    const { mid, half } = o.box, dx = mid.x - clamp(mid.x - p.x, -half.x, half.x) - p.x, dz = mid.z - clamp(mid.z - p.z, -half.z, half.z) - p.z, gap = Math.hypot(dx, dz);
    const mx = mid.x - p.x, mz = mid.z - p.z, ahead = gap > 0.05 ? (dx * f.x + dz * f.z) / gap : (mx * f.x + mz * f.z) / (Math.hypot(mx, mz) || 1);
    const s = gap + (1 - ahead) * 0.8 + (o.mass < 2 ? 1 : 0) + (o.anchored ? 0.5 : 0) - Math.sqrt(o.mass) * 0.05 + (aim ? Math.min(1, Math.hypot(mid.x - aim.x, mid.z - aim.z)) * 0.7 : 0) - (o === last.o ? 0.12 : 0);   // 準星旁邊的優先，桌上的小東西和固定的門排後面，上次挑的加一點分
    if (ahead >= cone && s < score && clear(o, p)) { score = s; best = o; }
  }
  return best;
}

// 鍵盤瞄準：沒有準星，出手的時候自己挑面前的目標、轉過去。先挑同事再挑東西，都沒有就照原本的方向
// foe 是現在會被瞄準的同事（拿武器、或手上有東西的時候），腳下畫一個圈
const AUTO = { cone: 0.5, toss: 0.75, ahead: 5 };             // 面前多大的角度（cos）｜丟東西的角度｜沒人可丟的時候丟多遠
let foe = null;
const rangeOf = w => w.kind === 'spray' ? w.range : 0.85 + w.reach * rage.reach;
const diveRange = w => w.dive.rush ? 3.5 : 2.2;               // 在空中還會往前移動，所以遠一點
function person(reach, cone, side) { for (const t of targets) { const who = t.seek?.({ origin: player.translation(), facing, reach, cone: pilot ? around() : cone, side, keep: foe, ...pilot && { low: 1e3, sees } }); if (who) return who; } return null; }
function tossTo(air) { const who = person(air ? AIR.far : 13, AUTO.toss, 2); return pilot && who?.rag ? null : who; }   // 丟向躺著的人打不中，自動攻擊時不挑
function turnTowards(x, z) { const p = player.translation(), dx = x - p.x, dz = z - p.z, l = Math.hypot(dx, dz); if (l > 0.05) facing.set(dx / l, 0, dz / l); }
function prey(reach) {                                        // 現在打得到誰：{ who } 或 { o }。自動攻擊時，躺著的同事排在東西後面
  const who = person(reach, AUTO.cone, 0.5);
  if (who && !(pilot && who.rag)) return { who };
  const o = nearest(player.translation(), reach - 0.2, Infinity);
  return o ? { o } : who && { who };
}
function face(reach) {
  if (!auto) return;
  const { who, o } = prey(reach) ?? {}, p = player.translation();
  if (who) return turnTowards(who.x, who.z);
  if (!o) return;
  const { mid, half } = o.box, x = clamp(p.x, mid.x - half.x, mid.x + half.x), z = clamp(p.z, mid.z - half.z, mid.z + half.z);
  if (Math.hypot(x - p.x, z - p.z) > 0.05) turnTowards(x, z); else turnTowards(mid.x, mid.z);   // 長桌子轉向最近的那一點，不是中心
}
function grab(pick) {
  if (pick?.who) for (const t of targets) if (buddy = t.grab?.({ origin: player.translation(), facing, reach: 1.3, who: pick.who }) || null) { lifted = 0; return true; }
  if (!pick?.o) return false;
  held = pick.o; held.anchored = false; lifted = 0;
  const b = held.body;
  groups = b.collider(0).collisionGroups();
  for (let i = 0; i < b.numColliders(); i++) b.collider(i).setCollisionGroups(0);
  b.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
  from.copy(b.translation()); turnFrom.copy(b.rotation());
  from.add(center.copy(held.mid).applyQuaternion(turnFrom));  // 從物件的中心點算，太高的東西要躺平
  return true;
}
function carry(dt) {
  clock += dt;
  lifted = Math.min(1, lifted + dt / 0.22);
  const p = player.nextTranslation(), yaw = Math.atan2(facing.x, facing.z), k = 1 - (1 - lifted) ** 3, sway = Math.sin(clock * 6.5) * 0.05 + Math.sin(clock * 10.3) * 0.025;
  if (buddy) { if (buddy.held === false) buddy = null; else buddy.carry(p.x, p.y + 1.75, p.z, yaw, sway, lifted, dt); return; }
  if (held.broken) { held = null; return; }                   // 拿在手上碎掉了，剛體已經不在
  const { ext, mid, body } = held, tall = ext.y > 0.62;
  turnTo.setFromAxisAngle(UP, yaw + (ext.z > ext.x && !tall ? Math.PI / 2 : 0));     // 長邊橫著拿
  if (tall) turnTo.multiply(extraTurn.setFromAxisAngle(SIDE, Math.PI / 2));
  turnTo.multiply(extraTurn.setFromAxisAngle(UP, sway * 0.6)).premultiply(extraTurn.setFromAxisAngle(pos.set(facing.x, 0, facing.z), sway));
  quat.slerpQuaternions(turnFrom, turnTo, k);
  center.set(p.x, p.y + 1.74 + (tall ? ext.z : ext.y) + Math.abs(sway) * 0.6, p.z).lerp(from, 1 - k).y += Math.sin(k * Math.PI) * 0.15;
  center.sub(pos.copy(mid).applyQuaternion(quat));
  body.setNextKinematicTranslation(center); body.setNextKinematicRotation(quat);
  body.wakeUp();
}
// 會拿到的那一個亮起來：蓋一層青色（和木頭桌子差最多），外面再描一圈邊。小東西會被準星蓋住，所以邊粗一點
const litFill = new THREE.MeshBasicMaterial({ color: 0x7df3ff, toneMapped: false, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
const litEdge = new THREE.MeshBasicMaterial({ color: 0x00d8ff, toneMapped: false, side: THREE.BackSide }), thick = { value: 0 };
litEdge.onBeforeCompile = s => {                               // 往外撐一圈、再往鏡頭拉一點，貼著桌面的那幾邊才看得到
  s.uniforms.thick = thick;
  s.vertexShader = 'uniform float thick;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normal * thick;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nmvPosition.z += thick * 1.3; gl_Position = projectionMatrix * mvPosition;');
};
const lit = [litFill, litEdge].map(m => { const mesh = new THREE.Mesh(ring.geometry, m); mesh.visible = false; scene.add(mesh); return mesh; });
function drawLit() {
  const o = pick?.o, on = !!o && !o.broken && !held && !buddy;
  if (on) thick.value = o.radius < SMALL ? 0.06 : 0.03;
  for (const m of lit) if (m.visible = on) { m.geometry = o.mesh.geometry; m.position.copy(o.mesh.position); m.quaternion.copy(o.mesh.quaternion); }
}
const foeMarks = [[THREE.LessEqualDepth, 0.95], [THREE.GreaterDepth, 0.45]].map(([depthFunc, opacity]) => {   // 被桌子擋住的部分畫淡一點
  const m = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.48, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x00d8ff, toneMapped: false, transparent: true, opacity, depthWrite: false, depthFunc }));
  m.visible = false; scene.add(m);
  return m;
});
function drawFoe() { for (const m of foeMarks) if (m.visible = !!foe) m.position.set(foe.x, 0.06, foe.z); }
const probe = new RAPIER.Cuboid(1, 1, 1);
function inWall(o, c, q) {
  let hit = false;
  probe.halfExtents.x = o.ext.x; probe.halfExtents.y = o.ext.y; probe.halfExtents.z = o.ext.z;
  world.intersectionsWithShape(c, q, probe, () => !(hit = true), WALLS, undefined, undefined, undefined, isWall);
  return hit;
}
function letGo(speed, air) {                                       // speed 是 0 就只是放下（換武器、視窗失去焦點）
  const p = player.translation(), f = facing;
  if (auto && speed) {                                        // 鍵盤瞄準：丟向面前的同事，沒人就往前丟
    const who = tossTo(air);
    if (who) turnTowards(who.x, who.z);
    aim = who ? { x: who.x, z: who.z } : { x: p.x + f.x * AUTO.ahead, z: p.z + f.z * AUTO.ahead };
  }
  let dx = f.x, dz = f.z, far = 5;
  if (speed && aim) { const l = Math.hypot(aim.x - p.x, aim.z - p.z); if (l > 0.3) { dx = (aim.x - p.x) / l; dz = (aim.z - p.z) / l; far = clamp(l, 2, air ? AIR.far : 13); } }
  const mass = buddy ? buddy.mass || 40 : held.mass, v = speed ? speed * (air ? AIR.speed : 1) * clamp((12 / mass) ** 0.25, 0.65, 1) : 2, t = far / v;
  const drop = 1.7 + p.y, up = -drop / t - world.gravity.y / 2 * t, vel = { x: dx * v, y: speed ? Math.min(up, 6) : 0.5, z: dz * v };
  if (speed && up < -6) { const k = v / Math.hypot(far, drop); vel.x = dx * far * k; vel.y = -drop * k; vel.z = dz * far * k; }   // 目標很近：直直往下砸過去，才不會從頭上飛過
  if (buddy) { const b = buddy; buddy = null; if (b.held !== false) b.throw(vel); return; }
  const o = held;
  held = null;
  if (o.broken) return;
  const b = o.body, c = pos.copy(b.translation());
  quat.copy(b.rotation());
  center.copy(o.mid).applyQuaternion(quat).add(c);
  if (inWall(o, center, quat)) {                              // 卡到旁邊的牆：轉 90 度再丟
    extraTurn.setFromAxisAngle(UP, Math.PI / 2).multiply(quat);
    if (!inWall(o, center, extraTurn)) { quat.copy(extraTurn); c.copy(center).sub(scale.copy(o.mid).applyQuaternion(quat)); }
  }
  const ahead = Math.max(0, Math.min(0.35, room(center.x, 1, center.z, dx, 0, dz, 1.2) - 0.6));
  c.x += dx * ahead; c.z += dz * ahead;
  b.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
  for (let i = 0; i < b.numColliders(); i++) b.collider(i).setCollisionGroups(groups);
  b.setTranslation(c, true); b.setRotation(quat, true);
  b.setLinvel(vel, true); b.setAngvel(speed ? { x: dz * 4, y: rand(-2, 2), z: -dx * 4 } : { x: 0, y: 0, z: 0 }, true);
  o.v.copy(vel); o.tossed = speed > 0;                        // tossed：主角丟的，衝分時輕的東西丟中人也要算
  if (speed) o.hp = Math.min(o.hp, 0.25);                     // 用力丟的，撞到就碎
}

// ---- 輸入和時機 ----
let current = 0, act = LIST[0], swing = -1, side = 1, done = false, combo = 0, load = 0, charging = -1;
let pick = null;                                              // 徒手的左鍵現在會拿到什麼，亮起來的就是它
let left = false, right = false, clicked = false, tapped = false, snatch = false, grip = false, idle = 0;   // grip：抓的鍵還按著，紙屑大戰用來連丟
const empty = () => !!(held || buddy) || current === 3 && fly.left > 0;       // 手上抓著東西、或滅火器飛出去的時候，先用拳頭
const using = () => LIST[empty() ? 4 : current];
function select(i) {
  if (i === current || !LIST[i] || paper) return;             // 紙屑大戰只能丟紙屑
  if ((held || buddy) && player) letGo(0);
  current = i; act = LIST[i]; swing = charging = -1; dive = pick = null; load = sprayTime = 0; clicked = tapped = snatch = false; wait = 0;
  turn = tail = -side * 1.25; pitch = -0.5; pop = 0;
}
function begin(w) {
  if (w.kind === 'fists' && ++combo % 3 === 0) w = w.kick;     // 左拳、右拳、踢
  face(rangeOf(w));
  act = w; swing = 0; done = false; clicked = false; load = 0;
  if (charging < 0) side = -side;
  if (w.swish) swish(w.swish);
  if (w.cue) play(w.cue);
}
// ---- 自動攻擊：玩家只管走路和跳，其他按鍵由 robot() 代替玩家按，後面的流程跟手動完全一樣 ----
// ctx.moving：玩家正在走｜ctx.ready：玩家動過了，還沒動過就不要自己先打起來｜ctx.slam：玩家按了「跳起來砸」，丟出去之後這裡會改回 false
// gap 兩下中間停多久｜still 站多久開始蓄力｜sense 蓄力時，比搆得到再遠幾公尺內有目標就算「附近有」｜carry 有人可丟時拿多久｜hold 沒人可丟時拿多久｜again 丟完隔多久再撿｜spray 射程的幾成內有目標才噴
const PILOT = { gap: 0.1, still: 0.2, sense: 1.5, carry: 0.34, hold: 0.7, again: 0.2, spray: 0.7 };
let pilot = false, still = 0, wait = 0, carried = 0;
const around = () => still > PILOT.still ? -2 : 0;            // 走動時只看前半圈，站著不動就看四面八方（cos）
function robot(dt, w, air, ctx) {
  left = clicked = tapped = snatch = false;
  still = ctx.moving ? 0 : still + dt; wait -= dt;
  if (!ctx.ready) return;
  if (air || dive) { right = charging >= 0; clicked = ctx.slam && !dive; return; }   // 在空中只聽玩家的，蓄到一半的力先留著
  if (held || buddy) {
    carried += dt; right = false;
    if (clicked = carried > (tossTo(false) ? PILOT.carry : PILOT.hold)) wait = PILOT.again;
    return;
  }
  carried = 0;
  if (swing >= 0) return;
  if (w.kind === 'spray') { right = false; left = sprayTime > 0 ? sprayTime <= w.longSpray : !!prey(w.range * PILOT.spray); return; }   // 噴夠久就放手，整支飛出去
  if (current === 4) {                                        // 亮起來的那個就是要撿的；搆得到的都太重拿不動才揮拳
    right = false; snatch = wait <= 0 && !!pick;
    clicked = wait <= 0 && !pick && !!nearest(player.translation(), REACH, Infinity);
  } else {
    const target = !!prey(rangeOf(w));
    if (charging >= 0) right = !(target && (charging >= CHARGE.time || ctx.moving));   // 蓄滿，或是蓄到一半走開、碰到第一個目標，就放
    else { right = still > PILOT.still && !!prey(rangeOf(w) + PILOT.sense); clicked = !right && wait <= 0 && target; }
  }
  if (clicked || charging >= 0 && !right) wait = w.swingTime / rage.speed + PILOT.gap;
}
// ---- 紙屑大戰：只丟紙屑，揮打、蓄力、抓、噴、跳起來砸全部不跑。手上幾顆、怎麼飛在 paper.js ----
const TOSS = { manual: 0.28, auto: 0.6 };                     // 兩顆至少隔幾秒。跳起來到最高點的那一顆不受這個限制
let paper = null, reload = 0, tossed = false;                 // tossed：這一跳已經丟過了
const wad = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0), new THREE.MeshStandardMaterial({ color: 0xfbfaf5, roughness: 0.95, flatShading: true }));
wad.position.set(0, -0.68, 0); wad.visible = false; arms[0].pivot.add(wad);   // 手上拿著一顆：還有沒有得丟，看這裡就知道
function stepPaper(dt, ctx) {
  const { air, rising, ready } = ctx, asked = pilot ? ctx.slam : left || right || clicked || tapped || snatch || grip, origin = player.translation(), reach = paper.reach();
  reload -= dt;
  if (!air) tossed = false;
  if (asked && !pilot) paper.stand();
  foe = sight ? targets[0].aimed({ sight, origin, reach, sees: p => !p.rag })?.who ?? null : targets[0].seek({ origin, facing, reach, cone: pilot ? -2 : AUTO.cone, side: pilot ? 0 : 0.5, keep: foe, sees: paper.target });
  const top = air && !tossed;                                 // 跳起來：等到最高點才丟，不然等於從地上丟
  if (paper.live && (asked && (top ? !rising : !pilot && reload <= 0) || pilot && ready && !asked && !air && foe && paper.ammo && !paper.hiding && reload <= 0)) {
    if (top) tossed = true;
    if (!top || !pilot) reload = TOSS[pilot ? 'auto' : 'manual'];   // 手動的點一下會按著好幾格，最高點丟完也要隔一下，不然一下丟出兩顆
    clicked = tapped = snatch = ctx.slam = false;
    if (foe && !sight) turnTowards(foe.x, foe.z);
    side = -1;                                                // 一律用拿著紙屑的那隻手丟
    if (paper.fling(foe, sight ? aim : null, !sight)) play('throw');
    flail();
  }
  if (swing >= 0 && (swing += dt) >= act.swingTime) swing = -1;
}
function flail() { act = LIST[4]; swing = 0; done = true; side = -side; swish(0.6); }     // 只有動作，不會打到東西：抓空、丟東西
function step(dt, ctx) {
  ({ player, facing, aim = null, sight = null, auto = false, pilot = false, targets = [], boost: rage = rage } = ctx);
  if (paper) return stepPaper(dt, ctx);
  const w = using(), fast = dt * rage.speed, air = !!ctx.air;
  if (pilot) robot(dt, w, air, ctx);
  if (air && !dive && !held && !buddy && (swing < 0 || done) && (charging >= 0 ? clicked || !right : clicked || left && w.kind !== 'spray')) startDive(w, clamp(charging / CHARGE.time));   // 在空中出手
  if (dive) stepDive(dt, air, ctx.rising);
  else if (held || buddy) {
    carry(dt);
    if ((held || buddy) && lifted === 1 && (clicked || tapped || snatch)) { letGo(LIST[4].throwSpeed, air); if (current === 4) left = false; clicked = tapped = snatch = ctx.slam = false; pop = 0; flail(); play('throw'); feel(0, 0.2, 0.3); }
  } else if (snatch && swing < 0 && charging < 0) {           // 抓：拿著哪一把都能抓，丟出去之後換回來
    snatch = clicked = tapped = false; sprayTime = 0;
    if (grab(choose(false))) play('pickup'); else flail();
  } else if (w.kind === 'spray') {
    charging = -1;                                            // 滅火器飛出去時用拳頭蓄的力，新的一罐回來就不算
    if (tapped || !left && sprayTime > w.longSpray) launch();
    else if (left || clicked) { if (!sprayTime) face(rangeOf(w)); spray(w, dt); }
    else sprayTime = 0;
    clicked = tapped = false;
  } else if (swing < 0) {                                     // 揮到一半的點擊會留到下一下
    if (clicked && pick?.o && !pick.o.broken && grab(pick)) { clicked = tapped = false; play('pickup'); }   // 徒手的左鍵：先拿東西，眼前是人或沒東西可拿才揮拳
    else if (charging >= 0) {
      charging += fast;
      play('charge');
      if (!right) { const k = clamp(charging / CHARGE.time); begin(w); load = k; swing = w.hitAt * 0.45; charging = -1; tapped = false; }
    } else if (right || tapped) { charging = 0; side = -side; }
    else if (left || clicked) begin(w);
  }
  if (swing >= 0) {
    swing += fast;
    if (!done && swing >= act.hitAt) { done = true; swing = act.hitAt; land(); }      // 停頓的那一刻，剛好在打中的位置
    if (swing >= act.swingTime) { swing = -1; load = 0; }
  }
  pick = current === 4 && !air && !dive && !held && !buddy && charging < 0 ? choose(!pilot) : null;   // 排在出手後面：按下去拿到的就是畫面上正亮著的那個
  foe = !auto ? null : held || buddy ? tossTo(air) : current === 4 ? pilot && pick?.who || null : pilot ? prey(rangeOf(LIST[current]))?.who ?? null : person(rangeOf(LIST[current]), AUTO.cone, 0.5);
  idle = swing >= 0 ? 0 : idle + dt;
  if (idle > 1.2 && keysLeft.count < KEYS) { keysLeft.count++; idle = 1.15; }
  const flying = fly.left > 0;
  stepRocket(dt); stepFlock(caps, dt); stepFlock(blobs, dt); stepFoam(dt); stepMist(dt);
  if (flying && fly.left <= 0) pop = 0;                       // 新的一罐出現在手上
  if (fly.left > 0) play('extinguisher', fly); else if (sprayTime > 0 && !dive) play('extinguisher');       // 持續的聲音：每格叫一次，停了就自己收掉
  if (ringAge < 1) { ringAge = Math.min(1, ringAge + dt / 0.32); const r = ringSize * (1 - (1 - ringAge) ** 2.2); ring.scale.set(r, 1, r); ring.material.opacity = 0.85 * (1 - ringAge); }
  ring.visible = ringAge < 1;
}

// ---- 姿勢。0 是正前方，打中的那一刻剛好在 0 ----
let turn = -1.25, tail = -1.25, pitch = -0.5, lunge = 0, pop = 1, beat = 0, arc = 1.95;
const out = { torso: 0, lean: 0, hop: 0, lunge: 0, legs: [0, 0] };
const pitchAt = a => 0.18 - 0.5 * clamp(0.5 + a * side / (2 * arc));       // 從高處往低處掃
function sweep(w, dt) {                                       // 橫掃：先往後拉一點，很快掃到另一側，最後慢慢收住
  const h = act.hitAt, run = h * 0.55, ease = near(40, dt);
  arc = w.arc * (1 + 0.3 * load);
  if (charging >= 0) { turn += (side * (arc + 0.4) - turn) * near(16, dt); pitch += (-0.15 - pitch) * near(16, dt); tail = turn; }
  else if (swing < 0) { turn += (-side * 1.25 - turn) * near(7, dt); pitch += (-0.55 - pitch) * near(7, dt); }      // 沒在揮：慢慢扛回肩上
  else if (swing < h - run) { turn += (side * arc - turn) * ease; pitch += (pitchAt(turn) - pitch) * ease; tail = turn; }
  else { const t = (swing - h) / run; turn = -side * arc * (t < 0 ? t : 1 - Math.exp(-t * 1.9)); pitch = pitchAt(turn); }   // t：-1 起手、0 打中、之後是收尾
  tail += (turn - tail) * near(13, dt);
  hands.rotation.set(pitch, turn, 0);
  out.torso = turn * 0.35;
}
const DOWN = 0.54, OVERHEAD = -2.55;                           // 鐵鎚的角度：槌到地板、舉到背後
function slam(dt) {
  const h = act.hitAt, wind = h * 0.66;
  if (charging >= 0 || swing >= 0 && swing < wind) { pitch += (OVERHEAD - pitch) * near(13, dt); turn += (0 - turn) * near(16, dt); tail = pitch; }
  else if (swing < 0 || swing > h + 0.22) { pitch += (-0.75 - pitch) * near(8, dt); turn += (0.75 - turn) * near(8, dt); }
  else { turn = 0; pitch = OVERHEAD + (DOWN - OVERHEAD) * Math.min(1, (swing - wind) / (h - wind)) ** 2; }
  tail += (pitch - tail) * near(11, dt);
  hands.rotation.set(pitch, turn, 0);
  out.torso = turn * 0.3;
  out.lean = clamp((pitch + 0.9) * 0.22, -0.3, 0.35);
  out.hop = swing >= 0 && swing < h ? Math.sin(Math.PI * swing / h) * (0.2 + 0.2 * load) : 0;
}
function chop(dt) {                                           // 跳躍攻擊：舉到背後，整個人往下劈，落地停在槌到地板的位置
  const down = dive.phase === 'down', rest = dive.phase === 'rest';
  pitch = rest ? DOWN : pitch + ((down ? -0.5 : OVERHEAD) - pitch) * near(down ? 14 : 20, dt);
  turn += (0 - turn) * near(24, dt);
  tail += (pitch - tail) * near(rest ? 9 : 5, dt);
  if (!down && !rest) tail = pitch;
  hands.rotation.set(pitch, turn, 0);
  out.torso = turn * 0.3;
  out.lean = rest ? 0.5 : down ? 0.3 : -0.3;
}
function drawTrail(on, now, back, vertical, near, far) {
  const span = Math.min(1, Math.abs(now - back) / 0.9);
  trail.visible = on && span > 0.05;
  if (!trail.visible) return;
  const p = trail.geometry.attributes.position, col = trail.geometry.attributes.color;
  for (let i = 0; i <= TRAIL; i++) {
    const k = i / TRAIL, a = now + (back - now) * k, q = vertical ? a : pitchAt(a), c = Math.cos(q), s = vertical ? 0 : a, fade = span * (1 - k);
    for (let j = 0; j < 2; j++) {
      const r = j ? far : near;
      p.setXYZ(i * 2 + j, Math.sin(s) * c * r, -Math.sin(q) * r, Math.cos(s) * c * r);
      col.setXYZW(i * 2 + j, 1, 1 - 0.25 * load, 1 - 0.7 * load, fade * (j ? 1 : 0.35));      // 蓄力的一擊殘影偏金色
    }
  }
  p.needsUpdate = col.needsUpdate = true;
}
function pose(dt) {                                           // dt：停頓時是 0，慢動作時變小
  const w = using(), swinging = swing >= 0;
  beat += dt; pop = Math.min(1, pop + dt / 0.16);
  out.lean = out.hop = 0;
  models.forEach((g, i) => { g.visible = i === current && !empty(); if (g.visible) g.scale.setScalar(0.55 + 0.45 * pop + Math.sin(pop * Math.PI) * 0.15); });
  if (dive && w.kind !== 'fists') chop(dt); else if (w.kind === 'sweep') sweep(w, dt); else if (w.kind === 'slam') slam(dt);
  const goal = swinging && swing < act.swingTime * 0.65 ? 1 : 0;           // 出手的時候往前踏一步再收回來
  lunge += (goal - lunge) * near(goal ? 26 : 12, dt);
  for (let i = 0; i < 2; i++) out.legs[i] = lunge * (i === (side > 0 ? 0 : 1) ? -0.55 : 0.45);

  const bare = w.kind === 'fists', reach = bare && swinging ? Math.sin(Math.PI * clamp(swing < act.hitAt ? swing / act.hitAt / 2 : 0.5 + (swing - act.hitAt) / (act.swingTime - act.hitAt) / 2)) : 0;
  const kicking = act === LIST[4].kick && reach > 0, up = held || buddy, hit = side > 0 ? 0 : 1;
  for (let i = 0; i < 2; i++) {
    const { pivot, x, fist } = arms[i];
    fist.visible = bare;
    if (!bare) { pivot.rotation.set(-Math.PI / 2, 0, -x * 2); pivot.position.z = 0.08; continue; }         // 兩手往中間握住
    const ease = near(up ? 18 : 30, dt), jab = kicking || i !== hit ? 0 : reach;
    pivot.rotation.x += ((up ? -3 : -1.15 - 0.45 * jab) - pivot.rotation.x) * (jab ? 1 : ease);
    pivot.rotation.z += ((up ? x * 0.9 : -x * (0.4 + 0.5 * jab)) - pivot.rotation.z) * ease;
    pivot.position.z = 0.08 + 0.36 * jab;
  }
  if (bare) {
    hands.rotation.set(0, 0, 0);
    out.torso = kicking ? 0 : (hit ? -1 : 1) * reach * 0.5 * (up ? 0 : 1);
    if (kicking) { out.legs[hit] = -1.6 * reach; out.legs[1 - hit] = 0.15; out.lean = -0.25 * reach; }
  } else if (w.kind === 'spray' && !dive) {
    const on = sprayTime > 0;                                 // 噴的時候後座力抖抖抖
    hands.rotation.set((on ? 0.03 : -0.25) + (on ? Math.sin(beat * 71) * 0.025 : 0), on ? Math.sin(beat * 53) * 0.03 : 0.35, 0);
    out.torso = 0; out.lean = on ? -0.08 : 0;
  }
  if (dive) {
    const rest = dive.phase === 'rest', kick = bare && (dive.phase === 'down' || rest);
    out.legs[hit] = kick ? -1.55 : rest ? -0.75 : -1.1; out.legs[1 - hit] = kick ? 0.5 : rest ? 0.55 : 0.75;
    if (bare) { out.lean = kick ? -0.5 : 0.25; out.torso = 0; }
  }
  // 蓄力：越來越亮、越抖越兇
  const c = charging >= 0 ? clamp(charging / CHARGE.time) : load && (dive ? dive.phase !== 'rest' : swinging && !done) ? load : 0, flash = c === 1 ? 0.8 + 0.2 * Math.sin(beat * 40) : c;
  if (charging >= 0) { hands.rotation.x += Math.sin(beat * 83) * 0.05 * c; hands.rotation.y += Math.sin(beat * 67) * 0.05 * c; out.legs[0] -= 0.25 * c; out.legs[1] += 0.25 * c; }
  glow.visible = c > 0.05;
  if (glow.visible) { glow.position.z = w.kind === 'slam' ? 1.55 : 1.2; glow.scale.setScalar(0.5 + 1.3 * flash); glow.material.opacity = 0.75 * flash; }
  if (glowing[current].lit || c) { for (const m of glowing[current]) m.emissive.setRGB(0.85 * flash, 0.32 * flash, 0.02 * flash); glowing[current].lit = c > 0; }

  wad.visible = !!paper?.ammo && !(swinging && swing > act.hitAt * 0.5);
  drawLit(); drawFoe();
  if (dive && !bare) drawTrail(true, pitch, tail, true, current === 1 ? 1.1 : 0.7, current === 1 ? 1.75 : 1.5);
  else if (w.kind === 'slam') drawTrail(swinging, pitch, tail, true, 1.1, 1.75);
  else if (w.kind === 'sweep') drawTrail(swinging, turn, tail, false, current ? 0.6 : 0.75, current ? 1.45 : 1.62);
  else trail.visible = false;
  out.lunge = lunge * 0.16;
  return out;
}

return {
  list: LIST, rig, arms, select, step, pose, litter,
  next(n) { select((current + Math.sign(n) + LIST.length) % LIST.length); },
  press(button) { if (button === 0) left = clicked = true; else if (button === 2) right = tapped = true; },
  release(button) { if (button === 0) left = false; else if (button === 2) right = false; },
  bare(rules) { select(4); paper = rules; },                  // 紙屑大戰開始：換成徒手，之後不能換。rules 是 paper.js 的 api
  snatch() { snatch = grip = true; },                         // 抓起來；手上已經有東西就丟出去
  loose() { grip = false; },
  cancel() { left = right = clicked = tapped = snatch = grip = false; charging = -1; sprayTime = 0; dive = pick = foe = null; },        // 暫停、視窗失去焦點時叫
  get dive() { return dive; },                                // 跳躍攻擊進行到哪裡，沒有就是 null
  get current() { return current; },
  get charge() { return charging >= 0 ? clamp(charging / CHARGE.time) : 0; },
  get holding() { return held || buddy; },
  get busy() { return swing >= 0 || charging >= 0 || !!dive || sprayTime > 0; },   // 正在出手：鍵盤瞄準時先不要轉身
  get striking() { return swing >= 0 || !!dive; },            // 只算揮出去的那一下：自動攻擊時，蓄力和噴的時候照樣跟著走路轉身
  get fighting() { return !!dive || !pilot && (swing >= 0 || charging >= 0 || (left || right) && using().kind !== 'spray'); },   // 正在揮或蓄力：走近的門先不要開。自動攻擊一直在揮，所以只算玩家自己按的跳起來砸
  get foe() { return foe; },                                  // 鍵盤瞄準時會打到、會丟中的同事
  get pick() { return pick; },                                // 徒手的左鍵會拿到的（o）或會揍的（who）
  stats: () => ({ caps: caps.mesh.count, blobs: blobs.items.filter(b => b.on).length, foam: foam.items.filter(b => b.on).length, mist: mistCount, rocket: Math.max(0, fly.left), rocketAt: { x: fly.x, y: fly.y, z: fly.z }, swing, pitch, turn, load }),
};
}
