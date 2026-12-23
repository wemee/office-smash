// 紙屑大戰（生存）：波次、同事怎麼圍攻、主角的血量和紙屑、掩護、倒地、畫面上的字、紀錄。
// 用一般 <script> 載入，只有 createPaper 一個全域函式。
//
// 流程：arm() 把辦公室變成戰場（整間只做一次）→ 玩家第一次動時 begin() 開始第 1 波 → step() 每格跑同事的 AI 和計時
//        → 主角倒地演完，ended 變成 true → game.html 叫 finish() 結算
// 分工：紙屑怎麼飛、打到誰在 people.js（打中了會叫這裡的 hit()）；什麼時候丟、手勢在 weapons.js；血、紙屑、波次、同事去哪裡在這裡
//
// project：在畫面上的哪裡，看不到就回傳 null｜jolt({ x, z }, 多重)：主角被丟中，鏡頭和人往那邊推｜tip(字, 秒數)：下面那行提示｜show：填結算卡片（rush.js）
function createPaper({ THREE, scene, player, facing, people, breaking, weapons, project, phone, jolt, tip, show, on = () => {}, cue = () => {} }) {

// ---- 規則：想調難度先改這裡 ----
const TUNE = {
  hp: 8, safe: 1.2, heal: 2,                       // 幾滴血、被丟中之後幾秒不會再扣、每過一波補幾滴
  ammo: 5, pick: [0.6, 1],                         // 最多帶幾顆、多近會自己撿起來：地上的、桌上的（人走不進桌子，要伸手拿）
  copier: 0.7, refill: 12,                         // 離事務機多近會補滿、補一次要等幾秒
  speed: 14, reach: { manual: 8, auto: 6.5, high: 12 }, boost: 1.25,   // 主角丟的球速、丟多遠（high：跳起來或站在桌上，球速也乘上 boost）
  still: 0.3, cover: 0.55,                         // 停下來幾秒、掩護多近，就自己蹲下
  tall: [1.65, 1.05], aim: [1.1, 0.3],             // 站著、蹲著：主角多高、同事瞄多高
  steady: 0.25,                                    // 主角沒在走時，同事最多偏幾公尺。在走時看 WAVES 的 blur
  calm: 2, next: 1.6,                              // 每波開始大家停幾秒不丟、過關後隔幾秒開始下一波
  anger: 0.9,                                      // 旁邊的人被丟中生氣加入，每多一個，大家出手的間隔就乘這個
  range: [3, 6], loose: 1.5, lose: 7,              // 同事站在離主角多遠的地方丟、找不到位置時最近可以多近、主角跑多遠就換位置
  shots: 2, blocked: 4,                            // 同一個位置丟幾顆、連續被家具擋住幾顆，就換位置
  hiding: 1.75,                                    // 主角蹲著時，大家出手的間隔乘幾倍。乘 1 的話被圍攻時躲著跟一直走差不多，掩護等於沒用
  stuck: 15,                                       // 幾秒站不到丟得到的位置，就重新找；再過 5 秒還是不行，直接放到主角附近
  fall: 1.5,                                       // 倒地演幾秒才結算
};
// 每一波：count 幾個人｜gap 全部的人合起來多久丟一顆｜lead 提前量（飛行時間的幾成）｜blur 主角在走時偏幾公尺｜speed 球速｜walk 走多快｜need 每個人要中幾次
const WAVES = [
  { count: 5, gap: 2.8, lead: 0, blur: 1.3, speed: 10, walk: 2.4, need: 3 },
  { count: 7, gap: 2.4, lead: 0.15, blur: 1.2, speed: 10.5, walk: 2.6, need: 3 },
  { count: 9, gap: 2.1, lead: 0.3, blur: 1.1, speed: 11, walk: 2.8, need: 4 },
  { count: 11, gap: 1.9, lead: 0.4, blur: 1, speed: 11.5, walk: 3, need: 4 },
  { count: 13, gap: 1.7, lead: 0.5, blur: 0.9, speed: 12, walk: 3.2, need: 5 },
  { count: 14, gap: 1.5, lead: 0.6, blur: 0.8, speed: 12.5, walk: 3.3, need: 5 },
];
const waveOf = n => WAVES[n - 1] ?? { count: 14, gap: Math.max(0.8, 1.5 - 0.1 * (n - 6)), lead: Math.min(0.8, 0.6 + 0.05 * (n - 6)), blur: Math.max(0.4, 0.8 - 0.1 * (n - 6)), speed: 13, walk: 3.4, need: 5 };
const HANDS = { manual: '手動', auto: '自動攻擊' }, STORE = 'office-best-paper';
const clamp = THREE.MathUtils.clamp, rand = (a, b) => a + Math.random() * (b - a), pick = list => list[Math.random() * list.length | 0];
const { grid } = people;

// ---- 這一局 ----
// state：off 沒在玩、ready 備好了等玩家動、run 打仗中、down 主角倒地、over 結算
let state = 'off', hands = 'manual', clock = 0, time = 0, wave = 0, rule = WAVES[0], calm = 0, rest = 0, joined = 0;   // calm：還有幾秒不丟｜rest：過關了，還有幾秒開始下一波｜joined：這一波生氣加入的有幾個
let hp = 0, ammo = 0, safe = 0, refill = 0, throws = 0, hits = 0, kills = 0, held = false;   // held：這間辦公室已經變成戰場了
let still = 0, hidden = false, taught = false, under = 0, moving = false, pace = 0, floor = 0;         // under：腳下的地板或桌面多高｜floor：倒地幾秒了
const me = { x: 0, y: 0, z: 0 }, foes = new Map();            // 參戰的人 → { need 還要中幾次, shots 這裡丟了幾顆, blocked 連續被擋幾顆, out 幾秒沒站在丟得到的位置, bad, next 什麼時候再想, close 就在旁邊也丟, x z vx vz 走多快, moved 為了 stuck 換過位置了 }
const covers = [], copiers = [];
const standing = p => !p.ko, alive = () => { let n = 0; for (const p of foes.keys()) if (standing(p)) n++; return n; };
const DAZED = { getup: true, shake: true, stumble: true, held: true };   // 這些狀態做完會自己變成 idle，這時派他走路會壞掉

// 同事丟得多準。people.js 每次丟的時候來問
const style = {
  flight: far => Math.max(0.12, far / rule.speed),
  lead: far => rule.lead * far / rule.speed,
  get blur() { return moving ? rule.blur : TUNE.steady; },
  get high() { return under + TUNE.aim[+hidden]; },           // 瞄腳下的地板或桌面往上算，不是跳起來的高度，不然一直跳就躲得掉
};
const rules = { style, hit, missed, get tall() { return TUNE.tall[+hidden]; } };

function prepare() {                                          // 變成戰場：鎖門、東西打不壞、不參戰的地方封起來
  held = true;
  for (const p of people.list) if (p.job) people.release(p);
  breaking.hold();
  people.enclose(rules, player.translation());
  weapons.bare(api);
  for (const rec of breaking.props) {
    const { mid, half } = rec.box;
    if (rec.kind === 'metal' && rec.mass >= 40 && rec.fx.includes('paper')) copiers.push(rec);   // 事務機，跟 chaos.js 認的方法一樣
    if (mid.y - half.y > 0.3 || mid.y + half.y < 0.6 || rec.clear || rec.exit || rec.locked || people.isDoor(rec)) continue;   // 玻璃、門、桌上的東西不算掩護
    if (rec.anchored || breaking.heavy(rec)) covers.push(rec);
  }
}
function arm(way) {                                           // 每次繼續都會叫，打到一半不能重設
  if (state !== 'off' && state !== 'ready') return;
  if (!held) prepare();
  state = 'ready'; hands = way;
  time = wave = calm = rest = joined = safe = refill = throws = hits = kills = still = floor = 0;
  hp = TUNE.hp; ammo = TUNE.ammo; hidden = false;
  draw();
}
function begin() { if (state !== 'ready') return; state = 'run'; Object.assign(me, player.translation()); start(); }
function cancel() { if (state === 'ready') state = 'off'; draw(); }

function start() {                                            // 下一波：先挑剛爬起來的，再挑離主角近的
  rule = waveOf(++wave); calm = TUNE.calm; joined = 0;
  const last = new Set(foes.keys()), far = p => Math.hypot(p.x - me.x, p.z - me.z) - (last.has(p) ? 100 : 0);
  const team = people.list.filter(p => p !== people.big && p !== people.slim).sort((a, b) => far(a) - far(b)).slice(0, rule.count);
  for (const p of last) if (!team.includes(p)) { p.foe = false; people.release(p); }
  foes.clear();
  for (const p of team) enlist(p);
  shout(`第 ${wave} 波`);
}
function enlist(p) {
  p.foe = true; p.nerve = 0;                                  // nerve 0：主角走到面前也不跑
  foes.set(p, { need: rule.need, shots: 0, blocked: 0, out: 0, bad: 0, next: clock + rand(0, 0.4), close: false, moved: false, x: p.x, z: p.z, vx: 0, vz: 0 });
}
function clear() {                                            // 全部倒地：過關。同一格主角也倒了，算過關
  people.rise();
  rest = TUNE.next; hp = Math.min(TUNE.hp, Math.max(0, hp) + TUNE.heal);
  shout('過關！');
}

// ---- 打中人（people.js 叫的）。b.by：誰丟的，主角是 null ----
function hit(b, p, dir) {
  if (!p) return ouch(b, dir);
  const flat = Math.hypot(dir.x, dir.z) || 1, x = dir.x / flat, z = dir.z / flat, at = p.at[0];
  const bonk = strength => people.emit('hit', p, { x: p.x - x * 0.2, y: at.y + 0.2, z: p.z - z * 0.2 }, dir, strength);
  if (p === people.big || p === people.slim) { bonk(0.25); people.flinch(p, x, z, 0.4); people.say(p, 'hurt'); return; }   // 師父和瘦的不參戰
  if (state !== 'run' || rest > 0) { people.flinch(p, x, z, 0.4); return; }
  const angry = !foes.has(p);
  if (angry) { enlist(p); joined++; }
  const m = foes.get(p);
  hits++;
  if (--m.need > 0) { bonk(0.35); people.flinch(p, x, z, 0.5); m.next = 0; if (angry) { p.hush = 0; people.yell(p, 'angry', 0.8, 1); } else people.yell(p, 'hurt', 0.5, 0.3); return; }
  kills++;
  bonk(0.8);
  people.floor(p, x * 4, 4, z * 4);
  p.hush = 0; people.yell(p, 'hurt', 0.9, 0.8);
}
function missed(b, thing) {                                   // 碰到人以外的東西。thing：是家具，不是牆或地板
  const m = foes.get(b.by);
  if (!m) return;
  if (thing) m.blocked++; else { m.blocked = 0; m.shots++; }
}
let hurt = 0;                                                 // 被丟中往後仰，1 退到 0
function ouch(b, dir) {
  const m = foes.get(b.by);
  if (m) { m.blocked = 0; m.shots++; }
  if (state !== 'run' || rest > 0 || safe > 0) return;
  hp--; safe = TUNE.safe; hurt = 1;
  jolt(dir, hp > 0 ? 1 : 2);
  cue({ type: 'weapon', id: hp > 0 ? 'ouch' : 'faint', pos: me });
  bang(life);
  if (b.by) blow = Math.atan2(b.by.x - me.x, b.by.z - me.z);
}
let blow = 0;                                                 // 最後一顆從哪個方向來
function collapse() {                                         // 面向丟的人往後倒。背後是牆或桌子就轉開一點，不然腳會穿出去
  state = 'down'; hidden = false; floor = 0;
  const turn = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, Math.PI].find(t => people.sightline(eye.set(me.x, me.y + 0.35, me.z), body.set(me.x - Math.sin(blow + t) * 1.7, me.y + 0.35, me.z - Math.cos(blow + t) * 1.7))) ?? 0;
  facing.set(Math.sin(blow + turn), 0, Math.cos(blow + turn));
}

