// 音效。用一般 <script> 載入，取樣放在 sound-data.js（要先載入；沒有的話就只剩合成音）。
// 每次撞擊由幾層疊起來：錄音取樣（材質的個性）＋低頻重擊（重量）＋尾音（碎片、金屬餘響）。
// 合成的部分在 unlock() 時先算成 AudioBuffer，播放時每一層都只是放一段 buffer，很省。
function createSound(onMixer = () => {}) {                      // onMixer(ctx, 匯流排)：混音台好了，其他聲音可以接進來
const TUNE = {
  volume: 1.2,          // 總音量，後面有限幅器擋著，不會破音
  reverb: 0.2,          // 房間殘響
  room: 0.004,          // 辦公室底噪
  maxVoices: 40,        // 同時最多幾個聲音，滿了就搶最小聲的
};

// 每種材質用哪些聲音。body：低頻重擊的份量；tail：破掉之後的尾音 [名稱, 音量, 播放速度]；ring：只是敲到也會有餘響
const KINDS = {
  glass:   { hit: ['glassHit'],            break: ['glassBreak', 'glassBreak'],  land: 'glassFall',   body: 0.55, tail: ['tinkle', 0.9, 1] },
  screen:  { hit: ['plasticHit', 'glassHit'], break: ['plasticBreak', 'glassBreak'], land: 'plasticHit',  body: 0.8,  tail: ['tinkle', 0.35, 0.85] },
  wood:    { hit: ['woodHit'],             break: ['woodBreak', 'woodHit'],      land: 'woodFall',    body: 1,    tail: ['patter', 0.7, 0.9] },
  metal:   { hit: ['metalHit'],            break: ['metalBreak', 'metalHit'],    land: 'metalHit',    body: 1,    tail: ['ring', 0.8, 1], ring: 0.5 },
  plastic: { hit: ['plasticHit'],          break: ['plasticBreak', 'plasticHit'], land: 'plasticHit', body: 0.6,  tail: ['patter', 0.4, 1.6] },
  paper:   { hit: ['paper'],               break: ['paper', 'paper'],            land: 'paper',       body: 0.3,  tail: ['flutter', 0.7, 1] },
  ceramic: { hit: ['ceramicHit'],          break: ['ceramicBreak', 'ceramicHit'], land: 'ceramicHit', body: 0.45, tail: ['tinkle', 0.45, 0.5] },
  soft:    { hit: ['soft'],                break: ['soft', 'soft'],              land: 'soft',        body: 0.9,  tail: ['flutter', 0.3, 0.7] },
  plant:   { hit: ['soft', 'paper'],       break: ['ceramicBreak', 'soft'],      land: 'ceramicHit',  body: 0.6,  tail: ['flutter', 0.6, 1.3] },
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => Number.isFinite(v) ? v : d;
const rand = (a, b) => a + Math.random() * (b - a);
const noise = () => Math.random() * 2 - 1;

let ctx, master, duck, small, big, muted = false, slow = 1, ready = false;
let lx = 0, lz = 0, crowd = 0, crowdAt = 0, lastBoom = -1, lastStep = -1, played = 0, dropped = 0;
const bank = {};                    // 名稱 → [{ buffer, start }]，start 是跳過檔頭的空白
const lastPick = {};                // 每組上次放了哪一個，不連續重複
const bursts = {};                  // 同一瞬間、同一種聲音的計數
let voices = [];

// ---- 合成 ----
// 一聲會衰減的弦波，f 是頻率、decay 是衰減時間（秒）
function ping(d, sr, at, f, decay, amp) {
  if (f > sr * 0.45) return;
  const w = 2 * Math.PI * f / sr, r = Math.exp(-1 / (decay * sr)), c = 2 * r * Math.cos(w), rr = r * r;
  let a = 0, b = amp * Math.sin(w);
  for (let i = Math.floor(at * sr), end = Math.min(d.length, i + Math.floor(decay * 7 * sr)); i < end; i++) { d[i] += b; const n = c * b - rr * a; a = b; b = n; }
}
// 對雜訊做帶通：freq(t) 是中心頻率，q 越大越窄，amp(t) 是音量
function wind(d, sr, freq, q, amp) {
  let lo = 0, band = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr, f = 2 * Math.sin(Math.PI * Math.min(freq(t), sr / 7) / sr);
    lo += f * band;
    band += f * (noise() - lo - band / q);
    d[i] += band * amp(t);
  }
}
const SYNTH = {                     // 名稱: [幾種變化, 秒數, 峰值, 填資料的函式]
  thump: [3, 0.42, 0.9, (d, sr) => {                                   // 打擊的「咚」：音高快速往下掉
    const top = rand(170, 230), low = rand(52, 62);
    for (let i = 0, ph = 0; i < d.length; i++) { const t = i / sr; ph += 2 * Math.PI * (low + top * Math.exp(-t / 0.028)) / sr; d[i] = Math.tanh(2.4 * Math.sin(ph) * Math.exp(-t / 0.1)) * Math.min(1, t * 900); }
  }],
  boom: [2, 1.3, 0.95, (d, sr) => {                                    // 大東西的轟隆
    wind(d, sr, t => 60 + 160 * Math.exp(-t / 0.15), 0.8, t => 1.3 * Math.exp(-t / 0.28));
    for (let i = 0, ph = 0; i < d.length; i++) { const t = i / sr; ph += 2 * Math.PI * (40 + 95 * Math.exp(-t / 0.07)) / sr; d[i] = Math.tanh(d[i] + 2 * Math.sin(ph) * Math.exp(-t / 0.3)) * Math.min(1, t * 700) * Math.min(1, (1.3 - t) * 8); }
  }],
  crack: [3, 0.06, 0.9, (d, sr) => { for (let i = 0; i < d.length; i++) d[i] = noise() * Math.exp(-i / sr / 0.007); }],
  tinkle: [4, 2.6, 0.7, (d, sr) => {                                   // 碎玻璃灑一地：很多高音小鈴聲，越來越稀
    for (let i = 0; i < 130; i++) {
      const t = 2.3 * Math.random() ** 2.1, f = 2300 * 3.8 ** Math.random(), a = rand(0.2, 1) * Math.exp(-t / 0.9), k = rand(0.02, 0.09);
      ping(d, sr, t, f, k, a); ping(d, sr, t, f * rand(1.4, 1.6), k * 0.6, a * 0.6); ping(d, sr, t, f * rand(2.1, 2.5), k * 0.35, a * 0.4);
    }
  }],
  patter: [4, 1.8, 0.7, (d, sr) => {                                   // 木屑、塑膠碎片落地
    for (let i = 0; i < 70; i++) {
      const t = 1.6 * Math.random() ** 1.8, f = 260 * 9 ** Math.random(), a = rand(0.15, 1) * Math.exp(-t / 0.6);
      ping(d, sr, t, f, rand(0.004, 0.016), a); ping(d, sr, t, f * 2.3, 0.003, a * 0.8);
    }
  }],
  ring: [4, 2.4, 0.6, (d, sr) => {                                     // 鐵板餘響：不成倍數的泛音，兩兩微微走音才會嗡嗡抖
    const base = rand(130, 210);
    for (const m of [1, 1.58, 2.24, 2.92, 3.46, 4.18, 5.43, 6.79, 8.6, 11.2]) {
      const f = base * m * rand(0.97, 1.03), k = 0.75 / m ** 0.55, a = rand(0.5, 1) / m ** 0.5;
      ping(d, sr, 0, f, k, a); ping(d, sr, 0, f * 1.007, k, a * 0.7);
    }
  }],
  zap: [4, 0.5, 0.75, (d, sr) => {                                     // 短路：一陣一陣的高頻嗞嗞聲
    let on = 1, left = 0, f = 2000, ph = 0;
    for (let i = 0; i < d.length; i++) {
      if (--left < 0) { left = rand(0.003, 0.03) * sr; on = Math.random() < 0.6 ? rand(0.3, 1) : 0; f = rand(900, 4200); }
      ph += f / sr;
      const t = i / sr, hum = Math.abs(Math.sin(2 * Math.PI * 60 * t)) ** 0.5;
      d[i] = on * hum * (noise() * 0.6 + (ph % 1 < 0.5 ? 0.4 : -0.4)) * Math.exp(-t / 0.2);
    }
    for (let i = 0; i < 12; i++) ping(d, sr, 0.4 * Math.random(), rand(2500, 7000), 0.002, 1.2);
  }],
  stream: [2, 2.2, 0.6, (d, sr) => {                                   // 水流：帶通雜訊加一堆小氣泡
    const env = t => Math.min(1, t * 12) * Math.exp(-t / 0.75);
    wind(d, sr, t => 1500 + 500 * Math.sin(t * 23), 1.2, t => 0.5 * env(t));
    for (let i = 0; i < 160; i++) { const t = 1.9 * Math.random() ** 1.4; ping(d, sr, t, 380 * 5 ** Math.random(), rand(0.006, 0.025), rand(0.2, 0.8) * env(t)); }
  }],
  flutter: [3, 1.5, 0.6, (d, sr) => {                                  // 紙張（或葉子）啪啦啪啦飄落
    const rate = rand(13, 19), wob = rand(2, 4);
    wind(d, sr, t => 2600 + 1300 * Math.sin(t * 9), 0.9, t => Math.abs(Math.sin(Math.PI * rate * t + wob * Math.sin(t * 5))) ** 3 * Math.min(1, t * 20) * Math.exp(-t / 0.5));
  }],
  whoosh: [4, 0.3, 0.7, (d, sr) => {                                   // 揮棒
    const top = rand(900, 1300), at = rand(0.09, 0.115), bell = (t, w) => Math.exp(-(((t - at) / w) ** 2));
    wind(d, sr, t => 220 + top * bell(t, 0.07), 2.2, t => bell(t, 0.06) * Math.min(1, t * 60) * Math.min(1, (0.3 - t) * 25));
  }],
  step: [4, 0.16, 0.6, (d, sr) => {                                    // 木地板腳步
    ping(d, sr, 0, rand(85, 110), 0.028, 1); ping(d, sr, 0.004, rand(190, 260), 0.016, 0.5); ping(d, sr, 0.012, rand(500, 760), 0.005, 0.25);
  }],
  room: [1, 6, 0.9, (d, sr) => {                                       // 空調低鳴，頭尾交叉淡化好讓它循環
    wind(d, sr, () => 260, 0.5, () => 1);
    for (let i = 0; i < d.length; i++) d[i] += 0.05 * Math.sin(2 * Math.PI * 120 * i / sr);
    const n = sr >> 1, m = d.length - n;
    for (let i = 0; i < n; i++) d[i] = d[i] * Math.sqrt(i / n) + d[m + i] * Math.sqrt(1 - i / n);
  }],
};
function render([, seconds, peak, fill]) {
  const sr = ctx.sampleRate, buffer = ctx.createBuffer(1, Math.floor(seconds * sr), sr), d = buffer.getChannelData(0);
  fill(d, sr);
  let top = 1e-6;
  for (const v of d) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < d.length; i++) d[i] *= peak / top;
  return { buffer, start: 0 };
}

