// 衝分：60 秒倒數、計分、連續加成、分數顯示、結算畫面、最高分。
// 用一般 <script> 載入，只有 createRush 一個全域函式。
//
// 流程：arm() 備好一局 → 玩家第一次動時 begin() 開始倒數 → onEvent() 得分 → step() 時間到會回傳 true → finish() 結算
//        這一局不算了就 cancel()。分數只看 onEvent 收到什麼，不管是誰打的，所以連鎖反應砸壞的也算
//
// 結算卡片紙屑大戰也用：paper.js 直接叫 show()
// menu：結算卡片放在哪個元素裡｜project({ x, y, z })：在畫面上的哪裡 [左, 上]，看不到就回傳 null｜onAgain：按了「再玩一局」
function createRush({ menu, project, onAgain }) {

// ---- 規則：全部在這張表。時間是真實的秒數，慢動作和打擊停頓不會變慢；只有電腦或手機跑不到每秒 30 格時，才跟著遊戲一起變慢 ----
const TUNE = {
  time: 60, hurry: 10,                             // 一局幾秒（開始畫面的按鈕、最高分的 key 都跟著它）、剩幾秒開始變紅
  smash: kg => 10 * (1 + Math.round(kg / 2)),      // 砸壞東西，看多重
  fresh: 1.5, crate: 100,                          // 同事剛換新的東西加成幾倍、打爛搬家用的紙箱
  person: 50, thrown: 100,                         // 打中站著的同事、丟東西或丟人砸中同事
  down: 10,                                        // 打中躺著的同事：固定分數，不算連續，也不延長連續的時間
  keep: 2.5,                                       // 幾秒內再得分，連續次數就 +1
  tiers: [0, 5, 15, 30, 50],                       // 連續幾次升一格：×1、×2、×3、×4、×5
  paper: 1,                                        // 被紙屑丟中之後，幾秒內不重複算
  wait: 1.2,                                       // 結算出現後幾秒才能按「再玩一局」：時間到的那一刻多半還在狂按
};
const HANDS = { manual: '手動', auto: '自動攻擊' }, STORE = `office-best-${TUNE.time}-restock`;   // 秒數或規則不同的分數不能比，各記各的。restock：同事會收拾、換新之後的規則

const style = document.createElement('style');
style.textContent = `
  #rush { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); display: flex; align-items: center; gap: 22px; padding: 6px 22px; background: rgba(28,32,38,.84); color: #fff; border-radius: 16px; white-space: nowrap; pointer-events: none; z-index: 2; font-variant-numeric: tabular-nums; }
  #rush small { margin-left: 4px; font-size: 13px; font-weight: 400; opacity: .75; }
  #rush .time { min-width: 66px; font-size: 32px; font-weight: 700; text-align: center; }
  #rush .score { min-width: 104px; font-size: 38px; font-weight: 800; text-align: center; }
  #rush .combo { position: relative; min-width: 112px; font-size: 16px; }
  #rush .combo b { display: inline-block; margin-right: 8px; font-size: 26px; font-weight: 800; color: #ffd257; }
  #rush .combo i { position: absolute; left: 0; right: 0; bottom: -3px; height: 3px; border-radius: 2px; background: #ffd257; transform-origin: left; }
  #rush.hurry { background: rgba(196,32,38,.94); }
  .rushPop { position: absolute; left: 0; top: 0; opacity: 0; font-size: 22px; font-weight: 800; color: #fff; white-space: nowrap; text-shadow: 0 0 3px #1c2026, 0 0 3px #1c2026, 0 2px 5px rgba(0,0,0,.6); pointer-events: none; z-index: 2; }
  .rushPop.big { font-size: 32px; color: #ffd257; }
  .rushPop.bad { font-size: 36px; color: #ff4b4b; }
  #result { display: grid; justify-items: center; gap: 16px; cursor: default; }
  #result .sheet { box-sizing: border-box; width: min(430px, var(--w) * .92); padding: 22px 28px 20px; background: #fff; color: #1f2327; border-radius: 20px; box-shadow: 0 12px 44px rgba(0,0,0,.35); text-align: center; font-variant-numeric: tabular-nums; }
  #result h2 { margin: 0; font-size: 22px; letter-spacing: 3px; }
  #result .mode { margin-top: 3px; font-size: 14px; color: #6b7278; }
  #result .points { margin-top: 10px; font-size: 76px; font-weight: 800; line-height: 1.05; color: #d8342c; }
  #result .best { min-height: 24px; margin-top: 4px; font-size: 15px; color: #6b7278; }
  #result .best b { padding: 2px 12px; margin-right: 8px; background: #ffd257; color: #3a2a00; border-radius: 999px; }
  #result dl { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 14px 0 0; }
  #result dl div { padding: 7px 4px 8px; background: #f1f3f5; border-radius: 11px; }
  #result dt { font-size: 12px; color: #6b7278; }
  #result dd { margin: 0; font-size: 20px; font-weight: 700; }
  #result button { padding: 11px 34px; background: #2f6fde; color: #fff; font-size: 18px; font-weight: 600; transition: opacity .25s; }
  #result button:disabled { opacity: .35; cursor: default; }
  /* 畫面很矮時（手機橫式、視窗縮得很矮）一個畫面要看得完。--w 和 .short 由 game.html 的 resize() 給，不用 @media：手機直著拿時畫面是轉過的，@media 看到的高度不對 */
  .short #result { gap: 10px; }
  .short #result .sheet { width: min(560px, var(--w) * .92); padding: 12px 22px 14px; }
  .short #result h2 { font-size: 18px; }
  .short #result .points { margin-top: 2px; font-size: 54px; }
  .short #result dl { grid-template-columns: repeat(4, 1fr); margin-top: 8px; }
  .short #result button { padding: 8px 30px; font-size: 16px; }`;
document.head.append(style);
function el(parent, tag, className = '', text = '') {
  const e = document.createElement(tag);
  e.className = className; e.textContent = text;
  parent.append(e);
  return e;
}
const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };   // 沒變就不碰 DOM
const nice = n => n.toLocaleString('en-US');                   // 12,340