// ---- 主角丟（weapons.js 叫的） ----
const from = new THREE.Vector3(), aimed = new THREE.Vector3(), body = new THREE.Vector3(), eye = new THREE.Vector3();
let high = false;                                             // 跳起來或站在桌上：丟得更遠、更平
function plan(p, at) {                                        // 算出手的位置 from、要飛到哪裡 aimed（跟 from 的距離），回傳飛幾秒。p：丟誰，沒有就丟向 at
  const speed = TUNE.speed * (high ? TUNE.boost : 1);
  if (p) aimed.set(p.x, p.at[0].y + 0.1, p.z); else aimed.copy(at);
  const dx = aimed.x - me.x, dz = aimed.z - me.z, d = Math.hypot(dx, dz) || 1;
  from.set(me.x + dx / d * 0.3, me.y + 1.35, me.z + dz / d * 0.3);
  people.indoors(me, from);
  if (p) { const m = foes.get(p), t = Math.max(0, d - 0.3) / speed; if (m) { aimed.x += m.vx * t; aimed.z += m.vz * t; } }   // 目標在走：算提前量
  aimed.sub(from);
  return Math.max(0.05, Math.hypot(aimed.x, aimed.z) / speed);
}
const api = {
  reach: () => (high ? TUNE.reach.high : TUNE.reach[hands]),
  get ammo() { return ammo; },
  get hiding() { return hidden; },                            // 蹲著：自動攻擊先不丟
  get live() { return state === 'ready' || state === 'run'; },
  stand() { still = 0; hidden = false; },                     // 玩家自己按了丟
  target(p) { if (rest > 0 || !foes.has(p) || p.rag || p.ko) return false; const time = plan(p); return people.thrown(from, aimed.x, aimed.y, aimed.z, time); },   // 這一波還站著、而且丟得到
  fling(p, at, only) {                                        // only：穿過沒參戰的人。沒有紙屑就回傳 false
    if (!ammo) { bang(pocket); return false; }
    if (p) at = null;
    else {
      at ??= body.set(me.x + facing.x * 5, me.y + 0.9, me.z + facing.z * 5);   // 沒人可丟就往前丟 5 公尺
      const dx = at.x - me.x, dz = at.z - me.z, d = Math.hypot(dx, dz) || 1, k = Math.min(1, api.reach() / d);
      at = body.set(me.x + dx * k, at.y, me.z + dz * k);
    }
    const time = plan(p, at), b = people.launch(from, aimed.x, aimed.y, aimed.z, time);
    if (!b) return false;
    b.only = only; ammo--; throws++;
    return true;
  },
};

