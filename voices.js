// 同事的怪叫、道具音效、背景音樂。全部用程式合成，沒有真人錄音。用一般 <script> 載入。
// 人聲：每次開口當場算一段新的胡言亂語（聲帶脈衝過幾個共振峰濾波器），約 1 毫秒，所以每次都不一樣。
// 其他音效和樂器在 attach() 之後分批先算成 AudioBuffer，播放時只是放一段 buffer。
function createVoices() {
const TUNE = {
  voice: 0.62,          // 同事講話
  sfx: 0.62,            // 敲頭、摔倒、道具
  music: 0.17,          // 背景音樂
  bpm: 108,
  maxShots: 24,         // 同時最多幾個聲音
  maxTalk: 5,           // 同時最多幾個人講話
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => Number.isFinite(v) ? v : d;
const rand = (a, b) => a + Math.random() * (b - a);
const noise = () => Math.random() * 2 - 1;
const last = {};                    // 每組上次抽到哪一個，不連續重複
function pick(key, n) {
  let i = Math.floor(Math.random() * n);
  if (i === last[key]) i = (i + 1) % n;
  return last[key] = i;
}

// ---- 人聲 ----
const SR = 24000, HOP = 48;         // 人聲用 24 kHz 就夠；每 2 毫秒更新一次嘴型
const VOWEL = { a: [760, 1200, 2550], e: [520, 1800, 2500], i: [310, 2150, 2850], o: [480, 860, 2450], u: [340, 760, 2300], x: [600, 1150, 2450] };   // x 是含糊的「呃」
// 子音：[三個共振峰, 秒數, 聲帶, 氣音, 摩擦音]
const CONS = {
  m: [250, 1000, 2200, 0.05, 0.4, 0, 0], n: [260, 1550, 2500, 0.045, 0.4, 0, 0],
  b: [240, 800, 2200, 0.032, 0.1, 0, 0], d: [260, 1700, 2600, 0.03, 0.1, 0, 0.05], g: [250, 1950, 2350, 0.036, 0.1, 0, 0.03],
  p: [260, 850, 2200, 0.035, 0, 0.12, 0], k: [300, 1850, 2350, 0.04, 0, 0.15, 0.04],
  w: [310, 640, 2250, 0.045, 0.65, 0, 0], y: [290, 2150, 2850, 0.045, 0.6, 0, 0], l: [360, 1150, 2650, 0.04, 0.6, 0, 0], r: [340, 1150, 1650, 0.045, 0.6, 0, 0],
  h: [600, 1300, 2500, 0.045, 0.08, 0.4, 0], f: [420, 1000, 2300, 0.08, 0.05, 0.25, 0.14], z: [280, 1650, 2500, 0.05, 0.4, 0, 0.1],
};
// 16 種嗓子：高低、口腔大小、語速、音色各自打散，相鄰的編號差很多
const makeVoice = (i, p = (i * 7 % 16) / 15, q = (i * 11 % 16) / 15) => ({
  pitch: 98 * 3 ** p,                                  // 98–294 Hz
  tract: 0.86 + 0.26 * p + 0.2 * q,                    // 嘴巴越小共振越高
  speed: 0.82 + 0.5 * (i * 5 % 16) / 15,
  width: [0, 0.18, 0, 0.36][i % 4],                    // 0 是鋸齒波，其他是脈衝波（鴨子、卡祖笛）
  soft: [0.75, 0.6, 0.38, 0.5][(i >> 1) % 4],          // 越小越悶
  breath: [0.03, 0.02, 0.22, 0.06][(i + (i >> 2)) % 4],
  vib: 4.6 + 3.2 * q,
});
const VOICES = Array.from({ length: 16 }, (_, i) => makeVoice(i)), HERO = { man: makeVoice(5, 0.3, 0.4), woman: makeVoice(5, 0.78, 0.6) };
let ME = HERO.man;
VOICES[14] = makeVoice(14, 0.05); VOICES[15] = makeVoice(15, 0.92);   // 形影不離的兩位（people.js 的 DUO）：低沉的師父、高高細細的徒弟

// 各種情緒：words 抽音節；count 幾個音節；time 總長（秒）；curve(u) 整句的音高走勢（半音）；zig 每個音節亂跳多少；slide 每個音節往下滑多少
const MOODS = {
  yelp:   { words: ['wa', 'yau', 'aia', 'woa', 'eia', 'bwa', 'yip', 'oau', 'hei', 'bau', 'wei', 'gwa'], count: [1, 1], time: [0.2, 0.36], zig: 0, slide: 0,
            curves: [u => 5 + 8 * Math.sin(Math.PI * Math.min(1, u * 1.3)), u => 13 - 11 * u, u => 3 + 9 * u, u => 8 + 4 * Math.sin(9 * u)] },
  whoa:   { words: ['woua', 'uoa', 'waou', 'wouo', 'hoaou'], count: [1, 1], time: [0.45, 0.7], zig: 0, slide: 0,
            curves: [u => 1 + 10 * Math.sin(Math.PI * u), u => 12 * u, u => 11 - 13 * u, u => 6 + 5 * Math.sin(7 * u)] },
  oof:    { words: ['uuf', 'oxf', 'bxf', 'huuf', 'omf', 'xmp', 'guf'], count: [1, 1], time: [0.15, 0.24], zig: 0, slide: 0, curves: [u => 2 - 9 * u, u => 4 - 7 * u] },
  scared: { words: ['wa', 'ba', 'bi', 'da', 'ya', 'ne', 'la', 'hi', 'wu', 'de'], count: [5, 9], time: [0.5, 1], zig: 3, slide: 1, shake: [9.5, 0.7], curves: [u => 7 + 3 * u, u => 10 - 4 * u, u => 7 + 3 * Math.sin(8 * u)] },
  hurt:   { words: ['au', 'wau', 'yau', 'oi', 'owa', 'aya'], count: [2, 4], time: [0.45, 0.85], zig: 1.5, slide: 6, curves: [u => 8 - 7 * u, u => 5 + 4 * Math.sin(5 * u), u => 9 - 4 * u] },
  angry:  { words: ['gx', 'ba', 'rx', 'mu', 'bla', 'za', 'gu', 'dx', 'ra', 'bo', 'nx', 'gra'], count: [4, 8], time: [0.55, 1.1], zig: 4, slide: 2, growl: 0.55, curves: [u => 1 - 5 * u, u => -4 + 7 * u, u => 3 * Math.sin(9 * u) - 2] },
  call:   { words: ['wei', 'gu', 'lai', 'ba', 'gwa', 'da', 'xm', 'ra'], count: [3, 6], time: [0.6, 1.1], zig: 3, slide: 3, growl: 0.45, curves: [u => 5 - 8 * u, u => -2 + 7 * u, u => 4 * Math.sin(3 * u)] },   // 兇人：回來！
  stick:  { words: ['na', 'ya', 'ma', 'nia', 'la', 'mua', 'ne'], count: [3, 5], time: [0.8, 1.25], zig: 1, slide: 3.5, shake: [5.5, 0.5], curves: [u => 4 + 5 * Math.sin(5 * u), u => 8 - 9 * u + 9 * u * u, u => 3 + 7 * u] },   // 撒嬌：等我～
  dizzy:  { words: ['wo', 'ua', 'lo', 'blu', 'oa', 'wu'], count: [2, 4], time: [0.8, 1.15], zig: 1, slide: 0, shake: [3.4, 3.5], wah: 0.16, curves: [u => 4 - 5 * u, u => 5 * Math.sin(4 * u)] },
  shake:  { words: ['blubx', 'blxbu', 'bubxlu', 'bxblu'], count: [1, 1], time: [0.32, 0.46], zig: 0, slide: 0, lips: 21, curves: [u => 1 + 3 * Math.sin(6 * u), u => 4 - 5 * u] },
  heave:  { words: ['hxp', 'hya', 'hoi', 'huo', 'hxa'], count: [1, 1], time: [0.18, 0.26], zig: 0, slide: 0, curves: [u => 3 + 5 * u, u => 8 - 8 * u] },
};

// 排出一句話：每一段是 { f: 嘴型, len, amp, asp, fric, a: 起始音高, b: 結束音高 }
function compose(V, mood) {
  const M = MOODS[mood], segs = [], count = Math.round(rand(...M.count)), curve = M.curves[pick(mood + '調', M.curves.length)];
  const total = clamp(rand(...M.time) / V.speed ** 0.6, M.time[0], M.time[1]);
  for (let i = 0; i < count; i++) {
    const word = M.words[pick(mood, M.words.length)], zig = rand(-M.zig, M.zig), stress = rand(0.75, 1), swell = rand(0.75, 1.3);
    for (const c of word) {
      const v = VOWEL[c], k = CONS[c];
      segs.push(v ? { f: v, len: swell, vowel: true, amp: stress, asp: 0, fric: 0, zig, i } : { f: k, len: k[3] / V.speed, amp: k[4] * stress, asp: k[5], fric: k[6], zig, i });
    }
  }
  let cons = 0, vow = 0;
  for (const s of segs) s.vowel ? vow += s.len : cons += s.len;
  const squeeze = Math.min(1, total * 0.45 / (cons || 1)), unit = (total - cons * squeeze) / (vow || 1);
  let t = 0;
  for (const s of segs) {
    s.len *= s.vowel ? unit : squeeze;
    s.a = curve(t / total) + s.zig + (s.vowel ? M.slide * 0.5 : 0);
    t += s.len;
    s.b = curve(Math.min(1, t / total)) + s.zig - (s.vowel ? M.slide * 0.5 : 0);
  }
  return { segs, total, M };
}

const blep = (p, w) => p < w ? (p /= w, p + p - p * p - 1) : p > 1 - w ? (p = (p - 1) / w, p * p + p + p + 1) : 0;   // 去掉鋸齒波跳點的雜音
function speak(V, mood) {
  const { segs, total, M } = compose(V, mood), n = Math.ceil((total + 0.05) * SR / HOP) * HOP;
  const buffer = ctx.createBuffer(1, n, SR), d = buffer.getChannelData(0), start = rand(0, 6);
  let k = 0, s = segs[0], into = 0, f1 = s.f[0], f2 = s.f[1], f3 = s.f[2], amp = 0, asp = 0, fric = 0, semi = s.a;
  let ph = 0, half = 1, lp = 0, pre = 0, a1 = 0, a2 = 0, b1 = 0, b2 = 0, c1 = 0, c2 = 0, e1 = 0, e2 = 0, z1 = 0, z2 = 0, h1 = 0, h2 = 0, sum = 0, top = 1e-6;
  const T = 1 / SR, res = (f, bw, r) => { r[2] = -Math.exp(-2 * Math.PI * bw * T); r[1] = 2 * Math.exp(-Math.PI * bw * T) * Math.cos(2 * Math.PI * Math.min(f, 6000) * T); r[0] = 1 - r[1] - r[2]; };
  const A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0], E = [0, 0, 0], Z = [0, 0, 0];
  res(3500 * V.tract, 380, E); res(4200, 1800, Z);
  for (let i = 0; i < n; i += HOP) {
    const t = i / SR;
    while (s && into >= s.len) { into -= s.len; s = segs[++k]; }
    const q = 0.24, g = s?.f;                                          // 嘴型和音量都是滑過去的，不會有喀喀聲
    if (g) { f1 += (g[0] - f1) * q; f2 += (g[1] - f2) * q; f3 += (g[2] - f3) * q; semi += (s.a + (s.b - s.a) * into / s.len - semi) * 0.4; }
    const amp1 = s ? s.amp * (M.lips ? 0.12 + 0.88 * Math.max(0, Math.sin(2 * Math.PI * M.lips * t)) : 1) : 0;
    const asp1 = s ? s.asp + s.amp * V.breath : 0, fric1 = s ? s.fric : 0;
    into += HOP / SR;
    const wob = 0.3 * Math.sin(2 * Math.PI * V.vib * t + start) + (M.shake ? M.shake[1] * Math.sin(2 * Math.PI * M.shake[0] * t + start) : 0);
    const w = V.pitch * 2 ** ((semi + wob) / 12) * rand(0.99, 1.01) / SR, wah = 1 + (M.wah ?? 0) * Math.sin(2 * Math.PI * 2.7 * t + start);
    const f0 = w * SR;
    res(Math.max(f1 * V.tract * wah, f0 * 1.05), 90 + f0 * 0.12, A); res(f2 * V.tract * wah, 130, B); res(f3 * V.tract, 220, C);
    for (let j = i; j < i + HOP; j++) {
      amp += (amp1 - amp) * 0.006; asp += (asp1 - asp) * 0.01; fric += (fric1 - fric) * 0.01;
      ph += w;
      if (ph >= 1) { ph -= 1; half = M.growl ? half === 1 ? 1 - M.growl : 1 : 1; }
      let x = 1 - 2 * ph + blep(ph, w);
      if (V.width) { const p = (ph + V.width) % 1; x = (x - 1 + 2 * p - blep(p, w)) * 0.8; }
      lp += (x * half - lp) * V.soft;
      const hiss = noise();
      x = (lp - 0.82 * pre) * amp + hiss * asp * 0.35;                       // 減掉前一點：讓咬字清楚一點
      pre = lp;
      let y = A[0] * x + A[1] * a1 + A[2] * a2; a2 = a1; a1 = y;
      y = B[0] * y + B[1] * b1 + B[2] * b2; b2 = b1; b1 = y;
      y = C[0] * y + C[1] * c1 + C[2] * c2; c2 = c1; c1 = y;
      y = E[0] * y + E[1] * e1 + E[2] * e2; e2 = e1; e1 = y;
      const z = Z[0] * hiss * fric + Z[1] * z1 + Z[2] * z2; z2 = z1; z1 = z;
      h1 += (y + z - h1) * 0.7; h2 += (h1 - h2) * 0.7;                  // 削掉刺耳的高頻
      d[j] = h2;
      sum += h2 * h2;
    }
  }
  const level = 0.2 / Math.sqrt(sum / (total * SR) + 1e-9), fade = SR * 0.03;   // 每個人、每句話一樣大聲
  for (let i = 0; i < n; i++) { d[i] = 0.8 * Math.tanh(d[i] * level / 0.8) * Math.min(1, (n - 1 - i) / fade); top = Math.max(top, Math.abs(d[i])); }
  if (top > 0.62) for (let i = 0; i < n; i++) d[i] *= 0.62 / top;
  return buffer;
}

// ---- 預先合成的音效 ----
// 會衰減的弦波
function ping(d, sr, at, f, decay, amp) {
  if (f > sr * 0.45) return;
  const w = 2 * Math.PI * f / sr, r = Math.exp(-1 / (decay * sr)), c = 2 * r * Math.cos(w), rr = r * r;
  let a = 0, b = amp * Math.sin(w);
  for (let i = Math.floor(at * sr), end = Math.min(d.length, i + Math.floor(decay * 7 * sr)); i < end; i++) { d[i] += b; const n = c * b - rr * a; a = b; b = n; }
}
// 帶通雜訊：freq(t) 中心頻率，q 越大越窄，amp(t) 音量
function wind(d, sr, freq, q, amp) {
  let lo = 0, band = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr, f = 2 * Math.sin(Math.PI * Math.min(freq(t), sr / 7) / sr);
    lo += f * band;
    band += f * (noise() - lo - band / q);
    d[i] += band * amp(t);
  }
}
// 會變音高的音：harm 是各倍音的音量，先疊成一圈波形表再查表
const waves = {};
function tone(d, sr, at, dur, freq, amp, harm = [1]) {
  const a = Math.floor(at * sr), n = Math.min(d.length - a, Math.floor(dur * sr));
  const wave = waves[harm] ??= Float32Array.from({ length: 4097 }, (_, i) => harm.reduce((y, v, h) => y + v * Math.sin(2 * Math.PI * i * (h + 1) / 4096), 0));
  for (let i = 0, ph = 0; i < n; i++) {
    const t = i / sr, x = ph * 4096, k = x | 0;
    d[a + i] += (wave[k] + (wave[k + 1] - wave[k]) * (x - k)) * amp(t) * Math.min(1, t * 400, (n - i) / sr * 150);
    ph += freq(t) / sr;
    ph -= Math.floor(ph);
  }
}
const click = (d, sr, at, decay, amp) => { for (let i = Math.floor(at * sr), k = 0, n = decay * 6 * sr; k < n && i < d.length; k++, i++) d[i] += noise() * amp * Math.exp(-k / sr / decay); };
const lowpass = (d, k) => { for (let i = 0, y = 0; i < d.length; i++) d[i] = y += (d[i] - y) * k; };
const looped = (d, sr) => { const n = sr >> 1, m = d.length - n; for (let i = 0; i < n; i++) d[i] = d[i] * Math.sqrt(i / n) + d[m + i] * Math.sqrt(1 - i / n); };   // 頭尾交叉淡化，循環到倒數半秒
const hz = m => 440 * 2 ** ((m - 69) / 12), decay = k => t => Math.exp(-t / k), BRASS = [1, 0.75, 0.55, 0.4, 0.22, 0.13, 0.07];