// ---- 最高分：手動和自動分開記，只存在這台裝置。讀不到或內容壞掉就當 0 ----
function loadBest() {
  let b = null;
  try { b = JSON.parse(localStorage.getItem(STORE)); } catch { /* 當作沒有紀錄 */ }
  const read = v => Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
  return { manual: read(b?.manual), auto: read(b?.auto) };
}
function saveBest(best) { try { localStorage.setItem(STORE, JSON.stringify(best)); return true; } catch { return false; } }

// ---- 這一局 ----
// state：off 沒在玩、ready 備好了等玩家動、run 倒數中、over 結算
let state = 'off', hands = 'manual', left = 0, score = 0, combo = 0, linger = 0, clock = 0, safe = 0, broken = 0, people = 0, longest = 0;
const tier = () => TUNE.tiers.findLastIndex(n => combo >= n);  // 第幾格，倍率是它 +1
function arm(way) {                                           // 倒數中就是繼續原本那一局
  if (state === 'run') return;
  state = 'ready'; hands = way;
  left = TUNE.time; score = combo = linger = clock = safe = broken = people = longest = 0;
  draw();
}
function begin() { if (state === 'ready') state = 'run'; }
function cancel() { state = 'off'; draw(); }
function step(dt) {                                           // dt 是真實時間（一格最多算 1/30 秒，見 game.html），暫停時不要叫。時間到回傳 true
  if (state === 'run') {
    clock += dt; left = Math.max(0, left - dt); linger = Math.max(0, linger - dt);
    if (!linger) combo = 0;
  }
  draw();
  return state === 'run' && !left;
}

function onEvent(ev) {
  if (state !== 'run') return;
  if (ev.type === 'break' && ev.kind !== 'person' && !ev.spent) { broken++; gain(ev.crate ? TUNE.crate : TUNE.smash(ev.mass) * (ev.fresh ? TUNE.fresh : 1), ev.pos); }
  else if (ev.type === 'hit' && ev.kind === 'person') {
    people++;
    if (ev.down) { score += TUNE.down; pop(ev.pos, TUNE.down); } else gain(ev.thrown ? TUNE.thrown : TUNE.person, ev.pos);
  } else if (ev.type === 'bump') { people++; gain(TUNE.thrown, ev.pos); }   // 丟中了但太輕，沒倒
  else if (ev.type === 'land' && ev.hero) dock(ev.pos);
}
function gain(points, pos) {
  combo++; linger = TUNE.keep; longest = Math.max(longest, combo);
  points *= tier() + 1;
  score += points;
  pop(pos, points);
}
function dock(pos) {                                          // 被紙屑丟中：倍率少一格，次數退到那一格的起點。拿到的分數不扣
  if (clock < safe) return;
  safe = clock + TUNE.paper;
  const t = tier();
  if (!t) return;
  combo = TUNE.tiers[t - 1];
  pop(pos, 0, `×${t}`);
  times.animate([{ color: '#ff2e2e', transform: 'scale(1.9)' }, { color: '#ff2e2e', transform: 'scale(1.25)', offset: 0.6 }, { transform: 'none' }], 700);
}