// ---- 撿紙屑、事務機、蹲下 ----
function gather(dt) {
  refill = Math.max(0, refill - dt);
  if (ammo >= TUNE.ammo) return;
  const had = ammo;
  people.litter((x, y, z) => ammo < TUNE.ammo && Math.hypot(x - me.x, z - me.z) < TUNE.pick[+(y - me.y > 0.4)] && Math.abs(y - me.y - 0.6) < 0.9 && !!++ammo);
  if (!refill && ammo < TUNE.ammo && copiers.some(({ box: { mid, half } }) => me.z > mid.z + half.z && Math.hypot(Math.max(0, Math.abs(me.x - mid.x) - half.x), me.z - mid.z - half.z) < TUNE.copier)) { ammo = TUNE.ammo; refill = TUNE.refill; }   // 事務機的北邊是牆，只有南邊拿得到
  if (ammo > had) cue({ type: 'weapon', id: 'pickup', pos: me });
}
function crouch(dt, { air, walking }) {                       // 站在地板上、停在掩護旁邊就蹲下。看玩家有沒有要走，不看速度：被丟中會被推一下，不能因此站起來
  still = walking || air || under > 0.1 ? 0 : still + dt;
  hidden = still >= TUNE.still && covers.some(({ box: { mid, half } }) => Math.hypot(Math.max(0, Math.abs(me.x - mid.x) - half.x), Math.max(0, Math.abs(me.z - mid.z) - half.z)) < TUNE.cover);
  if (hidden && !taught && state === 'run') { taught = true; tip(hands === 'auto' ? '躲起來了，走動就會繼續丟' : '躲起來了，走動或丟紙屑就會站起來', 3); }
}

