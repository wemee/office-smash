// 辦公室佈局與家具。index.html（草稿）和 game.html（遊戲）共用這一份，位置只改這裡。
// 用一般 <script> 載入，不是 module：這樣直接點兩下 html 檔（file://）也能開。
//
// 座標：單位公尺，x 往右、z 往下，方向和 Excel 簡圖一致。z = 0 是 #ANALYTICS3 的門所在的那面牆。
// 位置由多張照片交叉推算（IMG_2595～2597、2608、2626、2628；辦公室外面是 IMG_2635～2644），尺寸是估的，不是量的。
//
// 三種東西：
//   wall / block / gate → 固定不動，會擋人（onSolid）
//   panel              → 貼在牆上的裝飾，沒有碰撞
//   prop 及其包裝       → 可以被打飛的物件（onProp）；anchored = 被打到之前固定不動（門、玻璃、白板、隔屏）
//                        kind = 材質（決定怎麼碎、什麼聲音），fx = 打破時噴出來的東西
//   chair              → 另外用 onSeat 報出座位，給 people.js 派人坐
// 桌上和地上的小東西用固定種子的亂數擺，每次載入都一樣。
// shadow：陰影貼圖多大，手機用小一點的
function buildOffice(THREE, scene, { onSolid = () => {}, onProp = () => {}, onSeat = () => {}, onLabel = () => {}, shadow = 4096 } = {}) {
const H = 1.3;          // 牆的顯示高度（切矮）
const T = 0.12;         // 牆厚
const FADED = 0.3;      // 人走到牆後面時，牆面最淡留幾成（0 = 全空，1 = 不淡出）
const FADED_RIM = 0.7;  // 同上，牆頂那條邊線留幾成。要比牆面濃，靠它看出牆在哪、多高
const RIM = 0.05;       // 邊線除了頂面，側面再往下幾公尺
const C = { wall: 0xf7f5f0, cap: 0x5d6670, wood: 0xc98a55, black: 0x2a2d31, white: 0xffffff, glass: 0x9fc9d8,
            oak: 0xdcbf98, grey: 0x9aa0a3, sky: 0x7fb7dd, yellow: 0xf0d43a, red: 0xb3202a };

let seed = 20260;                                             // 固定種子的亂數：同一份佈置每次都一樣
const rnd = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const between = (a, b) => a + (b - a) * rnd();
const pick = list => list[Math.floor(rnd() * list.length)];

scene.background = new THREE.Color(0xe4e2dd);
scene.add(new THREE.HemisphereLight(0xfffbf4, 0xd2c9bd, 1.75));
const sun = new THREE.DirectionalLight(0xffefda, 2.3);
sun.target.position.set(6.5, 0, -7);
sun.position.set(-7.3, 26, 3.1);
sun.castShadow = true;
sun.shadow.mapSize.set(shadow, shadow);
Object.assign(sun.shadow.camera, { left: -23, right: 20, top: 19, bottom: -20, near: 3, far: 60 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const mats = new Map();
const mat = (color, opacity = 1) => {
  const key = color + '/' + opacity;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.85, transparent: opacity < 1, opacity }));
  return mats.get(key);
};
const propMats = new Map();                                   // 物件的顏色寫在頂點上，所以同透明度共用一個材質
const propMat = opacity => {
  if (!propMats.has(opacity)) propMats.set(opacity, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, transparent: opacity < 1, opacity }));
  return propMats.get(opacity);
};

// 靠鏡頭那一側的牆會擋住人和櫃子：人走近時，那一段用網點淡出，但不會全空，不然會以為那裡沒有牆、走得過去。
// 底部 20 公分照常畫，牆面留 FADED，牆頂邊線留 FADED_RIM。前後兩面牆用同一組網點，疊在一起也不會變濃。只影響畫面，碰撞不變
// 柱子不淡出：它擋不了多少，而且被打的時候要看得到裂痕
const pillars = [], cutaway = { hero: { value: new THREE.Vector3(0, 0, 999) }, get glsl() { return `
uniform vec3 uHero;
bool cutWall(vec3 p) {
  ${pillars.map(([x1, z1, x2, z2]) => `if (p.x > ${(x1 - 0.03).toFixed(2)} && p.x < ${(x2 + 0.03).toFixed(2)} && p.z > ${(z1 - 0.03).toFixed(2)} && p.z < ${(z2 + 0.03).toFixed(2)}) return false;`).join('\n  ')}
  float k = smoothstep(0.1, 0.3, p.z - uHero.z) * (1.0 - smoothstep(1.9, 2.7, distance(p.xz, uHero.xz))) * step(0.2, p.y);
  k *= 1.0 - (p.y > ${(H - RIM).toFixed(3)} ? ${FADED_RIM.toFixed(3)} : ${FADED.toFixed(3)});
  return k > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
}`; } };
function seeThrough(material) {
  material.onBeforeCompile = s => {
    s.uniforms.uHero = cutaway.hero;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;' + cutaway.glsl)
      .replace('#include <clipping_planes_fragment>', 'if (cutWall(vAt)) discard;');
  };
  return material;
}

// 一堆方塊合成一個幾何：[x, y底部, z, 寬, 高, 深, 顏色, 旋轉, 頂面顏色]
function boxes(list) {
  const pos = [], nor = [], col = [], idx = [], c = new THREE.Color();
  for (const [x, y, z, w, h, d, color, rot = 0, cap = color] of list) {
    const g = new THREE.BoxGeometry(w, h, d).rotateY(rot).translate(x, y + h / 2, z), base = pos.length / 3;
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    for (let i = 0; i < 24; i++) { c.set(i >= 8 && i < 12 ? cap : color); col.push(c.r, c.g, c.b); }   // 第 8～11 個頂點是頂面
    for (const i of g.index.array) idx.push(base + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---- 固定的東西 ----
const fixed = [], skirting = [];                              // 牆和踢腳板最後各合成一個 mesh，省 draw call
const wallMat = seeThrough(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })), capMat = seeThrough(new THREE.MeshStandardMaterial({ color: C.cap, roughness: 0.85 }));
function solid(x, z, w, d, rot, side) {
  if (side) {                                                 // 有圖案的牆自己一個 mesh，圖案照長度裁切，不壓扁
    const g = new THREE.BoxGeometry(w, H, d), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * w / 2.97);
    const m = new THREE.Mesh(g, [side, side, capMat, side, side, side]);
    m.position.set(x, H / 2, z);
    m.rotation.y = rot;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  } else fixed.push([x, 0, z, w, H, d, C.wall, rot, C.cap]);
  skirting.push([x, 0, z, w + 0.024, 0.09, d + 0.024, 0xb98a4e, rot]);
  onSolid({ x, z, w, d, rot });
}
const line = (x1, z1, x2, z2) => ({ x: (x1 + x2) / 2, z: (z1 + z2) / 2, len: Math.hypot(x2 - x1, z2 - z1), rot: -Math.atan2(z2 - z1, x2 - x1) });
function wall(x1, z1, x2, z2, { side } = {}) {
  const l = line(x1, z1, x2, z2);
  solid(l.x, l.z, l.len + T, T, l.rot, side);
}
function block(x1, z1, x2, z2) { if (Math.min(x2 - x1, z2 - z1) > 0.3) pillars.push([x1, z1, x2, z2]); solid((x1 + x2) / 2, (z1 + z2) / 2, x2 - x1, z2 - z1, 0); }
function panel(x1, z1, x2, z2, color, { y = 0, h = H + 0.004, t = 0.05, opacity = 1, material } = {}) {
  const l = line(x1, z1, x2, z2);
  if (opacity === 1 && !material) { fixed.push([l.x, y, l.z, l.len, h, t, color, l.rot]); return; }
  const m = new THREE.Mesh(new THREE.BoxGeometry(l.len, h, t), material ?? mat(color, opacity));
  m.position.set(l.x, y + h / 2, l.z);
  m.rotation.y = l.rot;
  m.receiveShadow = true;
  scene.add(m);
}
function merge(list, cast) {
  const m = new THREE.Mesh(boxes(list), wallMat);
  m.castShadow = cast;
  m.receiveShadow = true;
  scene.add(m);
}
function gate(x1, z1, x2, z2, color, opts) {                  // 看得到但進不去的門
  panel(x1, z1, x2, z2, color, opts);
  const l = line(x1, z1, x2, z2);
  onSolid({ x: l.x, z: l.z, w: l.len + T, d: T, rot: l.rot });
}
// 木地板：每排寬 20 公分、錯開接縫；磁磚：30 × 60 公分。圖是接近白色的明暗，顏色由各房間自己乘上去
const planks = canvasTexture(1200, 1200, g => {
  for (let row = 0; row < 24; row++) {
    const shift = Math.floor(rnd() * 400), y = row * 50;
    for (let i = -1; i < 3; i++) {
      const x = i * 400 + shift, l = 84 + ((row * 7 + (i + 3) % 3 * 5) % 11) * 1.1;
      g.fillStyle = `hsl(34 18% ${l}%)`; g.fillRect(x, y, 400, 50);
      g.fillStyle = 'rgba(70,45,20,.42)'; g.fillRect(x, y, 2, 50);
    }
    for (let k = 0; k < 34; k++) {                            // 木紋
      g.fillStyle = `rgba(110,75,40,${between(0.03, 0.13)})`;
      const w = between(80, 420), x = between(0, 1200);
      const gy = y + between(2, 47), gh = between(1, 2.4);
      g.fillRect(x, gy, w, gh); g.fillRect(x - 1200, gy, w, gh);
    }
    g.fillStyle = 'rgba(70,45,20,.38)'; g.fillRect(0, y, 1200, 2);
  }
});
planks.repeat.set(1 / 4.8, 1 / 4.8);
const tiles = canvasTexture(512, 512, g => {
  g.fillStyle = '#b9b9b6'; g.fillRect(0, 0, 512, 512);
  for (let r = 0; r < 4; r++) for (let i = -1; i < 2; i++) {
    const l = between(72, 92);
    g.fillStyle = `hsl(210 4% ${l}%)`; g.fillRect(i * 256 + (r % 2) * 128 + 3, r * 128 + 3, 250, 122);
  }
});
tiles.repeat.set(1 / 1.2, 1 / 1.2);
function floor(points, color, map = planks, turn = 0) {
  if (turn) { map = map.clone(); map.rotation = turn; }
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color, map, roughness: 0.7 }));   // uv 就是公尺
  m.rotation.x = -Math.PI / 2;
  m.receiveShadow = true;
  scene.add(m);
}
const vinyl = canvasTexture(512, 512, g => {                  // 走道的塑膠地磚：30 公分見方
  for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) { g.fillStyle = `hsl(42 12% ${84 + (r * 5 + i * 3) % 4 * 1.6}%)`; g.fillRect(i * 128, r * 128, 128, 128); }
  for (let i = 0; i < 700; i++) { g.fillStyle = i % 2 ? 'rgba(90,75,55,.16)' : 'rgba(255,255,255,.3)'; g.fillRect((i * 197) % 512, (i * 331) % 512, 7, 2); }
  g.fillStyle = 'rgba(60,52,42,.55)';
  for (let i = 0; i < 4; i++) { g.fillRect(i * 128, 0, 2, 512); g.fillRect(0, i * 128, 512, 2); }
});
vinyl.repeat.set(1 / 1.2, 1 / 1.2);
const rect = (x1, z1, x2, z2) => [[x1, z1], [x2, z1], [x2, z2], [x1, z2]];

// ---- 可以打飛的東西 ----
// parts：[x, y底部, z, 寬, 高, 深, 顏色]，相對於物件原點。hull：碰撞用的簡化外形，省略就用 parts。
function prop(x, y, z, parts, { rot = 0, mass = 10, anchored = false, opacity = 1, hull = parts, kind = 'plastic', fx = [], locked = false, exit = false } = {}) {
  const m = new THREE.Mesh(boxes(parts), propMat(opacity));
  m.position.set(x, y, z);
  m.rotation.y = rot;
  m.castShadow = opacity === 1 && hull.some(p => Math.max(p[3], p[4], p[5]) > 0.12);   // 太小的東西不投影，省效能
  m.receiveShadow = true;
  scene.add(m);
  onProp({ mesh: m, parts, hull, mass, anchored, opacity, kind, fx, locked, exit });
}
const thing = (x, y, z, w, h, d, color, opts) => prop(x, y, z, [[0, 0, 0, w, h, d, color]], opts);
const cuboid = (w, h, d) => [[0, 0, 0, w, h, d]];
function pane(x1, z1, x2, z2, color, { y = 0, h = H, t = 0.05, opacity = 1, mass = 12, max = 1.3, kind = 'glass', fx = [], locked = false, exit = false } = {}) {   // 立著的薄片，太長就切成幾片。locked：鎖住的門，走近不會開，打爛才能走。exit：通到外面的門，紙屑大戰時會鎖起來
  const l = line(x1, z1, x2, z2), n = Math.ceil(l.len / max);
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n;
    thing(x1 + (x2 - x1) * k, y, z1 + (z2 - z1) * k, l.len / n - 0.01, h, t, color, { rot: l.rot, mass, opacity, anchored: true, kind, fx, locked, exit });
  }
}
const board = { kind: 'wood', fx: ['dust'] };                 // 白板、隔屏、木門
const glass = (x1, z1, x2, z2) => pane(x1, z1, x2, z2, C.glass, { opacity: 0.45, mass: 14 });
const partition = (x1, z1, x2, z2) => pane(x1, z1, x2, z2, C.oak, { h: 1.15, t: 0.05, mass: 14, ...board });