// ---- 混音台 ----
function buildMixer() {
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  master = gain(muted ? 0 : 1, ctx.destination);
  // 最後一關：柔性削波，輸出絕對不超過 0.84
  const clip = ctx.createWaveShaper(), curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) { const x = i / 2048 - 1, a = Math.abs(x); curve[i] = 0.88 * Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25)); }
  clip.curve = curve;
  clip.connect(master);
  const squash = (threshold, ratio, attack, release, knee, to) => {
    const c = ctx.createDynamicsCompressor();
    Object.entries({ threshold, ratio, attack, release, knee }).forEach(([k, v]) => { c[k].value = v; });
    c.connect(to);
    return c;
  };
  const limiter = squash(-5, 20, 0.001, 0.12, 2, clip);
  const input = gain(TUNE.volume, squash(-10, 2.5, 0.005, 0.16, 6, limiter));
  // 房間殘響：左右聲道各一段越來越悶的雜訊
  const sr = ctx.sampleRate, ir = ctx.createBuffer(2, Math.floor(0.8 * sr), sr), rev = ctx.createConvolver();
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0, y = 0; i < d.length; i++) { const t = i / sr; y += (noise() - y) * (0.12 + 0.6 * Math.exp(-t / 0.12)); d[i] = y * Math.exp(-t / 0.17) * (t < 0.008 ? 0 : 1); }
    for (let k = 0; k < 6; k++) d[Math.floor(rand(0.006, 0.05) * sr)] += rand(0.4, 0.9) * Math.sign(noise());
  }
  rev.buffer = ir;
  rev.connect(input);
  big = gain(1, input);
  duck = gain(1, input);
  small = gain(1, duck);
  big.connect(gain(TUNE.reverb * 1.3, rev));
  small.connect(gain(TUNE.reverb, rev));
}