// ---- 同事圍攻：走到看得到主角的地方，舉手，丟兩顆，換位置 ----
const solid = o => !o || o.anchored;                          // 牆、玻璃、隔屏
const shown = (x, z) => !!project({ x, y: 1, z });
const far = (x, z) => Math.hypot(x - me.x, z - me.z);
function lookout(p, near, tight) {                            // 找個丟得到的位置。主角蹲著時只避開牆和玻璃，桌子螢幕擋不擋不管，不然大家都跑到沒桌子的那一邊，躲了等於沒躲。tight：一直被擋住，這次要挑真的看得到的
  const cells = people.open(), blind = hidden && !tight, to = body.set(me.x, under + (blind ? 1.4 : hidden ? 0.5 : 0.8), me.z).clone();
  let best = null, low = Infinity;
  for (let n = 0; n < 90; n++) {
    const c = cells[Math.random() * cells.length | 0], x = grid.cellX(c), z = grid.cellZ(c), d = far(x, z);
    if (d < near || d > TUNE.range[1]) continue;
    const score = Math.hypot(x - p.x, z - p.z) + (shown(x, z) ? 0 : 8) + rand(0, 1.5);
    if (score >= low || people.taken(x, z, p)) continue;
    let crowded = false;
    for (const o of foes.keys()) if (o !== p && !o.ko && Math.hypot(o.goal.x - x, o.goal.z - z) < 0.8) crowded = true;
    if (crowded || !people.sightline(eye.set(x, 1.3, z), to, blind ? solid : undefined)) continue;
    low = score; best = { x, z };
  }
  return best;
}
function advance(p, m) {
  const tight = m.blocked >= TUNE.blocked, spot = lookout(p, TUNE.range[0], tight) ?? lookout(p, TUNE.loose, tight);
  Object.assign(m, { shots: 0, blocked: 0, bad: 0, close: !spot });
  people.send(p, spot?.x ?? me.x, spot?.z ?? me.z, 0, 'aim', rule.walk);   // 到處都看不到主角（躲在廁所裡）：直接走到旁邊
}
function able(p, m) {                                         // 站在這裡丟得到嗎。桌子櫃子擋不擋不管，那是掩護；牆和玻璃才算
  const d = far(p.x, p.z);
  return p.state === 'toil' && p.goal.act === 'aim' && d < TUNE.lose && (d > TUNE.loose || m.close) && shown(p.x, p.z) && people.sightline(eye.set(p.x, 1.4, p.z), body.set(me.x, under + 1.4, me.z), solid);
}
function think(p, m, dt) {
  if (p.windup && p.state !== 'toil') p.windup = 0;           // 舉手舉到一半被撞開：不清掉會一直卡在下面那個 return
  const ok = !p.rag && able(p, m);
  if (dt) { m.vx += ((p.x - m.x) / dt - m.vx) * 0.2; m.vz += ((p.z - m.z) / dt - m.vz) * 0.2; m.x = p.x; m.z = p.z; }
  if (ok) { m.out = m.bad = 0; m.moved = false; } else { m.out += dt; m.bad += dt; }
  if (m.out > TUNE.stuck + 5 || m.out > TUNE.stuck && (p.lost || grid.walls[grid.cellAt(p.x, p.z)] === grid.WALL)) return drop(p, m);   // 一定要過得了關
  if (p.rag || DAZED[p.state] || p.windup || clock < m.next) return ok;
  m.next = clock + 0.2;
  const busy = people.busy(p) && p.goal.act === 'aim', d = far(p.goal.x, p.goal.z);
  if (!busy || p.lost || m.out > TUNE.stuck && !m.moved || (p.state === 'toil' ? m.shots >= TUNE.shots || m.blocked >= TUNE.blocked || !ok && m.bad > 0.5 : d > TUNE.lose || !m.close && d < TUNE.loose)) {
    if (m.out > TUNE.stuck) m.moved = true;
    advance(p, m);
    return false;
  }
  return ok;
}
function drop(p, m) {                                         // 卡住了：直接放到主角附近、不隔牆的地方，先挑畫面外的
  const cells = people.open();
  let best = -1, low = Infinity;
  for (let n = 0; n < 200; n++) {
    const c = cells[Math.random() * cells.length | 0], x = grid.cellX(c), z = grid.cellZ(c), d = far(x, z), score = (shown(x, z) ? 5 : 0) + Math.abs(d - 4.5);
    if (d < TUNE.loose || score >= low || people.taken(x, z, p) || !people.sightline(eye.set(x, 1.4, z), body.set(me.x, under + 1.4, me.z), solid)) continue;
    best = c; low = score;
  }
  Object.assign(m, { out: 0, bad: 0, moved: false, next: clock });
  if (best >= 0) people.place(p, grid.cellX(best), grid.cellZ(best));
  return false;
}
function besiege(dt) {
  const ready = [];
  for (const [p, m] of foes) if (!p.ko && think(p, m, dt) && !p.windup) ready.push(p);
  people.volley.gap = rule.gap * TUNE.anger ** joined * (hidden ? TUNE.hiding : 1);
  if (calm <= 0 && ready.length) people.lob(pick(ready));
}