const SYNTH = {                     // 名稱: [幾種變化, 秒數, 峰值, 填資料的函式]
  bonk: [5, 0.32, 0.8, (d, sr, i) => {                                 // 敲椰子殼：空心的「叩」，音高微微往上翹
    const b = 300 * 1.22 ** i * rand(0.96, 1.04);
    tone(d, sr, 0, 0.32, t => b * (0.72 + 0.34 * Math.min(1, t / 0.05)), decay(0.055), [1, 0.12, 0.3]);
    ping(d, sr, 0, b * 2.76, 0.014, 0.5); click(d, sr, 0, 0.002, 0.4);
  }],
  slap: [4, 0.2, 0.8, (d, sr) => { const c = rand(1000, 1500), at = rand(0.008, 0.014); wind(d, sr, () => c, 0.9, t => Math.exp(-t / 0.012) + (t > at ? 0.8 * Math.exp((at - t) / 0.022) : 0)); }],
  boing: [3, 0.75, 0.6, (d, sr) => {                                   // 彈簧
    const b = rand(150, 230), r = rand(15, 20);
    tone(d, sr, 0, 0.75, t => b * (1 + 0.8 * t) * (1 + 0.3 * Math.exp(-t / 0.4) * Math.sin(2 * Math.PI * r * t * (1 - 0.25 * t))), decay(0.2), [1, 0.5, 0.35, 0.15, 0.1]);
  }],
  thud: [4, 0.4, 0.85, (d, sr) => {                                    // 人摔在地毯上：悶悶的，帶一點布料聲
    const b = rand(52, 68);
    wind(d, sr, t => 180 + 500 * Math.exp(-t / 0.03), 0.6, t => 1.1 * Math.exp(-t / 0.05));
    tone(d, sr, 0, 0.35, t => b + 80 * Math.exp(-t / 0.03), decay(0.075), [1, 0.25]);
  }],
  birds: [3, 1.7, 0.5, (d, sr) => {                                    // 頭上繞圈圈的小鳥
    const b = rand(1700, 2050);
    for (let t = 0; t < 1.45; t += rand(0.13, 0.24)) {
      const f = b * rand(0.92, 1.25), up = rand(0.15, 0.35), a = Math.sin(Math.PI * (t + 0.1) / 1.6) * rand(0.6, 1);
      for (const o of [0, 0.075]) tone(d, sr, t + o, 0.06, u => f * (1 + up * Math.sin(Math.PI * u / 0.06)), u => a * Math.sin(Math.PI * u / 0.06));
    }
  }],
  slide: [4, 1.1, 0.5, (d, sr, i) => {                                 // 滑笛，抖抖的
    const [a, b] = [[1150, 380], [420, 1050], [900, 330], [520, 860]][i], r = rand(6, 8.5);
    const f = t => a * (b / a) ** (t / 1.1) * (1 + 0.075 * Math.sin(2 * Math.PI * r * t));
    tone(d, sr, 0, 1.1, f, t => Math.min(1, t * 25) * Math.min(1, (1.1 - t) * 5), [1, 0.06, 0.12]);
    wind(d, sr, f, 5, t => 0.12 * Math.min(1, (1.1 - t) * 5));
  }],
  cloth: [3, 0.5, 0.6, (d, sr) => { const r = rand(10, 13); wind(d, sr, t => 1300 + 500 * Math.sin(t * 40), 0.8, t => Math.sin(Math.PI * r * t) ** 2 * Math.min(1, t * 30) * Math.exp(-t / 0.2)); }],   // 甩一甩、拍灰塵

  heavy: [3, 0.62, 0.8, (d, sr) => {                                   // 大鎚：又低又長的揮動
    const at = rand(0.24, 0.29), bell = (t, w) => Math.exp(-(((t - at) / w) ** 2));
    wind(d, sr, t => 110 + 480 * bell(t, 0.13), 2, t => bell(t, 0.12));
    tone(d, sr, 0, 0.6, t => 48 + 40 * bell(t, 0.12), t => 0.35 * bell(t, 0.11));
  }],
  swish: [3, 0.26, 0.7, (d, sr) => { const bell = t => Math.exp(-(((t - 0.09) / 0.055) ** 2)); wind(d, sr, t => 350 + 1100 * bell(t), 2, bell); }],
  clack: [6, 0.07, 0.8, (d, sr) => {                                   // 鍵盤按鍵
    ping(d, sr, 0, rand(1500, 2300), 0.004, 1); ping(d, sr, 0.001, rand(500, 800), 0.008, 0.7); click(d, sr, 0, 0.0025, 0.5);
    ping(d, sr, rand(0.018, 0.03), rand(1900, 2800), 0.003, 0.5);
  }],
  slam: [2, 1.5, 0.95, (d, sr) => {                                    // 砸地板：轟一聲加上滾動的餘震
    wind(d, sr, t => 70 + 380 * Math.exp(-t / 0.09), 0.7, t => 1.7 * Math.exp(-t / 0.24));
    tone(d, sr, 0, 1.4, t => 34 + 78 * Math.exp(-t / 0.08), t => 1.9 * Math.exp(-t / 0.3), [1, 0.3]);
    click(d, sr, 0, 0.006, 0.5);
    for (let i = 0; i < 34; i++) ping(d, sr, 0.08 + 1.1 * Math.random() ** 1.6, rand(140, 900), rand(0.006, 0.02), rand(0.05, 0.22));
    for (let i = 0; i < d.length; i++) d[i] = Math.tanh(1.2 * d[i]) * Math.min(1, (d.length - i) / sr * 5);
  }],
  charge: [1, 2.05, 0.6, (d, sr) => {                                     // 蓄力：一秒爬上去，後面一秒是可以循環的抖動（頻率都是整數）
    const lfo = t => 0.65 + 0.35 * Math.sin(2 * Math.PI * (t < 1 ? 5 * t + 5.5 * t * t : 16 * t + 0.5));
    tone(d, sr, 0, 2.05, t => t < 1 ? 80 * 3.3 ** t : 264, t => Math.min(1, 0.25 + 0.75 * t) * lfo(t), [1, 0.5, 0.4, 0.2, 0.14]);
  }],
  pop: [2, 0.3, 0.6, (d, sr, i) => { for (const [k, m] of [74, 81 + i * 2].entries()) tone(d, sr, k * 0.075, 0.2, t => hz(m) * (0.9 + 0.1 * Math.min(1, t / 0.02)), decay(0.05), [1, 0.2, 0.08]); }],
  spray: [1, 2.5, 0.7, (d, sr) => {                                    // 滅火器（循環）
    wind(d, sr, t => 1900 + 250 * Math.sin(t * 31) + 200 * Math.sin(t * 83), 0.55, t => 0.85 + 0.15 * Math.sin(t * 57));
    wind(d, sr, () => 620, 0.8, () => 0.7); looped(d, sr);
  }],
  rain: [1, 3.5, 0.6, (d, sr) => {                                     // 灑水頭（循環）
    wind(d, sr, () => 2000, 0.5, t => 0.32 + 0.04 * Math.sin(t * 13));
    for (let i = 0; i < 620; i++) ping(d, sr, 3.49 * Math.random(), 700 * 4 ** Math.random(), rand(0.002, 0.007), rand(0.1, 0.5) ** 1.3);
    looped(d, sr);
  }],
  alarm: [1, 1.6, 0.6, (d, sr) => { for (let i = 0; i < 6; i++) tone(d, sr, i * 0.24, 0.3, () => i % 2 ? 587 : 740, decay(0.13), [1, 0.25, 0.3, 0.05, 0.08]); lowpass(d, 0.4); }],
  rage: [1, 1.7, 0.85, (d, sr) => {                                    // 暴走：一路往上衝，然後和弦砸下來
    tone(d, sr, 0, 0.5, t => 73.4 * 4 ** (t / 0.5), t => 0.5 * t / 0.5, BRASS);
    wind(d, sr, t => t < 0.5 ? 300 + 3600 * t : 2200 * Math.exp((0.5 - t) / 0.3) + 200, 1, t => t < 0.5 ? 1.2 * t : 0.7 * Math.exp((0.5 - t) / 0.22));
    for (const f of [38, 50, 57, 62, 69].map(hz)) tone(d, sr, 0.5, 1.15, t => f * (1 + 0.006 * Math.sin(38 * t)), t => 0.32 * Math.exp(-t / 0.4), BRASS);
    tone(d, sr, 0.5, 0.5, t => 45 + 100 * Math.exp(-t / 0.05), decay(0.16), [1.4]);
    for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i]);
    lowpass(d, 0.5);
  }],
  finale: [1, 2.7, 0.85, (d, sr) => {                                  // 收工號角
    const horn = (at, len, notes, a) => notes.map(hz).forEach(f => { for (const det of [0.997, 1.003]) tone(d, sr, at, len, t => f * det * (1 + 0.004 * Math.sin(35 * t) * Math.min(1, t * 3)), t => a * Math.min(1, t * 45) * (0.7 + 0.3 * Math.exp(-t / 0.08)) * Math.min(1, (len - t) * 9), BRASS); });
    horn(0, 0.13, [65, 69], 0.4); horn(0.17, 0.13, [65, 69], 0.4); horn(0.34, 0.26, [67, 70, 74], 0.4); horn(0.62, 0.16, [65, 69], 0.4);
    horn(0.8, 0.3, [64, 67, 72], 0.4); horn(1.13, 1.5, [53, 60, 65, 69, 77], 0.34);
    for (const at of [0, 0.34, 0.8, 1.13]) tone(d, sr, at, 0.5, t => 70 + 60 * Math.exp(-t / 0.04), decay(0.14), [0.9]);
    for (let i = 0; i < 9; i++) ping(d, sr, 1.2 + i * 0.055, hz([77, 81, 84, 89][i % 4]), 0.16, 0.16);
    lowpass(d, 0.45);
  }],
  phone: [1, 0.85, 0.55, (d, sr) => {                                  // 辦公室話機：嘟嚕嚕、嘟嚕嚕
    for (const at of [0, 0.42]) tone(d, sr, at, 0.36, t => Math.floor(t * 20) % 2 ? 494 : 415, t => Math.min(1, t * 25) * Math.min(1, (0.36 - t) * 9), [1, 0.12]);
    lowpass(d, 0.12);
  }],
  soda: [2, 1.6, 0.65, (d, sr) => {                                    // 開罐：喀、嘶——，氣從小洞漏出來的口哨
    const p = rand(0, 6), f = t => 780 + 420 * Math.sin(t * 5 + p) + 260 * Math.sin(t * 13);
    ping(d, sr, 0, 1300, 0.012, 1); ping(d, sr, 0.004, 2900, 0.006, 0.5);
    wind(d, sr, t => 3400 - 900 * t, 0.7, t => Math.min(1, t * 90) * (0.9 * Math.exp(-t / 0.13) + 0.3 * Math.exp(-t / 0.7)));
    tone(d, sr, 0.12, 1.35, f, t => 0.3 * Math.min(1, t * 6) * Math.min(1, (1.35 - t) * 3), [1, 0.1]);
    for (let i = 0; i < 90; i++) ping(d, sr, 0.1 + 1.4 * Math.random(), rand(1500, 3800), 0.0025, rand(0.05, 0.25));
  }],

  // 樂器。有音高的以 midi 編號錄一個音，播放時改速度
  kick: [1, 0.3, 0.95, (d, sr) => { tone(d, sr, 0, 0.3, t => 47 + 120 * Math.exp(-t / 0.022), decay(0.085)); click(d, sr, 0, 0.0015, 0.25); }],
  snare: [2, 0.24, 0.8, (d, sr) => { wind(d, sr, () => 2300, 0.6, decay(0.05)); tone(d, sr, 0, 0.12, t => 185 + 60 * Math.exp(-t / 0.01), decay(0.035), [0.8]); }],
  tom: [1, 0.35, 0.8, (d, sr) => { tone(d, sr, 0, 0.35, t => 110 * (1 + 0.6 * Math.exp(-t / 0.03)), decay(0.09), [1, 0.2]); }],
  hat: [3, 0.07, 0.6, (d, sr) => { wind(d, sr, () => 6800, 1.2, decay(0.012)); }],
  open: [1, 0.3, 0.55, (d, sr) => { wind(d, sr, () => 6400, 1.2, t => Math.exp(-t / 0.08)); }],
  crash: [1, 1.6, 0.6, (d, sr) => { wind(d, sr, () => 5200, 0.7, decay(0.4)); }],
  pluck: [1, 0.9, 0.9, (d, sr) => { tone(d, sr, 0, 0.9, () => hz(38), t => Math.exp(-t / 0.28), [1, 0.5, 0.22, 0.1]); tone(d, sr, 0, 0.1, () => hz(38), decay(0.02), [0, 0, 0.3, 0.3, 0.25, 0.2]); }],
  drive: [1, 0.4, 0.9, (d, sr) => { tone(d, sr, 0, 0.4, () => hz(38), t => Math.exp(-t / 0.2), [1, 0.6, 0.4, 0.3]); tone(d, sr, 0, 0.4, () => hz(38) * 1.004, decay(0.07), [0, 0.4, 0.4, 0.38, 0.3, 0.25, 0.2, 0.15, 0.1]); for (let i = 0; i < d.length; i++) d[i] = Math.tanh(1.1 * d[i]); }],
  keys: [1, 1.1, 0.7, (d, sr) => { tone(d, sr, 0, 1.1, () => hz(64), t => Math.exp(-t / 0.35) * (1 + 0.12 * Math.sin(33 * t)), [1, 0.16, 0.05]); tone(d, sr, 0, 0.2, () => hz(64), decay(0.035), [0, 0, 0, 0.2, 0, 0, 0.12]); }],
  stab: [1, 0.3, 0.7, (d, sr) => { tone(d, sr, 0, 0.3, () => hz(64), decay(0.08), [1, 0.1, 0.5, 0.08, 0.3, 0, 0.15]); }],
  lead: [1, 1.2, 0.7, (d, sr) => { for (const k of [0.997, 1.003]) tone(d, sr, 0, 1.2, t => hz(76) * k * (1 + 0.006 * Math.sin(36 * t) * Math.min(1, t * 5)), t => 0.4 + 0.6 * Math.exp(-t / 0.15), [1, 0.3, 0.35, 0.12, 0.12]); lowpass(d, 0.5); }],
};