// ---- 小東西：每個函式回傳 [kind, fx, 重量, 碰撞外形, parts]，顏色每次隨機 ----
const BRIGHT = [0xd8483e, 0xf2a83b, 0xf3d24b, 0x4fa36b, 0x3f8fc4, 0x7a5fb5, 0xe58fa8, 0x2f8f8a, 0xf4f1ea, 0x34506e];
const PALE = [0xf4f1ea, 0xe9e4d8, 0xdfe6ea, 0xf1dfe2];
const mug = (c = pick(BRIGHT)) => ['ceramic', ['water'], 0.4, cuboid(0.09, 0.1, 0.09),
  [[0, 0, 0, 0.09, 0.1, 0.09, c], [0.055, 0.025, 0, 0.022, 0.055, 0.02, c], [0, 0.1, 0, 0.068, 0.002, 0.068, 0x4a2c1a]]];
const tumbler = (c = pick(BRIGHT)) => ['metal', ['water'], 0.6, cuboid(0.08, 0.21, 0.08),
  [[0, 0, 0, 0.08, 0.17, 0.08, c], [0, 0.17, 0, 0.07, 0.04, 0.07, 0x33383d], [0.015, 0.21, 0, 0.01, 0.05, 0.01, 0xffffff]]];
const phone = (c = pick([0xe9ecee, 0xe9ecee, 0x3a3f45])) => ['plastic', ['sparks'], 0.9, cuboid(0.17, 0.07, 0.2),
  [[0, 0, 0, 0.17, 0.045, 0.2, c], [-0.055, 0.045, 0, 0.045, 0.03, 0.19, c === 0x3a3f45 ? 0x24282c : 0xc6cbd0], [0.03, 0.045, -0.06, 0.08, 0.005, 0.045, 0x8fc4e0], [0.03, 0.045, 0.03, 0.08, 0.005, 0.09, 0x6b7278]]];
const papers = () => {
  const n = 1 + Math.floor(rnd() * 4), h = 0.022, parts = [];
  for (let i = 0; i < n; i++) parts.push([between(-0.006, 0.006), i * h, between(-0.008, 0.008), 0.19, h, 0.26, i === n - 1 || rnd() < 0.6 ? 0xfbfaf5 : pick(BRIGHT)]);
  parts.push([0, n * h, 0, 0.13, 0.001, 0.19, 0xdfe0dc]);
  return ['paper', ['paper'], 0.5 * n, cuboid(0.2, n * h, 0.27), parts];
};
const books = () => {
  const n = 2 + Math.floor(rnd() * 4), parts = [];
  for (let i = 0; i < n; i++) parts.push([between(-0.008, 0.008), i * 0.034, between(-0.008, 0.008), 0.17, 0.033, 0.23, pick(BRIGHT)]);
  return ['paper', ['paper'], 0.45 * n, cuboid(0.185, n * 0.034, 0.24), parts];
};
const figurine = () => {
  const c = pick(BRIGHT), hair = pick([0x2a2d31, 0xd9a441, 0xe58fa8, 0x6db6d8, 0x8a4b2f]);
  return ['plastic', [], 0.2, cuboid(0.08, 0.19, 0.08),
    [[0, 0, 0, 0.08, 0.012, 0.08, 0x2a2d31], [0, 0.012, 0, 0.045, 0.085, 0.035, c], [0, 0.097, 0, 0.062, 0.055, 0.055, 0xf3cfae], [0, 0.145, -0.006, 0.072, 0.045, 0.066, hair]]];
};
const pens = () => ['plastic', [], 0.3, cuboid(0.075, 0.1, 0.075),
  [[0, 0, 0, 0.075, 0.1, 0.075, pick(BRIGHT)], [-0.018, 0.1, 0.01, 0.01, 0.06, 0.01, 0xd8483e], [0.015, 0.1, -0.012, 0.01, 0.07, 0.01, 0x3f8fc4], [0.01, 0.1, 0.02, 0.01, 0.05, 0.01, 0xf3d24b]]];
const lamp = (c = pick([0x2a2d31, 0xf4f1ea, 0xd8483e, 0x3f8fc4])) => ['metal', ['sparks'], 1.2, [[0, 0, 0, 0.15, 0.03, 0.15], [0, 0.03, -0.04, 0.025, 0.32, 0.025], [0, 0.35, 0.01, 0.15, 0.045, 0.13]],
  [[0, 0, 0, 0.15, 0.03, 0.15, c], [0, 0.03, -0.04, 0.025, 0.32, 0.025, C.grey], [0, 0.35, 0.01, 0.15, 0.045, 0.13, c], [0, 0.344, 0.01, 0.12, 0.006, 0.1, 0xfff2c0]]];
const LEAF = [0x3f8a3c, 0x57a24a, 0x2f7040, 0x78b255];
const pot = () => ['plant', ['leaves', 'dust'], 0.8, [[0, 0, 0, 0.11, 0.1, 0.11], [0, 0.1, 0, 0.1, 0.1, 0.1]],
  [[0, 0, 0, 0.11, 0.1, 0.11, pick([0xc7683d, 0xf4f1ea, 0x5f8f88])], [0, 0.1, 0, 0.09, 0.006, 0.09, 0x4a3423],
   ...[0, 1, 2, 3, 4].map(i => [Math.sin(i * 2.5) * 0.035, 0.105, Math.cos(i * 2.5) * 0.035, 0.045, between(0.06, 0.13), 0.045, pick(LEAF)])]];
const tissue = (c = pick([0x7a5fb5, 0xf4f1ea, 0x8fc4e0, 0xf3d24b])) => ['paper', ['paper'], 0.3, cuboid(0.2, 0.09, 0.11),
  [[0, 0, 0, 0.2, 0.09, 0.11, c], [0, 0.03, 0, 0.202, 0.025, 0.112, 0xffffff], [0, 0.09, 0, 0.07, 0.05, 0.03, 0xffffff]]];
const plush = () => {
  const c = pick([0xe58fa8, 0xf4f1ea, 0xc79a6b, 0x9aa7b5, 0xf3d24b]);
  return ['soft', ['dust'], 0.3, cuboid(0.14, 0.23, 0.12),
    [[0, 0, 0, 0.14, 0.11, 0.12, c], [0, 0.11, 0, 0.12, 0.1, 0.11, c], [-0.04, 0.21, 0, 0.03, 0.04, 0.03, c], [0.04, 0.21, 0, 0.03, 0.04, 0.03, c],
     [-0.028, 0.16, 0.056, 0.014, 0.018, 0.003, 0x222222], [0.028, 0.16, 0.056, 0.014, 0.018, 0.003, 0x222222]]];
};
const tray = () => ['plastic', ['paper'], 2, cuboid(0.22, 0.26, 0.27),
  [[0, 0, 0, 0.22, 0.26, 0.27, 0xf2f3f3], ...[0, 1, 2, 3].map(i => [0, 0.055 + i * 0.062, 0.135, 0.19, 0.008, 0.003, 0x8b9299]), [0, 0.26, 0, 0.18, 0.012, 0.24, pick(PALE)]]];
const SCREEN = [0x1c3d63, 0x23303d, 0x2c6f8f, 0x3c2f5e, 0xdfe9f2];
const laptop = (c = pick([0x3a3d42, 0xb9bec3, 0x3a3d42])) => ['screen', ['sparks'], 1.6, [[0, 0, 0, 0.33, 0.018, 0.23], [0, 0.018, -0.108, 0.33, 0.21, 0.014]],
  [[0, 0, 0, 0.33, 0.018, 0.23, c], [0, 0.018, -0.005, 0.28, 0.003, 0.1, 0x202327], [0, 0.018, -0.108, 0.33, 0.21, 0.014, c],
   [0, 0.03, -0.1, 0.305, 0.18, 0.003, pick(SCREEN)], [-0.04, 0.14, -0.098, 0.15, 0.03, 0.002, 0x9fd0ea], [0.02, 0.07, -0.098, 0.2, 0.02, 0.002, 0x7fc49a]]];
const keyboard = (c = pick([0x2a2d31, 0xe4e6e8, 0x2a2d31])) => ['plastic', [], 0.7, cuboid(0.42, 0.022, 0.14),
  [[0, 0, 0, 0.42, 0.016, 0.14, c], ...[-0.042, -0.014, 0.014, 0.042].map(z => [0, 0.016, z, 0.4, 0.006, 0.022, c === 0x2a2d31 ? 0x565c63 : 0xffffff])]];
const drawers = (c = pick([0x2f3337, 0x2f3337, 0x9aa0a3])) => {   // 桌下的抽屜櫃
  return ['metal', ['paper'], 14, cuboid(0.38, 0.58, 0.46), [[0, 0, 0, 0.38, 0.58, 0.46, c],
    ...[0.27, 0.42].map(y => [0, y, 0.23, 0.37, 0.008, 0.003, 0x111315]), ...[0.2, 0.36, 0.5].map(y => [0, y, 0.231, 0.12, 0.018, 0.005, 0xc3c8cc])]];
};
const tower = () => ['metal', ['sparks'], 8, cuboid(0.19, 0.42, 0.42),
  [[0, 0, 0, 0.19, 0.42, 0.42, 0x23262a], [0, 0.05, 0.21, 0.13, 0.22, 0.003, 0x3b4148], [0, 0.35, 0.21, 0.06, 0.015, 0.004, 0x57c7ff]]];
const bin = (c = pick([0x5b6670, 0x3f8fc4, 0xe58fa8, 0xd9dcdf])) => ['plastic', ['paper'], 1, cuboid(0.24, 0.3, 0.24),
  [[0, 0, 0, 0.24, 0.28, 0.24, c], [0.02, 0.28, 0.02, 0.12, 0.03, 0.1, 0xffffff], [-0.05, 0.28, -0.05, 0.09, 0.02, 0.1, 0xe9e4d8]]];
const backpack = () => {
  const c = pick([0x3d4249, 0x2b3a55, 0x6b4a3a, 0x24272b]);
  return ['soft', ['paper'], 3.5, cuboid(0.32, 0.42, 0.22), [[0, 0, 0, 0.32, 0.42, 0.17, c], [0, 0.04, 0.095, 0.26, 0.2, 0.05, 0x565d66], [0, 0.42, 0, 0.1, 0.03, 0.03, c]]];
};
const cushion = () => ['soft', ['dust'], 0.6, cuboid(0.36, 0.11, 0.34), [[0, 0, 0, 0.36, 0.11, 0.34, pick([0x4a6da7, 0xf2a83b, 0xe58fa8, 0x8fb56a, 0xc8b89a])]]];
const KRAFT = [0xb98d5c, 0xa87c4d, 0xc49a6a, 0xb08555];
const carton = (w, h, d, c = pick(KRAFT)) => ['paper', ['paper', 'dust'], 2 + 60 * w * h * d, cuboid(w, h, d),
  [[0, 0, 0, w, h, d, c], [0, h, 0, w, 0.002, 0.05, 0xd9c08f], [w * 0.2, h * 0.45, d / 2, w * 0.35, h * 0.3, 0.002, c === 0xf0f1ee ? 0x3f8fc4 : 0xf4f1ea]]];
const tissuePack = () => ['paper', ['paper'], 2.2, cuboid(0.36, 0.27, 0.24),
  [[0, 0, 0, 0.36, 0.27, 0.24, 0x7058a8], [0, 0.09, 0, 0.363, 0.08, 0.243, 0xcfc4ea], [0, 0.27, 0, 0.3, 0.002, 0.03, 0x9a86cc]]];
const snack = () => {
  const w = between(0.13, 0.2), h = between(0.12, 0.24), c = pick(BRIGHT);
  return ['paper', ['paper'], 0.5, cuboid(w, h, 0.13), [[0, 0, 0, w, h, 0.13, c], [0, h * 0.35, 0.065, w * 0.8, h * 0.3, 0.003, pick(PALE)]]];
};
const jar = () => ['glass', [], 0.6, cuboid(0.1, 0.16, 0.1), [[0, 0, 0, 0.1, 0.13, 0.1, pick([0xe7b35c, 0xb5d7a0, 0xe7a0a8, 0xcfe4ee])], [0, 0.13, 0, 0.09, 0.03, 0.09, pick([0xd8483e, 0x3f8fc4, 0x9aa0a3])]]];
const bottle = (c = pick([0x3c7a4a, 0x7a4a26, 0xa8d4e6, 0xf2a83b])) => ['glass', ['water'], 0.7, cuboid(0.075, 0.28, 0.075),
  [[0, 0, 0, 0.075, 0.18, 0.075, c], [0, 0.18, 0, 0.032, 0.08, 0.032, c], [0, 0.26, 0, 0.036, 0.02, 0.036, 0xffffff], [0, 0.05, 0, 0.077, 0.07, 0.077, 0xf4f1ea]]];
const dishes = () => ['ceramic', [], 1.8, cuboid(0.2, 0.1, 0.2), [0, 1, 2, 3, 4].map(i => [0, i * 0.02, 0, 0.2 - i % 2 * 0.012, 0.018, 0.2 - i % 2 * 0.012, i % 2 ? 0xdfe6ea : 0xffffff])];
const binder = () => ['paper', ['paper'], 0.9, cuboid(0.075, 0.3, 0.25), [[0, 0, 0, 0.075, 0.3, 0.25, pick(BRIGHT)], [0, 0.15, -0.125, 0.045, 0.1, 0.003, 0xffffff]]];
const extinguisher = () => ['metal', ['dust'], 5, cuboid(0.15, 0.5, 0.15),
  [[0, 0, 0, 0.15, 0.4, 0.15, C.red], [0, 0.4, 0, 0.06, 0.06, 0.06, C.black], [0.02, 0.46, 0, 0.12, 0.03, 0.03, C.black], [0, 0.15, 0.075, 0.1, 0.12, 0.003, 0xf4f1ea]]];
const stool = c => ['plastic', [], 1, [[0, 0.4, 0, 0.3, 0.04, 0.3], ...[-0.12, 0.12].flatMap(x => [-0.12, 0.12].map(z => [x, 0, z, 0.04, 0.4, 0.04]))],
  [[0, 0.4, 0, 0.3, 0.04, 0.3, c], [0, 0.2, 0, 0.24, 0.03, 0.24, c], ...[-0.12, 0.12].flatMap(x => [-0.12, 0.12].map(z => [x, 0, z, 0.04, 0.4, 0.04, c]))]];