async function decode(name, b64) {
  try {
    const text = atob(b64), bytes = new Uint8Array(text.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i);
    const buffer = await ctx.decodeAudioData(bytes.buffer), d = buffer.getChannelData(0);
    let i = 0;
    while (i < d.length && Math.abs(d[i]) < 0.012) i++;                 // mp3 檔頭的空白長短依瀏覽器而異，自己跳過
    (bank[name] ??= []).push({ buffer, start: i / buffer.sampleRate });
  } catch (e) { console.warn('音效解碼失敗：' + name, e); }
}

async function load() {
  buildMixer();
  onMixer(ctx, small);
  const rest = () => new Promise(r => setTimeout(r));                   // 一段一段做，不卡畫面
  for (const name of ['whoosh', 'thump', 'crack']) bank[name] = Array.from({ length: SYNTH[name][0] }, () => render(SYNTH[name]));
  ready = true;                                                         // 第一棒就要有聲音；還沒好的那幾層會自動略過
  await rest();
  const decoding = [];
  for (const [name, list] of Object.entries(typeof SOUND_DATA === 'undefined' ? {} : SOUND_DATA)) {
    for (const b64 of list) decoding.push(decode(name, b64));
    await rest();
  }
  for (const name in SYNTH) {
    if (bank[name]) continue;
    bank[name] = [];
    for (let i = 0; i < SYNTH[name][0]; i++) { bank[name].push(render(SYNTH[name])); await rest(); }
  }
  await Promise.all(decoding);
  const room = ctx.createBufferSource(), g = ctx.createGain();
  room.buffer = bank.room[0].buffer;
  room.loop = true;
  room.loopEnd = room.buffer.duration - 0.5;
  g.gain.value = TUNE.room;
  room.connect(g).connect(duck);
  room.start();
}