// ---- 播放 ----
let ctx, bus, ready = false, slow = 1, lx = 0, lz = 0, shots = [], played = 0, dropped = 0;
const bank = {}, mouth = [], loops = {}, heard = { pan: 0, gain: 1 }, recent = {};
const live = () => bus && ctx.state === 'running';
const alive = v => v && v.end > ctx.currentTime;
const every = (key, gap) => { const now = ctx.currentTime; if (now - (recent[key] ?? -99) < gap) return false; recent[key] = now; return true; };   // 太密集就回 false

function place(pos) {                                                  // 和 sound.js 同一套左右位置和距離衰減
  const dx = num(pos?.x, lx) - lx, dz = num(pos?.z, lz) - lz, d = Math.hypot(dx, dz);
  heard.pan = clamp(dx / (d + 2.5), -0.8, 0.8);
  heard.gain = 1 / (1 + (Math.max(0, d - 1.5) / 5) ** 1.5);
}
function cut(v) {
  const now = ctx.currentTime;
  v.amp.gain.cancelScheduledValues(now);
  v.amp.gain.setTargetAtTime(0, now, 0.008);
  v.src.stop(now + 0.05);
  v.end = now;
}
function shot(buffer, gain, rate = 1, delay = 0) {
  const level = gain * heard.gain, now = ctx.currentTime;
  if (!buffer || level < 0.004) return null;
  if (shots.length >= TUNE.maxShots) shots = shots.filter(alive);
  if (shots.length >= TUNE.maxShots) {                                 // 滿了：搶最小聲的，自己最小聲就算了
    const v = shots.reduce((a, b) => b.level < a.level ? b : a);
    dropped++;
    if (v.level > level) return null;
    cut(v);
    shots.splice(shots.indexOf(v), 1);
  }
  const src = ctx.createBufferSource(), amp = ctx.createGain(), pan = ctx.createStereoPanner(), base = clamp(rate, 0.3, 3);
  src.buffer = buffer;
  src.playbackRate.value = base * slow;
  amp.gain.value = level;
  pan.pan.value = heard.pan;
  src.connect(amp).connect(pan).connect(bus);
  src.onended = () => pan.disconnect();
  src.start(now + delay);
  const v = { src, amp, base, level, end: now + delay + buffer.duration / (base * slow) };
  shots.push(v);
  played++;
  return v;
}
const sfx = (name, gain, rate = 1, delay = 0) => bank[name] ? shot(bank[name][pick(name, bank[name].length)], gain * TUNE.sfx, rate * rand(0.95, 1.05), delay) : null;