const bigPlant = () => {
  const parts = [[0, 0, 0, 0.28, 0.28, 0.28, pick([0xc9c9c4, 0x8c6b4f, 0xf4f1ea])], [0, 0.28, 0, 0.24, 0.01, 0.24, 0x4a3423]];
  for (let i = 0; i < 12; i++) parts.push([Math.sin(i * 2.4) * 0.1, 0.28 + i * 0.03, Math.cos(i * 2.4) * 0.1, between(0.07, 0.15), between(0.14, 0.24), between(0.07, 0.15), pick(LEAF)]);
  return ['plant', ['leaves', 'dust'], 12, [[0, 0, 0, 0.28, 0.28, 0.28], [0, 0.28, 0, 0.26, 0.45, 0.26]], parts];
};
function put([kind, fx, mass, hull, parts], x, y, z, rot = 0) { prop(x, y, z, parts, { kind, fx, mass, hull, rot }); }
function stack(x, z, rot, ...items) {                         // 往上疊，每層轉一點點
  let y = 0;
  for (const it of items) { put(it, x, y, z, rot + between(-0.04, 0.04)); y += it[3][0][4] + 0.004; }
}

// ---- 家具 ----
function chair(x, z, facing, color = C.black, lived = false, who) {   // facing：面向的角度，0 = 往上（-z）。lived：有人坐的位子，可能披外套、放靠墊。who：固定給誰坐（people.js 的 DUO）
  const parts = [
    [0, 0.42, 0, 0.46, 0.07, 0.46, color], [0, 0.5, 0.22, 0.44, 0.48, 0.05, color],
    [0, 0.04, 0, 0.07, 0.4, 0.07, C.grey], [0, 0.02, 0, 0.5, 0.04, 0.08, C.grey], [0, 0.02, 0, 0.08, 0.04, 0.5, C.grey],
  ];
  if (color === C.black) for (const s of [-1, 1]) parts.push([s * 0.215, 0.49, 0.02, 0.03, 0.14, 0.03, 0x3a3e43], [s * 0.215, 0.63, 0, 0.04, 0.025, 0.26, 0x3a3e43]);
  if (lived && rnd() < 0.35) { const c = pick([0xb9c0c6, 0xe0a63a, 0x34506e, 0x8a5a50, 0x6f8f7a]); parts.push([0, 0.58, 0.215, 0.47, 0.42, 0.1, c], [0, 0.4, 0.255, 0.4, 0.2, 0.03, c]); }
  prop(x, 0, z, parts, { rot: -facing, mass: 9, hull: [[0, 0, 0, 0.46, 0.49, 0.46], [0, 0.5, 0.22, 0.44, 0.48, 0.05]] });
  onSeat({ x, z, facing, who });
  if (lived && rnd() < 0.3) put(cushion(), x + Math.sin(facing) * 0.04, 0.495, z - Math.cos(facing) * 0.04, -facing);
}
function table(x, z, w, d, { top = C.wood, leg = C.white, h = 0.73, nx = 1, nz = 1 } = {}) {   // nx、nz：由幾張桌子併成
  const tw = w / nx - 0.01, td = d / nz - 0.01, parts = [[0, h - 0.04, 0, tw, 0.04, td, top]];
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    parts.push([sx * (tw / 2 - 0.05), 0, sz * (td / 2 - 0.05), 0.05, h - 0.045, 0.05, leg]);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++)
    prop(x + ((i + 0.5) / nx - 0.5) * w, 0, z + ((j + 0.5) / nz - 0.5) * d, parts, { mass: 8 + 18 * tw * td, ...board });
}
const TOP = 0.735;                                            // 桌面高 0.73，東西離桌面 5 mm
function monitor(x, z, rot = 0) {                             // 螢幕面向自己的 +z
  const bg = pick(SCREEN), lineColor = pick([0x7fc49a, 0x9fd0ea, 0xf2c46a]);
  const hull = [[0, 0, 0, 0.26, 0.015, 0.17, C.black], [0, 0.015, 0, 0.05, 0.08, 0.04, C.black], [0, 0.09, 0, 0.56, 0.33, 0.04, C.black]];
  prop(x, TOP, z, [...hull, [0, 0.105, 0.02, 0.53, 0.3, 0.003, bg], [-0.08, 0.32, 0.022, 0.3, 0.04, 0.003, lineColor],
    [-0.12, 0.25, 0.022, 0.22, 0.025, 0.003, 0xb8c6d2], [-0.06, 0.19, 0.022, 0.34, 0.025, 0.003, 0xb8c6d2], [0.17, 0.13, 0.022, 0.12, 0.09, 0.003, lineColor]],
    { rot, mass: 5, hull, kind: 'screen', fx: ['sparks'] });
}
function tv(x, y, z, w, h, rot, mass) {                       // 掛在牆上，螢幕面向自己的 +z
  prop(x, y, z, [[0, 0, 0, w, h, 0.05, C.black], [0, 0.03, 0.025, w - 0.06, h - 0.06, 0.003, 0x1d2b3a], [-w * 0.15, h * 0.55, 0.027, w * 0.45, h * 0.12, 0.003, 0x3f6f95]],
    { rot, mass, anchored: true, hull: cuboid(w, h, 0.05), kind: 'screen', fx: ['sparks'] });
}
// 一個位子的雜物。(x, z) = 桌子後緣（面對面的桌子就是中線），rot = 坐的人在自己的 +z 那側，w = 桌寬
function dress(x, z, rot, w) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const at = (make, u, y, v, turn = 0) => put(make, x + u * cos + v * sin, y, z - u * sin + v * cos, rot + turn);
  const mid = (0.28 + w / 2) / 2, wide = w > 1.2, tidy = rnd() < 0.15;
  at(rnd() < 0.45 ? laptop() : keyboard(), 0, TOP, 0.49, between(-0.05, 0.05));
  const small = [mug, tumbler, phone, figurine, pens, lamp, pot, plush, figurine, mug], large = [papers, books, tissue, tray, papers, books, phone];
  for (const s of [-1, 1]) for (const v of [0.165, 0.5]) {     // 螢幕左右、鍵盤左右共四格
    if (rnd() < (tidy ? 0.5 : 0.08)) continue;
    if (wide && rnd() < 0.5) at(pick(large)(), s * mid, TOP, v, between(-0.03, 0.03));
    else if (wide && rnd() < 0.3) { at(pick(small)(), s * (mid - 0.09), TOP, v); at(pick(small)(), s * (mid + 0.09), TOP, v); }
    else at(pick(small)(), s * mid, TOP, v);
  }
  const s = rnd() < 0.5 ? -1 : 1;
  at(drawers(), s * (w / 2 - 0.25), 0, 0.36);
  if (rnd() < 0.55) at(pick([tower, tower, bin])(), -s * (w / 2 - 0.22), 0, 0.36);
}
// 一組辦公桌。n = 每側幾個位子；vertical = 沿 z 方向排；both = 面對面
function desks(cx, cz, n, { seat = 1.2, vertical = false, both = true, pair = false, who: owner } = {}) {   // pair：靠自己這側最右邊兩張椅子併在一起。who：固定給誰坐
  const depth = both ? 1.35 : 0.72, rows = both ? 2 : 1;
  if (vertical) table(cx, cz, depth, n * seat, { nx: rows, nz: n }); else table(cx, cz, n * seat, depth, { nx: n, nz: rows });
  for (let i = 0; i < n; i++) {
    const along = (i - (n - 1) / 2) * seat;
    for (const s of both ? [-1, 1] : [1]) {
      const mon = both ? s * 0.18 : -0.2, seatOff = s * (depth / 2 + 0.3);
      if (vertical) {
        monitor(cx + mon, cz + along, s * Math.PI / 2);
        chair(cx + seatOff, cz + along, s > 0 ? -Math.PI / 2 : Math.PI / 2, C.black, true, owner);
        dress(cx, cz + along, s * Math.PI / 2, seat);
      } else {
        monitor(cx + along, cz + mon, s > 0 ? 0 : Math.PI);
        const who = pair && s > 0 ? ['big', 'slim'][i - n + 2] : owner;
        chair(cx + along + (who === 'big' ? 0.3 : who === 'slim' ? -0.22 : 0), cz + seatOff, s > 0 ? 0 : Math.PI, C.black, true, who);
        dress(cx + along, both ? cz : cz - depth / 2, s > 0 ? 0 : Math.PI, seat);
      }
    }
  }
}
const label = (text, x, z) => onLabel(text, x, H + 0.15, z);

// 花牆：示意用的葉子、檸檬和白花，不是原圖
const mural = seeThrough(new THREE.MeshStandardMaterial({ roughness: 0.9, map: canvasTexture(1024, 448, g => {
  g.fillStyle = '#e9dfc9'; g.fillRect(0, 0, 1024, 448);
  const oval = (color, x, y, rx, ry, r = 0) => { g.fillStyle = color; g.beginPath(); g.ellipse(x, y, rx, ry, r, 0, 7); g.fill(); };
  const leaf = (color, x, y, len, w, r) => {
    g.save(); g.translate(x, y); g.rotate(r); g.fillStyle = color;
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.4, -w, len, 0); g.quadraticCurveTo(len * 0.4, w, 0, 0); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.9, 0); g.stroke(); g.restore();
  };
  oval('#2a9c96', 250, 330, 250, 170, .3); oval('#f0b9bd', 860, 120, 190, 130, .3); oval('#ee9322', 640, 420, 210, 120, -.2); oval('#2fa7b8', 520, 40, 170, 80, .1);
  for (let i = 0; i < 9; i++) leaf(i % 2 ? '#12454d' : '#1d6f70', 440, 250, 190 + i % 3 * 30, 46, -2.9 + i * 0.36);
  for (let i = 0; i < 6; i++) leaf(i % 2 ? '#12454d' : '#1f86a6', 130, 60, 170, 34, -0.3 + i * 0.5);
  for (let i = 0; i < 6; i++) leaf(i % 2 ? '#0f3a42' : '#2a8f8a', 1000, 440, 230, 40, -3.1 + i * 0.3);
  oval('#f2b81e', 130, 90, 62, 82, .3); oval('#f8d25c', 112, 66, 20, 34, .3); oval('#f2b81e', 800, 80, 46, 62, -.3);
  g.fillStyle = '#12454d';
  for (let i = 0; i < 60; i++) { g.beginPath(); g.arc(520 + i % 12 * 21, 345 + Math.floor(i / 12) * 21, 5, 0, 7); g.fill(); }
  for (let i = 0; i < 6; i++) oval('#ffffff', 250 + Math.cos(i * 1.05) * 52, 350 + Math.sin(i * 1.05) * 52, 50, 24, i * 1.05);
  oval('#f2b01e', 250, 350, 19, 19);
}) }));
const turf = seeThrough(new THREE.MeshStandardMaterial({ roughness: 1, map: canvasTexture(1024, 512, g => {
  g.fillStyle = '#3f7a24'; g.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 16000; i++) {
    g.strokeStyle = `hsl(${between(86, 112)} ${between(42, 62)}% ${between(20, 46)}%)`; g.lineWidth = between(1, 2.4);
    const x = between(0, 1024), y = between(0, 512);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + between(-7, 7), y - between(5, 15)); g.stroke();
  }
}) }));

const S = Math.SQRT1_2;                                       // 45 度斜牆用的

const stripes = seeThrough(new THREE.MeshStandardMaterial({ roughness: 0.9, map: canvasTexture(512, 64, g => {   // 單人會議室的直條紋壁紙
  for (let x = 0; x < 512; x += 2) { g.fillStyle = `hsl(${between(18, 38)} ${between(16, 32)}% ${between(52, 78)}%)`; g.fillRect(x, 0, 2, 64); }
}) }));

// ---- 地板 ----
// 尺寸是拿照片裡的天花板輕鋼架（一格 60 公分）當尺量的，誤差大約 20 公分
const F = { office: 0xdcc6a6, hall: 0xcfb896, meet: 0xd0c0a8, wet: 0x7d8286, store: 0xb9b2a8, loft: 0xbdbab5 };
floor(rect(-6.05, -4.8, 0.1, 3.7), F.office);
floor(rect(0.1, -2.5, 1.87, 0), F.office);
floor(rect(1.87, -0.4, 3.7, 0), F.office);
floor(rect(0.1, 0, 0.5, 3.7), F.office);
floor(rect(0.5, 0, 6.6, 9.5), F.office);
floor(rect(6.6, 0, 8.6, 5.1), F.office);
floor(rect(1.87, -5, 3.7, -0.4), F.hall);
floor(rect(0.1, -5, 1.87, -2.5), F.meet);
floor(rect(3.7, -5, 7, 0), F.meet);
floor(rect(7, -4.8, 11.2, 0), F.meet);
floor([[6.6, 8.2], [7.74, 8.2], [7.74, 9.27], [7.41, 9.27], [7.41, 9.46], [6.6, 10.27]], F.meet);
floor(rect(6.6, 5.1, 8.4, 6.2), F.store);
floor(rect(6.6, 6.2, 8.4, 8.2), F.hall);
floor(rect(8.4, 6.2, 10.9, 8.2), F.wet, tiles);
const pantry = [[3.1, 9.5], [6.6, 9.5], [6.6, 10.25], [3.37, 13.48], [2.3, 12.4], [2.3, 9.9], [3.1, 9.9]];   // 含單人會議室門前那塊；南邊兩面牆都是 45 度的斜牆
floor(pantry, F.office);