// ---- 上方那一排 ----
const bar = el(document.body, 'div'), time = el(bar, 'div', 'time'), seconds = el(time, 'span'), points = el(bar, 'div', 'score'), chain = el(bar, 'div', 'combo'), times = el(chain, 'b'), count = el(chain, 'span'), fuse = el(chain, 'i');
bar.id = 'rush';
el(time, 'small', '', '秒');
function draw() {
  bar.hidden = state !== 'ready' && state !== 'run';
  if (bar.hidden) return;
  put(seconds, String(Math.ceil(left)));
  put(points, nice(score));
  put(times, state === 'ready' ? '' : `×${tier() + 1}`);
  put(count, state === 'ready' ? '一動就開始倒數' : combo ? `連續 ${combo}` : '');
  fuse.style.transform = `scaleX(${(linger / TUNE.keep).toFixed(2)})`;
  bar.classList.toggle('hurry', left <= TUNE.hurry);
}

// ---- 跳出來的「+120」：固定 12 個輪流用。一下打爛好幾樣時，擠在一起的加總成一個 ----
const pops = Array.from({ length: 12 }, () => ({ e: el(document.body, 'div', 'rushPop'), x: 0, y: 0, at: -1, sum: 0 }));
let next = 0;
function pop(pos, value, text = '') {
  const at = project(pos);
  if (!at) return;
  const [x, y] = at;
  let p = text ? null : pops.find(p => p.sum && clock - p.at < 0.12 && Math.hypot(p.x - x, p.y - y) < 80);
  if (p) p.sum += value;
  else { p = pops[next++ % pops.length]; Object.assign(p, { x, y, at: clock, sum: value }); }
  p.e.textContent = text || `+${nice(p.sum)}`;
  p.e.className = 'rushPop' + (text ? ' bad' : p.sum >= 200 ? ' big' : '');
  const from = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
  for (const a of p.e.getAnimations()) a.cancel();
  p.e.animate([{ opacity: 1, transform: `${from} scale(.6)` }, { opacity: 1, transform: `${from} translateY(-14px) scale(1.15)`, offset: 0.15 }, { opacity: 1, transform: `${from} translateY(-30px)`, offset: 0.65 }, { opacity: 0, transform: `${from} translateY(-52px)` }], { duration: text ? 1200 : 850, easing: 'ease-out' });
}

// ---- 結算：一張置中的卡片，適合截圖傳群組。按鈕放在卡片外面 ----
const result = el(menu, 'div'), sheet = el(result, 'div', 'sheet');
result.id = 'result'; result.hidden = true;
el(sheet, 'h2', '', '辦公室亂砸');
const mode = el(sheet, 'div', 'mode'), total = el(sheet, 'div', 'points'), record = el(sheet, 'div', 'best'), facts = el(sheet, 'dl');
const again = el(result, 'button', '', '再玩一局');
again.onclick = onAgain;
function finish(destroyed) {                                  // destroyed：這一局最多毀到幾成（0～1），同事會收拾，所以不是結束那一刻的
  const best = loadBest(), old = best[hands], fresh = score > old;
  if (fresh) best[hands] = score;
  show({ mode: `衝分 ${TUNE.time} 秒・${HANDS[hands]}`, total: nice(score), fresh, stored: !fresh || saveBest(best),
    best: fresh ? old ? `之前最高 ${nice(old)}` : '' : `${HANDS[hands]}最高分 ${nice(old)}`,
    facts: [['砸壞', `${broken} 件`], ['打中同事', `${people} 次`], ['最長連續', `${longest} 次`], ['辦公室毀損', `${Math.round(destroyed * 100)}%`]] });
}
function show(card) {                                         // 填好卡片、打開。fresh：是不是新紀錄，stored：紀錄有沒有存起來
  state = 'over'; draw();
  mode.textContent = card.mode;
  total.textContent = card.total;
  record.replaceChildren();
  if (card.fresh) el(record, 'b', '', '新紀錄！');
  record.append(card.best, card.stored ? '' : '（瀏覽器不給存）');
  facts.replaceChildren();
  for (const [name, value] of card.facts) {
    const item = el(facts, 'div');
    el(item, 'dt', '', name); el(item, 'dd', '', value);
  }
  result.hidden = false;
  again.disabled = true;
  setTimeout(() => { again.disabled = false; }, TUNE.wait * 1000);
}
draw();

return {
  TUNE, arm, begin, cancel, step, onEvent, finish, show,
  get hands() { return hands; },
  get on() { return state === 'ready' || state === 'run'; },
  get over() { return state === 'over'; },
  get canLeave() { return state === 'over' && !again.disabled; },   // 結算畫面可以離開了
  stats: () => ({ state, hands, left, score, combo, times: tier() + 1, longest, broken, people }),
};
}