function talk(id, mood, gain, delay = 0, must = false) {
  const others = mouth.filter((v, i) => i !== id && alive(v));
  if (others.length >= TUNE.maxTalk) {                                 // 太多人同時在叫：被打到的優先
    if (!must) return;
    cut(others.reduce((a, b) => b.level < a.level ? b : a));
  }
  const old = mouth[id];
  if (alive(old)) { if (!must) return; cut(old); }                     // 一個人只有一張嘴：話沒講完，除非又被打到
  mouth[id] = shot(speak(VOICES[id] ?? ME, mood), gain * TUNE.voice, 1, delay);
}

// 循環的聲音：事件一直來就一直響，停了就自己淡出收掉（用音訊時鐘排好的，不靠計時器）
function loop(name, gain, hold, from = 0, to = 0) {
  const now = ctx.currentTime, buffer = bank[name]?.[0];
  if (!buffer) return;
  let v = loops[name];
  if (v && now < v.fade && now - v.at < 0.05) return;
  if (!v || now > v.fade + 0.3) {
    const src = ctx.createBufferSource(), amp = ctx.createGain(), pan = ctx.createStereoPanner();
    if (v) cut(v);
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = from;
    src.loopEnd = to || buffer.duration - 0.5;
    amp.gain.value = 0;
    src.connect(amp).connect(pan).connect(bus);
    v = loops[name] = { src, amp, pan, born: now, end: 0 };
    src.onended = () => { pan.disconnect(); if (loops[name] === v) loops[name] = null; };
    src.start(now, from ? 0 : rand(0, 1));
    played++;
  }
  v.at = now;
  v.fade = v.born === now && from ? now + 0.95 : now + hold;           // 蓄力只叫一次的話，也讓它爬完一次
  v.amp.gain.cancelScheduledValues(now);
  v.amp.gain.setTargetAtTime(gain * heard.gain * TUNE.sfx, now, 0.04);
  v.amp.gain.setTargetAtTime(0, v.fade, 0.1);
  v.pan.pan.setTargetAtTime(heard.pan, now, 0.05);
  v.src.stop(v.fade + 1);
}