// ---- PM 區（窗邊） ----
wall(-6.05, -4.8, -6.05, 3.7);
for (let i = 0; i < 8; i++) panel(-6.05, -4.6 + i * 1.03, -6.05, -3.8 + i * 1.03, C.sky, { y: 0.6, h: H - 0.58, t: T + 0.04 });
wall(-6.05, -4.8, 0.1, -4.8);
wall(-6.05, 3.7, 0.5, 3.7);
desks(-4.25, -2.95, 3, { vertical: true, seat: 1.15 });           // PM二區
desks(-1.2, -2.95, 3, { vertical: true, seat: 1.15 });            // PM一區
desks(-4.15, 0.4, 1, { vertical: true });                         // PM小桌2
desks(-1.1, 0.4, 1, { vertical: true });                          // PM小桌1
block(-2.95, -0.75, -2.35, -0.15);                                // 書架柱
thing(-2.2, 1.0, -0.45, 0.26, 0.04, 0.6, C.oak, { mass: 4, anchored: true, ...board });
for (let i = 0; i < 6; i++) thing(-2.2, 1.045, -0.65 + i * 0.08, 0.18, between(0.2, 0.25), 0.075, pick([0x3b5a7a, 0xe9e4d8, 0x7a3b3b, 0x34383c]), { mass: 0.8, kind: 'paper', fx: ['paper'] });
partition(0.42, 2.1, -0.95, 2.1);                                  // 總監
desks(-0.3, 2.52, 1, { both: false, who: 'dennis' });               // 丹尼斯坐這裡
partition(-5.4, 2.1, -3.43, 2.1);                                  // 董事長
partition(-3.4, 2.1, -3.4, 3.05);
desks(-4.45, 2.52, 1, { both: false, seat: 1.5 });

put(bigPlant(), -5.75, 0, 3.42);
put(stool(0x7fb79a), -5.77, 0, 1.4); put(stool(0xe9ecee), -5.77, 0, 1.8);
stack(-3.05, 3.38, 0, carton(0.42, 0.34, 0.36), carton(0.38, 0.28, 0.32)); stack(-2.57, 3.4, 0, carton(0.4, 0.3, 0.34, 0xf0f1ee), tissuePack());
put(backpack(), -2.1, 0, 3.48); put(bigPlant(), -1.4, 0, 3.42); put(extinguisher(), 0.3, 0, 3.52);
pane(-2.8, 3.62, -2.4, 3.62, 0x34506e, { y: 0.72, h: 0.5, t: 0.015, mass: 0.6, kind: 'paper', fx: ['paper'] });   // 海報

// ---- 大門、玄關、草皮牆 ----
pane(1.97, -5, 2.6, -5, C.glass, { t: 0.07, opacity: 0.6, mass: 16, exit: true });   // 兩扇玻璃門，總寬約 1.27 公尺。只開左邊這扇
pane(2.6, -5, 3.23, -5, C.glass, { t: 0.07, opacity: 0.6, mass: 16, locked: true });   // 右邊這扇平常鎖著
wall(3.33, -5, 7, -5);
wall(2.02, -0.4, 3.7, -0.4);
wall(2.02, -0.4, 2.02, 0.05);
panel(1.97, -0.5, 3.62, -0.5, 0, { t: 0.08, h: H + 0.02, material: turf });
pane(0.3, -2.4, 0.85, -2.4, 0xd8c7a0, { y: 0.45, h: 0.8, t: 0.04, mass: 4, kind: 'wood', fx: ['paper', 'dust'] });   // 分析一外面的公告板
put(bigPlant(), 3.35, 0, -0.76); put(bigPlant(), 2.25, 0, -0.76);
prop(2.85, 0, -0.72, [[0, 0, 0, 0.2, 0.4, 0.2, 0x4b5257], [-0.04, 0.4, 0, 0.035, 0.3, 0.035, 0x2b3a55], [0.05, 0.4, 0.04, 0.035, 0.26, 0.035, C.red], [0.03, 0.4, -0.05, 0.035, 0.32, 0.035, 0x24272b]],
  { mass: 4, hull: cuboid(0.2, 0.42, 0.2), kind: 'metal' });          // 傘桶

// ---- 分析一會議室 ----
wall(0.1, -5, 1.87, -5);
wall(0.1, -5, 0.1, -2.5);
wall(0.1, -2.5, 1.87, -2.5);
glass(1.87, -4.95, 1.87, -3.47);
pane(1.87, -3.42, 1.87, -2.58, C.white, { t: 0.06, opacity: 0.75, mass: 16 });
table(0.76, -3.75, 1.15, 1.2, { nz: 2 });
monitor(0.36, -3.85, Math.PI / 2);
put(phone(), 0.4, TOP, -3.45, Math.PI / 2); put(laptop(), 0.8, TOP, -3.4); put(papers(), 1.12, TOP, -3.45, 0.1); put(mug(), 1.0, TOP, -4.1); put(tissue(), 0.68, TOP, -4.12);
chair(0.5, -2.88, 0, C.white); chair(0.5, -4.62, Math.PI, C.white); chair(1.08, -2.85, 0, C.yellow); chair(1.08, -4.63, Math.PI, C.yellow);

// ---- 分析二會議室 ----
wall(3.7, -5, 3.7, -4.4);
pane(3.7, -4.35, 3.7, -3.45, C.white, { t: 0.06, opacity: 0.75, mass: 16 });
glass(3.7, -3.4, 3.7, -0.1);
table(5.35, -2.6, 1.2, 2.8, { top: 0xc8842f, leg: 0xc8842f });
tv(5.35, 0.75, -0.1, 1.19, 0.55, Math.PI, 15);
for (const z of [-3.6, -2.6, -1.6]) { chair(4.42, z, Math.PI / 2); chair(6.28, z, -Math.PI / 2); }

put(tissue(0xf3d24b), 5.30, TOP, -2.3); put(phone(), 5.60, TOP, -1.45, -0.3); put(pens(), 5.20, TOP, -2.05); put(snack(), 5.50, TOP, -2.5); put(jar(), 5.10, TOP, -2.55);
put(laptop(), 4.95, TOP, -3.6, -Math.PI / 2); put(laptop(), 5.75, TOP, -2.0, Math.PI / 2); put(papers(), 5.75, TOP, -3.55, 1.5); put(mug(), 5.60, TOP, -3.1); put(tumbler(), 4.95, TOP, -1.5);
stack(6.6, -4.65, 0, carton(0.44, 0.4, 0.4), carton(0.4, 0.34, 0.36), carton(0.32, 0.2, 0.3)); put(bin(), 6.68, 0, -0.35);

// ---- 分析三會議室 ----
// 門口很窄，進去往東、往北延伸，所以比外面看起來大
wall(7, -5, 7, 0);
wall(7, -4.8, 11.2, -4.8);
wall(11.2, -3.62, 11.2, 0);
pane(11.2, -4.62, 11.2, -3.7, 0xa9aca8, { t: 0.07, mass: 16, kind: 'metal', exit: true });   // 鐵門，通外面的陽台
wall(8.09, 0, 11.2, 0);
pane(7.16, 0, 8.02, 0, 0x33393f, { opacity: 0.85, mass: 16 });
for (const z of [-3.1, -1.6]) panel(11.2, z, 11.2, z + 1.1, C.sky, { y: 0.6, h: H - 0.58, t: T + 0.04 });
pane(7.1, -3.8, 7.1, -1.75, 0xe8f0f3, { y: 0.55, h: 0.75, mass: 10, max: 9, ...board });
tv(9.1, 0.55, -4.7, 1.59, 0.75, 0, 20);
table(9.72, -3.98, 0.6, 1.15, { leg: C.black }); chair(10.32, -4.1, -Math.PI / 2);
for (const [x, z, w, n] of [[7.98, -3.25, 1.1, 1], [9.86, -2.9, 2.2, 2], [9.86, -1.72, 2.2, 2]]) {   // 左邊一張，右邊兩排
  table(x, z, w, 0.6, { leg: C.black, nx: n });
  for (const u of n > 1 ? [-0.8, 0.02, 0.8] : [-0.1]) chair(x + u, z + 0.52, 0);
  for (const u of n > 1 ? [-0.8, 0.55] : [0.1]) {
    if (rnd() < 0.7) put(pick([laptop, laptop, papers])(), x + u, TOP, z + 0.05, between(-0.1, 0.1));
    if (rnd() < 0.5) put(pick([mug, tumbler, tissue, books])(), x + u + 0.34, TOP, z - 0.05);
  }
}
put(phone(), 9.65, TOP, -4.3); put(tissue(0x7a5fb5), 9.62, TOP, -3.85, Math.PI / 2);
table(10.55, -0.36, 1.1, 0.5); put(carton(0.44, 0.3, 0.38), 10.3, TOP, -0.36); put(carton(0.3, 0.26, 0.28, 0xd8483e), 10.8, TOP, -0.36);   // 靠牆的雜物
stack(9.65, -0.32, 0, carton(0.42, 0.38, 0.38), carton(0.4, 0.34, 0.36), carton(0.36, 0.26, 0.32)); stack(9.17, -0.32, 0, carton(0.4, 0.36, 0.38), carton(0.38, 0.3, 0.34, 0x4fa36b));

// ---- 主辦公區 ----
wall(3.7, 0, 7.09, 0);
block(3.6, -0.4, 3.98, 0.22);
for (const x of [2.46, 3.2]) prop(x, 0, 0.0, [                  // 事務機
  [0, 0, 0, 0.6, 0.78, 0.58, 0xd5d8d9], [0, 0.78, -0.02, 0.6, 0.18, 0.54, 0x3a3d40], [0, 0.96, -0.04, 0.54, 0.04, 0.46, 0x565c61], [0.16, 0.96, 0.24, 0.24, 0.025, 0.1, 0x2c6f8f],
  ...[0.12, 0.3, 0.48].map(y => [0, y, 0.29, 0.54, 0.012, 0.004, 0x6b7278]), [-0.05, 0.7, 0.29, 0.36, 0.02, 0.01, 0xfbfaf5]],
  { mass: 45, hull: cuboid(0.6, 1.0, 0.6), kind: 'metal', fx: ['sparks', 'paper'] });
stack(3.79, 0.45, 0, carton(0.3, 0.24, 0.38, 0xf0f1ee), carton(0.3, 0.24, 0.38, 0xf0f1ee), papers());
wall(0.5, 2.05, 0.5, 9.5);
pane(0.6, 4.45, 0.6, 5.75, 0xe8f0f3, { y: 0.5, h: 0.8, mass: 10, max: 9, ...board });       // 白板
wall(0.5, 9.5, 3.1, 9.5);                                     // 鐵櫃靠的牆
desks(2.33, 3.25, 3, { seat: 1.17 });                             // 工程師二區：靠牆，3 組面對面
table(4.43, 3.25, 0.66, 1.35);                                    // 走道側單獨一個位子，轉 90 度
monitor(4.27, 3.25, Math.PI / 2); chair(5.06, 3.25, -Math.PI / 2, C.black, true); dress(4.08, 3.25, Math.PI / 2, 1.2);
desks(2.37, 7.1, 3, { pair: true });                              // 工程師一區：靠牆。靠走道、茶水間那兩個位子坐形影不離的兩個人
block(2.55, 4.5, 3.12, 5.1);                                      // 柱子
prop(3.4, 0, 4.92, [[0, 0, 0, 0.36, 0.76, 0.36, 0x5f8f88], [0, 0.76, 0, 0.3, 0.04, 0.3, 0x33393f], [0, 0.1, 0.18, 0.26, 0.4, 0.004, 0x47706a]],
  { mass: 8, hull: cuboid(0.36, 0.8, 0.36), fx: ['sparks', 'dust'] });   // 空氣清淨機
put(extinguisher(), 2.7, 0, 5.24);
put(drawers(), 4.46, 0, 7.2, Math.PI / 2); put(backpack(), 4.46, 0, 6.72, Math.PI / 2);   // 桌邊的活動櫃和背包
put(['soft', ['dust'], 0.8, cuboid(0.34, 0.3, 0.34), [[0, 0, 0, 0.26, 0.3, 0.26, 0x5f7fc0], [0, 0.05, 0, 0.34, 0.2, 0.34, 0x6b8bcb], [0.13, 0.13, 0.171, 0.05, 0.05, 0.004, C.white]]], 4.46, 0.585, 7.2);   // 圓滾滾的藍色抱枕
put(['plastic', ['paper'], 1.5, cuboid(0.22, 0.6, 0.22), [[0, 0, 0, 0.22, 0.58, 0.22, 0xf2f3f3], [0, 0.58, 0, 0.12, 0.02, 0.12, 0x33383d]]], 4.44, 0, 7.68);
for (const x of [1.0, 1.84, 2.68]) {
  prop(x, 0, 9.2, [[0, 0, 0, 0.83, 1.0, 0.46, 0xb9b8ae], ...[0.25, 0.5, 0.75].map(y => [0, y, -0.23, 0.81, 0.008, 0.004, 0x6f6e66]), ...[0.15, 0.4, 0.65, 0.88].map(y => [0, y, -0.232, 0.16, 0.02, 0.006, 0x55544e])],
    { mass: 40, hull: cuboid(0.83, 1.0, 0.46), kind: 'metal', fx: ['paper'] });
  const n = 4 + Math.floor(rnd() * 3);                          // 鐵櫃上的資料夾、書、紙箱
  for (let i = 0; i < n; i++) put(binder(), x - 0.37 + i * 0.079, 1.005, 9.22);
  put(pick([books, papers, tray])(), x + 0.25, 1.005, 9.2, between(-0.05, 0.05));
}
// 鐵櫃離工程師一區桌緣約 1.2 公尺，椅子後面走道很窄
// 零食區：層架、桌子、小冰箱
const shelf = [[0, 0, -0.19, 1.25, 1.1, 0.02, C.white], ...[-0.61, 0, 0.61].map(x => [x, 0, 0, 0.03, 1.1, 0.4, C.white]), ...[0.02, 0.36, 0.72, 1.07].map(y => [0, y, 0, 1.25, 0.03, 0.4, C.white])];
for (const y of [0.05, 0.39, 0.75]) for (let i = 0; i < 6; i++) shelf.push([-0.5 + i * 0.2, y, 0.03, between(0.12, 0.17), between(0.12, 0.26), 0.22, pick(BRIGHT)]);
prop(4.68, 0, 0.3, shelf, { mass: 35, hull: cuboid(1.25, 1.1, 0.4), kind: 'wood', fx: ['paper', 'dust'] });
for (let i = 0; i < 6; i++) put(pick([snack, jar, snack])(), 4.18 + i * 0.2, 1.105, 0.3);
table(5.96, 0.36, 1.3, 0.55);
for (let i = 0; i < 6; i++) put(pick([snack, snack, jar, bottle, tissue])(), 5.43 + i * 0.21, TOP, i % 2 ? 0.28 : 0.45);
prop(6.86, 0, 0.36, [[0, 0, 0, 0.45, 0.6, 0.5, C.black], [0, 0.02, 0.25, 0.42, 0.56, 0.006, 0x3c4146], [0.17, 0.25, 0.255, 0.02, 0.2, 0.012, C.grey]], { mass: 15, hull: cuboid(0.45, 0.6, 0.5), kind: 'metal', fx: ['water', 'sparks'] });
put(snack(), 6.77, 0.605, 0.36); put(pot(), 6.97, 0.605, 0.36);
[0xf1b8c4, 0xfbfaf5, 0xd8483e].forEach((c, i) => pane(5.4 + i * 0.42, 0.075, 5.7 + i * 0.42, 0.075, c, { y: 0.86, h: 0.38, t: 0.012, mass: 0.3, kind: 'paper', fx: ['paper'] }));   // 牆上的紙

