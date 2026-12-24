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
  sight: 10, near: 1.6, forget: 1.6,               // 同事看得多遠、多近的話桌子椅子就擋不住、幾秒沒人看到主角就要重新找
  spot: 0.6, sniff: [7, 2.5, 4],                   // 主角在大家眼前蹲下，沒離開這麼遠就不算躲掉｜找幾秒還找不到就聽到動靜、之後每幾秒再聽到一次（越來越準）、第幾次一定找到
  pounce: 4.2, warn: 0.5, patience: [8, 13],       // 埋伏：主角多近就跳出來、喊完幾秒才丟、最多等幾秒（之後從背後摸過來）
  scare: 0.75, breath: [2.5, 4.5],                 // 只剩一下就倒的人，多少機率逃跑（一波一次）、躲起來喘幾秒
  cut: 1,                                          // 包抄的人往主角幾秒後的位置攔
  love: 5,                                         // 找位置時多喜歡有桌子擋的（走遠幾公尺也願意）
  lull: 5,                                         // 幾秒沒人丟得到主角，埋伏的就不等了
  shots: 2, blocked: 4,                            // 同一個位置丟幾顆就換位置、連續被家具擋住幾顆（換位置也接著算）就繞到看得到的地方
  hiding: 1.75,                                    // 主角蹲著時，大家出手的間隔乘幾倍。乘 1 的話被圍攻時躲著跟一直走差不多，掩護等於沒用
  stuck: 15,                                       // 幾秒站不到丟得到的位置，就重新找；再過 5 秒還是不行，直接放到主角附近（人在畫面上的話等 25 秒，才不會在眼前消失）
  lap: 7, block: [0.4, 6],                         // 主角沿著外圈跑幾公尺算在繞圈｜繞圈時最多派幾成的人到前面堵、到了最多等幾秒
  fall: 1.5,                                       // 倒地演幾秒才結算
};
// 每一波：count 幾個人｜gap 全部的人合起來多久丟一顆｜lead 提前量（飛行時間的幾成）｜blur 主角在走時偏幾公尺｜speed 球速｜walk 走多快｜need 每個人要中幾次｜flank、lurk 幾個人包抄、埋伏，其他是前鋒｜dodge 看到紙屑飛過來，多少機率閃開
const WAVES = [
  { count: 5, gap: 2.8, lead: 0, blur: 1.3, speed: 10, walk: 2.4, need: 3, flank: 0, lurk: 0, dodge: 0 },
  { count: 7, gap: 2.4, lead: 0.15, blur: 1.2, speed: 10.5, walk: 2.6, need: 3, flank: 2, lurk: 0, dodge: 0.12 },
  { count: 9, gap: 2.1, lead: 0.3, blur: 1.1, speed: 11, walk: 2.8, need: 4, flank: 2, lurk: 2, dodge: 0.2 },
  { count: 11, gap: 1.9, lead: 0.4, blur: 1, speed: 11.5, walk: 3, need: 4, flank: 3, lurk: 3, dodge: 0.25 },
  { count: 13, gap: 1.7, lead: 0.5, blur: 0.9, speed: 12, walk: 3.2, need: 5, flank: 4, lurk: 4, dodge: 0.3 },
  { count: 14, gap: 1.5, lead: 0.6, blur: 0.8, speed: 12.5, walk: 3.3, need: 5, flank: 4, lurk: 5, dodge: 0.35 },
];
const waveOf = n => WAVES[n - 1] ?? { count: 14, gap: Math.max(0.8, 1.5 - 0.1 * (n - 6)), lead: Math.min(0.8, 0.6 + 0.05 * (n - 6)), blur: Math.max(0.4, 0.8 - 0.1 * (n - 6)), speed: 13, walk: 3.4, need: 5, flank: 5, lurk: 5, dodge: Math.min(0.5, 0.35 + 0.03 * (n - 6)) };
const HANDS = { manual: '手動', auto: '自動攻擊' }, STORE = 'office-best-paper';
const clamp = THREE.MathUtils.clamp, rand = (a, b) => a + Math.random() * (b - a), pick = list => list[Math.random() * list.length | 0];
const { grid } = people;

// ---- 這一局 ----
// state：off 沒在玩、ready 備好了等玩家動、run 打仗中、down 主角倒地、over 結算
let state = 'off', hands = 'manual', clock = 0, time = 0, wave = 0, rule = WAVES[0], calm = 0, rest = 0, joined = 0;   // calm：還有幾秒不丟｜rest：過關了，還有幾秒開始下一波｜joined：這一波生氣加入的有幾個
let hp = 0, ammo = 0, safe = 0, refill = 0, throws = 0, hits = 0, kills = 0, held = false;   // held：這間辦公室已經變成戰場了
let still = 0, hidden = false, taught = false, under = 0, moving = false, pace = 0, floor = 0;         // under：腳下的地板或桌面多高｜floor：倒地幾秒了
const me = { x: 0, y: 0, z: 0 }, foes = new Map();            // 參戰的人 → { need 還要中幾次, shots 這裡丟了幾顆, blocked 連續被擋幾顆, out 幾秒沒站在丟得到的位置, bad, next 什麼時候再想, close 就在旁邊也丟, x z vx vz 走多快, moved 為了 stuck 換過位置了, role plan 見「同事的腦袋」, fresh 還沒出發, until 這個位置待到什麼時候, hold 幾秒前不能丟, hot 還有幾顆不用等輪到, cover 有桌子擋, bob 什麼時候換蹲或站, last 上次丟, fled 這一波逃過了, stalk 埋伏的正從背後摸過來, sure 站在一定看得到主角的地方, yard 埋伏在門的另一邊, spot 去圈上哪一點堵, agile 什麼時候可以再閃 }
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