// ---- 事件 ----
function person(ev) {
  const id = ((Math.floor(num(ev.voice, 0)) % 16) + 16) % 16, s = clamp(num(ev.strength, 0.5), 0, 1), size = 0.55 + 0.45 * s;
  if (ev.type === 'hit' || ev.type === 'break') {
    if (!every('hit' + id, 0.07)) return;
    const crowd = every('hits', 0.09) ? recent.pile = 0 : ++recent.pile, delay = Math.min(crowd, 4) * rand(0.03, 0.06);   // 一棒掃到好幾個人：叩、叩、叩
    if (Math.random() < 0.65) { sfx('bonk', 0.85 * size, 1.25 - 0.35 * s, delay); sfx('slap', 0.35 * size, 1, delay); }
    else { sfx('slap', 0.95 * size, 1.15 - 0.25 * s, delay); sfx('bonk', 0.35 * size, 0.8, delay); }
    sfx('thud', 0.6 * s, 1.2, delay);
    if (crowd < 3) talk(id, s > 0.6 && Math.random() < 0.45 ? 'whoa' : 'yelp', 0.6 + 0.4 * s, delay + 0.04, true);
    if (s > 0.55) duckMusic(0.5, 0.15);
    if (s > 0.6 && every('stars', 2.4)) { const r = Math.random(); r < 0.4 ? sfx('birds', 0.42, 1, 0.55) : r < 0.75 ? sfx('slide', 0.45, 1, 0.3) : sfx('boing', 0.6, 1, 0.08); }
  } else if (ev.type === 'land') {
    if (!every('land' + id, 0.12) || s < 0.04) return;
    sfx('thud', 0.35 + 0.65 * s, 1.2 - 0.3 * s);
    if (Math.random() < 0.25 + 0.6 * s && every('oof' + id, 1.3)) talk(id, 'oof', 0.55 + 0.35 * s, 0.03, s > 0.5);
  } else if (ev.type === 'yell') {
    talk(id, Object.hasOwn(MOODS, ev.mood) ? ev.mood : 'scared', 0.42 + 0.3 * s);
    if (ev.mood === 'dizzy' && every('stars', 2.4)) sfx('birds', 0.4, 1, 0.1);
  } else if (ev.type === 'stomp') {                                    // 踩到頭：彈簧聲，再加一聲怪叫
    sfx('boing', 0.95, 1.15); sfx('bonk', 0.6, 0.85);
    talk(id, Math.random() < 0.5 ? 'oof' : 'yelp', 0.75, 0.04, true);
  } else if (ev.type === 'getup') {
    if (!every('getup' + id, 0.5)) return;
    sfx('cloth', 0.55, 1);
    talk(id, 'shake', 0.6, 0.05);
  }
}