// ---- 放一層聲音 ----
const heard = { pan: 0, gain: 1, big: false };                         // 目前這個事件從哪裡來、多大聲
function place(pos, isBig) {
  const dx = num(pos?.x, lx) - lx, dz = num(pos?.z, lz) - lz, d = Math.hypot(dx, dz);
  heard.pan = clamp(dx / (d + 2.5), -0.8, 0.8);
  heard.gain = 1 / (1 + (Math.max(0, d - 1.5) / 5) ** 1.5);
  heard.big = isBig;
}
function voice(name, gain, rate = 1, delay = 0, cutoff = 0) {
  const list = bank[name], level = gain * heard.gain;
  if (!list?.length || level < 0.004) return;
  const now = ctx.currentTime;
  if (voices.length >= TUNE.maxVoices) voices = voices.filter(v => v.end > now || v.out.disconnect());
  if (voices.length >= TUNE.maxVoices) {                                // 滿了：搶最小聲的，自己最小聲就算了
    let k = 0;
    const left = v => v.level * clamp((v.end - now) / v.length, 0.05, 1);
    for (let i = 1; i < voices.length; i++) if (left(voices[i]) < left(voices[k])) k = i;
    dropped++;
    if (left(voices[k]) > level) return;
    const v = voices[k];
    v.amp.gain.cancelScheduledValues(now);
    v.amp.gain.setTargetAtTime(0, now, 0.006);
    v.src.stop(now + 0.04);
    v.src.onended = () => v.out.disconnect();
    voices.splice(k, 1);
  }
  let i = Math.floor(Math.random() * list.length);
  if (i === lastPick[name]) i = (i + 1) % list.length;
  lastPick[name] = i;
  const { buffer, start } = list[i], src = ctx.createBufferSource(), amp = ctx.createGain(), out = ctx.createStereoPanner();
  const base = clamp(rate * rand(0.93, 1.07), 0.3, 3), length = (buffer.duration - start) / (base * slow);
  src.buffer = buffer;
  src.playbackRate.value = base * slow;
  amp.gain.value = level * rand(0.88, 1.12);
  out.pan.value = heard.pan;
  if (cutoff) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    f.Q.value = 0.3;
    src.connect(f).connect(amp);
  } else src.connect(amp);
  amp.connect(out).connect(heard.big ? big : small);
  src.start(now + delay, start);
  voices.push({ src, amp, out, base, level, length, end: now + delay + length });
  played++;
}