// 分析三的桌椅照照片擺會把通陽台的鐵門堵住，紙屑大戰時靠牆放：[原本的 x, z, 搬到 x, z, 轉多少]
const MOVED = [[7.98, -3.25, 7.72, -4.42], [7.88, -2.73, 7.62, -3.9], [9.72, -3.98, 9, -4.32, Math.PI / 2], [10.32, -4.1, 9.95, -4.32]];
function prepare() {                                          // 變成戰場：門全開、東西打不壞
  held = true;
  for (const p of people.list) if (p.job) people.release(p);
  for (const [x0, z0, x, z, turn] of MOVED) { const rec = breaking.props.find(r => Math.hypot(r.home.x - x0, r.home.z - z0) < 0.02 && r.box.half.x > 0.2 && r.box.mid.y - r.box.half.y < 0.1); if (rec) breaking.shift(rec, x, z, turn); }
  breaking.hold();
  people.enclose(rules, player.translation());
  weapons.bare(api);
  for (const rec of breaking.props) {
    const { mid, half } = rec.box;
    if (rec.kind === 'metal' && rec.mass >= 40 && rec.fx.includes('paper')) copiers.push(rec);   // 事務機，跟 chaos.js 認的方法一樣
    if (mid.y - half.y > 0.3 || mid.y + half.y < 0.6 || rec.clear || rec.locked || people.isDoor(rec)) continue;   // 玻璃、門、桌上的東西不算掩護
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
  for (const p of last) if (!team.includes(p)) { p.foe = p.low = p.panic = false; people.release(p); }
  foes.clear();
  team.forEach((p, i) => enlist(p, i >= team.length - rule.lurk ? 'lurk' : i >= team.length - rule.lurk - rule.flank ? 'flank' : 'front'));   // 近的當前鋒，遠的埋伏
  news.x = me.x; news.z = me.z; news.at = clock; news.heard = lull = 0;
  front(0);
  shout(`第 ${wave} 波`);
}
let yards = 0;                                                // 埋伏的人輪流：一個在裡面、一個在門外
function enlist(p, role = 'front') {
  p.foe = true; p.low = p.panic = false; p.shun = 1; p.nerve = 0;                                  // nerve 0：主角走到面前也不跑
  foes.set(p, { need: rule.need, shots: 0, blocked: 0, out: 0, bad: 0, next: clock + rand(0, 0.4), close: false, moved: false, x: p.x, z: p.z, vx: 0, vz: 0,
    role, plan: role === 'lurk' ? 'lurk' : 'fight', fresh: true, until: 0, hold: 0, hot: 0, cover: false, bob: 0, last: 0, fled: false, stalk: false, sure: false, yard: role === 'lurk' && ++yards % 2 > 0, spot: 0, agile: 0, x0: p.x, z0: p.z });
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
  if (--m.need > 0) { bonk(0.35); people.flinch(p, x, z, 0.5); m.next = 0; if (angry) { p.hush = 0; people.yell(p, 'angry', 0.8, 1); } else people.yell(p, 'hurt', 0.5, 0.3); shaken(p, m); return; }
  kills++;
  bonk(0.8);
  people.floor(p, x * 4, 4, z * 4);
  p.hush = 0; people.yell(p, 'hurt', 0.9, 0.8);
}
function shaken(p, m) {                                       // 被丟中沒倒：埋伏的現身；快倒的逃去別的地方
  if (m.need === 1 && rule.need > 1 && !m.fled && alive() > 2 && Math.random() < TUNE.scare) { m.fled = true; decide(p, m, 'flee'); people.say(p, 'scared', pick(['我先撤！', '掩護我！', '我去|裝個水！', '等我一下，|馬上回來！'])); }
  else if (m.plan === 'lurk') charge(p, m);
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
function plan(p, at, head) {                                  // 算出手的位置 from、要飛到哪裡 aimed（跟 from 的距離），回傳飛幾秒。p：丟誰，沒有就丟向 at。head：瞄頭，不然瞄身體
  const speed = TUNE.speed * (high ? TUNE.boost : 1);
  if (p) aimed.set(p.x, head ? p.at[1].y + 0.05 : p.at[0].y + 0.1, p.z); else aimed.copy(at);
  const dx = aimed.x - me.x, dz = aimed.z - me.z, d = Math.hypot(dx, dz) || 1;
  from.set(me.x + dx / d * 0.3, me.y + 1.35, me.z + dz / d * 0.3);
  people.indoors(me, from);
  if (p) { const m = foes.get(p), t = Math.max(0, d - 0.3) / speed; if (m) { aimed.x += m.vx * t; aimed.z += m.vz * t; } }   // 目標在走：算提前量
  aimed.sub(from);
  return Math.max(0.05, Math.hypot(aimed.x, aimed.z) / speed);
}
function lane(p) {                                            // 丟得到這個人嗎，回傳飛幾秒，丟不到是 0。身體被桌子擋住就瞄頭；蹲著的不瞄頭，要等他站起來
  for (const head of p.low ? [false] : [false, true]) { const time = plan(p, null, head); if (people.thrown(from, aimed.x, aimed.y, aimed.z, time)) return time; }
  return 0;
}
const api = {
  reach: () => (high ? TUNE.reach.high : TUNE.reach[hands]),
  get ammo() { return ammo; },
  get hiding() { return hidden; },                            // 蹲著：自動攻擊先不丟
  get live() { return state === 'ready' || state === 'run'; },
  stand() { still = 0; hidden = false; },                     // 玩家自己按了丟
  target(p) { return !(rest > 0 || !foes.has(p) || p.rag || p.ko) && lane(p) > 0; },   // 這一波還站著、而且丟得到
  fling(p, at, only) {                                        // only：穿過沒參戰的人。沒有紙屑就回傳 false
    if (!ammo) { bang(pocket); return false; }
    if (p) at = null;
    else {
      at ??= body.set(me.x + facing.x * 5, me.y + 0.9, me.z + facing.z * 5);   // 沒人可丟就往前丟 5 公尺
      const dx = at.x - me.x, dz = at.z - me.z, d = Math.hypot(dx, dz) || 1, k = Math.min(1, api.reach() / d);
      at = body.set(me.x + dx * k, at.y, me.z + dz * k);
    }
    const time = p && lane(p) || plan(p, at), b = people.launch(from, aimed.x, aimed.y, aimed.z, time);
    if (!b) return false;
    b.only = only; ammo--; throws++;
    for (const [q, m] of foes) if (!q.ko && !q.rag && !q.windup && time > 0.2 && people.busy(q) && clock > m.agile && Math.random() < rule.dodge && Math.abs(aimed.x * (q.z - from.z) - aimed.z * (q.x - from.x)) < 0.5 * Math.hypot(aimed.x, aimed.z) && (q === p || !p && aimed.x * (q.x - from.x) + aimed.z * (q.z - from.z) > 0)) {   // 飛過來的那個人可能會閃
      const s = Math.random() < 0.5 ? 1 : -1; m.agile = clock + 1.5; people.dodge(q, aimed.z * s, -aimed.x * s);
    }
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

// ---- 同事的腦袋 ----
// 看得到主角的人會告訴大家，所以是「有人看到，全部的人就知道」；沒人看到就去找，主角可以躲
// role：front 前鋒，正面找掩護丟｜flank 包抄，繞到主角背後｜lurk 埋伏，先躲起來等主角靠近
// plan：fight 找位置丟｜seek 找人｜lurk 躲著等｜flee 逃去別的地方喘口氣｜block 主角在繞圈，到前面堵他
const solid = o => !o || o.anchored;                          // 牆、玻璃、隔屏
const shown = (x, z) => !!project({ x, y: 1, z });
const far = (x, z) => Math.hypot(x - me.x, z - me.z);
const PLACES = [['分析一', 0.1, -5, 1.9, -2.5], ['分析二', 3.7, -5, 7, 0], ['分析三', 7, -4.8, 11.2, 0], ['廁所', 8.4, 6.2, 10.9, 8.2], ['單人會議室', 6.6, 8.2, 8.4, 10.3], ['茶水間', 2.3, 9.7, 6.6, 13.5],
  ['行政區', 6.6, 0, 8.6, 5.1], ['玄關', 1.9, -5, 3.7, -0.5], ['PM 區', -6.1, -4.8, 0.4, 2.1], ['總監那邊', -2.4, 2.1, 0.5, 3.7], ['董事長那邊', -6.1, 2.1, -2.4, 3.7], ['事務機那邊', 1.9, -0.5, 3.7, 2], ['零食區', 3.7, 0, 6.6, 2], ['工程師區', 0.5, 2, 6.6, 9.7],
  ['客廳', -3.4, -11.5, 1.87, -7], ['廚房', -3.4, -7, -0.2, -4.8], ['浴廁', -0.2, -7.04, 1.87, -5], ['麻將間', -7.2, -7.33, -3.4, -4.8], ['攝影棚', -7.2, -11.5, -3.4, -7.33], ['大門外', 1.87, -14, 5, -5], ['陽台', 8.6, -7.9, 14, 1.5]];
const ROOMS = new Set(['分析一', '分析二', '分析三', '廁所', '單人會議室', '茶水間', '廚房', '浴廁', '麻將間', '攝影棚']), OUTSIDE = new Set(['大門外', '走道', '窗邊', '電梯那邊', '陽台']);   // 躲人優先挑房間｜門外面
function placeOf(x, z) {                                      // 這裡叫什麼，沒有名字就是空字串
  const at = PLACES.find(([, x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
  if (at || z > -7.3) return at?.[0] ?? '';
  const a = (x - 9.186 + z + 19.1) * Math.SQRT1_2, r = (x - 9.186 - z - 19.1) * Math.SQRT1_2;   // 斜的走道：a 往逃生門，r 往電梯，見 office.js
  return a > 9.4 ? '陽台' : r < -0.9 ? '走道' : a < -5.3 ? '窗邊' : a > 1.4 ? '電梯那邊' : '走道';
}
// 外圈：玄關 → 大門 → 走道 → 逃生門 → 陽台 → 木門 → 零食區 → 事務機 → 玄關。主角沿著它一直跑，後面的人追不上，要派人到前面堵
const RING = [[2.6, -2], [2.6, -7.5], [2.75, -10.8], [4.05, -14], [6.36, -16.27], [9.4, -18.89], [12.51, -15.78], [15.27, -13.02], [16.19, -11.82], [14.07, -9.7], [12.5, -8.1], [12.1, -6.6], [12.1, -3], [12.1, -0.2], [9.6, 0.8], [7.9, 0.9], [6, 1.6], [3.4, 1.3], [1.2, 0], [1.2, -1.4]];
const ARC = [0]; RING.forEach(([x, z], i) => { const [x1, z1] = RING[(i + 1) % RING.length]; ARC.push(ARC[i] + Math.hypot(x1 - x, z1 - z)); });   // 每一點離起點多遠，最後一個是整圈
const LOOP = ARC[RING.length], lap = v => ((v % LOOP) + LOOP) % LOOP;
function around(x, z) {                                       // 在圈上的哪裡（s）、離圈多遠（d）。隔著牆不算
  let s = 0, d = Infinity, qx = 0, qz = 0;
  for (let i = 0; i < RING.length; i++) {
    const [ax, az] = RING[i], [bx, bz] = RING[(i + 1) % RING.length], l = ARC[i + 1] - ARC[i], k = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l ** 2, 0, 1), cx = ax + (bx - ax) * k, cz = az + (bz - az) * k, far = Math.hypot(x - cx, z - cz);
    if (far < d) { d = far; s = ARC[i] + l * k; qx = cx; qz = cz; }
  }
  return { s, d: d < 3 && !people.walled(x, z, qx, qz) ? d : Infinity };
}
const tour = { s: 0, run: 0, next: 0 };                       // 主角在圈上哪裡、最近往同一個方向跑了幾公尺（正負是方向，停下來會慢慢歸零）
const touring = () => Math.abs(tour.run) > TUNE.lap && (clock - news.at < 5 || alive() <= 2);   // 剩一兩個人時，跟丟了也去前面等，不然他永遠碰不到主角
function lapping(dt) {
  const { s, d } = around(me.x, me.z), step = lap(s - tour.s + LOOP / 2) - LOOP / 2;
  tour.run *= Math.exp(-dt / (d < 1.6 ? 4 : 1));
  if (d < 1.6 && Math.abs(step) < 1.5) tour.run += step;
  tour.s = s;
}
function headOff() {                                          // 主角在繞圈：追不上的人改去前面，挑他比主角先到、離主角最近的那一點
  if (clock < tour.next || !touring()) return;
  tour.next = clock + 0.4;
  const dir = Math.sign(tour.run), pace1 = Math.max(2.5, pace), ahead = s => lap((s - tour.s) * dir), sent = RING.map(() => 0), found = [];
  let room = Math.max(1, Math.ceil(alive() * TUNE.block[0]));
  for (const [p, m] of foes) if (!p.ko && m.plan === 'block') { sent[m.spot]++; room--; }
  for (const [p, m] of foes) {
    if (p.ko || p.rag || p.windup || DAZED[p.state] || m.hot || m.out < 0.4 && aware() || m.plan === 'block' || m.plan === 'flee' || m.plan === 'lurk' && !m.stalk) continue;   // 正在丟的、躲好的不動
    const { s, d } = around(p.x, p.z), gap = ahead(s), speed = rule.walk * 1.25;
    if (d > 2.5 || gap < 4 || gap > LOOP - 5) continue;       // 就在他面前或緊跟在後面：照平常的打
    let spot = -1, near = Infinity;
    RING.forEach((_, i) => { const g = ahead(ARC[i]); if (g > 5 && g < near && (Math.abs(gap - g) + d) / speed + 0.4 < g / pace1) { near = g; spot = i; } });
    if (spot >= 0) found.push({ p, m, spot, near });
  }
  for (const { p, m, spot } of found.sort((a, b) => a.near - b.near)) if (room > 0 && sent[spot] < 2) { room--; sent[spot]++; decide(p, m, 'block'); m.spot = spot; }
}
const news = { x: 0, z: 0, at: 0, asked: false, heard: 0 };    // 大家最後一次看到主角：在哪、什麼時候。asked：已經有人喊「人呢」了｜heard：找不到的時候聽到幾次動靜了
const aware = () => clock - news.at < TUNE.forget;
let lull = 0;                                                 // 幾秒沒有人丟得到主角了
function sees(p) { const d = far(p.x, p.z); return d < TUNE.sight && people.sightline(eye.set(p.x, 1.35, p.z), body.set(me.x, under + (hidden ? 0.55 : 1.2), me.z), d < TUNE.near ? solid : undefined); }
function report(p) {                                          // 看到主角了
  if (!aware()) { const at = placeOf(me.x, me.z); people.yell(p, 'angry', 0.7, 1, at ? `他在${/^[A-Z]/.test(at) ? ' ' : ''}${at}！` : '找到了！'); for (const m of foes.values()) m.next = Math.min(m.next, clock + rand(0.1, 0.5)); }
  news.x = me.x; news.z = me.z; news.at = clock; news.asked = false; news.heard = 0;
}
function listen() {                                           // 大家都看不到主角的時候：找得越久，聽到的動靜越準，最後一定找得到，不然這一波打不完
  const [first, every, most] = TUNE.sniff, miss = 1.5 * (1 - news.heard / most);
  if (clock - news.at < first + every * news.heard) return;
  const on = [...foes].filter(([p]) => !p.ko && !p.rag);
  if (++news.heard > most && on.length) return report(on.reduce((a, b) => (far(b[0].x, b[0].z) < far(a[0].x, a[0].z) ? b : a))[0]);
  news.x = me.x + rand(-miss, miss); news.z = me.z + rand(-miss, miss);
  for (const [, m] of on) if (m.plan === 'seek') m.fresh = true;
}
function sample(n, near, most, rate, at = news) {             // 抽 n 個空地，回傳 rate(x, z, 離 at 多遠) 最低的。at 平常是大家以為主角在的地方。Infinity 是不能去
  const cells = people.open();
  let best = null, low = Infinity;
  for (let tries = n * 8; n > 0 && tries > 0; tries--) {
    const c = cells[Math.random() * cells.length | 0], x = grid.cellX(c), z = grid.cellZ(c), d = Math.hypot(x - at.x, z - at.z);
    if (d < near || d > most) continue;                       // 太遠太近的不算一次
    n--;
    const score = rate(x, z, d, low);
    if (score < low) { low = score; best = { x, z }; }
  }
  return best;
}
const crowded = (p, x, z, gap) => { for (const o of foes.keys()) if (o !== p && !o.ko && Math.hypot(o.goal.x - x, o.goal.z - z) < gap) return true; return people.taken(x, z, p); };
const run = { x: 0, z: 0 };                                   // 主角往哪走、多快（平均過）
const line = { x: 0, z: 1 };                                  // 前鋒在主角的哪一邊（單位長度），慢慢跟著前鋒轉。前鋒往這邊靠，包抄的往另一邊去
function front(dt) {
  let x = 0, z = 0;
  for (const [p, m] of foes) if (!p.ko && m.role === 'front' && m.plan === 'fight') { const d = far(p.x, p.z) || 1; x += (p.x - me.x) / d; z += (p.z - me.z) / d; }
  if (Math.hypot(x, z) < 0.5) return;                         // 前鋒散在四周或沒有前鋒：維持原來的
  const k = dt ? 1 - Math.exp(-dt / 2) : 1, d = Math.hypot(x, z);
  line.x += (x / d - line.x) * k; line.z += (z / d - line.z) * k;
  const l = Math.hypot(line.x, line.z) || 1; line.x /= l; line.z /= l;
}
function post(p, m, near) {                                   // 丟得到主角的位置：喜歡有桌子擋的。包抄的只要背後。主角蹲著時只避開牆和玻璃，不然大家都跑到沒桌子的那一邊，躲了等於沒躲；一直被擋住（tight）才挑真的看得到的
  const tight = m.blocked >= TUNE.blocked, blind = hidden && !tight, flank = m.role === 'flank', soon = { x: news.x + run.x * TUNE.cut, z: news.z + run.z * TUNE.cut },
    at = flank && grid.walls[grid.cellAt(soon.x, soon.z)] !== grid.WALL ? soon : news, to = body.set(at.x, under + (blind ? 1.4 : hidden ? 0.5 : 1.1), at.z).clone();   // 包抄的往主角要去的地方攔
  return sample(90, near, TUNE.range[1], (x, z, d, low) => {
    let score = Math.hypot(x - p.x, z - p.z) + (shown(x, z) ? 0 : 8) + rand(0, 1.5) + (Math.hypot(x - m.x0, z - m.z0) < 1 ? 3 : 0);   // x0、z0：剛剛站的地方，不要原地再站一次
    if (people.cover(x, z, at.x, at.z)) score -= TUNE.love;
    const side = ((x - at.x) * line.x + (z - at.z) * line.z) / (d || 1);   // 1 是前鋒那邊，-1 是背後
    score = flank ? score * 0.4 + 12 * side : score - 3 * side;
    return score >= low || crowded(p, x, z, 0.9) || !people.sightline(eye.set(x, 1.3, z), to, blind ? solid : undefined) ? Infinity : score;
  }, at);
}
function den(p, near, most, run, yard) {                      // 主角看不到的地方：房間、桌子後面。run：在逃，要離主角越遠越好，不然挑主角會去的地方（事務機附近）。yard：主角在裡面就躲門外，在門外就躲裡面
  const out = OUTSIDE.has(placeOf(me.x, me.z)), to = body.set(me.x, under + 1.3, me.z).clone(), away = Math.hypot(p.x - me.x, p.z - me.z) || 1;
  return sample(90, near, most, (x, z, d, low) => {
    const walk = Math.hypot(x - p.x, z - p.z), at = placeOf(x, z);
    if (yard && OUTSIDE.has(at) === out) return Infinity;
    let score = walk * 0.4 + rand(0, 2) - (ROOMS.has(at) ? 3 : 0);
    if (run) score -= d * 0.5 + 3 * ((x - p.x) * (p.x - me.x) + (z - p.z) * (p.z - me.z)) / ((walk || 1) * away);
    else score += Math.abs(d - 5.5) * 0.5 - (copiers.some(({ box: { mid } }) => Math.hypot(mid.x - x, mid.z - z) < 3.5) ? 1.5 : 0);
    return score >= low || crowded(p, x, z, 1.2) || people.sightline(eye.set(x, 0.6, z), to) ? Infinity : score;
  });
}
function go(p, m, at, speed, shun) {
  const sure = m.blocked >= TUNE.blocked;                     // 擋滿了：post() 這次挑的是真的看得到主角的位置，丟出去才換。沒擋滿就帶著繼續算，不然常換位置的話永遠算不滿，主角可以一直躲在同一張桌子後面
  Object.assign(m, { shots: 0, sure, blocked: sure ? 0 : m.blocked, bad: 0, until: 0, x0: p.x, z0: p.z });
  p.low = false; p.shun = shun;
  people.send(p, at.x, at.z, 0, 'aim', speed);                // act 都用 aim：到了會面向主角
}
function shorten(p) {                                         // 想繞開主角，結果要從陽台、走道繞一整圈：太遠了，直接從旁邊過去
  if (p.state !== 'haul' || p.pending || p.shun < 3) return;
  let l = 0, { x, z } = p;
  for (let i = p.step; i < p.path.length; i += 2) { l += Math.hypot(p.path[i] - x, p.path[i + 1] - z); x = p.path[i]; z = p.path[i + 1]; }
  if (l < 3 * Math.hypot(p.goal.x - p.x, p.goal.z - p.z) + 8) return;
  p.shun = 1; people.send(p, p.goal.x, p.goal.z, 0, 'aim', p.haste);
}
function decide(p, m, what) { m.plan = what; m.until = m.hot = 0; m.stalk = m.sure = false; m.fresh = true; p.panic = what === 'flee'; }   // fresh：還沒出發
function spring(p, m, hot = 2, line = pick(['嚇到了吧！', '等你很久了！', '就是現在！', '驚喜！'])) {   // 埋伏的跳出來：先喊一聲，主角才有時間反應，然後連丟 hot 顆
  m.role = 'front'; decide(p, m, 'fight'); m.fresh = false; m.until = clock + 3; m.hot = hot; m.hold = clock + TUNE.warn; m.shots = m.blocked = m.bad = 0; m.cover = p.low = false; m.close = true;   // bad 歸零、close：當場丟，貼得很近也丟，不要喊完就走開
  if (p.state !== 'toil') people.send(p, p.x, p.z, 0, 'aim', rule.walk);   // 還在走：就地停下來
  p.hush = 0; people.yell(p, 'angry', 0.8, 1, line);
}
function able(p, m) {                                         // 站在這裡丟得到嗎。桌子櫃子擋不擋不管，那是掩護；牆和玻璃才算
  const d = far(p.x, p.z);
  return m.plan === 'fight' && p.state === 'toil' && p.goal.act === 'aim' && clock > m.hold && aware() && d < TUNE.lose && (d > TUNE.loose || m.close) && shown(p.x, p.z) && people.sightline(eye.set(p.x, 1.4, p.z), body.set(me.x, under + 1.4, me.z), solid);
}
const DO = {                                                  // 每種 plan 怎麼做，一秒想五次。there：到了，站著或蹲著｜idle：沒事做，或走不到
  fight(p, m, there, idle, ok) {
    if (!aware()) return decide(p, m, 'seek');
    shorten(p);
    if (there && !m.until) { m.cover = people.cover(p.x, p.z, me.x, me.z); m.until = clock + (m.cover ? rand(5, 8) : rand(1.6, 2.8)); m.bob = clock + rand(0.6, 1.4); }   // 剛到：有掩護可以待久一點，沒有就丟完快走
    if (there && m.cover && clock > m.bob) { p.low = !p.low; m.bob = clock + (p.low ? rand(0.8, 1.6) : rand(1.2, 2)); }   // 躲一下、探頭一下
    const goal = far(p.goal.x, p.goal.z);
    if (!(m.fresh || idle || (there ? m.shots >= TUNE.shots || m.blocked >= TUNE.blocked || clock > m.until && !m.sure || !ok && m.bad > 0.5 : goal > TUNE.lose || !m.close && goal < TUNE.loose))) return;
    const at = post(p, m, TUNE.range[0]) ?? post(p, m, TUNE.loose);
    m.fresh = false; m.close = !at;
    go(p, m, at ?? me, rule.walk * (m.role === 'flank' ? 1.15 : 1), m.role === 'flank' && far(p.x, p.z) > 3.5 ? 3.4 : 1);   // 到處都看不到主角（躲在廁所裡）：直接走到旁邊
  },
  seek(p, m, there, idle) {                                   // 去最後看到主角的地方，附近每個角落都看一下
    if (aware()) return decide(p, m, 'fight');
    if (!news.asked && clock - news.at > TUNE.forget + 0.6 && far(p.x, p.z) < 7) { news.asked = true; people.say(p, 'chat', pick(['人呢？', '跑去哪了？', '剛剛還在這啊。'])); }
    if (there && !m.until) m.until = clock + rand(0.3, 0.8);
    if (!m.fresh && !idle && !(there && clock > m.until)) return;
    const at = sample(40, 0, m.fresh ? 2.5 : 4.5, (x, z, d, low) => (crowded(p, x, z, 1) ? Infinity : Math.hypot(x - p.x, z - p.z) * 0.5 + rand(0, 3) + (people.walled(news.x, news.z, x, z) ? 4 : 0)));   // 隔一道牆的房間可能要繞很遠，排後面
    m.fresh = false;
    go(p, m, at ?? news, rule.walk, 1);
  },
  lurk(p, m, there, idle) {                                   // 先躲著等；等太久就從背後摸過來（stalk）。看得到主角就跳出來
    const near = there && m.stalk ? TUNE.lose : TUNE.pounce;
    if ((there || m.stalk) && far(p.x, p.z) < near && shown(p.x, p.z) && people.sightline(eye.set(p.x, 1.4, p.z), body.set(me.x, under + 1.4, me.z), solid)) { report(p); return spring(p, m); }
    if (m.fresh || idle) { const at = m.stalk ? post(p, m, TUNE.range[0]) : m.yard && den(p, 3.5, 16, false, true) || den(p, 3.5, 11); m.fresh = false; if (!at) return charge(p, m); return go(p, m, at, rule.walk * 1.15, 3.4); }
    if (m.stalk) shorten(p);
    if (!there) return;
    if (m.stalk) return charge(p, m);
    p.low = true; m.out = 0;
    if (!m.until) m.until = clock + rand(...TUNE.patience);
    if (clock > m.until) stalk(p, m);
  },
  block(p, m, there, idle) {                                  // 主角在繞圈：到前面等他
    if (far(p.x, p.z) < TUNE.lose && shown(p.x, p.z) && people.sightline(eye.set(p.x, 1.4, p.z), body.set(me.x, under + 1.4, me.z), solid)) { report(p); return spring(p, m, 1, pick(['站住！', '此路不通！', '往哪跑！', '堵到你了！'])); }
    if (p.lost || !touring() || m.until && clock > m.until) return charge(p, m);   // 走不到、主角不跑了、走太久或等太久
    if (m.fresh || idle) { const [x, z] = RING[m.spot]; const first = m.fresh; m.fresh = false; go(p, m, { x: x + rand(-0.4, 0.4), z: z + rand(-0.4, 0.4) }, rule.walk * 1.25, 3.4); if (first) m.until = clock + 20; return; }
    if (there) m.until = Math.min(m.until, clock + TUNE.block[1]);
  },
  flee(p, m, there, idle) {
    if (m.fresh || idle) { const at = den(p, 5, 14, true); m.fresh = false; if (!at) return charge(p, m); return go(p, m, at, Math.min(3.9, rule.walk * 1.35), 3); }   // 比主角慢一點，追得到
    if (!there) return;
    p.low = true; p.panic = false; m.out = 0;
    if (!m.until) m.until = clock + rand(...TUNE.breath);
    if (far(p.x, p.z) < 2.2 && sees(p)) spring(p, m);         // 被追到了：拚了
    else if (clock > m.until) { m.role = Math.random() < 0.5 ? 'flank' : 'lurk'; decide(p, m, m.role === 'lurk' ? 'lurk' : 'fight'); }
  },
};
function charge(p, m) { m.role = 'front'; decide(p, m, 'fight'); }
function stalk(p, m) { if (!aware()) return charge(p, m); m.role = 'flank'; decide(p, m, 'lurk'); m.stalk = true; }   // 等不到人：從背後摸過去。大家都不知道主角在哪就出來一起找
function think(p, m, dt) {
  if (p.windup && p.state !== 'toil') p.windup = 0;           // 舉手舉到一半被撞開：不清掉會一直卡在下面那個 return
  if (dt) { m.vx += ((p.x - m.x) / dt - m.vx) * 0.2; m.vz += ((p.z - m.z) / dt - m.vz) * 0.2; m.x = p.x; m.z = p.z; }
  const ok = !p.rag && able(p, m);
  if (ok) { m.out = m.bad = 0; m.moved = false; } else { m.bad += dt; if (aware() && m.plan !== 'block') m.out += dt; }   // 還在找人、去前面堵人不算卡住
  if (m.out > TUNE.stuck + (shown(p.x, p.z) ? 25 : 5) || m.out > TUNE.stuck && (p.lost || grid.walls[grid.cellAt(p.x, p.z)] === grid.WALL)) { if (clock > m.next && drop(p, m)) return false; }   // 一定要過得了關
  if (p.rag || DAZED[p.state] || p.windup || clock < m.next) return ok;
  m.next = clock + 0.2;
  if (sees(p)) report(p);
  if (m.out > TUNE.stuck && !m.moved) { m.moved = true; charge(p, m); }
  const busy = people.busy(p) && p.goal.act === 'aim';
  DO[m.plan](p, m, busy && p.state === 'toil', !busy || p.lost, ok);
  return ok && p.state === 'toil';
}
function drop(p, m) {                                         // 卡住了：直接放到主角附近、不隔牆、畫面外的地方。只有畫面上有位子就先不放，真的拖太久才放。回傳有沒有放
  const cells = people.open();
  let best = -1, low = Infinity;
  for (let n = 0; n < 200; n++) {
    const c = cells[Math.random() * cells.length | 0], x = grid.cellX(c), z = grid.cellZ(c), d = far(x, z), score = (shown(x, z) ? 50 : 0) + Math.abs(d - 4.5);
    if (d < TUNE.loose || score >= low || people.taken(x, z, p) || !people.sightline(eye.set(x, 1.4, z), body.set(me.x, under + 1.4, me.z), solid)) continue;
    best = c; low = score;
  }
  if ((best < 0 || low >= 50) && m.out < TUNE.stuck + 35) return false;
  Object.assign(m, { out: 0, bad: 0, moved: false, next: clock });
  charge(p, m);
  if (best >= 0) people.place(p, grid.cellX(best), grid.cellZ(best));
  return true;
}
function besiege(dt) {
  const ready = [], left = alive();
  front(dt);
  if (!aware()) listen(); else if (far(news.x, news.z) < TUNE.spot) news.at = clock;   // 在大家眼前蹲下，還待在那裡：都知道他在哪
  for (const [p, m] of foes) if (!p.ko && think(p, m, dt) && !p.windup) ready.push(p);
  lull = ready.length ? 0 : lull + dt;
  lapping(dt); headOff();
  if (lull > TUNE.lull && !touring() || left <= 2) for (const [p, m] of foes) if (!p.ko) { if (m.plan === 'lurk' && !m.stalk) stalk(p, m); else if (m.plan === 'flee' && p.low) charge(p, m); }   // 大家都躲著，或只剩一兩個：自己出來，不要讓主角找半天
  people.volley.gap = rule.gap * TUNE.anger ** joined * (hidden ? TUNE.hiding : 1);
  if (calm > 0 || !ready.length) return;
  const hot = ready.find(p => foes.get(p).hot > 0);
  if (hot) { if (people.lob(hot, true)) { foes.get(hot).hot--; threw(hot); } return; }
  const wait = p => foes.get(p).last + rand(0, 2), p = ready.reduce((a, b) => (wait(b) < wait(a) ? b : a));   // 等最久的先丟，才不會都是同一個人
  if (people.lob(p)) threw(p);
}
function threw(p) { const m = foes.get(p); m.last = clock; if (p.low) { p.low = false; m.hold = 0; } if (m.cover) m.bob = clock + 0.9; }   // 站起來丟，丟完蹲回去

// ---- 每一格，排在 people.step() 前面。dt 是遊戲時間。at：game.html 給的 { under, air, walking }  ----
function step(dt, at) {
  if (state === 'off' || state === 'over') return;
  const { x, z } = me; Object.assign(me, player.translation());
  clock += dt; under = at.under; high = at.air || under > 0.3;
  if (dt) { const k = Math.min(1, dt * 4); run.x += ((me.x - x) / dt - run.x) * k; run.z += ((me.z - z) / dt - run.z) * k; }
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
  foes, news,
};
}