const GADGETS = {
  hammer() { sfx('heavy', 1, 1); },
  keyboard() { sfx('swish', 0.55, 1.1); for (let i = 0, n = 5 + Math.floor(rand(0, 4)); i < n; i++) sfx('clack', rand(0.2, 0.45), rand(0.85, 1.25), 0.02 + i * 0.027 + rand(0, 0.02)); },
  extinguisher() { loop('spray', 0.6, 0.22 / slow ** 1.7); },
  throw() { sfx('swish', 0.55, 0.85, 0.05); if (every('heave', 0.3)) talk(16, 'heave', 0.35, 0, true); },
  slam() { hush('charge'); sfx('slam', 1.35, 1); duckMusic(0.2, 0.5); },
  ouch() { sfx('slap', 0.7, 1.1); talk(16, 'hurt', 0.6, 0.03, true); },   // 紙屑大戰：主角被丟中、倒地
  faint() { sfx('slap', 0.9, 0.9); sfx('slide', 0.5, 1, 0.1); sfx('thud', 0.9, 0.9, 0.45); talk(16, 'whoa', 0.8, 0.03, true); duckMusic(0.2, 1); },
  jump() { sfx('swish', 0.35, 1.3); if (every('heave', 0.35)) talk(16, 'heave', 0.22); },
  touchdown() { sfx('thud', 0.4, 1.15); },                              // 平常跳完落地
  dive() { hush('charge'); sfx('heavy', 0.9, 1.7); sfx('swish', 0.6, 0.7); if (every('heave', 0.3)) talk(16, 'heave', 0.45, 0, true); },   // 在空中往下砸
  charge() { loop('charge', 0.7, 0.2 / slow ** 1.7, 1, 2); },
  pickup() { sfx('pop', 0.5, 1); },
  sprinkler() { loop('rain', 0.6, 0.35 / slow ** 1.7); },
  alarm() { if (every('alarm', 4.5)) sfx('alarm', 0.4, 1); },
  rage() { if (every('rage', 1.5)) { sfx('rage', 0.75, 1); duckMusic(0.15, 1.1); } },
  finale() { if (every('finale', 3)) { sfx('finale', 0.95, 1); duckMusic(0.08, 2.5); } },
  phone() { if (every('phone', 0.8)) sfx('phone', 0.13, 1); },
  soda() { if (every('soda', 0.8)) sfx('soda', 0.6, 1); },
  plop() { if (every('plop', 0.05)) sfx('pop', 0.3, rand(1.15, 1.7)); },        // 收拾：新的東西啵一聲冒出來、掃地、放下紙箱
  broom() { if (every('broom', 0.17)) sfx('swish', 0.2, 0.65); },
  parcel() { if (every('parcel', 0.2)) { sfx('thud', 0.4, 1.3); sfx('cloth', 0.5, 0.9); } },
  shock() { if (every('shock', 0.15)) sfx('slam', 0.7, 1.25); duckMusic(0.5, 0.2); },
};
function hush(name) { if (loops[name]) { cut(loops[name]); loops[name] = null; } }