// ---- 對外 ----
const live = () => ready && ctx.state === 'running';
const weigh = mass => clamp(Math.log(Math.max(num(mass, 5), 0.3) / 0.3) / Math.log(170), 0, 1);   // 0.3 公斤的杯子 → 0，50 公斤的冰箱 → 1

function play(ev) {
  if (!ev || ev.type === 'slam' || !live()) return;            // 砸地板的聲音在 voices.js
  const now = ctx.currentTime, k = KINDS[ev.kind] ?? KINDS.wood, fx = ev.fx ?? [];
  const m = weigh(ev.mass), s = clamp(num(ev.strength, 0.5), 0, 1), pitch = 1.3 - 0.55 * m;
  const span = clamp(Math.max(num(ev.size?.x, 0.4), num(ev.size?.y, 0.4), num(ev.size?.z, 0.4)) / 1.3, 0.15, 1);
  let g = (0.15 + 0.85 * m ** 1.8) * (0.4 + 0.6 * s), delay = 0;

  if (ev.type === 'land') {
    crowd *= Math.exp((crowdAt - now) / 0.4);                          // 一堆東西同時落地：越擠越小聲，太擠就略過
    crowdAt = now;
    const b = bursts[ev.kind + 'land'] ??= { at: -1, g: 0 };
    if (now - b.at < 0.05 && g * s < b.g * 1.5 || crowd > 7 && s < 0.6) return;
    b.at = now; b.g = g * s;
    g *= 0.8 * (0.3 + 0.7 * s) / (1 + 0.22 * crowd);
    crowd++;
    place(ev.pos, false);
    voice(k.land, g, pitch * 1.08, 0, 1500 + 14000 * s);
    if (m > 0.3) voice('thump', g * k.body * (ev.surface === 'wall' ? 0.7 : 0.5) * m, 1.5 - 0.6 * m);
    if (k.ring && s > 0.35) voice('ring', g * 0.3, pitch * 1.1);
    return;
  }

  // 一棒打中好幾樣同材質的東西：錯開幾十毫秒、一個比一個小聲，第四個起略過
  const b = bursts[ev.kind + ev.type] ??= { at: -1, n: 0, g: 0 };
  if (now - b.at > 0.09 || g > b.g * 1.6) { b.at = now; b.n = 0; b.g = g; }
  else if (++b.n > 3) return;
  else { delay = b.n * rand(0.025, 0.06); g *= 0.7 ** b.n; }

  const broke = ev.type === 'break', heavy = broke && g > 0.42;
  place(ev.pos, heavy);
  if (heavy) {                                                         // 大傢伙倒下時，其他小聲音先讓開
    duck.gain.cancelScheduledValues(now);
    duck.gain.setTargetAtTime(0.35, now, 0.01);
    duck.gain.setTargetAtTime(1, now + 0.28, 0.22);
  }
  voice('crack', g * (broke ? 0.7 : 0.45), 1.3 - 0.6 * m, delay, 3000 + 13000 * s);
  voice('thump', g * k.body * 0.5, 1.55 - 0.75 * m, delay);
  if (!broke) {
    k.hit.forEach((name, i) => voice(name, g * (i ? 0.7 : 1.2), pitch, delay, 2500 + 15000 * s));
    if (k.ring) voice(k.tail[0], g * k.ring, pitch * k.tail[2], delay);
    return;
  }

  voice(k.break[0], g * 1.7, pitch, delay);
  if (m > 0.25) voice(k.break[1], g * 1.25, pitch * 0.78, delay + rand(0.012, 0.04));
  if (m > 0.6 && now - lastBoom > 0.12) { lastBoom = now; voice('boom', g * k.body * m * 0.5, 1.35 - 0.45 * m, delay); }
  if (k.tail) voice(k.tail[0], g * k.tail[1] * 1.2 * (0.35 + 0.65 * span), pitch * k.tail[2], delay + 0.03);
  const shards = k.tail ? Math.round(4 * span * (0.4 + 0.6 * m)) : 0;   // 碎片陸續掉下來
  for (let i = 0; i < shards; i++) voice(k.land, g * 0.6 * 0.8 ** i, pitch * rand(0.95, 1.45), delay + 0.14 + i * 0.17 + rand(0, 0.1));

  // 附加效果的音量不全跟重量走，不然小螢幕的火花會聽不到
  const e = 0.12 + 0.3 * g;
  if (fx.includes('sparks')) { voice('zap', e * 1.1, rand(0.9, 1.2), delay + 0.05); voice('zap', e * 0.7, rand(0.8, 1.3), delay + rand(0.3, 0.6)); }
  if (fx.includes('water')) { voice('splash', e * 1.8, 0.85, delay + 0.04); voice('stream', e * 1.2, 1, delay + 0.15); }
  if (fx.includes('paper') && ev.kind !== 'paper') voice('flutter', e, 1, delay + 0.08);
  if (fx.includes('leaves')) voice('flutter', e * 0.8, 1.6, delay + 0.05);
  if (fx.includes('dust')) voice('patter', e * 0.8, 0.6, delay + 0.1, 2500);
}