// ---- 行政區 ----
wall(8.6, 0, 8.6, 0.19);
wall(8.6, 1.31, 8.6, 5.1);
pane(8.6, 0.26, 8.6, 1.24, 0xa9794a, { t: 0.07, mass: 16, exit: true, ...board });   // 木門，通外面的陽台
panel(8.6, 1.7, 8.6, 3.35, C.sky, { y: 0.6, h: H - 0.58, t: T + 0.04 });
wall(6.6, 5.1, 8.6, 5.1);
for (const z of [1.8, 3.7]) {                                     // 兩張桌子一前一後，都面向分析三那面牆
  desks(7.92, z, 1, { both: false });
  partition(7.3, z - 0.39, 8.52, z - 0.39);
  partition(7.27, z - 0.38, 7.27, z + 0.38);
}
thing(6.9, 0, 3.95, 0.35, 0.8, 0.9, C.oak, { mass: 18, kind: 'wood', fx: ['paper', 'dust'] });   // 矮書櫃
for (let i = 0; i < 5; i++) put(binder(), 6.9, 0.805, 3.57 + i * 0.079, Math.PI / 2);
put(pot(), 6.9, 0.805, 4.27); put(figurine(), 6.9, 0.805, 4.11);
put(bigPlant(), 8.32, 0, 4.83); stack(7.75, 4.86, 0, carton(0.36, 0.28, 0.3));

// ---- 花牆、機房、小空間、廁所、單人會議室 ----
for (const x of [7.05, 7.75]) {                                    // 機櫃：機房進不去，只是看得到
  fixed.push([x, 0, 5.65, 0.6, 1.15, 0.7, 0x2a2d31, 0, 0x3a3f45]);
  for (let i = 0; i < 6; i++) fixed.push([x - 0.2 + i * 0.08, 1.15, 5.9, 0.03, 0.01, 0.03, i % 3 ? 0x57e08a : 0x57c7ff]);
}
stack(6.27, 5.36, 0, carton(0.44, 0.36, 0.42, 0xf0f1ee), carton(0.4, 0.3, 0.38)); stack(5.79, 5.34, 0, carton(0.4, 0.34, 0.4), carton(0.36, 0.26, 0.34, 0x4fa36b)); stack(6.29, 5.82, 0, carton(0.4, 0.4, 0.4, 0x3f8fc4));
stack(6.95, 6.52, 0, tissuePack(), tissuePack(), tissuePack());
wall(6.6, 5.1, 6.6, 7.3, { side: mural });
panel(6.6, 5.36, 6.6, 6.12, 0x1d6f70, { t: T + 0.03, h: 1.2 });         // 機房的門（和花牆同圖案）
wall(6.6, 6.2, 8.4, 6.2);
wall(8.4, 5.1, 8.4, 6.2);
pane(8.4, 6.3, 8.4, 7.05, C.white, { t: 0.06, mass: 14, ...board });                 // 廁所的門
wall(8.4, 7.14, 8.4, 8.2);
prop(6.92, 0, 7.08, [[0, 0, 0, 0.28, 0.48, 0.28, C.red], [0.02, 0.48, 0, 0.18, 0.02, 0.16, 0xffffff]], { mass: 2, hull: cuboid(0.28, 0.5, 0.28), fx: ['paper'] });                         // 垃圾桶
wall(6.6, 8.2, 8.4, 8.2, { side: mural });
wall(8.4, 8.2, 10.9, 8.2);
wall(8.4, 6.2, 10.9, 6.2);
wall(10.9, 6.2, 10.9, 8.2);
panel(10.9, 6.7, 10.9, 7.7, C.sky, { y: 0.75, h: 0.4, t: T + 0.04 });
const ware = { anchored: true, kind: 'ceramic', fx: ['water'] };
prop(9.0, 0.3, 7.98, [[0, 0, 0, 0.34, 0.75, 0.3, C.white], [0, 0.18, -0.15, 0.2, 0.45, 0.004, 0xc3ccd2], [0, 0.75, 0.05, 0.05, 0.08, 0.05, C.grey]], { mass: 25, hull: cuboid(0.34, 0.75, 0.3), ...ware });   // 小便斗
prop(9.7, 0, 7.92, [[0, 0.7, 0, 0.55, 0.14, 0.42, C.white], [0, 0, 0.08, 0.16, 0.7, 0.16, C.white], [0, 0.84, -0.04, 0.38, 0.003, 0.24, 0xc3d3da], [0, 0.84, 0.15, 0.04, 0.12, 0.04, C.grey]],
  { mass: 20, hull: [[0, 0.7, 0, 0.55, 0.14, 0.42], [0, 0, 0.08, 0.16, 0.7, 0.16]], ...ware });   // 洗手台
put(['plastic', ['water'], 0.4, cuboid(0.07, 0.16, 0.07), [[0, 0, 0, 0.07, 0.16, 0.07, 0xe08a2e], [0, 0.16, 0, 0.02, 0.05, 0.02, 0x24272b]]], 9.92, 0.845, 8.06);
put(bin(0xe58fa8), 10.11, 0, 8.0); put(bin(0xd9dcdf), 8.65, 0, 7.96); put(tissuePack(), 10.63, 0, 6.45);
prop(10.45, 0, 7.7, [[0, 0, 0, 0.36, 0.4, 0.55, C.white], [0, 0.4, 0.3, 0.4, 0.38, 0.18, C.white], [0, 0.4, -0.04, 0.24, 0.004, 0.34, 0xb9cad3], [0, 0.78, 0.3, 0.06, 0.012, 0.06, C.grey]],
  { mass: 30, hull: [[0, 0, 0, 0.36, 0.4, 0.55], [0, 0.4, 0.3, 0.4, 0.38, 0.18]], ...ware });  // 馬桶
pane(6.6, 8.3, 6.6, 9.15, 0x4b5257, { opacity: 0.8, t: 0.07, mass: 16 });
wall(6.6, 9.25, 6.6, 9.9, { side: mural });
wall(6.6, 9.9, 6.6, 10.25);
// 單人會議室其實是電話亭：深約 1.1 公尺，右後方牆角凸進來，轉過去的斜牆就是茶水間那面斜牆的延伸
wall(7.74, 8.2, 7.74, 9.27);
panel(7.8, 8.265, 8.45, 8.265, C.wall, { t: 0.02 });                // 花牆只有裡面那面有圖案，外側蓋掉
wall(7.74, 9.27, 7.41, 9.27);
wall(7.41, 9.27, 7.41, 9.46);
wall(7.41, 9.46, 6.6, 10.27);
for (const [x1, z1, x2, z2] of [[6.68, 8.27, 7.67, 8.27], [7.67, 8.27, 7.67, 9.2], [7.67, 9.2, 7.34, 9.2], [7.34, 9.2, 7.34, 9.43], [7.34, 9.43, 6.67, 10.1]])
  panel(x1, z1, x2, z2, 0, { t: 0.02, h: H + 0.002, material: stripes });
{
  const top = [[0.17, 0.71, -0.19, 0.98, 0.04, 0.24, C.wood], [-0.16, 0.71, 0.08, 0.66, 0.04, 0.3, C.wood], [-0.27, 0.71, 0.36, 0.44, 0.04, 0.26, C.wood], [-0.39, 0.71, 0.57, 0.2, 0.04, 0.16, C.wood]];
  prop(7.0, 0, 9.16, top, { mass: 14, anchored: true, ...board });   // 沿著牆角轉彎的層板桌
}
chair(7.2, 8.6, Math.PI);
put(tissue(0x7a5fb5), 7.5, TOP, 9.05); put(phone(0xe9ecee), 6.83, TOP, 9.26, Math.PI / 2);
put(['metal', ['water', 'sparks'], 1.2, cuboid(0.2, 0.13, 0.13), [[0, 0, 0, 0.2, 0.1, 0.13, C.white], [0, 0.1, 0, 0.2, 0.03, 0.13, 0xb4babd], [0, 0.13, 0, 0.15, 0.002, 0.08, 0x6b7278]]], 7.13, TOP, 9.3, Math.PI / 2);   // 超音波清洗機
put(carton(0.24, 0.16, 0.18, 0x1c2733), 6.84, TOP, 9.52, Math.PI / 4);
stack(7.02, 9.36, 0, tissuePack(), tissuePack()); stack(7.46, 8.42, 0, tissuePack());

// ---- 茶水間 ----
for (let i = 2; i < pantry.length; i++) {
  const [a, b] = [pantry[i], pantry[(i + 1) % pantry.length]];
  wall(...a, ...b);
}
const sink = -Math.PI / 4, by = (u, v) => [3.1 + S * (u - v), 12.78 + S * (u + v)], on = (make, u, y, v) => { const [x, z] = by(u, v); put(make, x, y, z, sink); };   // 流理台靠斜牆：u = 沿牆，v = 往牆
prop(3.1, 0, 12.78, [[0, 0, 0, 1.4, 0.85, 0.5, C.oak], [0, 0.85, 0, 1.45, 0.04, 0.54, C.black], ...[-0.35, 0, 0.35].map(x => [x, 0.05, -0.25, 0.008, 0.75, 0.004, 0x9c7f58])],
  { rot: sink, mass: 70, anchored: true, hull: [[0, 0, 0, 1.4, 0.85, 0.5], [0, 0.85, 0, 1.45, 0.04, 0.54]], kind: 'wood', fx: ['dust', 'water'] });
prop(by(0.4, 0)[0], 0.895, by(0.4, 0)[1], [[0, 0, 0, 0.48, 0.28, 0.36, C.white], [-0.06, 0.04, -0.18, 0.32, 0.2, 0.004, 0x23262a]], { rot: sink, mass: 9, hull: cuboid(0.48, 0.28, 0.36), kind: 'metal', fx: ['sparks'] });   // 微波爐
prop(by(-0.2, 0)[0], 0.895, by(-0.2, 0)[1], [[0, 0, 0, 0.3, 0.19, 0.3, 0x3f8f3a], [0, 0.19, 0, 0.27, 0.03, 0.27, 0xc3c8cc], [0, 0.22, 0, 0.05, 0.02, 0.05, C.black]], { rot: sink, mass: 4, hull: cuboid(0.3, 0.24, 0.3), kind: 'metal', fx: ['water', 'sparks'] });   // 電鍋
on(dishes(), -0.57, 0.895, -0.11); on(bottle(), -0.63, 0.895, 0.15); on(bottle(), -0.49, 0.895, 0.15);
on(mug(), 0.05, 0.895, -0.17); on(mug(), 0.05, 0.895, -0.04); on(tumbler(), 0.05, 0.895, 0.13); on(jar(), 0.30, 1.18, 0.00); on(jar(), 0.47, 1.18, 0.00);
prop(2.6, 0, 11.05, [[0, 0, 0, 0.4, 1.2, 0.4, C.white], [0.2, 0.72, 0, 0.005, 0.34, 0.3, 0x3a3f45], [0.2, 1.08, 0, 0.006, 0.06, 0.2, 0x57c7ff]], { mass: 28, hull: cuboid(0.4, 1.2, 0.4), fx: ['water'] });   // 飲水機
prop(2.68, 0, 10.35, [[0, 0, 0, 0.55, 1.55, 0.55, 0xf0f3f5], [0.275, 1.0, 0, 0.004, 0.012, 0.55, 0x8b9299], [0.28, 0.7, 0.2, 0.02, 0.25, 0.03, C.grey], [0.28, 1.06, 0.2, 0.02, 0.2, 0.03, C.grey], [0.276, 1.2, -0.05, 0.004, 0.1, 0.08, 0xf3d24b]],
  { mass: 50, hull: cuboid(0.55, 1.55, 0.55), kind: 'metal', fx: ['water', 'sparks'] });   // 冰箱