function play(ev) {
  if (!ev || !live()) return;
  place(ev.pos);
  if (ev.type === 'weapon' || ev.type === 'chaos') { if (Object.hasOwn(GADGETS, ev.id)) GADGETS[ev.id](); return; }
  if (ev.type === 'slam') {                                             // 跳起來砸地板：震波越大越低沉
    const r = clamp(num(ev.reach, 2) / 3.5, 0.3, 1.2);
    hush('charge'); sfx('slam', 0.75 + 0.75 * r, 1.25 - 0.4 * r); sfx('thud', 0.8, 0.8); duckMusic(0.35 - 0.2 * r, 0.3 + 0.3 * r);
    return;
  }
  if (ev.kind === 'person') return person(ev);
  if (ev.type !== 'break') return;                                     // 砸東西的聲音是 sound.js 在做，這裡只讓音樂讓開
  const m = clamp(Math.log(Math.max(num(ev.mass, 5), 0.3) / 0.3) / Math.log(170), 0, 1);
  if (m > 0.35) duckMusic(0.75 - 0.5 * m, 0.12 + 0.3 * m);
}

// ---- 音樂 ----
// D 小調，16 小節一輪。每個十六分音符決定要放哪些樂器，音量跟著怒氣走；時間一律從起點用格數算，不會累積誤差。
const S16 = 60 / TUNE.bpm / 4, AHEAD = 0.25;
// 每小節：[貝斯根音, 和弦各音]
const Dm = [38, [60, 65, 69, 76]], G7 = [43, [59, 65, 69, 74]], Bb = [34, [62, 65, 69, 72]], A7 = [33, [61, 67, 70, 76]], Gm = [43, [58, 62, 65, 69]], C7 = [36, [58, 64, 67, 74]], F = [41, [60, 64, 69, 72]];
const SONG = [Dm, G7, Bb, A7, Dm, G7, Bb, Dm, Gm, C7, F, Bb, Gm, A7, Dm, A7];
// 主旋律：每小節 [第幾格, 音高, 幾格長]…
const TUNEFUL = [
  [[0, 81, 1], [2, 81, 1], [3, 77, 2], [6, 76, 1], [7, 77, 1], [8, 74, 3], [12, 76, 1], [13, 77, 1], [14, 79, 2]],
  [[0, 83, 1], [2, 83, 1], [3, 79, 2], [6, 77, 1], [7, 79, 1], [8, 76, 4], [13, 74, 1], [14, 76, 2]],
  [[0, 77, 3], [4, 81, 1], [6, 74, 3], [10, 72, 1], [11, 74, 1], [12, 77, 3]],
  [[0, 76, 2], [3, 73, 1], [4, 76, 1], [6, 79, 4], [11, 76, 1], [12, 73, 1], [14, 69, 2]],
  [[0, 81, 1], [2, 81, 1], [3, 77, 2], [6, 76, 1], [7, 77, 1], [8, 74, 3], [12, 76, 1], [13, 77, 1], [14, 79, 2]],
  [[0, 83, 1], [2, 83, 1], [3, 79, 2], [6, 77, 1], [7, 79, 1], [8, 76, 2], [11, 79, 1], [12, 83, 3]],
  [[0, 74, 1], [2, 77, 1], [3, 81, 3], [7, 79, 1], [8, 77, 1], [10, 79, 1], [11, 82, 3], [15, 81, 1]],
  [[0, 81, 4], [6, 77, 1], [7, 76, 1], [8, 74, 5]],
  [[0, 74, 6], [6, 77, 2], [8, 82, 5], [14, 81, 2]],
  [[0, 79, 6], [8, 76, 3], [12, 72, 3]],
  [[0, 81, 6], [6, 79, 2], [8, 77, 5], [14, 76, 1], [15, 77, 1]],
  [[0, 74, 8]],
  [[0, 70, 1], [2, 74, 1], [4, 77, 1], [6, 81, 3], [10, 79, 1], [12, 77, 3]],
  [[0, 76, 3], [4, 79, 3], [8, 73, 6]],
  [[0, 74, 1], [2, 76, 1], [3, 77, 2], [6, 76, 1], [7, 77, 1], [8, 81, 5], [14, 79, 2]],
  [[0, 76, 2], [3, 76, 1], [4, 79, 2], [8, 73, 1], [10, 76, 1], [12, 81, 3]],
];
const RIFF = [0, , 0, 12, , 0, 0, 12, , 0, 7, 0, , 12, 10, 12];         // 狂奔貝斯：離根音幾個半音，空格是休止
const BASE = { pluck: 38, drive: 38, keys: 64, stab: 64, lead: 76, tom: 45 };
let on = true, playing = false, rage = 0, heat = 0, grid = 0, origin = 0, notes = 0, timer = 0, gate, ducker, tint;