// ---- 每一格，排在 people.step() 前面。dt 是遊戲時間。at：game.html 給的 { under, air, walking }  ----
function step(dt, at) {
  if (state === 'off' || state === 'over') return;
  const { x, z } = me; Object.assign(me, player.translation());
  clock += dt; under = at.under; high = at.air || under > 0.3;
  if (dt) pace += (Math.hypot(me.x - x, me.z - z) / dt - pace) * Math.min(1, dt * 12);   // 看真的走了多遠：頂著牆一直按方向鍵不算在走
  moving = pace > 1;
  if (state === 'down') { floor += dt; return; }
  crouch(dt, at);
  if (state === 'ready') return;
  time += dt; safe -= dt; calm -= dt;
  gather(dt);
  if (rest > 0) { if ((rest -= dt) <= 0) start(); }
  else if (!alive()) clear();
  else if (hp <= 0) collapse();
  else besiege(dt);
  draw();
}

// ---- 主角的樣子：蹲下、往後仰、閃爍、倒成大字。姿勢 game.html 每格都會重算，所以每格都要套一次 ----
let low = 0;
function pose(dt, { hero, torso, legs, arms, sole }) {
  if (state === 'off') return;
  low += (hidden - low) * (1 - Math.exp(-16 * dt)); hurt = Math.max(0, hurt - dt * 3.2);
  hero.scale.y *= 1 - 0.38 * low;
  hero.visible = state !== 'run' || safe <= 0 || safe * 9 % 1 < 0.62;
  hero.rotation.order = 'YXZ';                                // 先轉身再往後倒，才會倒向背後
  hero.rotation.x = -0.45 * Math.sin(Math.PI * Math.min(1, hurt)) * (hurt > 0);
  const down = state === 'down' || state === 'over' && hp <= 0;
  sole.visible = !down;
  if (!down) return;
  const k = Math.min(1, floor / 0.42) ** 2, bounce = floor > 0.42 ? Math.abs(Math.sin((floor - 0.42) * 11)) * Math.exp(-(floor - 0.42) * 6) * 0.22 : 0;
  hero.rotation.x = -Math.PI / 2 * k + bounce;
  hero.position.y += 0.16 * k;
  torso.rotation.set(0, 0, 0);
  legs.forEach((l, i) => l.rotation.set(0, 0, (i ? 1 : -1) * 0.5 * k));
  arms.forEach(({ pivot, x }) => pivot.rotation.set(-0.6 * (1 - k), 0, Math.sign(x) * 1.75 * k));
}