put(carton(0.36, 0.2, 0.3), 2.64, 1.555, 10.35);
put(bin(0x3f8fc4), 2.48, 0, 11.45); put(bin(0x4fa36b), 2.48, 0, 11.72); put(bin(0x5b6670), 2.48, 0, 11.99);   // 分類垃圾桶
panel(4.3, 12.55, 3.95, 12.9, C.red, { y: 0.3, h: 0.85, t: 0.12 });    // 消防栓
// 吊衣架：衣服、雨傘和架子是同一個物件，倒的時候一起倒
const rack = [[0, 1.15, 0, 0.04, 0.04, 1.3], ...[-0.62, 0.62].flatMap(z => [[0, 0.04, z, 0.04, 1.11, 0.04], [0, 0, z, 0.45, 0.04, 0.04]])], hung = rack.map(p => [...p, C.grey]);
for (let i = 0; i < 9; i++) {
  const umbrella = i % 4 === 3, h = umbrella ? 0.62 : between(0.45, 0.75);
  hung.push([0, 1.13 - h, -0.5 + i * 0.125, umbrella ? 0.06 : between(0.3, 0.4), h, umbrella ? 0.06 : 0.07, umbrella ? 0x24272b : pick([0x34506e, 0xb9c0c6, 0x8a5a50, 0xf4f1ea, 0x6f8f7a, 0x3d4249])]);
}
prop(6.22, 0, 9.62, hung, { mass: 6, hull: [...rack, [0, 0.5, 0, 0.3, 0.6, 1.05]], kind: 'soft', fx: ['dust'] });
stack(5.72, 9.7, Math.PI / 2, tissuePack(), tissuePack(), tissuePack()); stack(5.72, 10.11, Math.PI / 2, tissuePack(), tissuePack());
// 斜牆邊的小桌：k = 沿牆的距離，n = 離牆的距離
const slant = -Math.atan2(S, -S), along = (k, n) => [6.6 - S * (k + n), 10.25 + S * (k - n)];
{
  const at = (make, k, y, n) => { const [x, z] = along(k, n); put(make, x, y, z, slant); };
  const [x, z] = along(1.65, 0.36), t = [[0, 0.69, 0, 1.0, 0.04, 0.5], ...[-0.45, 0.45].flatMap(a => [-0.2, 0.2].map(b => [a, 0, b, 0.05, 0.685, 0.05]))];
  prop(x, 0, z, t.map((p, i) => [...p, i ? C.white : C.wood]), { mass: 17, rot: slant, ...board });
  at(carton(0.42, 0.34, 0.38), 1.4, TOP, 0.36); at(carton(0.38, 0.28, 0.34), 1.4, TOP + 0.345, 0.36); at(carton(0.34, 0.26, 0.34, 0xf0f1ee), 1.87, TOP, 0.36);
  at(carton(0.4, 0.4, 0.36), 1.45, 0, 0.36); at(tissuePack(), 1.87, 0, 0.36);
}

// ==== 辦公室外面：弧形走道、橫向走道、逃生門、陽台 ====
// 繞一圈會回到分析三的鐵門。大門出去先直走，往右彎 45 度，接到橫向走道的中間。
// 其他公司的門都不畫，只畫成牆。彎過去之後改用斜的座標：a = 沿橫向走道（往逃生門是正的），r = 往電梯那側是正的，(0, 0) = 兩條走道的交點
const at = (a, r) => [9.186 + S * (a + r), -19.1 + S * (a - r)], seg = (a1, r1, a2, r2) => [...at(a1, r1), ...at(a2, r2)];
const spot = (a, r, y = 0) => { const [x, z] = at(a, r); return [x, y, z]; };
const slope = -Math.PI / 4;                                   // 方塊的寬沿著 a 方向時的旋轉
const LOW = 0.9, CONCRETE = 0xb4b3ad;
const ghost = (x, z, w, d, rot = 0) => onSolid({ x, z, w, d, rot, ghost: true });   // 看不見的擋板：樓梯口，不讓人下去，也不留裂痕
function parapet(x1, z1, x2, z2) {                            // 陽台的矮牆
  const l = line(x1, z1, x2, z2);
  fixed.push([l.x, 0, l.z, l.len + 0.16, LOW, 0.16, CONCRETE, l.rot, 0x8b8a84]);
  onSolid({ x: l.x, z: l.z, w: l.len + 0.16, d: 0.16, rot: l.rot });
}
function railing(x1, z1, x2, z2, top, post) {
  const l = line(x1, z1, x2, z2), n = Math.round(l.len / 0.22);
  fixed.push([l.x, 0.86, l.z, l.len, 0.05, 0.06, top, l.rot]);
  for (let i = 0; i <= n; i++) fixed.push([x1 + (x2 - x1) * i / n, 0, z1 + (z2 - z1) * i / n, 0.025, 0.86, 0.025, post, l.rot]);
}
function stairs(x, z, dx, dz, n, width, rise, color) {        // 從 (x, z) 往 (dx, dz) 走，每階深 30 公分。rise 是負的就往下
  for (let i = 0; i < n; i++) {
    const top = rise * (i + 1), bottom = rise > 0 ? 0 : top - 0.35, k = 0.15 + i * 0.3;
    fixed.push([x + dx * k, bottom, z + dz * k, 0.3, top - bottom, width, color, -Math.atan2(dz, dx), new THREE.Color(color).offsetHSL(0, 0, i % 2 ? 0.05 : 0.02).getHex()]);
  }
}

// 地板
const arc = (radius, deg) => [7.57 - radius * Math.cos(deg * Math.PI / 180), -10.45 - radius * Math.sin(deg * Math.PI / 180)];   // 過了米白鐵門才開始彎，弧的圓心在 (7.57, -10.45)
const bend = Array.from({ length: 10 }, (_, i) => arc(5.7, i * 5));
floor([[3.33, -5], [1.87, -5], ...bend, at(-0.73, -0.88), at(0.73, -0.88), at(0.73, -7.26), [3.7, -12], [3.33, -10]], 0xd9d0bf, vinyl);
floor([at(-5.3, -0.88), at(-5.3, 0.97), at(-0.2, 0.97), at(-0.2, 3.6), at(1.4, 3.6), at(1.4, 0.88), at(9.4, 0.88), at(9.4, -0.88)], 0xd9d0bf, vinyl, Math.PI / 4);
floor([at(-9.2, -0.88), at(-9.2, 3.6), at(-5.3, 3.6), at(-5.3, -0.88)], 0x4f9e4a, vinyl, Math.PI / 4);       // 綠色地毯
floor([at(9.4, 3.2), at(10.72, 3.2), at(10.72, 0.5), at(11.96, 0.5), at(11.96, -0.7), at(10.72, -0.7), [12.6, -7.354], [12.6, -5.1], [13.8, -4.7], [13.8, -3.9], [12.6, -3.9], [12.6, 1.46],
  [8.6, 1.46], [8.6, 0], [11.2, 0], [11.2, -7.822]], 0xa5a39c, tiles);

// 弧形走道
wall(1.87, -5, 1.87, -9.49);
for (let i = 0; i < 9; i++) wall(...bend[i], ...bend[i + 1]);
wall(...seg(-0.73, -7.26, -0.73, -0.88));
wall(3.33, -5, 3.33, -10);
wall(3.33, -10, 3.7, -12); wall(3.7, -12, ...at(0.73, -7.26));
wall(...seg(0.73, -7.26, 0.73, -0.88));
panel(1.965, -5.1, 1.965, -5.72, 0x8a5a3c, { t: 0.05, h: 1.25 }); panel(3.235, -5.1, 3.235, -5.72, 0x8a5a3c, { t: 0.05, h: 1.25 });   // 外層的木門，平常往外打開貼著牆
panel(1.965, -8.66, 1.965, -9.5, 0xe9e2c6, { t: 0.05, h: 1.29 });      // 米白色鐵門，往外打開貼著牆；裡面還有一扇玻璃門
for (let i = 0; i < 8; i++) panel(1.99, -8.73 - i * 0.1, 1.99, -8.75 - i * 0.1, 0xb9b08c, { t: 0.012, y: i > 1 && i < 6 ? 0.85 : 0.05, h: i > 1 && i < 6 ? 0.38 : 1.18 });
{
  const [x1, z1] = arc(5.58, 20), [x2, z2] = arc(5.58, 33);
  pane(x1, z1, x2, z2, 0xb98a52, { y: 0.45, h: 0.75, t: 0.04, mass: 6, max: 9, ...board });   // 公布欄
  put(['plastic', ['water'], 4, cuboid(0.2, 0.34, 0.2), [[0, 0, 0, 0.2, 0.26, 0.2, 0xbfe0ee], [0, 0.26, 0, 0.09, 0.05, 0.09, 0xbfe0ee], [0, 0.31, 0, 0.1, 0.04, 0.1, 0x2f5fc4]]], ...spot(0.52, -3.4), slope);   // 大水瓶
  put(['ceramic', ['dust'], 9, cuboid(0.3, 0.2, 0.18), [[0, 0, 0, 0.3, 0.2, 0.18, 0x8f9290]]], ...spot(-0.54, -4.6), slope);   // 空心磚
}

// 橫向走道
wall(...seg(-9.2, -0.88, -0.73, -0.88)); wall(...seg(0.73, -0.88, 9.4, -0.88));
panel(...seg(-5.3, -0.88, -0.95, -0.88), 0x3a9a48, { t: T + 0.03, h: 1.27 });
panel(...seg(1.05, -0.88, 1.3, -0.88), C.red, { y: 0.55, h: 0.55, t: T + 0.12 });      // 火警箱
wall(...seg(-9.2, -0.88, -9.2, 3.6)); wall(...seg(-9.2, 3.6, 1.4, 3.6)); wall(...seg(1.4, 3.6, 1.4, 0.88)); wall(...seg(1.4, 0.88, 9.4, 0.88));
for (let i = 0; i < 3; i++) panel(...seg(-9.2, -0.5 + i * 1.35, -9.2, 0.65 + i * 1.35), C.sky, { y: 0.6, h: H - 0.58, t: T + 0.04 });
panel(...seg(1.46, 0.88, 5.0, 0.88), 0x8b938d, { t: T + 0.03 });                                                 // 電梯那一段是大理石
for (const a of [1.7, 3.5]) { panel(...seg(a, 0.88, a + 1.1, 0.88), 0xc3c8ca, { t: T + 0.07, h: 1.28 }); panel(...seg(a + 0.54, 0.88, a + 0.56, 0.88), 0x5d6670, { t: T + 0.08, h: 1.28 }); }
for (const a of [5.7, 7.7]) { panel(...seg(a - 0.08, 0.88, a + 0.88, 0.88), 0xf0eada, { t: T + 0.05 }); panel(...seg(a, 0.88, a + 0.8, 0.88), 0xa8765a, { t: T + 0.08, h: 1.24 }); }
for (const a of [6.85, 8.8]) pane(...seg(a, 0.79, a + 0.26, 0.79), 0xf4f3ec, { y: 0.8, h: 0.36, t: 0.012, mass: 0.2, kind: 'paper', fx: ['paper'] });   // 禁菸告示
stairs(...at(-0.2, 2.88), -S, -S, 8, 1.36, 0.16, 0x9a7a45);                        // 往上：頂樓平台
{ const [x, z] = at(-3.95, 2.88); fixed.push([x, 0, z, 2.7, H, 1.36, 0x9a7a45, slope, C.cap]); }
stairs(...at(-5.3, 1.58), S, S, 17, 1.16, -0.17, 0x9a7a45);                        // 往下
{ const [x, z] = at(-1.4, 2.28); fixed.push([x, -1.75, z, 2.6, 0.02, 2.6, 0x3b3630, slope], [...spot(-2.75, 2.26, -3.2), 5.1, 3.19, 0.04, 0x3b3630, slope]); }   // 樓梯井底下是暗的
railing(...seg(-5.3, 0.97, -0.2, 0.97), 0xa63a35, 0x24272b); railing(...seg(-5.3, 0.97, -5.3, 2.15), 0xa63a35, 0x24272b);
ghost(...at(-2.75, 2.28), 5.1, 2.7, slope);
{
  prop(...spot(-7.3, 0.35), [[0, 0.69, 0, 1.0, 0.04, 0.6, C.wood], ...[-0.45, 0.45].flatMap(a => [-0.25, 0.25].map(b => [a, 0, b, 0.04, 0.685, 0.04, C.white]))], { mass: 14, rot: slope, ...board });
  for (const [a, r, turn] of [[-7.55, -0.2, Math.PI], [-7.05, -0.2, Math.PI], [-7.55, 0.95, 0], [-7.05, 0.95, 0]]) {   // 折疊椅
    prop(...spot(a, r), [[0, 0.42, 0, 0.4, 0.04, 0.38, 0x24272b], [0, 0.46, -0.19, 0.4, 0.36, 0.03, 0x24272b], ...[-0.18, 0.18].flatMap(u => [-0.16, 0.16].map(v => [u, 0, v, 0.025, 0.42, 0.025, C.grey]))],
      { rot: slope + turn, mass: 5, hull: [[0, 0, 0, 0.4, 0.46, 0.38], [0, 0.46, -0.19, 0.4, 0.36, 0.03]], kind: 'metal' });
  }
  put(carton(0.5, 0.42, 0.44), ...spot(-8.75, 2.6), slope); put(carton(0.44, 0.5, 0.4), ...spot(-8.7, 3.15), slope); put(carton(0.46, 0.36, 0.42), ...spot(-8.2, 3.2), slope); put(bigPlant(), ...spot(-8.9, 1.5), slope);
}