function note(name, level, t, midi, len) {
  if (level < 0.012) return;
  const list = bank[name], src = ctx.createBufferSource(), amp = ctx.createGain(), rate = midi ? 2 ** ((midi - BASE[name]) / 12) : 1;
  src.buffer = list[pick(name, list.length)];
  src.playbackRate.value = rate;
  amp.gain.value = level;
  src.connect(amp).connect(tint);
  src.start(t);
  if (len) { amp.gain.setValueAtTime(level, t + len); amp.gain.setTargetAtTime(0, t + len, 0.025); src.stop(t + len + 0.2); }
  notes++;
  src.onended = () => { notes--; amp.disconnect(); };
}
function beat(n, t) {
  const bar = (n >> 4) % 16, s = n & 15, [root, chord] = SONG[bar], fill = bar % 4 === 3 && s >= 12;
  heat += clamp(rage - heat, -0.02, 0.09);                             // 怒氣上來得快、消得慢
  const lay = (a, b) => { const x = clamp((heat - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  if (s % 2) t += S16 * 0.14;                                          // 一點點搖擺
  const human = rand(0.88, 1.08);

  const calm = 1 - lay(0.4, 0.65), mad = lay(0.42, 0.7);
  if (s === 0) note('pluck', 0.68 * calm, t, root, S16 * 4);
  else if (s === 7 && bar % 2) note('pluck', 0.4 * calm * human, t, root + 12, S16 * 2);
  else if (s === 10) note('pluck', 0.52 * calm, t, root + 7, S16 * 2.5);
  else if (s === 14 && bar % 2) note('pluck', 0.44 * calm, t, SONG[(bar + 1) % 16][0] + (bar % 4 === 1 ? -1 : 1), S16 * 1.5);
  if (RIFF[s] !== undefined) note('drive', 0.42 * mad * (s % 4 ? 0.8 : 1) * human, t, root + RIFF[s], S16 * 0.85);

  const busy = lay(0.35, 0.6), wild = lay(0.72, 0.95);
  if (s % 4 === 2) wild > 0.05 ? note('open', 0.3 * wild, t) : note('hat', (0.22 + 0.2 * busy) * human, t);
  else if (s % 2 === 0) note('hat', (s % 8 === 4 ? 0.16 : 0) + 0.3 * busy * human, t);
  else note('hat', 0.18 * busy * human, t);

  const kick = lay(0.15, 0.4);
  if (s === 0 || s === 10) note('kick', 0.6 * kick, t);
  else if (s === 7) note('kick', 0.42 * lay(0.3, 0.5), t);
  else if (s === 4 || s === 8 || s === 12) note('kick', 0.55 * lay(0.65, 0.85), t);
  if (s === 4 || s === 12) note('snare', 0.6 * lay(0.25, 0.5), t);
  else if (s === 9 || s === 15) note('snare', 0.16 * lay(0.5, 0.8) * human, t);
  if (fill) { note('tom', 0.6 * lay(0.45, 0.7), t, 57 - (s - 12) * 4); if (s > 13) note('snare', 0.35 * wild, t); }
  if (n % 128 === 0) note('crash', 0.42 * lay(0.5, 0.75), t);

  const lounge = lay(0.1, 0.3) * (1 - 0.4 * lay(0.6, 0.85)), funk = lay(0.55, 0.8);
  if (s === 3 || s === 10) for (const m of chord) note('keys', 0.2 * lounge * human, t, m, S16 * (s === 3 ? 4 : 2.5));
  if (s === 2 || s === 6 || s === 11 || s === 14 && bar % 2) for (const m of chord) note('stab', 0.19 * funk * human, t, m, S16 * 0.8);
  const sing = lay(0.62, 0.88);
  if (sing) for (const [at, m, len] of TUNEFUL[bar]) if (at === s) note('lead', 0.46 * sing, t, m, S16 * len * 0.9);
}
function tick() {
  if (!ready || ctx.state !== 'running') return;                       // 暫停時音訊時鐘也停，排好的音會原地等
  const now = ctx.currentTime, want = on && !globalThis.document?.hidden;   // 切到別的分頁就安靜，回來從這一小節的開頭接著放
  if (want !== playing) {
    playing = want;
    gate.gain.cancelScheduledValues(now);
    gate.gain.setTargetAtTime(want ? TUNE.music : 0, now, want ? 0.25 : 0.08);
    if (want) { grid -= grid & 15; origin = now + 0.1 - grid * S16; }
  }
  if (!playing) return;
  grid = Math.max(grid, Math.ceil((now - origin) / S16));              // 卡住太久：錯過的拍子直接跳過，不補放
  while (origin + grid * S16 < now + AHEAD) { beat(grid, origin + grid * S16); grid++; }
}
function duckMusic(depth, hold) {
  if (!ready) return;
  const now = ctx.currentTime;
  if (now < (recent.duck ?? 0) && depth > recent.depth) return;        // 正讓著更大的聲音
  recent.duck = now + hold; recent.depth = depth;
  ducker.gain.cancelScheduledValues(now);
  ducker.gain.setTargetAtTime(depth, now, 0.015);
  ducker.gain.setTargetAtTime(1, now + hold, 0.25);
}

async function load() {
  for (const [name, [count, seconds, peak, fill]] of Object.entries(SYNTH)) {
    const list = [];
    for (let k = 0; k < count; k++) {
      const sr = ctx.sampleRate, buffer = ctx.createBuffer(1, Math.floor(seconds * sr), sr), d = buffer.getChannelData(0);
      fill(d, sr, k);
      let top = 1e-6;
      for (const v of d) top = Math.max(top, Math.abs(v));
      for (let i = 0; i < d.length; i++) d[i] *= peak / top;
      list.push(buffer);
      await new Promise(r => setTimeout(r));                           // 一段一段做，不卡畫面；還沒好的會自動略過
    }
    bank[name] = list;
  }
  for (const mood in MOODS) { speak(ME, mood); await new Promise(r => setTimeout(r)); }   // 先暖身，第一聲慘叫才不會卡一下
  ready = true;
  tick();
}

return {
  attach(context, out) {
    if (bus || !context || !out) return;
    ctx = context;
    const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
    bus = gain(1); gate = gain(0); ducker = gain(1);
    tint = ctx.createBiquadFilter();
    tint.type = 'lowpass';
    tint.frequency.value = 12000;
    tint.Q.value = 0.4;
    tint.connect(ducker).connect(gate).connect(bus).connect(out);
    timer = setInterval(tick, 50);
    globalThis.document?.addEventListener('visibilitychange', tick);
    load().catch(e => { clearInterval(timer); console.warn('人聲與音樂載入失敗', e); });
  },
  play,
  setHero(who) { ME = HERO[who] ?? HERO.man; },               // 主角是男生還是女生
  setRage(r) { rage = clamp(num(r, 0), 0, 1); },
  setListener(x, z) { lx = num(x, lx); lz = num(z, lz); },
  // 慢動作：聲音跟著變低變慢（和 sound.js 同一個比例）；音樂不改拍子，只變悶
  setSlow(factor) {
    const next = clamp(num(factor, 1), 0.05, 1) ** 0.6;
    if (next === slow) return;
    if (bus) {
      const now = ctx.currentTime;
      for (const v of shots) if (v.end > now) { v.src.playbackRate.setTargetAtTime(v.base * next, now, 0.02); v.end = now + (v.end - now) * slow / next; }
      tint.frequency.setTargetAtTime(12000 * next ** 3, now, 0.03);
    }
    slow = next;
  },
  setMusic(v) { on = !!v; tick(); },
  get music() { return on; },
  stats: () => ({ state: ctx?.state ?? 'locked', ready, shots: bus ? shots.filter(alive).length : 0, talking: bus ? mouth.filter(alive).length : 0, notes, played, dropped, rage, heat, playing, bar: (grid >> 4) % 16 }),
};
}