// ---- 頭上的紅點：還要中幾次，也用來分辨誰在打你 ----
const dots = [[0.075, 0xffffff, 40], [0.055, 0xf0282d, 41]].map(([size, color, order]) => {
  const m = new THREE.InstancedMesh(new THREE.CircleGeometry(size, 14), new THREE.MeshBasicMaterial({ color, toneMapped: false, depthTest: false, transparent: true }), 90);
  m.frustumCulled = false; m.count = 0; m.renderOrder = order; scene.add(m);
  return m;
});
const dotAt = new THREE.Matrix4();
function drawDots(camera) {
  let n = 0;
  if (state === 'run' || state === 'down') for (const [p, m] of foes) {
    if (p.ko) continue;
    const { x, y, z } = p.at[1];
    for (let i = 0; i < m.need && n < 90; i++, n++) {
      dotAt.makeRotationFromQuaternion(camera.quaternion).setPosition(x + (i - (m.need - 1) / 2) * 0.17, y + 0.52 * p.size, z);
      for (const d of dots) d.setMatrixAt(n, dotAt);
    }
  }
  for (const d of dots) { d.count = n; d.visible = n > 0; if (n) d.instanceMatrix.needsUpdate = true; }
}

// ---- 畫面上的字 ----
const css = document.createElement('style');
css.textContent = `
  #paper { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); padding: 7px 24px; background: rgba(28,32,38,.84); color: #fff; border-radius: 16px; font-size: 26px; font-weight: 800; white-space: nowrap; pointer-events: none; z-index: 2; font-variant-numeric: tabular-nums; }
  #paper small { margin-left: 14px; padding-left: 14px; border-left: 2px solid rgba(255,255,255,.3); font-size: 18px; font-weight: 600; }
  #life { position: absolute; left: 14px; top: 12px; display: flex; gap: 4px; padding: 9px 12px; background: rgba(28,32,38,.84); border-radius: 14px; pointer-events: none; z-index: 2; }
  #life i { width: 16px; height: 22px; border-radius: 5px; background: #ff4b4b; transition: background .2s; }
  #life i.off { background: rgba(255,255,255,.2); }
  #pocket { display: flex; align-items: center; gap: 7px; padding: 8px 14px; background: rgba(28,32,38,.84); color: #fff; border-radius: 14px; font-size: 14px; font-weight: 600; white-space: nowrap; pointer-events: none; }
  #pocket i { box-sizing: border-box; width: 20px; height: 20px; border-radius: 42% 58% 47% 53% / 55% 44% 56% 45%; background: #fbfaf5; box-shadow: inset -3px -3px 0 #cfc9b8; }
  #pocket i.off { background: none; box-shadow: none; border: 2px dashed rgba(255,255,255,.35); }
  #pocket.none { background: rgba(176,30,36,.92); }          /* 沒紙屑了：去撿或去事務機 */
  #pocket span:empty { display: none; }
  #call { position: fixed; left: 50%; top: 30%; opacity: 0; font-size: 84px; font-weight: 900; letter-spacing: .06em; white-space: nowrap; color: #fff6df; text-shadow: 0 4px 0 #2458b8, 0 0 30px #2f6fde; pointer-events: none; z-index: 2; }
  .paper #bar, .paper #finale, .paper #hud > :not(#tip, #hint, #pocket) { display: none !important; }   /* 武器列、怒氣條、收尾橫幅。怒氣條的樣式寫在元素上，要 !important 才蓋得過 */
  body:has(#paper:not([hidden])) #hint { top: 74px; }
  .over #call { display: none; }
  .phone #paper { top: calc(var(--t) + 8px); padding: 6px 16px; border-radius: 12px; font-size: 18px; }
  .phone #paper small { margin-left: 10px; padding-left: 10px; font-size: 14px; }
  .phone #life { left: calc(var(--l) + 60px); top: calc(var(--t) + 8px); gap: 3px; box-sizing: border-box; height: 44px; align-items: center; padding: 0 9px; border-radius: 12px; }
  .phone #life i { width: 11px; height: 20px; border-radius: 4px; }
  .phone #pocket { position: absolute; right: calc(var(--r) + 8px); top: calc(var(--t) + 8px); flex-direction: column; min-width: 30px; padding: 10px 8px; z-index: 2; }
  .phone #pocket span { font-size: 12px; text-align: center; white-space: pre; }
  .phone #call { font-size: 54px; }
  .phone:not(.playing) :is(#life, #pocket) { display: none; }
  .phone:has(#paper:not([hidden])) #card h1 { display: none; }`;   // 手機暫停時，標題會跟波數疊在一起