// 逃生門、陽台
wall(...seg(9.4, 3.2, 9.4, 0.51)); wall(...seg(9.4, -0.51, 9.4, -6.55));
pane(...seg(9.4, 0.45, 9.4, -0.45), 0x5f8199, { t: 0.07, mass: 16, kind: 'metal' });       // 逃生門
wall(...seg(9.4, 3.2, 11.96, 3.2));
parapet(...seg(11.96, 3.2, 11.96, -0.7)); parapet(...seg(11.96, -0.7, 10.72, -0.7)); parapet(...at(10.72, -0.7), 12.6, -7.354);
parapet(12.6, -7.354, 12.6, -5.1); parapet(12.6, -5.1, 13.8, -4.7); parapet(13.8, -4.7, 13.8, -0.6); parapet(13.8, -0.6, 12.6, -0.6);
parapet(12.6, -0.6, 12.6, 1.46); parapet(12.6, 1.46, 8.6, 1.46);
stairs(...at(11.34, 0.5), S, -S, 9, 1.16, -0.17, 0x9b9a94); railing(...seg(10.72, 0.5, 10.72, 3.2), 0xb9bec1, 0x7d8285);   // 逃生門外往下的樓梯
ghost(...at(11.34, 1.85), 1.24, 2.7, slope);
stairs(13.2, -3.9, 0, 1, 11, 1.12, -0.17, 0x9b9a94); railing(12.6, -3.9, 12.6, -0.6, 0xb9bec1, 0x7d8285);                 // 分析三外面往下的樓梯
ghost(13.2, -2.25, 1.2, 3.3);
wall(11.2, -7.822, 11.2, -4.7);
panel(...seg(9.4, -0.9, 9.4, -4.7), C.sky, { y: 0.5, h: H - 0.48, t: T + 0.04 });          // 別家的窗戶，外面有鐵窗
for (let i = 0; i < 26; i++) { const [x, z] = at(9.51, -0.9 - i * 0.152); fixed.push([x, 0.45, z, 0.02, 0.84, 0.02, 0xdadfe2, slope]); }
const aircon = () => ['metal', ['sparks', 'dust'], 24, cuboid(0.78, 0.58, 0.3), [[0, 0, 0, 0.78, 0.58, 0.3, 0xe4e3dc], [-0.12, 0.06, 0.15, 0.46, 0.46, 0.01, 0x3a3f45], [-0.12, 0.25, 0.156, 0.46, 0.02, 0.01, 0xc6cbd0], [-0.12, 0.06, 0.156, 0.02, 0.46, 0.01, 0xc6cbd0], [0.29, 0.1, 0.15, 0.12, 0.36, 0.006, 0xc9c8c0]]];
put(aircon(), 11.45, 0, -6.75, Math.PI / 2); put(aircon(), 11.45, 0, -2.1, Math.PI / 2); put(aircon(), 11.45, 0, -1.2, Math.PI / 2);
prop(...spot(9.74, -4.0), [[0, 0, 0, 0.6, 0.78, 0.5, 0xb4babd], [0, 0.78, 0, 0.62, 0.05, 0.52, 0xd5dadc], [0, 0.832, 0.03, 0.44, 0.003, 0.32, 0x6b7278], [0, 0.83, -0.2, 0.03, 0.16, 0.03, 0xc3c8cc]],
  { rot: Math.PI / 4, mass: 18, hull: cuboid(0.6, 0.82, 0.5), kind: 'metal', fx: ['water'] });   // 不鏽鋼洗手台
put(bigPlant(), 12.3, 0, 1.15); put(bin(0x5b6670), 10.2, 0, 0.3);

// ==== 米白鐵門進去的另一間辦公室：客廳、廚房、浴廁、麻將間、攝影棚 ====
// 位置由 IMG_2656～2662 推算：客廳天花板的格線當尺，再用地板木紋磚（寬 15 公分）校正其他幾間。
// 攝影棚沒有照片（裡面有人在用）：大小是用隔壁幾面牆圍出來的，擺設是照用途放的。
floor([[-3.38, -6.76], [-0.2, -6.76], [-0.2, -7.04], [1.87, -7.04], [1.87, -10.45], [1.9, -11], [-3.38, -11.5]], F.loft, planks, Math.PI / 2);
floor(rect(-3.38, -6.76, -0.2, -4.8), F.loft, planks, Math.PI / 2);
floor([[-0.2, -7.04], [1.87, -7.04], [1.87, -5], [0.1, -5], [0.1, -4.8], [-0.2, -4.8]], 0x8a7470, tiles);
floor([[-3.38, -4.8], [-6.6, -4.8], [-7.2, -7.33], [-3.38, -7.33]], F.loft, planks, Math.PI / 2);
floor(rect(-7.2, -11.5, -3.38, -7.33), 0x8f9094, planks, Math.PI / 2);
wall(-3.38, -11.5, 1.9, -11);                                   // 客廳北牆是斜的
wall(-3.38, -8.33, -3.38, -11.5);
wall(-3.38, -4.8, -3.38, -6.37);
wall(-7.2, -7.33, -3.38, -7.33);
wall(-2.37, -6.76, -0.2, -6.76); wall(-0.2, -7.04, 1.87, -7.04);   // 冷氣那面牆，左邊一段凸出來（後面是浴廁）
wall(-0.2, -7.04, -0.2, -6.28); wall(-0.2, -5.43, -0.2, -4.8);
wall(-6.6, -4.8, -6.05, -4.8); wall(-6.6, -4.8, -7.2, -7.33);
wall(-7.2, -7.33, -7.2, -11.5); wall(-7.2, -11.5, -3.38, -11.5);
for (const [a, b] of [[0.06, 0.32], [0.37, 0.65], [0.7, 0.98]]) panel(-6.6 - 0.6 * a, -4.8 - 2.53 * a, -6.6 - 0.6 * b, -4.8 - 2.53 * b, C.sky, { y: 0.88, h: H - 0.86, t: T + 0.04 });   // 麻將間的三扇窗
prop(1.87, 0, -9.97, [[0, 0, 0, 0.76, H, 0.07, 0x8d9a98], [0, 0.5, 0.037, 0.2, 0.62, 0.004, C.red], ...[0.62, 0.78, 0.94].map(y => [0, y, 0.041, 0.1, 0.09, 0.003, 0x24272b]), [-0.12, 0.42, 0.04, 0.3, 0.06, 0.03, 0x4a2c1a]],
  { rot: Math.PI / 2, mass: 16, opacity: 0.85, anchored: true, hull: cuboid(0.76, H, 0.07), kind: 'glass' });   // 毛玻璃門，貼著紅色春聯
pane(-3.38, -6.47, -3.38, -7.23, 0xe6ddca, { t: 0.06, mass: 16, ...board });          // 麻將間的門
pane(-3.38, -7.43, -3.38, -8.23, 0x2b2422, { t: 0.06, mass: 16, ...board });          // 攝影棚的深色門
pane(-0.2, -6.18, -0.2, -5.53, 0xe6ddca, { t: 0.05, mass: 16, ...board });            // 浴廁的門

const west = -Math.PI / 2, east = Math.PI / 2;                // 椅子面向西、面向東
// 客廳
const RATTAN = 0x4a2618, WEAVE = 0x8a5230;
prop(-2.9, 0, -9.68, [[0, 0.3, 0, 1.86, 0.08, 0.66, WEAVE], [0, 0.18, -0.31, 1.86, 0.12, 0.04, RATTAN], [0, 0.84, 0.32, 1.86, 0.06, 0.06, RATTAN], ...[-0.6, 0, 0.6].map(x => [x, 0.38, 0.32, 0.5, 0.46, 0.03, WEAVE]),
  ...[-0.91, -0.3, 0.3, 0.91].map(x => [x, 0.38, 0.32, 0.07, 0.46, 0.05, RATTAN]), ...[-0.91, 0.91].flatMap(x => [[x, 0, -0.29, 0.06, 0.6, 0.06, RATTAN], [x, 0, 0.32, 0.06, 0.6, 0.06, RATTAN], [x, 0.58, 0, 0.07, 0.05, 0.68, RATTAN]])],
  { rot: west, mass: 24, hull: [[0, 0, 0, 1.88, 0.38, 0.7], [0, 0.38, 0.32, 1.88, 0.52, 0.07]], ...board });   // 藤編長椅
prop(-1.96, 0, -9.72, [[0, 0.42, 0, 1.18, 0.04, 0.6, RATTAN], [0, 0.46, 0, 1.06, 0.006, 0.48, 0x2a2220], [0, 0.14, 0, 1.08, 0.02, 0.5, WEAVE], [0, 0.34, 0.27, 1.08, 0.06, 0.03, WEAVE], [0, 0.34, -0.27, 1.08, 0.06, 0.03, WEAVE], ...[-0.55, 0.55].flatMap(x => [-0.26, 0.26].map(z => [x, 0, z, 0.05, 0.42, 0.05, RATTAN]))],
  { rot: east, mass: 14, hull: [[0, 0.42, 0, 1.18, 0.046, 0.6], [0, 0.14, 0, 1.08, 0.02, 0.5], ...[-0.55, 0.55].flatMap(x => [-0.26, 0.26].map(z => [x, 0, z, 0.05, 0.42, 0.05]))], ...board });   // 藤編茶几
const router = () => ['plastic', ['sparks'], 0.5, cuboid(0.2, 0.04, 0.14), [[0, 0, 0, 0.2, 0.035, 0.14, 0x1e2125], ...[-0.08, -0.03, 0.03, 0.08].map(x => [x, 0.03, -0.06, 0.012, 0.16, 0.012, 0x1e2125]), [0, 0.02, 0.071, 0.08, 0.006, 0.002, 0x57c7ff]]];
put(carton(0.26, 0.13, 0.17, 0xf0c419), -2.0, 0.468, -9.32, 0.2); put(router(), -1.8, 0.468, -9.3, 2.2); put(tissue(0x7a5fb5), -1.82, 0.468, -9.62, 1.4); put(backpack(), -2.0, 0.468, -9.85, 0.4);
put(bottle(0xf3d24b), -2.13, 0.468, -10.12); put(bottle(0xf3d24b), -2.02, 0.468, -10.17); put(snack(), -1.8, 0.468, -10.12, 1.2);
chair(-1.25, -10.25, west, C.black, false, 'guest');
put(drawers(0x24272b), -3.06, 0, -11.12, east); put(carton(0.3, 0.22, 0.26), -3.1, 0.585, -11.18, 1.5); put(router(), -2.98, 0.585, -10.96, 1.4);
for (const x of [0.42, 0.84, 1.26]) put(drawers(0x24272b), x, 0, -7.36, Math.PI);
stack(1.42, -7.86, 0.1, carton(0.5, 0.36, 0.38), carton(0.44, 0.32, 0.36)); put(carton(0.36, 0.3, 0.34, 0xa87c4d), 0.42, 0.585, -7.36); put(carton(0.5, 0.34, 0.36), 1.05, 0.585, -7.34); put(carton(0.46, 0.3, 0.34), 1.05, 0.93, -7.34, 0.05);
put(carton(0.72, 0.46, 0.5), 0.72, 0, -8.1, -0.08);
for (const x of [-0.5, -1.12]) {                              // 靠牆兩張貼了紙條的椅子
  chair(x, -7.16, 0, C.black, false, 'guest');
  put(['paper', ['paper'], 0.05, cuboid(0.2, 0.012, 0.28), [[0, 0, 0, 0.2, 0.004, 0.28, 0xfbfaf5], [0, 0.004, -0.04, 0.09, 0.001, 0.05, 0x5b6670]]], x, 0.495, -7.17, 0.15);
}
prop(-3.27, 0, -6.02, [0, 1, 2, 3].map(i => [i % 2 * 0.03, 0, -0.1 + i * 0.065, 0.1, 1.26, 0.05, i % 2 ? 0xd9cfb8 : 0xe6ddca]), { mass: 7, anchored: true, hull: cuboid(0.13, 1.26, 0.27) });   // 收起來的摺疊門

// 廚房：流理台靠南牆，往裡面走是浴廁
prop(-1.27, 0, -5.16, [[0, 0, 0, 1.96, 0.85, 0.56, 0xf4f3ef], [0, 0.85, 0, 2.0, 0.04, 0.6, 0xa9794a], ...[-0.72, -0.36, 0, 0.36, 0.72].flatMap(x => [[x + 0.18, 0.05, -0.281, 0.006, 0.78, 0.003, 0xc9c8c0], [x, 0.74, -0.29, 0.14, 0.015, 0.02, 0x24272b]]), [-0.28, 0.891, -0.04, 0.42, 0.003, 0.34, 0x6b7278], [-0.28, 0.89, 0.2, 0.03, 0.2, 0.03, 0xc3c8cc], [-0.28, 1.07, 0.13, 0.03, 0.03, 0.15, 0xc3c8cc]],
  { mass: 70, anchored: true, hull: [[0, 0, 0, 1.96, 0.85, 0.56], [0, 0.85, 0, 2.0, 0.04, 0.6]], kind: 'wood', fx: ['dust', 'water'] });
panel(-2.27, -4.87, -0.3, -4.87, 0xd5d3dc, { y: 0.89, h: H - 0.9, t: 0.03 });          // 圓點壁紙
for (let r = 0; r < 3; r++) for (let i = 0; i < 16; i++) fixed.push([-2.18 + i * 0.12, 0.93 + r * 0.12, -4.888, 0.08, 0.08, 0.006, r % 2 ? 0xf1efe6 : 0xa9a7b4]);
put(['plastic', ['water', 'sparks'], 7, cuboid(0.26, 0.38, 0.4), [[0, 0, 0, 0.26, 0.38, 0.36, 0xf4f5f5], [0, 0.02, -0.19, 0.2, 0.03, 0.1, 0xd5dadc], [0, 0.26, -0.2, 0.08, 0.08, 0.06, 0x3a3f45], [0, 0.36, 0, 0.262, 0.012, 0.362, 0x2f8f8a]]], -0.5, 0.895, -5.14);   // 飲水機
put(['metal', [], 1.4, cuboid(0.42, 0.14, 0.3), [[0, 0, 0, 0.42, 0.02, 0.3, 0xf4f3ef], ...[-0.2, 0.2].map(x => [x, 0.02, 0, 0.012, 0.1, 0.3, 0xf4f3ef]), ...[-0.12, -0.04, 0.04].map(x => [x, 0.02, 0, 0.015, 0.22, 0.24, 0xc3c8cc]), [0.14, 0.02, -0.08, 0.08, 0.12, 0.08, 0xffffff]]], -0.98, 0.895, -5.1);   // 碗盤架
put(['metal', ['water', 'sparks'], 4.5, cuboid(0.32, 0.27, 0.32), [[0, 0, 0, 0.3, 0.2, 0.3, 0x4f9a35], [0, 0.2, 0, 0.31, 0.04, 0.31, 0xc3c8cc], [0, 0.24, 0, 0.07, 0.05, 0.07, 0x1e2125], [0, 0.03, -0.151, 0.07, 0.09, 0.006, 0x1e2125], ...[-0.17, 0.17].map(x => [x, 0.15, 0, 0.05, 0.03, 0.08, 0x1e2125])]], -2.02, 0.895, -5.14);   // 綠色大電鍋
fixed.push([-1.45, 0, -5.88, 0.78, 0.012, 0.5, 0x4a1e18], [-1.45, 0.002, -5.88, 0.7, 0.012, 0.42, 0x9a5226]);   // 腳踏墊
for (let i = 0; i < 12; i++) fixed.push([-1.75 + i % 4 * 0.2, 0.004, -6.0 + Math.floor(i / 4) * 0.12, 0.04, 0.012, 0.04, i % 2 ? 0xf4f1ea : 0xf3d24b]);
put(bin(0xe5486f), -2.46, 0, -5.05);
prop(-3.2, 0, -5.45, [[0, 0, 0, 0.12, 0.05, 0.3, 0x3f8fc4], [0, 0.05, 0, 0.025, 1.15, 0.025, C.grey], [0, 0, 0.36, 0.14, 0.12, 0.26, 0x24272b], [0, 0.1, 0.36, 0.025, 0.95, 0.025, 0xd9dcdf], [0, 0.82, 0, 0.12, 0.28, 0.2, 0xf3c83a]], { mass: 2, hull: [[0, 0, 0.18, 0.14, 0.12, 0.62], [0, 0.12, 0.18, 0.05, 1.05, 0.4]] });   // 掃把、拖把