return {
  unlock(restart = false) {                                            // restart：手機用。iPhone 切出去或鬧鐘響過，有時回報還在播卻沒聲音，要先停再開才會好
    const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Ctx) return;
    if (!ctx) { ctx = new Ctx({ latencyHint: 'interactive' }); load().catch(e => console.warn('音效載入失敗', e)); } else if (restart) ctx.suspend().catch(() => {});
    if (restart || ctx.state !== 'running') ctx.resume().catch(() => {});          // 還沒有使用者動作時會被擋，下次點擊再試
  },
  play,
  swing(strength = 1) {
    if (!live()) return;
    const s = clamp(num(strength, 1), 0, 1);
    place(null, false);
    voice('whoosh', 0.16 + 0.2 * s, 0.85 + 0.25 * s);
  },
  footstep() {
    if (!live() || ctx.currentTime - lastStep < 0.12) return;
    lastStep = ctx.currentTime;
    place(null, false);
    voice('step', 0.15, 1);
  },
  setListener(x, z) { lx = num(x, lx); lz = num(z, lz); },
  setMuted(on) {
    muted = !!on;
    if (master) { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.025); }
  },
  get muted() { return muted; },
  // 慢動作：1 是正常。音高降得比時間少一點，太低會糊成一團
  setSlow(factor) {
    const next = clamp(num(factor, 1), 0.05, 1) ** 0.6;
    if (next === slow) return;
    const now = ctx?.currentTime ?? 0;
    for (const v of voices) if (v.end > now) { v.src.playbackRate.setTargetAtTime(v.base * next, now, 0.02); v.end = now + (v.end - now) * slow / next; }
    slow = next;
  },
  stats: () => ({ state: ctx?.state ?? 'locked', ready, voices: ctx ? voices.filter(v => v.end > ctx.currentTime).length : 0, played, dropped, samples: Object.values(bank).reduce((n, l) => n + l.length, 0) }),
};
}