document.head.append(css);
function el(parent, tag, id = '') { const e = document.createElement(tag); if (id) e.id = id; parent.append(e); return e; }
const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };   // 沒變就不碰 DOM
const bar = el(document.body, 'div', 'paper'), title = el(bar, 'span'), rest_ = el(bar, 'small'), life = el(document.body, 'div', 'life'), pocket = el(phone ? document.body : document.getElementById('hud'), 'div', 'pocket'), call = el(document.body, 'div', 'call');
const hearts = Array.from({ length: TUNE.hp }, () => el(life, 'i')), wads = Array.from({ length: TUNE.ammo }, () => el(pocket, 'i')), wait = el(pocket, 'span');
function draw() {
  const show = state === 'ready' || state === 'run' || state === 'down';
  bar.hidden = life.hidden = pocket.hidden = !show;
  if (!show) return;
  put(title, `第 ${Math.max(1, wave)} 波`);
  put(rest_, state === 'ready' ? '一動就開始' : rest > 0 ? '過關' : `剩 ${alive()} 人`);
  hearts.forEach((h, i) => h.classList.toggle('off', i >= hp));
  wads.forEach((w, i) => w.classList.toggle('off', i >= ammo));
  pocket.classList.toggle('none', !ammo);
  put(wait, refill ? `事務機${phone ? '\n' : ' '}${Math.ceil(refill)} 秒` : '');
}
function bang(e) { e.animate([{ background: '#e0262c', transform: 'scale(1.18)' }, { background: '#e0262c', offset: 0.4 }, {}], 420); }   // 閃一下紅
function shout(text) {
  put(call, text);
  for (const a of call.getAnimations()) a.cancel();
  const at = 'translate(-50%, -50%) rotate(-4deg)';
  call.animate([{ opacity: 0, transform: `${at} scale(2.2)` }, { opacity: 1, transform: `${at} scale(1)`, offset: 0.16 }, { opacity: 1, transform: `${at} scale(1.05)`, offset: 0.8 }, { opacity: 0, transform: `${at} scale(1.08)` }], 1400);
}