// 浴廁
prop(1.55, 0, -5.42, [[0, 0, 0, 0.36, 0.4, 0.55, 0xc7a9a4], [0, 0.4, 0.3, 0.4, 0.36, 0.18, 0xc7a9a4], [0, 0.4, -0.04, 0.3, 0.03, 0.4, 0xf0eee9], [0, 0.76, 0.3, 0.06, 0.012, 0.06, C.grey]], { rot: east, mass: 30, hull: [[0, 0, 0, 0.36, 0.4, 0.55], [0, 0.4, 0.3, 0.4, 0.38, 0.18]], ...ware });
prop(1.58, 0, -6.1, [[0, 0.7, 0, 0.52, 0.14, 0.4, 0xc7a9a4], [0, 0, 0.08, 0.16, 0.7, 0.16, 0xc7a9a4], [0, 0.84, -0.04, 0.36, 0.003, 0.22, 0xb9a09c], [0, 0.84, 0.15, 0.04, 0.12, 0.04, C.grey]], { rot: east, mass: 20, hull: [[0, 0.7, 0, 0.52, 0.14, 0.4], [0, 0, 0.08, 0.16, 0.7, 0.16]], ...ware });
prop(1.66, 0, -6.62, [...[0.3, 0.7, 1.1].map(y => [0, y, 0, 0.24, 0.02, 0.44, 0xd9dcdf]), ...[-0.11, 0.11].flatMap(x => [-0.2, 0.2].map(z => [x, 0, z, 0.02, 1.2, 0.02, 0xd9dcdf])), [0, 0.72, -0.08, 0.16, 0.1, 0.2, 0x7a5fb5], [0, 0.72, 0.12, 0.1, 0.18, 0.08, 0x4fa36b], [0, 0.32, 0, 0.18, 0.12, 0.26, 0xf4f1ea]], { mass: 5, hull: cuboid(0.26, 1.2, 0.46), kind: 'metal', fx: ['paper', 'water'] });   // 置物架
put(bin(0xd9dcdf), 0.3, 0, -5.2);

// 麻將間：電動麻將桌蓋著絨布，掀開底下還有牌
prop(-5.15, 0, -6.02, [[0, 0, 0, 0.62, 0.1, 0.62, 0x24272b], [0, 0.1, 0, 0.2, 0.48, 0.2, 0x1e2125], [0, 0.58, 0, 0.94, 0.14, 0.94, 0x2b2422], [0, 0.72, 0, 0.94, 0.03, 0.94, 0x6b4a3a], [0, 0.735, 0, 0.82, 0.018, 0.82, 0x2f7a4c], [0, 0.753, 0, 0.16, 0.004, 0.16, 0x24272b]],
  { mass: 34, hull: [[0, 0, 0, 0.62, 0.1, 0.62], [0, 0.1, 0, 0.2, 0.48, 0.2], [0, 0.58, 0, 0.94, 0.173, 0.94]], kind: 'wood', fx: ['sparks', 'dust'] });
for (let i = 0; i < 4; i++) for (const k of [-0.13, 0.13]) {   // 牌：每邊兩截
  const a = i * Math.PI / 2, s = Math.sin(a), c = Math.cos(a);
  put(['plastic', [], 0.4, cuboid(0.24, 0.05, 0.05), [[0, 0, 0, 0.24, 0.018, 0.05, 0x3f9a5c], [0, 0.018, 0, 0.24, 0.032, 0.05, 0xfbf7ea], ...[-3, -2, -1, 0, 1, 2, 3].map(j => [j * 0.034 + 0.017, 0.0181, 0, 0.002, 0.0322, 0.0505, 0xb9b29c])]], -5.15 + 0.3 * s + k * c, 0.756, -6.02 + 0.3 * c - k * s, a);
}
put(['soft', ['dust'], 1.6, cuboid(1.02, 0.02, 1.02), [[0, 0, 0, 1.02, 0.02, 1.02, 0x2a1524], ...[-0.505, 0.505].flatMap((v, i) => [[v, -0.2 - i * 0.06, 0, 0.015, 0.2 + i * 0.06, 1.0, 0x23111e], [0, -0.24 + i * 0.05, v, 1.0, 0.24 - i * 0.05, 0.015, 0x23111e]]), [0.1, 0.02, 0.05, 0.7, 0.012, 0.02, 0xe6ddca]]], -5.15, 0.81, -6.02);
chair(-5.3, -6.86, Math.PI, C.black, false, 'guest'); put(['soft', ['dust'], 0.6, cuboid(0.36, 0.11, 0.34), [[0, 0, 0, 0.36, 0.11, 0.34, 0x1f66b5]]], -5.3, 0.495, -6.87);
chair(-4.22, -5.9, west, C.black, false, 'guest');

// 攝影棚：綠幕靠北牆，鏡頭從南邊拍過去
const legs = [[0, 0, 0, 0.62, 0.03, 0.05, 0x1e2125], [0, 0, 0, 0.05, 0.03, 0.62, 0x1e2125]], foot = [0, 0, 0, 0.56, 0.03, 0.56];
const softbox = (x, z, rot) => prop(x, 0, z, [...legs, [0, 0.03, 0, 0.04, 1.15, 0.04, 0x3a3f45], [0, 1.05, 0.06, 0.74, 0.54, 0.16, 0x1e2125], [0, 1.08, 0.142, 0.68, 0.48, 0.008, 0xfff6dc], [0, 0.95, -0.06, 0.12, 0.14, 0.16, 0x3a3f45]],
  { rot, mass: 6, hull: [foot, [0, 0.03, 0, 0.05, 1.02, 0.05], [0, 1.05, 0.04, 0.74, 0.54, 0.2]], kind: 'metal', fx: ['sparks', 'dust'] });
const film = (x, z, rot) => prop(x, 0, z, [...legs, [0, 0.03, 0, 0.05, 1.12, 0.05, 0x3a3f45], [0, 1.15, 0, 0.16, 0.18, 0.3, 0x24272b], [0, 1.19, 0.2, 0.1, 0.1, 0.12, 0x101214], [0, 1.2, 0.262, 0.08, 0.08, 0.004, 0x3f6f95], [0.12, 1.2, -0.04, 0.1, 0.09, 0.015, 0x57c7ff], [0, 1.33, -0.02, 0.04, 0.05, 0.16, 0x1e2125], [-0.06, 1.3, 0.14, 0.02, 0.02, 0.004, C.red], [0.02, 1.08, -0.28, 0.02, 0.02, 0.34, 0x24272b]],
  { rot, mass: 6, hull: [foot, [0, 0.03, 0, 0.06, 1.12, 0.06], [0, 1.15, 0.04, 0.18, 0.22, 0.4]], kind: 'metal', fx: ['sparks'] });
const flight = (w, h, d) => ['metal', ['sparks', 'dust'], 9, cuboid(w, h, d), [[0, 0, 0, w, h, d, 0x24272b], [0, h * 0.62, 0, w + 0.004, 0.015, d + 0.004, 0xb4babd], ...[-1, 1].flatMap(a => [-1, 1].map(b => [a * w * 0.48, 0, b * d * 0.48, 0.035, h + 0.004, 0.035, 0xb4babd])), [0, h * 0.4, d / 2, 0.14, 0.04, 0.012, 0xb4babd]]];   // 器材箱
pane(-6.55, -11.32, -4.25, -11.32, 0x2fa84f, { t: 0.03, h: 1.29, mass: 8, max: 9, kind: 'soft', fx: ['dust'] });   // 綠幕，下面拖到地上
fixed.push([-5.4, 0, -10.55, 2.3, 0.008, 1.5, 0x2fa84f]);
softbox(-6.65, -9.5, 2.45); softbox(-4.1, -9.5, -2.45); film(-5.4, -8.72, Math.PI); film(-4.35, -8.75, -2.75);
prop(-6.72, 0, -10.45, [...legs, [0, 0.03, 0, 0.04, 1.4, 0.04, 0x3a3f45], [0.35, 1.4, 0, 1.0, 0.03, 0.03, 0x3a3f45], [0.85, 1.3, 0, 0.06, 0.11, 0.06, 0x6b7278], [-0.12, 1.32, 0, 0.12, 0.08, 0.1, 0x24272b]], { rot: -0.35, mass: 5, hull: [foot, [0, 0.03, 0, 0.05, 1.37, 0.05], [0.35, 1.4, 0, 1.0, 0.04, 0.04]], kind: 'metal', fx: ['sparks'] });   // 收音桿
put(stool(0xf4f1ea), -4.75, 0, -10.6); put(bigPlant(), -6.25, 0, -10.95);
table(-6.3, -7.76, 1.3, 0.6, { top: 0x3a3f45, leg: 0x24272b }); monitor(-6.55, -7.68, Math.PI); put(laptop(0x3a3d42), -6.05, TOP, -7.8, Math.PI); put(mug(), -5.78, TOP, -7.65);
put(['plastic', [], 0.4, cuboid(0.28, 0.03, 0.22), [[0, 0, 0, 0.28, 0.02, 0.22, 0x1e2125], ...[-0.09, 0, 0.09].map(x => [x, 0.02, 0.085, 0.045, 0.004, 0.045, 0xffffff])]], -6.3, TOP, -7.95, 0.3);   // 場記板
chair(-6.3, -8.4, Math.PI, C.black, false, 'guest');
stack(-3.82, -11.05, 0.05, flight(0.62, 0.34, 0.44), flight(0.56, 0.28, 0.4)); put(flight(0.5, 0.4, 0.4), -3.78, 0, -10.35, west); put(flight(0.44, 0.24, 0.34), -4.6, 0, -7.68);
prop(-3.55, 0.02, -9.0, [[0, 0, 0, 0.03, 0.9, 0.9, 0xd8dcdf], [0.016, 0.03, 0, 0.004, 0.84, 0.84, 0xf3d9a0]], { mass: 1.5, anchored: true, hull: cuboid(0.035, 0.9, 0.9), kind: 'soft' });   // 反光板
for (let i = 0; i < 6; i++) fixed.push([-7.125, 0.35, -8.2 - i * 0.52, 0.04, 0.8, 0.46, i % 2 ? 0x3a3f45 : 0x565c63]);   // 吸音棉
for (const [x, z, w, d] of [[-5.4, -8.3, 0.02, 0.8], [-5.05, -7.92, 0.72, 0.02], [-6.2, -9.0, 0.02, 0.9], [-6.42, -9.44, 0.44, 0.02]]) fixed.push([x, 0, z, w, 0.012, d, 0x1e2125]);   // 地上的線

// 固定的東西到這裡都齊了，合成兩個 mesh
merge(fixed, true);
merge(skirting, false);

// ---- 標籤 ----
label('大門', 2.6, -5);
label('草皮牆', 2.85, -0.5);
label('弧形走道', ...at(0, -5));
label('米白鐵門', 1.87, -9.95);
label('客廳', -0.6, -9);
label('廚房', -1.4, -5.8);
label('浴廁', 0.8, -6);
label('麻將間', -5.15, -6);
label('攝影棚（沒有照片，大小是推算的）', -5.4, -9.4);
label('橫向走道', ...at(0.4, 0));
label('樓梯（上頂樓、下樓）', ...at(-2.7, 2.6));
label('窗邊', ...at(-8.4, 1.3));
label('電梯 ×2', ...at(3.1, 1.3));
label('女廁', ...at(6.1, 1.3));
label('男廁', ...at(8.1, 1.3));
label('逃生門', ...at(9.4, 0));
label('安全梯', ...at(11.4, 2));
label('陽台', ...at(10.1, -3.2));
label('分析三鐵門', 11.3, -4.3);
label('這段沒有照片，先用推測的', 11.1, 2.3);
label('分析一會議室', 0.85, -3.7);
label('分析二會議室', 5.35, -2.6);
label('分析三會議室', 9.1, -2.4);
label('PM二區', -4.25, -2.95);
label('PM一區', -1.2, -2.95);
label('PM小桌2', -4.15, 0.4);
label('PM小桌1', -1.1, 0.4);
label('董事長', -4.45, 3);
label('總監', -0.3, 3);
label('窗戶', -6.05, -1);
label('書架柱', -2.65, -0.45);
label('零食區', 5.4, 0.4);
label('木門（通陽台）', 8.8, 0.75);
label('行政區', 7.9, 2.75);
label('工程師二區', 2.33, 3.25);
label('工程師一區', 2.37, 7.1);
label('柱子', 2.83, 4.8);
label('白板', 0.5, 5.1);
label('機房', 7.5, 5.65);
label('小空間', 7.45, 7.3);
label('廁所', 9.7, 7.2);
label('單人會議室', 7.2, 8.9);
label('茶水間', 4, 11.6);
return { cutaway, boxes, propMat };                                           // 遊戲每格把人的位置寫進 cutaway.hero.value；不寫就是完整的牆
}