// ---- 紀錄：先比第幾波，一樣再比丟倒幾人。手動和自動分開，只存在這台裝置 ----
function loadBest() {
  let b = null;
  try { b = JSON.parse(localStorage.getItem(STORE)); } catch { /* 當作沒有紀錄 */ }
  const num = v => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0), read = v => ({ wave: num(v?.wave), kills: num(v?.kills) });
  return { manual: read(b?.manual), auto: read(b?.auto) };
}
function finish() {
  const best = loadBest(), old = best[hands], fresh = wave > old.wave || wave === old.wave && kills > old.kills, name = b => `第 ${b.wave} 波、丟倒 ${b.kills} 人`;
  let stored = true;
  if (fresh) { best[hands] = { wave, kills }; try { localStorage.setItem(STORE, JSON.stringify(best)); } catch { stored = false; } }
  state = 'over'; draw();
  show({ mode: `紙屑大戰・${HANDS[hands]}`, total: `第 ${wave} 波`, fresh, stored,
    best: fresh ? old.wave ? `之前最高 ${name(old)}` : '' : `${HANDS[hands]}最高 ${name(old)}`,
    facts: [['丟倒', `${kills} 人`], ['丟中', `${hits} 次`], ['命中率', `${throws ? Math.round(hits / throws * 100) : 0}%`], ['撐了', `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`]] });
}
draw();

return {
  TUNE, WAVES, arm, begin, cancel, step, pose, drawDots, finish, api,
  get hands() { return hands; },
  get on() { return state === 'ready' || state === 'run' || state === 'down'; },
  get down() { return state === 'down'; },                    // 主角倒地中：不理會玩家的操作
  get ended() { return state === 'down' && floor >= TUNE.fall; },
  get used() { return held; },                                // 這間辦公室已經變成戰場，換玩法要換一間
  stats: () => ({ state, hands, wave, time, hp, ammo, refill, throws, hits, kills, alive: alive(), foes: foes.size, joined, hidden, calm, rest, safe }),
  foes,
};
}
