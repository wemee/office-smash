// 同事：16 個方塊人。平常打字、倒水、影印、聊天；聽到砸東西會嚇到、逃跑、躲起來、插腰抱怨、丟紙球；
// 被打到就變成布偶（剛體＋關節）飛出去，躺著冒星星，再爬起來。沒有人會受傷，每個人都會站起來。
// 用一般 <script> 載入，只有 createPeople 一個全域函式。
//
// 流程：strike() 或飛來的家具 → knock() 變布偶 → tumble() 每格跟著物理走 → 停下來冒星星 → standUp()
//        react() 只記下聲音（fear），真正的反應都在 step() 裡的 live()
// 收拾：派工在 cleanup.js。這裡只管走過去（haul）、原地做事（toil）、手上的掃把和紙箱（tool）；被打或嚇跑就丟下工具（drops）
// 站著的人自己算路線走，剛體只是跟著走的感應器，不會推東西也不會擋人。
// 所有人都是同一個 InstancedMesh 的方塊，全部只要一個 draw call。
// 紙屑大戰：enclose() 之後 war 有值，鎖門、紙屑會被家具擋住、打得到人。誰參戰（foe）、丟倒了沒（ko）由 paper.js 決定
// 其中兩個人（DUO）形影不離：瘦的永遠黏著胖的，誰被打飛了都會跑回他身邊，見 stick()
// zoom：對話框放大幾倍。手機螢幕小，照原本的大小看不清楚
function createPeople({ THREE, RAPIER, world, scene, groups, seats, solids, breaking, zoom = 1, on = () => {} }) {
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = list => list[Math.random() * list.length | 0];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const turn = a => Math.atan2(Math.sin(a), Math.cos(a));       // 角度收到 -π～π
let seed = 7788;                                              // 固定種子：每次載入都是同一批人、坐同樣的位子
const srnd = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// ---- 手感：想調整先改這裡 ----
const TUNE = {
  mass: 30,                 // 一個人多重（公斤），決定撞壞東西的力道
  walk: 1.25, run: 3.7,     // 走路、逃跑的速度（主角是 4.5，追得到）
  stars: [2, 4],            // 躺著冒星星幾秒
  hear: 8,                  // 幾公尺內聽得到砸東西
  calm: 0.075,              // 每秒消多少氣、多少害怕（怕滿是 1）
  settle: 0.06,             // 停手後，全辦公室的緊張每秒退多少（最緊張是 1，約 14 秒後就不會看到主角就跑）
  bubbles: 4,               // 同時最多幾個對話框
  cling: 0.5, chase: 5.2,   // 形影不離的那位：貼多近（公尺）、追過去的速度
  door: 1,                  // 主角走到門多近，門會自己開（公尺）
};

const LINES = {                                               // | 是換行
  scared: ['我還沒存檔！', '會議改期！', '報帳單在裡面啊！', '先讓我打卡下班！', '這不在今天的|議程上！', '我的便當還在微波！', '快關螢幕，|假裝沒人在！', '不是說週五才會爆嗎！', '我只是來影印的！', '請問警衛|分機幾號？', '拜託放過|我的盆栽！', '貼圖傳到一半啦！', '快叫丹尼斯！', '客戶打來了！'],
  hurt: ['這要算加班嗎？', '我的特休——！', '這算職災吧！', '我飛起來了！', '請走簽核流程！', '有事麻煩先寄信！', '咖啡才剛泡好！', '啊！我的簡報！', '我看到下班時間了！', '椅子都比我耐打！', '下次先發|會議邀請！'],
  angry: ['我要開單喔！', '有事不能|開會講嗎？', '這要填|幾張表單啊！', '整層樓都在看耶！', '我會寫進週報！', '影印機|昨天才修好！', '清潔費要報|哪個科目？', '你有先預約|會議室嗎？', '講過幾次，|不要在辦公室揮棒！', '我要跟|丹尼斯講！'],
  dizzy: ['誰把天花板|放在那裡…', '我在哪間會議室？', '密碼…|我忘記密碼了…', '今天是星期幾？', '重新開機中…', '好多封未讀信|在飛…', '客戶說…|再改一版…'],
  chat: ['下午要訂飲料嗎？', '這版真的是最終版。', '「最終版_|最後_改3」', '這個會其實|寄封信就好。', '印表機又卡紙了。', '冷氣是不是|又沒人敢調？', '咖啡豆又沒了。', '中午吃什麼？', '抱歉，|我剛剛靜音。', '我等等有個會，|先聊到這。', '丹尼斯在看了，|裝忙！', '這個丹尼斯|有同意嗎？',
    '那個客戶|又說很急。', '客戶說很簡單，|加一個按鈕就好。', '客戶說|昨天就要。', '客戶的工程師說|不是他們的問題。', '客戶問能不能|再便宜一點。', '客戶把 GTM|整個刪掉了。', '客戶說數字不好看，|可以改嗎？'],
  back: ['當作沒看到，|繼續做。', '剛剛講到哪？', '檔案還在，|謝天謝地。', '好，|回去改簡報。', '至少今天不無聊。', '別跟丹尼斯說|是我弄壞的。'],
  seatless: ['我的椅子呢？', '那我今天站著上班。', '這算彈性辦公嗎？'],
  stomp: ['我不是跳板！', '我的頭型！', '我變矮了啦！', '踩我要|先打卡！', '我是同事，|不是階梯！'],
  // 收拾：掃地、打掃時被打、搬紙箱、箱子被打爛、換好了、發火、掃地的對丟紙屑的
  sweep: ['又是我掃…', '這些鍵帽|是哪一台的？', '掃地不在我的|工作說明裡…', '這片是玻璃|還是我的人生？', '掃把也要|排隊借嗎？', '先掃再說，|不要抬頭。', '這個算|一般垃圾嗎？', '丹尼斯等等|要帶客戶來！', '地上都是|cookie 碎片。'],
  swept: ['我才剛掃完！', '不要踩|我剛掃的！', '我的掃把！', '這塊地板|很乾淨耶！', '掃地的|也打喔！'],
  haul: ['讓一下，|新桌子來了！', '借過借過，|很重！', '總務說|這是最後一箱！', '這箱|是誰簽收的？', '不要問，|搬就對了。', '小心，|裡面是螢幕！'],
  crash: ['那台還沒拆封！', '我的箱子！', '保固還沒開始耶！', '這箱|我搬了好久！', '退貨單|要怎麼寫啦！', '轉換失敗！'],
  fresh: ['拜託，|這次撐久一點。', '跟新的一樣。|因為就是新的。', '好了，|大家當沒事。', '發票留著，|很快會用到。', '請愛惜公物，|拜託。', '新版本|已發布。'],
  rage: ['第三次了！|第三次！', '我不收了！', '你自己來收！', '我忍你|很久了！', '紙屑還你！', '這區我才剛|收好的！'],
  stop: ['你不要再丟了！', '丟完是誰要掃？', '你丟一顆，|我掃一顆。', '拜託丟進|垃圾桶好嗎！', '你們到底|幫哪一邊？', '你丟的每一顆，|我都有追蹤！'],
};
// PM 和工程師各自的台詞，一半的時候講這些，一半講上面的。工具名稱可以寫，客戶名稱不要放
const TEAM = {
  pm: {
    chat: ['GA4 跟廣告後台，|數字又對不起來。', 'Meta 說 50 筆，|GA4 說 12 筆。', '這個轉換代碼|是誰埋的？', '再行銷名單|人數不夠啦。', '你加購物車|又不結帳喔？'],
    scared: ['報表明天要交！', '等等，|客戶還在線上！'],
    hurt: ['我的 ROAS——！', '跳出率 100%！', '這一下算|哪個管道的？'],
    angry: ['這筆損失|要歸因給你！', '我要把你加進|排除名單！'],
    dizzy: ['(not set)…|(not set)…', '三個後台…|三個數字…'],
    back: ['當作異常值，|排除掉。', '資料延遲而已，|明天再看。'],
    seatless: ['我的座位|流失了。'],
    stomp: ['我不是|到達網頁！'],
  },
  dev: {
    chat: ['誰讓 purchase|觸發兩次？', 'dataLayer 裡面|什麼都沒有。', '客戶又自己|改網站了。', '代碼有埋，|是你開了擋廣告。', 'BigQuery 這個月的|帳單誰付？'],
    scared: ['我還沒發布版本！', '我的查詢|還在跑！'],
    hurt: ['undefined！', '我被 DROP 了！', '觸發條件|是什麼啦！'],
    angry: ['誰沒測|就發布的！', '你 SELECT * 喔！'],
    dizzy: ['null…|null…', '我在哪個|容器裡…'],
    back: ['沒事，|退回上一版。', '重新整理|就好了。'],
    seatless: ['椅子 404 了。'],
    stomp: ['不要在我頭上|點擊觸發！'],
  },
};
const PMS = new Set([1, 2, 4, 5, 7, 8, 10]);                  // CREW 裡誰是 PM，其他是工程師。開場坐在 PM 區、工程師區的照座位，坐會議室的拿來湊人數
const DENNIS = 4;                                             // 主管，也是 PM，坐總監那張桌子（office.js 標 dennis）。別人會提到他，他自己不說那些話
// 形影不離的兩位（DUO）有自己的台詞：胖的自稱「師父」、三句不離股票；瘦的都喊他「師父」。沒寫到的情緒就用上面的
// call：她離太遠時兇她回來，stick：她追回去的路上，reply：他聊股票時她接話
const TALK = {
  big: {
    chat: ['師父跟你說，|這支會噴。', '聽師父的，|拉回就是買點。', '師父不是套牢，|是長期投資。', '外資在賣，|師父在買。', '等師父財富自由，|這班就不上了。', '師父昨天又賺了|一個便當。', '這根 K 棒，|師父早就看到了。', '程式會過時，|股息不會。', '別人恐懼，|師父貪婪。', '噓，師父在看盤。', '這次師父|一定回本。', '開會不重要，|開盤才重要。'],
    call: ['回來！|師父還沒講完！', '跑那麼遠，|你是要下市喔？', '給我回來！|師父有說可以走嗎？', '人呢？|師父數到三！', '你現在的位置|叫做跌停！', '回來坐好！|師父要講解大盤！', '師父沒叫你出場，|你出什麼場！', '離師父那麼遠，|會賠錢的！'],
    scared: ['師父的單|還沒掛出去！', '崩盤啦！', '先讓師父停損！', '主力出貨了，|快跑！', '師父的看盤軟體|還開著！'],
    hurt: ['師父跌停啦！', '這根是長黑 K！', '師父的融資——！', '師父被洗出場了！', '師父要申請|暫停交易！'],
    angry: ['敢打師父？|你當沖喔！', '師父的技術線|被你打歪了！', '你這種的，|師父一律放空！', '師父今天已經|賠夠多了！', '等師父解套，|你就知道！'],
    dizzy: ['師父看到…|好多紅 K…', '現在大盤…|幾點…', '均線…|都交叉了…', '師父…|是不是睡過除息日…'],
    back: ['回檔而已，|師父抱得住。', '沒事，|師父看一下盤。', '利空出盡，|繼續上班。', '危機入市，|師父教過。'],
    seatless: ['師父的位子|也下市了？', '站著看盤，|師父也可以。'],
    stomp: ['師父被壓到|跌停板了！', '師父的頭|不是支撐線！', '摜壓！|有人摜壓！'],
    boss: ['師父看你掃，|就像看盤一樣累。', '那邊！|師父說那邊！', '師父這叫|資產配置。', '桌子擺正，|運勢才會漲。', '師父出嘴，|你們出力。', '掃乾淨一點，|師父要進場了。', '師父以前掃地，|都掃到漲停。'],
  },
  slim: {
    reply: ['師父好厲害～', '師父說買，|我就買～', '師父，|我也套牢了…', '好的師父～', '師父，這支|可以上車嗎？', '師父再教我|看線嘛～', '師父賺錢了，|請喝飲料～'],
    stick: ['師父～|等我～', '師父～|不要丟下我～', '師父～|我來了～', '誰都不能擋我|回師父旁邊！', '師父別兇嘛～|馬上回去～', '爬也要爬回|師父旁邊！', '師父～|你有沒有怎樣～', '翻桌子也要|回去找師父！'],
    scared: ['師父救我～', '師父～|有人在砸東西～', '師父～|我們快走嘛～'],
    hurt: ['師父～～～！', '師父救命啊～', '啊～|離師父好遠～', '師父接住我～'],
    dizzy: ['師父…|你在哪裡…', '怎麼有…|三個師父…', '我要…|回去找師父…'],
    back: ['師父，|我回來了～', '還是師父旁邊|最安心～', '師父剛剛|講到哪一支？'],
    seatless: ['沒關係，|我站師父旁邊～'],
    stomp: ['師父～|我變矮了～', '師父～|有人踩我～'],
    sweep: ['師父你看，|我掃得很乾淨～', '師父～|這裡也要掃嗎～', '掃完可以|喝飲料嗎～', '師父站過去|一點點嘛～', '我幫師父|掃一條上漲的路～'],
    swept: ['師父～|我才剛掃完～', '師父～|我的掃把～', '師父你看他啦～', '師父～|他打掃地的～', '我還沒掃到|師父那邊耶～'],
    bossed: ['師父你|也幫忙一下嘛～', '好的師父～|馬上掃～', '師父～|那邊是哪邊～', '師父手指的|我都掃～', '師父～|我手好痠喔～'],
  },
};

// 髮型、髮色、膚色、上衣、下身，再加配件。造型都是虛構的。PM 和工程師（見 PMS）各 7 人，都是 4 女 3 男，不含最後兩位
const CREW = [
  ['short', 0x23262b, 0xf0c39b, 0x8b9299, 0x33394a, 'hood', 'phones', 0xd8483e],
  ['bob', 0x6b4128, 0xf4cfae, 0xf6f4ee, 0x2b3a55, 'skirt', 'glasses', 'badge'],
  ['long', 0x4a2c1a, 0xd69c6e, 0x4fa36b, 0x41608f, 'tee'],
  ['pony', 0x3a2a20, 0xf0c39b, 0xe58fa8, 0xd8c7a0, 'skirt', 'open'],
  ['side', 0x2a2d31, 0xe8b78e, 0xf6f4ee, 0x2a2d31, 'tie', 'glasses', 0xb3202a],   // 丹尼斯
  ['spiky', 0x1e2024, 0xf4cfae, 0xf3c83a, 0x41608f, 'tee'],
  ['long', 0x1e2024, 0xe8b78e, 0x2f8f8a, 0x24272b, 'badge'],
  ['buzz', 0x3a2a20, 0x8d5a3a, 0x2b4a8a, 0xc4a878, 'tee', 'badge'],
  ['bun', 0x8a6a55, 0xf0c39b, 0x7a5fb5, 0x7a5fb5, 'skirt', 'glasses'],
  ['bob', 0x23262b, 0xd69c6e, 0xe0a63a, 0x41608f, 'hood', 'glasses'],
  ['bob', 0xe07fa8, 0xf4cfae, 0x24272b, 0x9a3b46, 'skirt', 'tee', 'phones', 0xf4f1ea],
  ['side', 0x9a9c9e, 0xe8b78e, 0x8fb4d8, 0x6b4a3a, 'vest', 'tie', 0x34506e],
  ['twin', 0x4a2c1a, 0xb87a4e, 0xf6f4ee, 0x34506e, 'stripes'],
  ['curly', 0x23262b, 0x8d5a3a, 0xe8743c, 0x5a5f66, 'hood', 'glasses'],
  ['side', 0x4a2c1a, 0xf0c39b, 0x3f8fc4, 0x5a5f66, 'tee', 'stripes', 0xf6f4ee],
  ['pony', 0x3a2a20, 0xf4cfae, 0xf3c83a, 0x34506e],
];
// 最後兩個人的體型。wide、deep：身體的寬和厚，limb：手腳粗細，fling：被打時飛多遠
const DUO = { 14: { who: 'big', size: 1.03, wide: 1.42, deep: 1.55, limb: 1.32, fling: 0.8, pace: 0.95 }, 15: { who: 'slim', size: 0.95, wide: 0.74, deep: 0.72, limb: 0.7, fling: 1.15, pace: 1.1 } };
const PLAIN = { size: 0, wide: 1, deep: 1, limb: 1, fling: 1, pace: 0 };
const HAIR = {                                                // 相對於脖子：頭是 0.32 的方塊，臉朝 +z。[x, y中心, z, 寬, 高, 深]
  short: [[0, 0.31, -0.01, 0.35, 0.1, 0.35], [0, 0.2, -0.15, 0.35, 0.2, 0.06]],
  side: [[0.03, 0.32, 0, 0.32, 0.09, 0.36], [-0.14, 0.28, 0.02, 0.08, 0.13, 0.34], [0, 0.2, -0.15, 0.35, 0.18, 0.06]],
  buzz: [[0, 0.315, -0.01, 0.335, 0.05, 0.335], [0, 0.25, -0.155, 0.335, 0.12, 0.03]],
  spiky: [[0, 0.31, -0.01, 0.35, 0.08, 0.35], ...[-0.11, 0, 0.11].flatMap(x => [-0.1, 0.02, 0.13].map(z => [x, 0.375, z, 0.07, 0.09, 0.07]))],
  bob: [[0, 0.31, -0.01, 0.37, 0.1, 0.37], [0, 0.16, -0.15, 0.37, 0.26, 0.08], [-0.17, 0.15, -0.02, 0.05, 0.26, 0.24], [0.17, 0.15, -0.02, 0.05, 0.26, 0.24], [0, 0.29, 0.165, 0.33, 0.06, 0.03]],
  long: [[0, 0.31, -0.01, 0.37, 0.1, 0.37], [0, 0.06, -0.17, 0.37, 0.5, 0.08], [-0.175, 0.1, -0.06, 0.05, 0.36, 0.18], [0.175, 0.1, -0.06, 0.05, 0.36, 0.18]],
  pony: [[0, 0.31, -0.01, 0.35, 0.09, 0.35], [0, 0.23, -0.155, 0.34, 0.16, 0.05], [0, 0.29, -0.22, 0.1, 0.1, 0.1], [0, 0.12, -0.25, 0.09, 0.3, 0.08]],
  bun: [[0, 0.31, -0.01, 0.35, 0.09, 0.35], [0, 0.21, -0.155, 0.34, 0.18, 0.05], [0, 0.41, -0.06, 0.17, 0.14, 0.17]],
  twin: [[0, 0.31, -0.01, 0.35, 0.09, 0.35], [0, 0.22, -0.155, 0.34, 0.16, 0.05], [-0.23, 0.14, -0.05, 0.1, 0.3, 0.1], [0.23, 0.14, -0.05, 0.1, 0.3, 0.1]],
  curly: [[0, 0.33, -0.02, 0.4, 0.16, 0.4], [0, 0.2, -0.16, 0.42, 0.22, 0.12], [-0.18, 0.24, 0, 0.09, 0.16, 0.26], [0.18, 0.24, 0, 0.09, 0.16, 0.26], [0.05, 0.43, 0, 0.24, 0.08, 0.24]],
  beanie: [[0, 0.31, -0.01, 0.36, 0.13, 0.36], [0, 0.25, -0.01, 0.375, 0.05, 0.375], [0, 0.4, -0.01, 0.1, 0.07, 0.1]],
};

// ---- 骨架：10 節，[上一節, 接點]。單位公尺，人面向 +z，手腳往 -y 垂 ----
const TORSO = 0, HEAD = 1, ARM = 2, FORE = 4, LEG = 6, SHIN = 8, BONES = 10;
const PARENT = [-1, 0, 0, 0, 2, 3, 0, 0, 6, 7];
const JOINT = [[0, 0, 0], [0, 0.62, 0], [0.295, 0.57, 0], [-0.295, 0.57, 0], [0, -0.25, 0], [0, -0.25, 0], [0.12, 0.02, 0], [-0.12, 0.02, 0], [0, -0.36, 0], [0, -0.36, 0]].map(p => vec(...p));
function outfit([hair, hairColor, skin, top, bottom, ...extra], { who, wide, deep, limb }) {   // → [哪一節, x, y中心, z, 寬, 高, 深, 顏色]
  const has = k => extra.includes(k), accent = extra.find(e => typeof e === 'number') ?? 0xd8483e, tee = has('tee'), list = [];
  const box = (bone, x, y, z, w, h, d, color) => list.push(bone === TORSO ? [bone, x * wide, y, z * deep, w * wide, h, d * deep, color] : bone === HEAD ? [bone, x, y, z, w, h, d, color] : [bone, x, y, z, w * limb, h, d * limb, color]);
  box(TORSO, 0, 0.3, 0, 0.46, 0.6, 0.26, top);
  if (who === 'big') { box(TORSO, 0, 0.2, 0.035, 0.44, 0.34, 0.27, top); box(HEAD, 0, 0.06, 0.01, 0.36, 0.15, 0.34, skin); }   // 肚子、圓下巴
  box(HEAD, 0, 0.16, 0, 0.32, 0.32, 0.32, skin);
  for (const x of [-0.075, 0.075]) box(HEAD, x, 0.17, 0.162, 0.045, 0.055, 0.01, 0x24272b);
  box(HEAD, 0, 0.075, 0.162, 0.08, 0.022, 0.01, 0x8a4a40);
  for (const h of HAIR[hair]) box(HEAD, ...h, hairColor);
  for (const i of [0, 1]) {
    box(ARM + i, 0, -0.125, 0, 0.13, 0.27, 0.13, top);
    box(FORE + i, 0, -0.1, 0, 0.12, 0.2, 0.12, tee ? skin : top);
    box(FORE + i, 0, -0.225, 0, 0.11, 0.07, 0.11, skin);
    if (has('skirt')) box(LEG + i, i ? 0.02 : -0.02, -0.15, 0, 0.235, 0.34, 0.27, bottom);
    box(LEG + i, 0, -0.18, 0, 0.18, 0.36, 0.2, has('skirt') ? skin : bottom);
    box(SHIN + i, 0, -0.14, 0, 0.16, 0.3, 0.18, has('skirt') ? skin : bottom);
    box(SHIN + i, 0, -0.325, 0.03, 0.17, 0.07, 0.26, 0x2a2d31);
  }
  if (has('hood')) { box(TORSO, 0, 0.56, -0.16, 0.34, 0.16, 0.12, top); box(TORSO, 0, 0.15, 0.135, 0.28, 0.14, 0.02, new THREE.Color(top).multiplyScalar(0.75).getHex()); }
  if (has('open')) box(TORSO, 0, 0.3, 0.131, 0.16, 0.6, 0.01, 0xfbfaf5);
  if (has('vest')) { box(TORSO, 0, 0.29, 0, 0.47, 0.56, 0.27, accent); box(TORSO, 0, 0.44, 0.137, 0.14, 0.28, 0.01, top); }
  if (has('tie')) box(TORSO, 0, 0.4, 0.146, 0.06, 0.32, 0.012, has('vest') ? 0xe0a63a : accent);
  if (has('stripes')) for (const y of [0.12, 0.28, 0.44]) box(TORSO, 0, y, 0, 0.466, 0.07, 0.266, accent);
  if (has('badge')) { for (const x of [-0.07, 0.07]) box(TORSO, x, 0.46, 0.133, 0.018, 0.28, 0.008, 0x3f8fc4); box(TORSO, 0, 0.27, 0.137, 0.1, 0.13, 0.012, 0xffffff); box(TORSO, 0, 0.29, 0.145, 0.05, 0.05, 0.006, 0x3f8fc4); }
  if (has('glasses')) { for (const x of [-0.078, 0.078]) box(HEAD, x, 0.17, 0.172, 0.11, 0.085, 0.008, 0xcfe4ee); box(HEAD, 0, 0.19, 0.176, 0.3, 0.018, 0.012, 0x24272b); for (const x of [-0.165, 0.165]) box(HEAD, x, 0.19, 0.07, 0.012, 0.018, 0.2, 0x24272b); }
  if (has('phones')) { box(HEAD, 0, 0.385, 0, 0.4, 0.035, 0.07, accent); for (const x of [-0.19, 0.19]) { box(HEAD, x, 0.27, 0, 0.03, 0.22, 0.06, accent); box(HEAD, x * 1.05, 0.16, 0, 0.06, 0.14, 0.13, 0x24272b); } }
  return list;
}

const VOICE = { 3: 11, 11: 3, 4: 12, 12: 4, 10: 13, 13: 10 };   // 嗓子（voices.js 的 VOICES）本來照編號，這幾個互換，男生才會比較低、女生比較高
const people = [], cubes = [];                                // cubes：每個方塊屬於誰、哪一節、在那一節裡的位置
CREW.forEach((look, i) => {
  const build = DUO[i] ?? PLAIN, size = build.size || 0.94 + srnd() * 0.11, body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.55 * size, 0.24).setTranslation(0, 0.82 * size, 0).setSensor(true).setCollisionGroups(groups.person), body);
  const p = { id: i, voice: VOICE[i] ?? i, size, build, joint: JOINT.map((j, b) => vec(j.x * (PARENT[b] ? 1 : build.wide), j.y, j.z)), pal: null, duo: !!build.who, side: 1, v: 0, chase: 0, scold: 0, preach: 5, answer: 0, away: false, flat: 1, flatV: 0, trod: 0, body, collider, x: 0, y: 0, z: 0, yaw: 0, state: 'work', t: 0, until: 0, fear: 0, sitting: false, mug: false,
    brave: i % 5 === 4 || i === 7, thrower: i % 3 === 1, hider: i % 3 === 0, pace: build.pace || 0.9 + srnd() * 0.25, phase: srnd() * 9, stride: 0,
    seat: null, goal: { x: 0, z: 0, yaw: 0, act: 'wait', time: 5 }, path: [], step: 0, pending: false, lost: false, climb: false, deadline: 0, mate: null,
    look: { x: 0, z: 0, until: -1 }, push: vec(), hush: 0, job: null, tool: null, haste: 2, nerve: 3, windup: 0, foe: false, ko: false, low: false, panic: false, shun: 1, hop: 0, chatter: rand(2, 9),   // job：cleanup.js 派的工作｜tool：手上的 broom、box｜nerve：主角多近就跑｜foe、ko：紙屑大戰時正在參戰、被丟倒了躺到這一波結束｜low：蹲在掩護後面｜panic：舉手逃跑｜shun：找路時離主角幾公尺就繞開｜hop：正在側閃，還剩幾秒
     thud: 0, rag: null, stars: 0,
    off: vec(0, 0.7, 0), q: Array.from({ length: BONES }, () => new THREE.Quaternion()), at: Array.from({ length: BONES }, () => vec()), wq: Array.from({ length: BONES }, () => new THREE.Quaternion()) };
  for (const [bone, x, y, z, w, h, d, color] of outfit(look, build)) cubes.push({ p, bone, color, mug: false, tool: null, local: new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z) });
  for (const [x, y, z, w, h, d, color] of [[0, -0.27, 0.09, 0.09, 0.1, 0.09, look[3] === 0xf6f4ee ? 0xd8483e : 0xfbfaf5], [0, -0.22, 0.09, 0.07, 0.005, 0.07, 0x4a2c1a]])
    cubes.push({ p, bone: FORE + 1, color, mug: true, tool: null, local: new THREE.Matrix4().makeRotationX(1.5).multiply(new THREE.Matrix4().makeScale(w, h, d)).setPosition(x, y, z) });
  // 掃把握在手上（柄、頭、刷毛），紙箱抱在胸前（箱子、膠帶、貼紙）。平常都藏著，看 p.tool
  for (const [y, w, h, d, color] of [[-0.25, 0.035, 1.3, 0.035, 0xe0a63a], [-0.87, 0.36, 0.07, 0.08, 0x3f8fc4], [-0.945, 0.34, 0.1, 0.07, 0xf3d24b]])
    cubes.push({ p, bone: FORE, color, mug: false, tool: 'broom', local: new THREE.Matrix4().makeRotationX(0.62).multiply(new THREE.Matrix4().makeScale(w, h, d).setPosition(0, y, 0)).premultiply(new THREE.Matrix4().makeTranslation(0, -0.23, 0)) });
  for (const [x, y, z, w, h, d, color] of [[0, 0.3, 0.37, 0.46, 0.36, 0.38, 0xc49a6a], [0, 0.481, 0.37, 0.463, 0.003, 0.07, 0xe6d3a8], [0.1, 0.33, 0.561, 0.17, 0.12, 0.003, 0xf4f1ea]])
    cubes.push({ p, bone: TORSO, color, mug: false, tool: 'box', local: new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z) });
  people.push(p);
});
const big = people.find(p => p.build.who === 'big'), slim = people.find(p => p.build.who === 'slim');
slim.pal = big;
const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.8 }), cubes.length);
crowd.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
crowd.castShadow = crowd.receiveShadow = true;
crowd.frustumCulled = false;
cubes.forEach((c, i) => crowd.setColorAt(i, new THREE.Color(c.color)));
scene.add(crowd);

let war = null;                                               // 紙屑大戰的規則（paper.js 給的），平常是 null，見 enclose()
let clock = 0, terror = 0, lost = 0, knocks = 0, arrivals = 0, flights = 0, searches = 0, px = 0, py = 0, pz = 0, pvx = 0, pvz = 0, stomps = 0;

// ---- 地圖：25 公分一格。0 空、1 靠近家具、2 門、9 家具、10 牆 ----
const CELL = 0.25, SOFT = 1, DOOR = 2, FURNITURE = 9, WALL = 10;
const X0 = Math.min(...solids.map(s => s.x - Math.max(s.w, s.d) / 2)) - 1, Z0 = Math.min(...solids.map(s => s.z - Math.max(s.w, s.d) / 2)) - 1;
const W = Math.ceil((Math.max(...solids.map(s => s.x + Math.max(s.w, s.d) / 2)) + 1 - X0) / CELL), D = Math.ceil((Math.max(...solids.map(s => s.z + Math.max(s.w, s.d) / 2)) + 1 - Z0) / CELL), N = W * D;
const cellAt = (x, z) => clamp(Math.floor((z - Z0) / CELL), 0, D - 1) * W + clamp(Math.floor((x - X0) / CELL), 0, W - 1);
const cellX = i => X0 + (i % W + 0.5) * CELL, cellZ = i => Z0 + (Math.floor(i / W) + 0.5) * CELL;
const walls = new Uint8Array(N), map = new Uint8Array(N), inside = new Uint8Array(N), open = new Int32Array(N);
let openCount = 0, dirty = true, nextMap = 0;
function mark(grid, x, z, hw, hd, rot, value) {
  const c = Math.cos(rot), s = Math.sin(rot), r = rot ? Math.hypot(hw, hd) : 0, rx = r || hw, rz = r || hd;
  const i0 = Math.max(0, Math.ceil((x - rx - X0) / CELL - 0.5)), i1 = Math.min(W - 1, Math.floor((x + rx - X0) / CELL - 0.5));
  const j0 = Math.max(0, Math.ceil((z - rz - Z0) / CELL - 0.5)), j1 = Math.min(D - 1, Math.floor((z + rz - Z0) / CELL - 0.5));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    if (rot) { const dx = X0 + (i + 0.5) * CELL - x, dz = Z0 + (j + 0.5) * CELL - z; if (Math.abs(dx * c - dz * s) > hw || Math.abs(dx * s + dz * c) > hd) continue; }
    if (grid[j * W + i] < value) grid[j * W + i] = value;
  }
}
for (const { x, z, w, d, rot } of solids) mark(walls, x, z, w / 2 + 0.14, d / 2 + 0.14, rot, WALL);
for (let i = 0; i < N; i++) if (i % W === 0 || i % W === W - 1 || i < W || i >= N - W) walls[i] = WALL;

// 門：平常固定不動的門板（16 公斤的玻璃門，和廁所那扇木門）。同事和主角走過去會自己開，只是畫面上開，碰撞不變；主角能不能過由 game.html 的 openDoor 決定
// 鎖住的（locked，在 office.js 標）也算門，所以自動攻擊不會主動打，但不會開，找路時當成牆
const doors = breaking.props.filter(p => p.anchored && p.ext.y > 0.6 && (p.mass === 16 || p.mass === 14 && Math.abs(Math.min(p.ext.x, p.ext.z) - 0.03) < 0.002))
  .map(rec => ({ rec, open: 0, half: rec.ext.x, q: rec.mesh.quaternion.clone(), axis: vec(1, 0, 0).applyQuaternion(rec.mesh.quaternion) }));
const isDoor = new Set(doors.map(d => d.rec));
const planned = new Uint8Array(N);                            // 開場時的地圖：東西都在原位時哪裡是空的。收拾的人站這些格子，才不會被放回來的家具壓到
function refresh() {
  map.set(walls);
  for (const p of breaking.props) {
    const { mid, half } = p.box;
    if (mid.y - half.y > 0.3 || mid.y + half.y < 0.2 || Math.max(half.x, half.z) < 0.1) continue;   // 桌上的、太矮的、太小的不擋路
    const gap = p.locked ? 0.14 : 0.06, hx = Math.max(half.x + gap, 0.13), hz = Math.max(half.z + gap, 0.13);   // 至少半格寬，薄玻璃才不會剛好漏在兩格中間。鎖住的門跟牆留一樣寬，不然從旁邊開口走的同事會擦進玻璃裡
    if (p.anchored && isDoor.has(p) && !p.locked) { mark(map, mid.x, mid.z, hx, hz, 0, DOOR); continue; }
    mark(map, mid.x, mid.z, hx, hz, 0, p.anchored && half.y > 0.5 ? WALL : FURNITURE);   // 玻璃和隔屏翻不過去
    mark(map, mid.x, mid.z, half.x + 0.22, half.z + 0.22, 0, SOFT);
  }
  openCount = 0;
  for (let i = 0; i < N; i++) if (map[i] === 0 && inside[i]) open[openCount++] = i;
  dirty = false;
}

const seen = new Uint32Array(N), done = new Uint32Array(N), from = new Int32Array(N), score = new Float32Array(N), queue = new Int32Array(N);
let round = 0;
function flood(start, grid, limit, visit) {                   // 從一格往外擴散，不穿牆。visit 回傳 true 就停
  let head = 0, tail = 0;
  round++;
  queue[tail++] = start; seen[start] = round;
  while (head < tail && head < limit) {
    const i = queue[head++];
    if (visit(i)) return i;
    for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < N && seen[j] !== round && (grid[j] !== WALL || grid[i] === WALL && head < 12)) { seen[j] = round; queue[tail++] = j; }
  }
  return -1;
}
const pocket = new Uint8Array(N);                             // 走不進去的小空隙，不能當成入口
const free = i => map[i] < FURNITURE && !pocket[i], nearFree = (x, z) => flood(cellAt(x, z), map, 900, free);

const heap = new Int32Array(N * 8), key = new Float32Array(N * 8);
let heapSize = 0;
function push(i, k) {
  let n = heapSize++;
  for (; n > 0; ) { const up = (n - 1) >> 1; if (key[up] <= k) break; heap[n] = heap[up]; key[n] = key[up]; n = up; }
  heap[n] = i; key[n] = k;
}
function pop() {
  const top = heap[0], i = heap[--heapSize], k = key[heapSize];
  let n = 0;
  for (;;) { let c = n * 2 + 1; if (c >= heapSize) break; if (c + 1 < heapSize && key[c + 1] < key[c]) c++; if (key[c] >= k) break; heap[n] = heap[c]; key[n] = key[c]; n = c; }
  heap[n] = i; key[n] = k;
  return top;
}
function clearLine(x0, z0, x1, z1, most) {                    // 直線走過去會不會碰到比 most 更擋路的東西
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.12);
  for (let i = 0; i <= n; i++) if (map[cellAt(x0 + (x1 - x0) * i / (n || 1), z0 + (z1 - z0) * i / (n || 1))] > most) return false;
  return true;
}
function findPath(p, gx, gz) { return search(p, gx, gz, FURNITURE) || search(p, gx, gz, WALL); }   // 被家具圍住就翻過去
function search(p, gx, gz, limit) {                           // A*，會繞開主角。limit：這種以上的格子不能走
  searches++; p.climb = limit === WALL;
  p.path.length = 0; p.step = 0;
  const start = nearFree(p.x, p.z), goal = nearFree(gx, gz);
  if (start < 0 || goal < 0) return false;
  const tx = goal % W, tz = Math.floor(goal / W);
  round++; heapSize = 0;
  seen[start] = round; score[start] = 0; from[start] = -1; push(start, 0);
  let found = false;
  const shun = war && p.foe ? p.shun : BUSY[p.state] ? 3.6 : 2.5;   // 參戰的看 paper.js：前鋒直接靠過來，包抄和逃跑的繞開。收拾的人繞遠一點：主角 3 公尺內他們就會嚇跑
  while (heapSize) {
    const i = pop();
    if (i === goal) { found = true; break; }
    if (done[i] === round) continue;
    done[i] = round;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const j = i + dx + dz * W;
      if (j === i || map[j] >= limit || done[j] === round || dx && dz && (map[i + dx] >= limit || map[i + dz * W] >= limit)) continue;
      let c = (dx && dz ? 1.414 : 1) * (map[j] === SOFT ? 2.2 : map[j] === DOOR ? 3 : map[j] === FURNITURE ? 9 : 1);
      const near = Math.hypot(cellX(j) - px, cellZ(j) - pz);
      if (near < shun) c += 7 * (shun - near) + (shun > 3 && near < 3.25 ? 80 : 0);   // 只要還有別條路，再遠都繞，不然 cleanup.js 會說走不得
      const s = score[i] + c;
      if (seen[j] === round && score[j] <= s) continue;
      seen[j] = round; score[j] = s; from[j] = i;
      const ax = Math.abs(j % W - tx), az = Math.abs(Math.floor(j / W) - tz);
      if (heapSize < heap.length) push(j, s + Math.max(ax, az) + 0.414 * Math.min(ax, az));
    }
  }
  if (!found) return false;
  let n = 0;
  for (let i = goal; i >= 0; i = from[i]) queue[n++] = i;     // 倒著的路線
  let a = n - 1;
  p.path.push(cellX(queue[a]), cellZ(queue[a]));
  while (a > 0) {                                             // 拉直：空曠的地方直接走斜線
    let b = a - 1;
    while (b > 0 && clearLine(cellX(queue[a]), cellZ(queue[a]), cellX(queue[b - 1]), cellZ(queue[b - 1]), 0)) b--;
    p.path.push(cellX(queue[b]), cellZ(queue[b]));
    a = b;
  }
  if (map[cellAt(gx, gz)] < FURNITURE && !(war && pocket[cellAt(gx, gz)])) p.path.push(gx, gz);   // 紙屑大戰：目標在走不進去的小空隙裡（主角躲在桌縫），走到旁邊就算到了，不然會在縫口來回走
  return true;
}

// ---- 平常去的地方：[x, z, 面向（0 = +z）, 做什麼] ----
const SPOTS = [[2.46, 0.75, Math.PI, 'copy'], [3.2, 0.75, Math.PI, 'copy'], [3.42, 11.96, -Math.PI / 4, 'drink'], [3.92, 12.46, -Math.PI / 4, 'drink'], [3.2, 11.05, -Math.PI / 2, 'drink'], [3.35, 10.35, -Math.PI / 2, 'drink'],
  [4.68, 0.95, Math.PI, 'drink'], [5.9, 1.05, Math.PI, 'drink'], [1.05, 5.1, -Math.PI / 2, 'think'], [-5.6, 1.0, -Math.PI / 2, 'drink'], [5.4, 8.5, Math.PI / 2, 'think'], [2.6, -2.6, Math.PI, 'phone'], [5.4, 6.7, Math.PI / 2, 'phone'], [-2.6, 1.3, 0, 'phone'],
  [-5.4, -8.2, Math.PI, 'copy'], [-5.4, -10.3, 0, 'think'], [-1.55, -5.75, 0, 'drink'], [-6.2, -5.4, -Math.PI / 2, 'phone'], [-0.4, -9.9, 0, 'phone']];   // 最後一排在另一間：掌鏡、入鏡、廚房、麻將間窗邊、客廳
const CORNERS = [[2.6, -1.8], [5.2, 6.1], [4.5, 11.0], [-2.6, 1.5], [5.2, 8.7], [0.9, -1.1], [5.9, 2.2], [0.3, -9.3]];   // 聊天的地方
const LOBBY = SPOTS[11];                                      // 玄關：一定走得到的地方
flood(cellAt(LOBBY[0], LOBBY[1]), walls, N, i => { inside[i] = 1; });
for (let i = 0; i < N; i++) if (!inside[i]) walls[i] = WALL;           // 走不到的（室外、機房）都當牆，才不會有人跑出去
for (let i = W; i < N - W; i++) if (inside[i] === 1) for (const j of [i - 1, i + 1, i - W, i + W]) if (!inside[j]) inside[j] = 2;   // 2：貼著牆的一圈
refresh();

const chairs = breaking.props.filter(p => !p.anchored && p.mass === 9);
planned.set(map);
const reached = new Uint8Array(N);                           // 有些位子被牆和桌子夾住，走不進去，就不派人坐
const todo = [nearFree(LOBBY[0], LOBBY[1])];
while (todo.length) { const i = todo.pop(); if (reached[i] || map[i] >= FURNITURE) continue; reached[i] = 1; todo.push(i - 1, i + 1, i - W, i + W); }
const seatOf = ({ x, z, facing, who }) => ({ x, z, who, yaw: Math.PI - facing, owner: null, chair: chairs.find(c => Math.hypot(c.home.x - x, c.home.z - z) < 0.2) });
const desks = seats.map(seatOf).filter(s => s.who !== 'dennis' && reached[nearFree(s.x, s.z)]);
const throne = seats.filter(s => s.who === 'dennis').map(seatOf)[0];   // 丹尼斯的位子：右邊跟牆夾著一小塊空隙，要標起來，他才會從左邊進出
if (throne) for (const todo = [nearFree(throne.x, throne.z)]; todo.length;) { const i = todo.pop(); if (reached[i] || !free(i)) continue; pocket[i] = 1; todo.push(i - 1, i + 1, i - W, i + W); }
function usable(seat) {                                       // 椅子還在原地、沒倒
  if (!seat.chair) return true;
  const { box, home, broken } = seat.chair;
  return !broken && box.mid.y > 0.38 && box.half.y > 0.42 && Math.hypot(box.mid.x - home.x, box.mid.z - home.z) < 0.4;
}
function findSeat(p) {
  if (p.seat && usable(p.seat)) return p.seat;
  if (p.seat) { p.seat.owner = null; p.seat = null; }
  let best = null, near = Infinity;
  for (const s of desks) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (!s.owner && d < near && usable(s)) { best = s; near = d; } }
  if (best) { best.owner = p; p.seat = best; }
  return best;
}

// ---- 對話框：每句話的貼圖只畫一次 ----
const bubbles = Array.from({ length: TUNE.bubbles }, () => {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }));
  sprite.center.set(0.5, 0); sprite.renderOrder = 30; sprite.visible = false;
  scene.add(sprite);
  return { sprite, p: null, text: '', t: 0, life: 0, w: 1, h: 1, weight: 0, lift: 0, top: 0 };
});
const INK = { scared: ['#ffffff', '#24272b'], hurt: ['#ffe27a', '#5a3a00'], angry: ['#ff8f7d', '#4a0f08'], dizzy: ['#e3d6ff', '#3d2a6b'], stick: ['#ffe1ea', '#6b2340'], reply: ['#ffe1ea', '#6b2340'], call: ['#ffb27a', '#5a2200'], chat: ['#ffffff', '#4a545e'], back: ['#dff3e2', '#234a2c'], seatless: ['#ffffff', '#24272b'], stomp: ['#ffe27a', '#5a3a00'],
  sweep: ['#ffffff', '#4a545e'], swept: ['#ffe27a', '#5a3a00'], haul: ['#f3dfc0', '#5a3a1a'], crash: ['#ffe27a', '#5a3a00'], fresh: ['#dff3e2', '#234a2c'], rage: ['#ff6a55', '#3a0500'], stop: ['#ffb27a', '#5a2200'], boss: ['#ffb27a', '#5a2200'], bossed: ['#ffe1ea', '#6b2340'] };
const textures = new Map();
function texture(text, mood) {
  if (textures.has(text)) return textures.get(text);
  const c = document.createElement('canvas'), g = c.getContext('2d'), font = '700 46px "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif', [paper, ink] = INK[mood];
  g.font = font;
  const rows = text.split('|');
  const w = Math.ceil(Math.max(...rows.map(r => g.measureText(r).width))) + 56, h = rows.length * 56 + 30;
  c.width = w; c.height = h + 26;
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.fillStyle = paper; g.strokeStyle = ink; g.lineWidth = 6;
  g.beginPath();
  g.moveTo(w / 2 - 16, h - 4); g.lineTo(w / 2 - 4, h + 22); g.lineTo(w / 2 + 18, h - 4);   // 尾巴
  g.stroke();
  g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 24); g.stroke(); g.fill();
  g.beginPath(); g.moveTo(w / 2 - 15, h - 9); g.lineTo(w / 2 - 4, h + 18); g.lineTo(w / 2 + 16, h - 9); g.fill();
  g.fillStyle = ink;
  rows.forEach((r, i) => g.fillText(r, w / 2, 15 + 56 * i + 30));
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const t = { map, w: w / 230 * zoom, h: (h + 26) / 230 * zoom };
  textures.set(text, t);
  return t;
}
const camZ = z => (z >= -5 ? clamp(z, -1.5, 10.6) : z > -8 ? -1.5 + (z + 5) * 6.5 / 3 : Math.max(z, -25));   // 鏡頭停在哪，跟 game.html 的 follow 一樣
const WEIGHT = { chat: 0, reply: 0, back: 1, seatless: 1, scared: 2, stick: 3, call: 3, angry: 3, dizzy: 3, hurt: 4, stomp: 4, sweep: 1, haul: 1, bossed: 1, fresh: 2, boss: 2, stop: 2, swept: 4, crash: 4, rage: 4 };
const SPILLED = { broom: 'swept', box: 'crash' };             // 手上拿著這個時被打，喊的話不一樣
let lastLine = '';
function say(p, mood, line) {                                 // 畫面外的不說；滿了就換掉比較不重要的。line：指定要說的話，沒給就從 LINES 抽
  if (Math.abs(p.x - px) > 7 || p.z - pz < -7 || p.z - pz > 3.5) return;
  let b = bubbles.find(b => b.p === p) ?? bubbles.find(b => !b.p);
  if (!b) { b = bubbles.reduce((a, c) => (c.weight < a.weight || c.weight === a.weight && c.t > a.t ? c : a)); if (b.weight > WEIGHT[mood] || b.t < 0.7) return; }
  if (b.p === p && b.t < 0.8 && b.weight >= WEIGHT[mood]) return;
  const unsaid = list => pick(list.filter(l => l !== lastLine && !(p.id === DENNIS && l.includes('丹尼斯')) && !bubbles.some(o => o.p && o.text === l)));
  const own = TALK[p.build.who]?.[mood], team = !p.duo && TEAM[PMS.has(p.id) ? 'pm' : 'dev'][mood];
  const text = line ?? (own ? unsaid(own) : team && Math.random() < 0.5 && unsaid(team) || unsaid(LINES[mood]));
  if (!text) return;                                          // 不要兩個人同時講一樣的話；都講過了就不說
  lastLine = text;
  const t = texture(text, mood);
  Object.assign(b, { p, text, t: 0, life: 1.5 + text.length * 0.1, w: t.w, h: t.h, weight: WEIGHT[mood], lift: 0 });
  b.sprite.material.map = t.map; b.sprite.material.needsUpdate = true;
}
function stepBubbles(dt) {
  for (const b of bubbles) {
    if (!b.p) continue;
    b.t += dt;
    if (b.t > b.life) { b.p = null; b.sprite.visible = false; continue; }
    const k = Math.min(1, b.t / 0.13), pop = k * (1 + 0.35 * Math.sin(k * Math.PI)) * Math.min(1, (b.life - b.t) / 0.1);
    const head = b.p.at[HEAD], low = (head.y + 0.5) * 0.62 - head.z * 0.79;   // 在畫面上的高度：鏡頭是斜的，y 和 z 各佔一部分
    let lift = 0;                                             // 跟別的對話框疊到就往上挪
    for (const o of bubbles) {
      if (o === b) break;
      const gap = o.top + 0.05 - low - lift * 0.62;
      if (o.p && Math.abs(o.p.at[HEAD].x - head.x) < (o.w + b.w) / 2 && gap > 0 && gap < o.h + b.h) lift += gap / 0.62;
    }
    b.lift += (lift - b.lift) * ease(14, dt);
    b.top = low + b.lift * 0.62 + b.h;
    const top = 9 - 0.6 * (camZ(pz) + 6.6 - head.z);   // 畫面上緣在這裡有多高。數字跟著 game.html 的 TUNE.camera 和鏡頭停住的範圍
    b.sprite.position.set(head.x, Math.min(head.y + 0.5 + b.lift, top - b.h), head.z);
    b.sprite.scale.set(Math.max(0.01, b.w * pop), Math.max(0.01, b.h * pop), 1);
    b.sprite.visible = true;
  }
}

// ---- 事件 ----
const UP = vec(0, 1, 0);
function emit(type, p, pos, dir, strength, more) {
  on({ type, kind: 'person', fx: [], pos: { x: pos.x, y: pos.y, z: pos.z }, dir: { x: dir.x, y: dir.y, z: dir.z }, strength: clamp(strength), size: { x: 0.5, y: 1.7, z: 0.3 }, color: CREW[p.id][3], mass: TUNE.mass, voice: p.voice, ...more });
}
let quiet = 0;
function yell(p, mood, strength = 0.7, chance = 0.6, line) {
  if (clock < p.hush || mood !== 'hurt' && clock < quiet) return;   // 不要全部的人同一瞬間叫
  p.hush = clock + rand(0.8, 1.4); quiet = clock + 0.15;
  emit('yell', p, p.at[HEAD], UP, strength, { mood: mood === 'rage' ? 'angry' : mood });
  if (Math.random() < chance) say(p, mood === 'hurt' && SPILLED[p.tool] || mood, line);
}
function noise(x, z, loud) {                                  // 附近的人被嚇到
  terror = Math.min(1, terror + loud * 0.15);
  for (const p of people) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d > TUNE.hear || p.rag) continue;
    p.fear = Math.min(1, p.fear + loud * (1 - d / TUNE.hear));
    if (clock > p.look.until - 0.8) { p.look.x = x; p.look.z = z; p.look.until = clock + rand(1.2, 2.2); }
  }
}
let smashed = 0;                                              // 剛剛破掉的東西在哪（布偶撞穿玻璃用）
const holes = Array.from({ length: 8 }, () => ({ x: 0, z: 0, r: 0 }));
function react(ev) {
  if (ev.kind === 'person') return;                           // 自己發的事件已經算過了
  noise(ev.pos.x, ev.pos.z, ev.strength * (ev.type === 'break' ? 0.9 : ev.type === 'hit' ? 0.55 : 0.15));
  if (ev.type === 'break') {
    dirty = true;
    const h = holes[smashed++ % 8];
    h.x = ev.pos.x; h.z = ev.pos.z; h.r = Math.max(ev.size.x, ev.size.z) / 2 + 0.7;
  }
}

// ---- 布偶 ----
const PARTS = [                                               // 哪一節、半寬高深、中心離接點多遠、佔多少重量、關節彈簧的 [硬度, 阻尼]
  { bone: TORSO, half: [0.22, 0.29, 0.12], mid: 0.3, share: 0.42 },
  { bone: HEAD, half: [0.15, 0.16, 0.15], mid: 0.16, share: 0.14, spring: [60, 5] },
  ...[0, 1].map(i => ({ bone: ARM + i, half: [0.06, 0.25, 0.06], mid: -0.25, share: 0.07, spring: [12, 1.6] })),
  ...[0, 1].map(i => ({ bone: LEG + i, half: [0.08, 0.36, 0.09], mid: -0.36, share: 0.15, spring: [55, 7] })),
];
const v1 = vec(), v2 = vec(), v3 = vec(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e1 = new THREE.Euler();
const beam = new RAPIER.Ray(vec(), vec()), ONLY_WALLS = 0xffff0001 | 0;   // 只打 game.html 的 SOLID（1）
const xyz = v => ({ x: v.x, y: v.y, z: v.z });
function clearWalls(p, gap) {                                 // 離牆太近就往外推：手一開始就卡在牆裡，關節會被扯開
  for (let n = 0; n < 2; n++) for (const { x, z, w, d, rot } of solids) {
    const dx = p.x - x, dz = p.z - z, reach = Math.max(w, d) / 2 + gap;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    const c = Math.cos(rot), s = Math.sin(rot), u = dx * c - dz * s, v = dx * s + dz * c;   // 牆自己的座標
    const eu = u - clamp(u, -w / 2, w / 2), ev = v - clamp(v, -d / 2, d / 2), far = Math.hypot(eu, ev);
    if (far < 0.001 || far > gap) continue;
    const pu = eu / far * (gap - far), pv = ev / far * (gap - far);
    p.x += pu * c + pv * s; p.z += -pu * s + pv * c;
  }
}
function makeRagdoll(p) {
  clearWalls(p, Math.max(0.4, 0.36 * p.build.wide));
  for (let i = 1; i < BONES; i++) { const q = p.q[i]; if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w); }   // 關節的彈簧看四元數的正負號，負的會被當成多轉一圈
  skeleton(p);
  const s = p.size, lift = Math.max(0.05, 0.12 - Math.min(...p.at.map(a => a.y)));
  p.rag = { t: 0, holes: smashed, still: 0, astray: 0, hung: 0, turn: 0, peak: vec(), x: p.x, z: p.z, joints: [], parts: PARTS.map((part, i) => {
    const q = p.wq[part.bone], at = v1.set(0, part.mid * s, 0).applyQuaternion(q).add(p.at[part.bone]);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y + lift, at.z).setRotation(q).setLinearDamping(0.08).setAngularDamping(1.4).setAdditionalSolverIterations(4));
    const [a, b, c] = part.half.map((h, k) => k === 1 ? h : h * (part.bone === TORSO ? k ? p.build.deep : p.build.wide : part.bone === HEAD ? 1 : p.build.limb)), desc = i > 1 ? RAPIER.ColliderDesc.capsule((b - a) * s, a * s) : RAPIER.ColliderDesc.roundCuboid(a * s - 0.04, b * s - 0.04, c * s - 0.04, 0.04);
    const collider = world.createCollider(desc.setMass(TUNE.mass * part.share).setFriction(0.7).setRestitution(0.25).setCollisionGroups(groups.limb), body);
    // breaking.js 看得懂的格式：它會當成一塊會飛的碎片，撞到玻璃、螢幕就算傷害。但球棒掃過時不能動它，落地聲也由這裡發，所以 body 只給讀的
    const rec = { debris: true, kind: 'person', long: 0, half: part.half, radius: 0.3, color: 0, mass: TUNE.mass * part.share, v: vec(), w: vec(), still: 0, quiet: Infinity,
      body: { translation: () => body.translation(), setLinvel() {}, setAngvel() {} } };
    body.userData = rec;
    return { body, collider, rec, v: vec() };
  }) };
  PARTS.forEach((part, i) => {
    if (!i) return;
    const a = p.joint[part.bone], joint = world.createImpulseJoint(RAPIER.JointData.spherical({ x: a.x * s, y: (a.y - 0.3) * s, z: 0 }, { x: 0, y: -part.mid * s, z: 0 }), p.rag.parts[0].body, p.rag.parts[i].body, true);
    joint.setContactsEnabled(false);
    // 用彈簧把手腳拉回自然的角度，當作軟的角度限制；硬的限制（jointSetLimits）實測會爆開。3～5 是三個轉軸，球形關節的 JS 介面沒有開放馬達，只能走 rawSet
    for (let axis = 3; axis < 6; axis++) joint.rawSet.jointConfigureMotorModel(joint.handle, axis, RAPIER.MotorModel.ForceBased);
    p.rag.joints.push(joint);
  });
  p.collider.setEnabled(false);
  p.sitting = p.mug = p.pending = false; p.push.set(0, 0, 0);
  if (p.mate) { p.mate.mate = null; p.mate = null; }
}
function limbs(p, wild) {                                     // 手腳想去的角度：飛的時候每次亂揮成不同姿勢，躺下來就攤成大字
  p.rag.joints.forEach((joint, i) => {
    const s = i % 2 ? 1 : -1, spring = PARTS[i + 1].spring, set = (axis, a) => joint.rawSet.jointConfigureMotorPosition(joint.handle, axis, a, ...spring);
    set(4, 0);
    if (i === 0) { set(3, wild ? rand(-0.4, 0.4) : 0); set(5, 0); }
    else if (i < 3) { set(3, wild ? rand(-2.4, 0.8) : 0); set(5, s * (wild ? rand(0.2, 1.5) : 1)); }
    else { set(3, wild ? rand(-1.3, 0.7) : 0); set(5, s * (wild ? rand(0, 0.5) : 0.35)); }
  });
}
function dropRagdoll(p) {
  for (const { body } of p.rag.parts) world.removeRigidBody(body);   // 關節會跟著一起移除
  p.rag = null;
  p.collider.setEnabled(true);
}
function knock(p, vx, vy, vz, spin) {                         // 打飛（在空中也可以再打）
  knocks++; vx *= p.build.fling; vz *= p.build.fling; p.windup = 0;   // 舉手舉到一半也算了，不然爬起來之後會卡住
  if (!p.rag) makeRagdoll(p);
  const { rag } = p, flat = Math.hypot(vx, vz) || 1, w = v3.set(vz / flat * spin, rand(-4, 4), -vx / flat * spin), mid = v2.copy(rag.parts[0].body.translation());
  for (const part of rag.parts) {                             // 整個人一起轉，關節一開始才不會互相拉扯
    v1.copy(part.body.translation()).sub(mid);
    v1.crossVectors(w, v1).add(e1v.set(vx, vy, vz)).clampLength(0, 14);
    part.body.setLinvel(v1, true); part.body.setAngvel(w, true);
    part.v.copy(v1); part.rec.v.copy(v1);
  }
  rag.t = rag.still = 0; rag.peak.set(vx, vy, vz);
  p.fear = 1; p.stars = 0;
  limbs(p, true);
  setState(p, 'fly');
}
const e1v = vec(), nearBy = [];
function slam(p, part, jolt) {                                // 身體撞到東西：查一下撞到什麼
  let surface = '';
  nearBy.length = 0;
  world.contactPairsWith(part.collider, c => { if (c) nearBy.push(c); });
  v1.copy(part.body.translation()); v2.copy(UP);
  for (const c of nearBy) {
    world.contactPair(part.collider, c, (m, flipped) => {
      if (surface || !m.numContacts()) return;
      v2.copy(m.normal()).multiplyScalar(flipped ? 1 : -1);
      if (m.numSolverContacts()) v1.copy(m.solverContactPoint(0));
      surface = c.parent().userData ? 'prop' : v2.y > 0.6 ? 'floor' : 'wall';
    });
    if (surface) break;
  }
  if (!surface) { if (jolt < 4.5) return; surface = 'prop'; v2.copy(part.v).negate().normalize(); }   // 撞碎了，已經查不到
  p.thud = clock + 0.16;
  emit('land', p, v1, v3.copy(part.v).normalize(), (jolt - 1.2) / 9, { surface, normal: xyz(v2) });
}
function shift(p, dx, dy, dz, bounce) {                       // 整個布偶平移
  for (const { body, v } of p.rag.parts) {
    const t = body.translation(), u = body.linvel();
    body.setTranslation({ x: t.x + dx, y: t.y + dy, z: t.z + dz }, true);
    body.setLinvel({ x: u.x * bounce, y: Math.max(u.y, 0) * 0.5, z: u.z * bounce }, true);
    v.set(0, 0, 0);
  }
}
const walled = (ax, az, bx, bz) => {
  beam.origin.x = ax; beam.origin.y = 1; beam.origin.z = az; beam.dir.x = bx - ax; beam.dir.y = 0; beam.dir.z = bz - az;
  return Math.hypot(bx - ax, bz - az) > 0.003 && !!world.castRay(beam, 1, true, undefined, ONLY_WALLS);
};
function tumble(p, dt) {
  const { rag } = p, torso = rag.parts[0];
  rag.t += dt; p.t += dt;
  if (!torso.body.isSleeping()) {
    // 撞穿玻璃：物理引擎那一格已經把人擋下來了，玻璃一破就把速度還給他
    const now = torso.body.linvel(), speed = Math.hypot(now.x, now.y, now.z);
    if (smashed !== rag.holes) {
      const c = torso.body.translation(), was = rag.peak.length();
      let hit = false;
      for (let i = Math.max(rag.holes, smashed - 8); i < smashed; i++) { const h = holes[i % 8]; if (Math.hypot(c.x - h.x, c.z - h.z) < h.r) hit = true; }
      if (hit && was > 3.5 && speed < was * 0.6) {
        e1v.copy(rag.peak).multiplyScalar(0.65).sub(now);
        for (const { body } of rag.parts) { const u = body.linvel(); body.setLinvel({ x: u.x + e1v.x, y: u.y + Math.max(0, e1v.y), z: u.z + e1v.z }, true); }
        rag.peak.multiplyScalar(0.65);
      }
      rag.holes = smashed;
    }
    if (speed > rag.peak.length()) rag.peak.copy(now); else rag.peak.multiplyScalar(Math.exp(-5 * dt));
    for (const part of rag.parts) {
      const t = part.body.translation(), u = part.body.linvel(), fast = Math.hypot(u.x, u.y, u.z);
      if (!(t.y > -1 && t.y < 7 && fast < 80)) return rescue(p);
      const jolt = Math.hypot(u.x - part.v.x, u.y - part.v.y + 14 * dt, u.z - part.v.z);
      if (jolt > 2.2 && clock > p.thud && part.v.lengthSq() > 5) slam(p, part, jolt);
      if (fast > 14) { part.body.setLinvel({ x: u.x * 14 / fast, y: u.y * 14 / fast, z: u.z * 14 / fast }, true); }
      part.v.copy(part.body.linvel()); part.rec.v.copy(part.v);
    }
    // 安全網：身體穿牆就退回來；手腳脫開或跟身體隔著牆就接回來；跑出室內就救回來
    let t = torso.body.translation();
    if (walled(rag.x, rag.z, t.x, t.z)) { shift(p, rag.x - t.x, 0, rag.z - t.z, -0.3); t = torso.body.translation(); }
    if (t.y < 0) { shift(p, 0, 0.15 - t.y, 0, 0.5); t = torso.body.translation(); }
    rag.x = t.x; rag.z = t.z;
    const n = 1 + rag.turn++ % 5, limb = rag.parts[n].body, a = limb.translation(), r = torso.body.rotation(), { x: jx, y: jy } = p.joint[PARTS[n].bone];
    v1.set(jx, jy - 0.3, 0).multiplyScalar(p.size).applyQuaternion(q1.copy(r)).add(t);                    // 接點應該在的位置
    v2.set(0, -PARTS[n].mid * p.size, 0).applyQuaternion(q2.copy(limb.rotation())).add(a);
    if (q1.dot(q2) < 0) limb.setRotation(q2.set(-q2.x, -q2.y, -q2.z, -q2.w), true);                       // 轉過頭了：讓彈簧往近的那邊拉
    if (v1.distanceToSquared(v2) > 0.04 || a.y < 0 || walled(t.x, t.z, a.x, a.z)) {
      limb.setTranslation(v2.set(0, PARTS[n].mid * p.size, 0).applyQuaternion(q1).add(v1), true); limb.setRotation(r, true); limb.setLinvel(torso.body.linvel(), true); limb.setAngvel(torso.body.angvel(), true);
    }
    rag.astray = inside[cellAt(t.x, t.z)] ? 0 : rag.astray + dt;
    if (rag.astray > 0.25) return rescue(p);
    // 主角走過去會把人往旁邊推
    if (Math.hypot(t.x - px, t.z - pz) < 0.5 && t.y < 0.8 && py < 0.4 && p.state === 'down' && Math.hypot(pvx, pvz) > 1) {
      for (const { body } of rag.parts) { const u = body.linvel(); body.setLinvel({ x: pvx * 0.7, y: u.y, z: pvz * 0.7 }, true); }
    }
    p.x = t.x; p.z = t.z;
    // 畫面上的骨架：身體的位置，加上每一節相對於身體的角度，所以永遠接在一起
    const k = ease(rag.t < 0.15 ? 35 : 90, dt);
    q1.copy(torso.body.rotation());
    v1.set(0, -0.3 * p.size, 0).applyQuaternion(q1);
    p.off.lerp(v2.set(v1.x, t.y + v1.y, v1.z), k);
    p.q[TORSO].slerp(q1, k);
    q1.invert();
    for (let i = 1; i < PARTS.length; i++) p.q[PARTS[i].bone].slerp(q2.copy(rag.parts[i].body.rotation()).premultiply(q1), k);
    for (let i = 0; i < 2; i++) { p.q[FORE + i].slerp(bend(-0.35), k * 0.3); p.q[SHIN + i].slerp(bend(0.18), k * 0.3); }
    rag.still = Math.hypot(torso.v.x, torso.v.y, torso.v.z) < 0.6 ? rag.still + dt : 0;
    rag.hung = t.y > 1.5 && speed < 1 && p.state !== 'held' ? rag.hung + dt : 0;                          // 卡在看不見的牆角、掛在半空中
    if (rag.hung > 0.4) return rescue(p);
  } else rag.still += dt;
  if (p.state === 'fly' && (rag.t > 0.6 && rag.still > 0.25 || rag.t > 6)) { limbs(p, false); setState(p, 'down', p.ko ? Infinity : war ? rand(0.3, 0.8) : p.pal ? rand(0.8, 1.5) : rand(...TUNE.stars)); yell(p, 'dizzy', 0.4, 0.45); }
  else if (p.state === 'down' && p.t > p.until) standUp(p);
}
function rescue(p) {                                          // 真的不見了：放回最後一個正常的地方
  lost++;
  if (!Number.isFinite(p.off.lengthSq())) p.off.set(0, 0.3, 0);
  for (const q of p.q) if (!Number.isFinite(q.lengthSq())) q.identity();
  standUp(p);
  if (p.ko) knock(p, 0, 2, 0, 1);                             // 紙屑大戰：被丟倒的不能就這樣站起來，不然這一波算不完
}
function standUp(p) {
  const wx = p.x + p.off.x, wz = p.z + p.off.z;
  let i = nearFree(p.rag.x, p.rag.z);
  if (i < 0) i = cellAt(LOBBY[0], LOBBY[1]);
  dropRagdoll(p);
  p.x = cellX(i); p.z = cellZ(i);
  p.off.x = wx - p.x; p.off.z = wz - p.z;
  if (p.off.length() > 3) p.off.set(0, 0.3, 0);
  p.body.setTranslation({ x: p.x, y: 0, z: p.z }, true);
  v1.set(0, 1, 0).applyQuaternion(p.q[TORSO]); v2.set(0, 0, 1).applyQuaternion(p.q[TORSO]);   // 趴著就往頭的方向起身，躺著就往腳的方向
  p.yaw = v2.y < 0 ? Math.atan2(v1.x, v1.z) : Math.atan2(-v1.x, -v1.z);
  emit('getup', p, v1.set(p.x, 0.5, p.z), UP, 0.4, { mood: 'dizzy' });
  setState(p, 'getup');
}

// ---- 揮棒 ----
// close：離中心多近才會飛出去，外面那一圈的人只是站不穩（震波用）
function strike({ origin, facing, side, power, reach, lift, close = reach, blocked = (p, at) => walled(origin.x, origin.z, at.x, at.z) }) {
  const cx = origin.x + facing.x * 0.9, cy = origin.y - 0.1, cz = origin.z + facing.z * 0.9;
  let hits = 0;
  for (const p of people) {
    let near = Infinity, at = null;
    if (Math.hypot(p.x - cx, p.z - cz) > reach + 1.2) continue;
    if (p.rag) for (const { body } of p.rag.parts) { const t = body.translation(), d = Math.hypot(t.x - cx, t.y - cy, t.z - cz) - 0.15; if (d < near) { near = d; at = t; } }
    else { const y = clamp(cy, 0.2, p.at[HEAD].y); near = Math.hypot(p.x - cx, y - cy, p.z - cz) - 0.22; at = { x: p.x, y, z: p.z }; }
    if (near > reach || blocked(p, at)) continue;
    let dx = p.x - origin.x, dz = p.z - origin.z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d; dz /= d;
    if (near > close) { stagger(p, dx, dz, 1 - (near - close) / (reach - close)); continue; }
    const front = dx * facing.x + dz * facing.z > 0.5 ? 1 : 0.75, speed = power * front * rand(0.7, 0.95);
    const dir = vec(facing.x + dx * 0.6 - facing.z * side * 0.35, 0, facing.z + dz * 0.6 + facing.x * side * 0.35).normalize();
    const low = p.rag && at.y < 0.6, up = low ? 5 + lift * power * 0.3 : lift * power * rand(0.9, 1.5);   // 躺著的打起來會彈高一點，方便接著打
    hits++;
    emit('hit', p, { x: at.x - dir.x * 0.15, y: Math.max(at.y, 0.3), z: at.z - dir.z * 0.15 }, dir, 0.8 * clamp(power / 9, 0.3, 1.2), { down: !!p.rag });   // down：本來就躺著的，衝分時分數比較低
    knock(p, dir.x * speed, Math.min(up, 7), dir.z * speed, rand(2, 9) * (Math.random() < 0.25 ? -1 : 1));
    p.hush = 0;
    yell(p, 'hurt', 0.9, 0.75);
    noise(p.x, p.z, 0.5);
  }
  return { hits, weight: hits ? clamp(0.5 + 0.12 * (hits - 1)) : 0 };
}
function stagger(p, dx, dz, k) {                              // 地板一震：站不穩、往外晃幾步，躺著的彈一下。k 是震得多兇（0～1）
  noise(p.x, p.z, 0.3);
  if (p.rag) { if (p.state !== 'held') for (const { body } of p.rag.parts) { const u = body.linvel(); body.setLinvel({ x: u.x, y: Math.max(u.y, 1.5 + 1.5 * k), z: u.z }, true); } return; }
  p.push.set(dx, 0, dz).setLength(1.2 + 2 * k);
  p.fear = Math.min(1, p.fear + 0.3 + 0.3 * k); p.sitting = p.mug = p.pending = false;
  setState(p, 'stumble', 0.6 + 0.6 * k);
  yell(p, 'scared', 0.6, 0.4);
}
// 主角往下掉的時候每格問一次：腳有沒有踩到誰的頭。踩到就壓扁，回傳那個人，game.html 負責把主角彈起來
function stomp({ x, y, z, reach = 0.42 }) {
  let hit = null, near = reach;
  for (const p of people) {
    const d = Math.hypot(p.x - x, p.z - z), top = p.rag ? p.off.y + 0.25 : p.at[HEAD].y + 0.36 * p.size;
    if (d < near && clock > p.trod && p.state !== 'held' && y < top && y > (p.rag ? 0.05 : 0.45)) { near = d; hit = p; }
  }
  if (!hit) return null;
  const p = hit, tall = p.rag ? 0.6 : p.at[HEAD].y + 0.36 * p.size;
  stomps++;
  p.trod = clock + 0.3; p.windup = 0;
  p.flat = clamp(y / tall, 0.35, 0.75); p.flatV = -3;         // 直接壓到腳的高度，再用彈簧彈回來
  emit('stomp', p, v1.set(p.x, Math.max(0.3, y), p.z), UP, 0.7);
  p.hush = clock + 1; say(p, 'stomp');
  noise(p.x, p.z, 0.35);
  if (!p.rag) {
    const d = Math.hypot(p.x - x, p.z - z) || 1;
    p.push.set((p.x - x) / d, 0, (p.z - z) / d).setLength(0.8);
    p.fear = Math.min(1, p.fear + 0.4); p.sitting = p.mug = p.pending = false;
    setState(p, 'stumble', 1.1);
  }
  return p;
}
function spring(p, dt) {                                      // 壓扁之後彈回來：會先彈得太高，再晃兩下停住
  p.flatV += ((1 - p.flat) * 280 - p.flatV * 8) * dt;
  p.flat = clamp(p.flat + p.flatV * dt, 0.3, 1.45);
  if (Math.abs(p.flat - 1) < 0.004 && Math.abs(p.flatV) < 0.05) { p.flat = 1; p.flatV = 0; }
}
function flyingThings() {                                     // 飛過來的家具、飛過來的人，都會撞倒站著的人
  for (const o of breaking.props) {
    if (!o.awake || o.mass < 0.3 && !o.tossed || o.v.lengthSq() < 20) continue;
    const { mid, half } = o.box;
    for (const p of people) {
      if (p.rag || Math.abs(mid.x - p.x) > half.x + 0.24 || Math.abs(mid.z - p.z) > half.z + 0.24 || mid.y - half.y > p.at[HEAD].y + 0.3) continue;
      const hard = o.mass * o.v.length();
      if (hard > 22) { const k = clamp(o.mass / (o.mass + 9), 0.25, 0.8); hitBy(p, o.v, k); }
      else if (o.tossed) { o.tossed = false; emit('bump', p, p.at[TORSO], v3.copy(o.v).normalize(), 0.3); }   // 太輕，撞不倒人：只給衝分算分數用，沒有特效和聲音
      if (hard <= 22 && o.mass >= 0.3 && p.state !== 'stumble' && clock > p.hush) { p.push.set(o.v.x, 0, o.v.z).setLength(1.6); p.fear = Math.min(1, p.fear + 0.5); p.sitting = false; setState(p, 'stumble', 0.5); yell(p, 'hurt', 0.4, 0.4); }
    }
  }
  for (const a of people) {
    if (!a.rag || a.ko || a.rag.parts[0].v.lengthSq() < 12) continue;   // 紙屑大戰：被丟倒的人不會把旁邊的也撞倒
    for (const p of people) if (!p.rag && !(p.state === 'stick' && p.pal === a) && Math.hypot(a.x - p.x, a.z - p.z) < 0.5 && a.off.y < 1.5) hitBy(p, a.rag.parts[0].v, 0.6);
  }
}
function hitBy(p, v, k) {
  emit('hit', p, p.at[TORSO], v3.copy(v).normalize(), 0.5, { thrown: true });   // thrown：被飛來的東西或人撞到的
  knock(p, v.x * k, 2 + v.length() * 0.2, v.z * k, rand(2, 6));
  yell(p, 'hurt', 0.8, 0.5);
}

// ---- 平常的生活 ----
function setState(p, state, until = 0) { p.state = state; p.t = 0; p.until = until; }
const CALM = { work: true, go: true, idle: true }, BUSY = { haul: true, toil: true };   // BUSY：在收拾，走過去或正在做
function travel(p, x, z, state) { p.goal.x = x; p.goal.z = z; p.pending = true; p.lost = false; p.path.length = 0; p.step = 0; setState(p, state); }
function goTo(p, x, z, yaw, act, time) { p.goal.yaw = yaw; p.goal.act = act; p.goal.time = time; p.sitting = false; travel(p, x, z, 'go'); }
// 形影不離：不管 big 在幹嘛都要貼著他。他坐好了就坐回旁邊的位子，他被打飛、逃跑、躲起來就追過去
function stick(p) {
  p.pending = p.sitting = p.mug = false; p.path.length = 0; p.step = 0; p.v = 0; p.chase = 0; p.fear = Math.min(p.fear, 0.2);
  setState(p, 'stick');
}
// 胖的：她離太遠就兇她回來；她在旁邊、又沒人在鬧的時候，每隔一陣子聊一句股票，她會接話
const DAZED = { getup: true, shake: true, stumble: true, held: true };
function preach(p) {
  const far = Math.hypot(slim.x - p.x, slim.z - p.z);
  if (far > 3 && !slim.job && clock > p.scold && !DAZED[p.state]) {   // 她在掃地就不兇
    p.scold = clock + rand(3.5, 5.5);
    p.look.x = slim.x; p.look.z = slim.z; p.look.until = clock + 1.6;
    yell(p, 'call', 0.8, 1);
    slim.chatter = Math.min(slim.chatter, 1.1);              // 被兇了，馬上回一句
  } else if (far < 1.6 && clock > p.preach && terror < 0.15 && !slim.rag && (p.state === 'work' || p.state === 'idle')) {
    p.preach = clock + rand(9, 16);
    say(p, 'chat');
    slim.answer = clock + 2.2;
  }
}
const beside = p => p.seat && usable(p.seat) && p.pal.state === 'work' && Math.hypot(p.seat.x - p.pal.x, p.seat.z - p.pal.z) < 1.2;
function cling(p, dt) {
  const o = p.pal, lying = o.rag || o.state === 'getup', gap = o.state === 'held' ? 1.1 : lying ? 0.62 : TUNE.cling, far = Math.hypot(o.x - p.x, o.z - p.z);
  if (beside(p) && far < 2.5) return goTo(p, p.seat.x, p.seat.z, p.seat.yaw, 'work', 0);
  p.chatter -= dt;
  if (far > 3) p.away = true;
  else if (p.away && far < 1) { p.away = false; if (!lying) say(p, 'back'); }   // 終於回到他旁邊
  if (far > 1.8 && p.chatter < 0) { p.chatter = rand(2.5, 5); yell(p, 'stick', 0.6, 0.9); }
  let left = 0;
  if (far < 1.3 && !walled(p.x, p.z, o.x, o.z)) {            // 夠近了：貼到他旁邊，他走就跟著走
    const rx = Math.cos(o.yaw), rz = -Math.sin(o.yaw), fits = (x, z) => map[cellAt(x, z)] < FURNITURE && !walled(o.x, o.z, x, z);
    let tx = o.x + (p.x - o.x) / (far || 1) * gap, tz = o.z + (p.z - o.z) / (far || 1) * gap;
    if (!lying && o.state !== 'held') for (const s of [p.side, -p.side]) if (fits(o.x + rx * s * gap, o.z + rz * s * gap)) { p.side = s; tx = o.x + rx * s * gap; tz = o.z + rz * s * gap; break; }
    const dx = tx - p.x, dz = tz - p.z;
    left = Math.hypot(dx, dz);
    p.v = left < 0.06 ? 0 : Math.min(left * 7, TUNE.chase);
    const k = left ? Math.min(1, p.v * dt / left) : 0;
    p.x += dx * k; p.z += dz * k; p.stride += p.v * dt * 3.6;
    p.path.length = 0; p.step = 0; p.chase = 0; p.pending = false;
    if (p.v > 0.6) p.yaw += turn(Math.atan2(dx, dz) - p.yaw) * ease(9, dt);
    else if (lying) face(p, o.x, o.z, dt);
    else p.yaw += turn(o.yaw - p.yaw) * ease(8, dt);
    return;
  }
  p.v = TUNE.chase;
  if (!p.pending) follow(p, p.v, dt);
  if (clock > p.chase && !p.pending) { p.chase = clock + 0.4; p.goal.x = o.x; p.goal.z = o.z; p.side = (p.x - o.x) * Math.cos(o.yaw) - (p.z - o.z) * Math.sin(o.yaw) < 0 ? -1 : 1; p.pending = true; }   // 他一直在動，每 0.4 秒重找一次路
}
function backToWork(p) {
  if (p.pal && !beside(p)) return stick(p);
  if (p.mate) { p.mate.mate = null; p.mate = null; }
  const seat = findSeat(p);
  if (seat) goTo(p, seat.x, seat.z, seat.yaw, 'work', 0);
  else { wander(p); if (Math.random() < 0.4) say(p, 'seatless'); }
}
const taken = (x, z, me) => people.some(p => p !== me && !p.rag && (Math.hypot(p.x - x, p.z - z) < 0.6 || (p.state === 'go' || p.state === 'haul') && Math.hypot(p.goal.x - x, p.goal.z - z) < 0.6));
function wander(p) {
  if (p.pal) return stick(p);
  let spot = pick(SPOTS);
  for (let i = 0; i < 6 && taken(spot[0], spot[1], p); i++) spot = pick(SPOTS);
  p.mug = spot[3] === 'drink';
  goTo(p, ...spot, rand(6, 14));
}
function meet(p) {                                            // 約另一個沒事的人去聊天
  const free = people.filter(o => o !== p && !o.duo && !o.mate && CALM[o.state]);
  const o = free.length && pick(free), [x, z] = pick(CORNERS);
  if (!o || taken(x, z, p)) return wander(p);
  const a = rand(0, 6.28), time = rand(14, 26), dx = Math.sin(a) * 0.42, dz = Math.cos(a) * 0.42;
  p.mug = Math.random() < 0.5; o.mug = Math.random() < 0.3;
  goTo(p, x - dx, z - dz, a, 'chat', time); goTo(o, x + dx, z + dz, a + Math.PI, 'chat', time);
  p.mate = o; o.mate = p;
}
function flee(p) {                                            // 抽幾個空地，挑離主角遠、又不用從他旁邊經過的
  if (p.pal) return stick(p);
  let best = -Infinity, bx = p.x, bz = p.z;
  const ax = p.x - px, az = p.z - pz, a = Math.hypot(ax, az) || 1;
  for (let i = 0; i < 16 && openCount; i++) {
    const c = open[Math.random() * openCount | 0], x = cellX(c), z = cellZ(c), d = Math.hypot(x - p.x, z - p.z);
    if (d < 2.5) continue;
    const s = Math.min(Math.hypot(x - px, z - pz), 8) - 0.45 * d + 3 * ((x - p.x) * ax + (z - p.z) * az) / (d * a) + rand(0, 1.5);
    if (s > best) { best = s; bx = x; bz = z; }
  }
  p.sitting = p.mug = false; flights++;
  if (p.mate) { p.mate.mate = null; p.mate = null; }
  travel(p, bx, bz, 'run');
}
function hide(p) {                                            // 找附近有家具擋在主角和自己中間的地方
  if (p.pal) return stick(p);
  let best = -Infinity, bx = 0, bz = 0;
  for (let i = 0; i < 40 && openCount; i++) {
    const c = open[Math.random() * openCount | 0], x = cellX(c), z = cellZ(c), d = Math.hypot(x - p.x, z - p.z), far = Math.hypot(x - px, z - pz) || 1;
    if (d > 6 || far < 3) continue;
    const s = (map[cellAt(x + (px - x) / far * 0.55, z + (pz - z) / far * 0.55)] >= FURNITURE ? 4 : 0) - d * 0.6 + far * 0.2;
    if (s > best) { best = s; bx = x; bz = z; }
  }
  if (best === -Infinity) return flee(p);
  p.sitting = p.mug = false; flights++;
  if (p.mate) { p.mate.mate = null; p.mate = null; }
  travel(p, bx, bz, 'run');
}
function send(p, x, z, yaw, act, speed) {                     // 收拾用：走到 (x, z)，到了就站著做 act
  if (p.mate) { p.mate.mate = null; p.mate = null; }
  p.goal.yaw = yaw; p.goal.act = act; p.haste = speed; p.windup = 0;
  p.sitting = p.mug = false;
  travel(p, x, z, 'haul');
}
function release(p) {                                         // 收拾用：工作做完了，回去過自己的生活
  p.job = p.tool = null;
  if (BUSY[p.state]) backToWork(p);
}
function follow(p, speed, dt) {                               // 沿著路線走，回傳 true = 到了
  if (p.pending) return false;
  if (p.step === 0 && p.t < dt * 2) p.deadline = clock + 3 + p.path.length * 0.5 + 2.2 * pathLength(p) / speed;
  let left = speed * dt;
  while (left > 0 && p.step < p.path.length) {
    const dx = p.path[p.step] - p.x, dz = p.path[p.step + 1] - p.z, d = Math.hypot(dx, dz);
    if (d > 0.02) p.yaw += turn(Math.atan2(dx, dz) - p.yaw) * ease(11, dt);
    if (d <= left) { p.x += dx; p.z += dz; left -= d; p.step += 2; }
    else { p.x += dx / d * left; p.z += dz / d * left; left = 0; }
  }
  p.stride += speed * dt * (speed > 2 ? 3.4 : 4.4);
  return p.step >= p.path.length;
}
function pathLength(p) { let l = 0, x = p.x, z = p.z; for (let i = 0; i < p.path.length; i += 2) { l += Math.hypot(p.path[i] - x, p.path[i + 1] - z); x = p.path[i]; z = p.path[i + 1]; } return l; }
const blockedAhead = p => p.step < p.path.length && !clearLine(p.path[Math.max(0, p.step - 2)], p.path[Math.max(1, p.step - 1)], p.path[p.step], p.path[p.step + 1], p.climb ? FURNITURE : DOOR);
const face = (p, x, z, dt, rate = 9) => { p.yaw += turn(Math.atan2(x - p.x, z - p.z) - p.yaw) * ease(rate, dt); };

function live(p, dt) {
  p.t += dt;
  p.fear = war ? 0 : Math.max(0, p.fear - TUNE.calm * dt);    // 紙屑大戰：沒有人會怕
  const far = Math.hypot(px - p.x, pz - p.z);
  if (p === big) preach(p);
  if (p.answer && clock > p.answer) { p.answer = 0; if (terror < 0.15 && Math.hypot(big.x - p.x, big.z - p.z) < 1.6) say(p, 'reply'); }
  if (p.pal && CALM[p.state] && p.pal.state !== 'work') return stick(p);   // 他一離開位子就跟上
  if (CALM[p.state]) {
    if (terror > 0.25 && far < 2.6) p.fear += dt * 0.8;       // 剛剛在砸東西的人走過來了
    if (p.fear > 0.4) {                                       // 嚇一跳：站起來，看是怎麼回事
      if (p.mate) { p.mate.mate = null; p.mate = null; }
      p.pending = p.sitting = false;
      setState(p, 'alert', rand(0.35, 0.9));
      yell(p, 'scared', 0.6, 0.5);
      return;
    }
  }
  if (BUSY[p.state]) {                                        // 收拾中的人比較大膽：聽到遠處在砸不怕，剛砸完、主角走到面前才跑
    p.fear = Math.min(p.fear, 0.25);
    if (p.pal && p.pal.rag) { p.chatter = 0; return stick(p); }   // 師父被打飛了：掃把一丟就追過去
    const wary = terror > 0.15 || p.job?.kind === 'pelt' || p.job?.kind === 'rage';   // 緊張退了就繼續做事。丟紙屑、發火的一直都會躲
    if (wary && far < p.nerve && !walled(p.x, p.z, px, pz)) { p.fear = 0.5; yell(p, 'scared', 0.6, 0.6); return flee(p); }
  }
  switch (p.state) {
    case 'haul': {
      const there = follow(p, p.haste, dt);
      if (p.lost || p.pending) break;                         // 走不到：cleanup.js 會看到 lost，換地方或換人
      if (there) { arrivals++; setState(p, 'toil'); } else if (clock > p.deadline) travel(p, p.goal.x, p.goal.z, 'haul');
      break;
    }
    case 'toil':
      if (p.goal.act !== 'aim') { p.yaw += turn(p.goal.yaw - p.yaw) * ease(p.goal.act === 'sweep' ? 16 : 7, dt); break; }
      face(p, px, pz, dt);
      if (!p.windup) break;
      if (p.windup <= 0.38 && p.windup + dt > 0.38) throwBall(p);
      p.windup = p.windup + dt > 0.75 ? 0 : p.windup + dt;
      break;
    case 'work': {
      const { chair } = p.seat, moved = chair && !chair.broken ? chair.box.mid : p.seat;
      if (!usable(p.seat)) { if (chair && !chair.broken && chair.awake || p.t < 1) { p.sitting = false; setState(p, 'stumble', 0.6); } else backToWork(p); return; }
      p.sitting = true;
      const back = chair ? 0.02 : 0;
      p.x += (moved.x + Math.sin(p.seat.yaw) * back - p.x) * ease(9, dt); p.z += (moved.z + Math.cos(p.seat.yaw) * back - p.z) * ease(9, dt);
      p.yaw += turn(p.seat.yaw - p.yaw) * ease(9, dt);
      if (p.t > p.until && !p.pal) { p.mug = false; if (!p.duo && Math.random() < 0.3) meet(p); else wander(p); }
      break;
    }
    case 'go': {
      const there = follow(p, TUNE.walk * p.pace, dt);
      if (p.lost || clock > p.deadline && !p.pending) { if (p.lost) { p.goal.act = 'wait'; p.goal.yaw = p.yaw; setState(p, 'idle', 3); } else travel(p, p.goal.x, p.goal.z, 'go'); break; }
      if (!p.pending && there) {
        arrivals++;
        if (p.goal.act === 'work') { if (p.seat && usable(p.seat)) { p.mug = false; setState(p, 'work', rand(18, 55) * (p.duo ? 2.5 : 1)); } else backToWork(p); }
        else setState(p, 'idle', p.goal.time);
      }
      break;
    }
    case 'stick': cling(p, dt); break;
    case 'idle':
      p.yaw += turn(p.goal.yaw - p.yaw) * ease(6, dt);
      if (p.goal.act === 'chat') { p.chatter -= dt; if (!p.mate) p.until = Math.min(p.until, p.t + 1); else if (p.chatter < 0) { p.chatter = rand(5, 10); if (p.mate.state === 'idle') say(p, 'chat'); } }
      if (p.t > p.until) backToWork(p);
      break;
    case 'alert':
      face(p, p.look.x, p.look.z, dt);
      if (p.t < p.until) break;
      if (p.brave && far > 1.8 && Math.random() < 0.75) setState(p, 'angry', rand(6, 12));
      else if (p.hider && far > 2.5) hide(p);
      else flee(p);
      break;
    case 'run': {
      const there = follow(p, TUNE.run * p.pace, dt);
      if (Math.random() < dt * 0.25) yell(p, 'scared', 0.7, 0.6);
      if (p.lost || !p.pending && (there || clock > p.deadline)) {
        if (there) arrivals++;
        if (!p.lost && far < 4 && terror > 0.2) flee(p); else setState(p, 'duck', rand(3, 7));
      }
      break;
    }
    case 'duck':
      face(p, px, pz, dt, 5);
      if (far < 2.3 && terror > 0.15 && p.t > 0.7) { p.fear = Math.max(p.fear, 0.6); flee(p); yell(p, 'scared', 0.7, 0.5); }
      else if (p.t > p.until && p.fear < 0.2) { if (Math.random() < 0.5) say(p, 'back'); backToWork(p); }
      break;
    case 'angry':
      face(p, px, pz, dt);
      p.chatter -= dt;
      if (p.chatter < 0) { p.chatter = rand(3, 6); yell(p, 'angry', 0.6, 0.9); }
      if (far < 1.4 && terror > 0.2 && p.t > 0.8) { if (Math.random() < 0.6) { flee(p); yell(p, 'scared', 0.7, 0.5); } else p.t = 0.2; }
      else if (!war && (p.thrower || p.brave) && p.fear > 0.12 && far > 3 && far < 7 && Math.random() < dt * 0.3 && mayThrow() && !walled(p.x, p.z, px, pz)) { nextThrow = clock + volley.gap; setState(p, 'throw'); }
      else if (p.t > p.until && p.fear < 0.3) { if (Math.random() < 0.4) say(p, 'back'); backToWork(p); }
      break;
    case 'throw':
      face(p, px, pz, dt);
      if (p.t > 0.38 && !p.until) { p.until = 1; throwBall(p); }
      if (p.t > 0.75) { p.fear -= 0.12; setState(p, 'angry', rand(2, 5)); }   // 丟完消一點氣
      break;
    case 'stumble':
      if (p.t > p.until) { p.push.set(0, 0, 0); if (war && p.foe) setState(p, 'idle', 9); else if (p.fear > 0.35) flee(p); else backToWork(p); }   // 參戰的接下來去哪由 paper.js 決定
      break;
    case 'getup':
      if (p.t > (p.pal ? 0.8 : 1.15)) setState(p, 'shake', p.pal ? 0.25 : rand(0.7, 1.2));   // 瘦的急著找人，爬起來就跑
      break;
    case 'shake':
      if (p.t < p.until) break;
      if (p.pal) { p.chatter = 0; stick(p); break; }
      if (war) { if (p.foe) setState(p, 'idle', 9); else backToWork(p); break; }
      p.look.x = px; p.look.z = pz; p.look.until = clock + 2;
      { const r = Math.random();
        if (p.brave ? r < 0.7 : r < 0.25) { p.chatter = 0.3; setState(p, 'angry', rand(5, 9)); }
        else if (r < 0.8) flee(p);
        else { p.fear = 0.1; say(p, 'back'); backToWork(p); } }
      break;
  }
}
function shove(p, dx, dz) {                                   // 站著的人被推：不會被推進牆裡，擋住就往旁邊滑
  if (walls[cellAt(p.x + dx, p.z + dz)] !== WALL) { p.x += dx; p.z += dz; return; }
  const n = Math.hypot(dx, dz), s = walls[cellAt(p.x - dz, p.z + dx)] !== WALL ? 1 : -1;
  if (n && walls[cellAt(p.x - dz * s, p.z + dx * s)] !== WALL) { p.x -= dz * s; p.z += dx * s; }
}
function spread(dt) {                                         // 站著的人互相讓開、讓主角過
  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (p.rag || p.sitting) continue;
    for (let j = i + 1; j < people.length; j++) {
      const o = people[j], dx = o.x - p.x, dz = o.z - p.z;
      if (o.rag || o.sitting || p.duo && o.duo || Math.abs(dx) > 0.5 || Math.abs(dz) > 0.5) continue;
      const d = Math.hypot(dx, dz) || 0.01, k = 1.3 * dt * Math.max(0, 1 - d / 0.5);
      shove(p, -dx / d * k + dz / d * k * 0.3, -dz / d * k); shove(o, dx / d * k, dz / d * k + dx / d * k * 0.3);
    }
    const dx = p.x - px || 0.001, dz = p.z - pz, d = Math.hypot(dx, dz);   // 0.001：剛好疊在主角身上時也要有個方向，不然會算出 NaN，再傳染給旁邊的人
    if (d < 0.5 && py < 0.4 && (p.state !== 'go' && p.state !== 'haul' || Math.hypot(pvx, pvz) > 0.2)) {   // 主角站著不動時，路過的人直接擠過去，才不會在走道上塞成一團
      const v = Math.hypot(pvx, pvz) || 1, side = dx * pvz - dz * pvx > 0 ? 1 : -1, ax = dx / d + pvz / v * side * 1.5, az = dz / d - pvx / v * side * 1.5, k = (0.5 - d) * ease(25, dt) / Math.hypot(ax, az);   // 往旁邊讓，不要一路被推著走
      shove(p, ax * k, az * k);
      if (!war && p.state !== 'stumble' && p.state !== 'getup' && Math.hypot(pvx, pvz) > 0.8) { p.push.set(ax, 0, az).setLength(2.4); p.fear += 0.12; setState(p, 'stumble', 0.5); if (Math.random() < 0.4) yell(p, 'scared', 0.35, 0.5); }
    }
    if (p.hop > 0) {
      const x = p.x + p.push.x * dt, z = p.z + p.push.z * dt;
      if (map[cellAt(x, z)] >= FURNITURE && map[cellAt(p.x, p.z)] < FURNITURE) p.hop = 0; else { p.hop -= dt; shove(p, p.push.x * dt, p.push.z * dt); }   // 旁邊是桌子就不閃進去
    }
    if (p.state === 'stumble') { const k = dt * Math.max(0, 1 - p.t / 0.5); shove(p, p.push.x * k, p.push.z * k); }
  }
}
function kickChairs(p) {                                      // 逃跑時撞開擋路的椅子和小東西
  for (const o of breaking.props) {
    if (o.anchored || o.mass > 12 || o.mass < 0.8) continue;
    const { mid } = o.box, dx = mid.x - p.x, dz = mid.z - p.z;
    if (Math.abs(dx) > 0.5 || Math.abs(dz) > 0.5 || mid.y > 0.7 || o.v.lengthSq() > 4) continue;
    const d = Math.hypot(dx, dz) || 0.01, k = o.mass * 1.6;
    o.body.applyImpulse({ x: (dx / d + Math.sin(p.yaw) * 0.5) * k, y: 0, z: (dz / d + Math.cos(p.yaw) * 0.5) * k }, true);
  }
}

// ---- 紙球：不用物理引擎，自己算拋物線。掉在地上就留著，等人來掃；滿了就拿最舊的來丟 ----
const volley = { gap: 1.5 };                                  // 全部的人合起來，至少隔幾秒才丟一顆。衝分時 cleanup.js 會改短
let nextThrow = 0;
const mayThrow = () => clock > nextThrow;
function lob(p, now) {                                        // 收拾用：叫這個人丟一顆，輪不到就回傳 false。now：不用等輪到
  if (!now && !mayThrow() || p.windup || walled(p.x, p.z, px, pz)) return false;
  nextThrow = clock + volley.gap; p.windup = 0.001;
  return true;
}
let balls = [], ballMesh = null, nextBall = 0;
function makeBalls(count, radius) {
  ballMesh?.removeFromParent();
  balls = Array.from({ length: count }, () => ({ on: false, p: vec(), v: vec(), t: 0, rest: false, by: null, only: false, spent: false, at: 0 }));
  ballMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(radius, 0), new THREE.MeshStandardMaterial({ color: 0xfbfaf5, roughness: 0.95, flatShading: true }), count);
  ballMesh.castShadow = true; ballMesh.frustumCulled = false;
  scene.add(ballMesh);
}
makeBalls(40, 0.075);
// 平常丟得多準。flight：這麼遠要飛幾秒｜lead：瞄主角幾秒後的位置（給距離）｜blur：左右前後最多偏幾公尺｜high：瞄多高。紙屑大戰時用 war.style，每波不一樣
const CASUAL = { flight: far => clamp(far / 7, 0.3, 0.9), lead: () => 0.3, blur: 0.25, high: 1.25 };
function throwBall(p) {
  const { flight, lead, blur, high } = war ? war.style : CASUAL, hand = v1.set(0, -0.25, 0).applyQuaternion(p.wq[FORE]).add(p.at[FORE]);
  if (war) indoors(p, hand);
  const soon = lead(Math.hypot(px - hand.x, pz - hand.z)), dx = px + pvx * soon + rand(-blur, blur) - hand.x, dz = pz + pvz * soon + rand(-blur, blur) - hand.z;
  launch(hand, dx, high - hand.y, dz, flight(Math.hypot(dx, dz)), p);
}
function launch(from, dx, dy, dz, time, by = null) {          // 從 from 丟出去，time 秒後剛好到 (dx, dy, dz) 那麼遠的地方。by：誰丟的，主角是 null
  const b = war ? spareBall() : balls[nextBall++ % balls.length];
  if (!b) return null;
  Object.assign(b, { on: true, rest: false, t: 0, by, only: false, spent: false });
  b.p.copy(from);
  b.v.set(dx / time, dy / time + 7 * time, dz / time);
  return b;
}
function stepBalls(dt) {
  if (war) return stepWarBalls(dt);
  balls.forEach((b, i) => {
    if (!b.on) { m1.makeScale(0, 0, 0); }
    else {
      b.t += dt;
      if (!b.rest) {
        b.v.y -= 14 * dt;
        const x = b.p.x + b.v.x * dt, z = b.p.z + b.v.z * dt;
        if (walls[cellAt(x, z)] === WALL && b.p.y < 6 && walled(b.p.x, b.p.z, x, z)) { b.v.x *= -0.3; b.v.z *= -0.3; }
        b.p.addScaledVector(b.v, dt);
        if (b.v.lengthSq() > 9 && Math.hypot(b.p.x - px, b.p.z - pz) < 0.32 && b.p.y > 0.3 && b.p.y < 1.75) {   // 打中主角：輕輕彈開
          on({ type: 'land', kind: 'paper', fx: [], pos: xyz(b.p), dir: xyz(v1.copy(b.v).normalize()), strength: 0.25, size: { x: 0.15, y: 0.15, z: 0.15 }, color: 0xfbfaf5, mass: 0.1, surface: 'prop', normal: xyz(v1.negate()), hero: true });   // hero：打中的是主角，衝分時倍率會少一格
          b.v.x *= -0.2; b.v.z *= -0.2; b.v.y = 1.5;
        }
        if (b.p.y < 0.07) { b.p.y = 0.07; b.v.y *= -0.35; b.v.x *= 0.6; b.v.z *= 0.6; if (b.v.lengthSq() < 0.3) b.rest = true; }
      }
      m1.makeRotationFromEuler(e1.set(b.rest ? 1 : b.p.x * 9, i, b.rest ? 2 : b.p.z * 9)).setPosition(b.p);
    }
    ballMesh.setMatrixAt(i, m1);
  });
  ballMesh.instanceMatrix.needsUpdate = true;
}

// 紙屑大戰的紙屑：大一點，會被牆、家具、隔板、玻璃擋住，停在地上或桌上。同事丟的打主角，主角丟的打同事
// b.only：只打得到參戰的人｜b.spent：碰過東西了，之後彈到人不算｜b.at：什麼時候停下來的
const WAD = { count: 120, radius: 0.11, clear: 0.08, reach: 0.32, wide: 0.4 }, PAPER = (8 << 16) | 3;   // clear：剛出手幾秒內不會被自己旁邊的桌子擋住｜reach、wide：離主角、同事多近算打中。PAPER：以碎片的身分去撞牆和物件，跟 chaos.js 一樣
const WHITE = new THREE.Color(0xffffff), THEIRS = new THREE.Color(0xffdf6b), way = vec(), face3 = vec();
function spareBall() {                                        // 先用空的，再用躺最久的，不拿還在飛的
  let old = null;
  for (const b of balls) { if (!b.on) return b; if (b.rest && (!old || b.at < old.at)) old = b; }
  return old;
}
function indoors({ x, z }, hand) {                            // 站在玻璃或牆旁邊時，手會伸到另一邊：從身體這一側丟
  Object.assign(beam.origin, { x, y: hand.y, z }); Object.assign(beam.dir, { x: hand.x - x, y: 0, z: hand.z - z });
  const hit = world.castRay(beam, 1.2, true, undefined, PAPER, undefined, undefined, c => { const o = c.parent().userData; return !o || o.anchored; });
  if (hit) { const k = Math.max(0, hit.timeOfImpact - 0.3); hand.x = x + (hand.x - x) * k; hand.z = z + (hand.z - z) * k; }
}
const arcFrom = vec(), arcTo = vec();
function thrown(from, dx, dy, dz, time) {                     // 照 launch() 那樣丟，中間會不會被東西擋住。拋物線切成五段直線來看，快到的時候不看，人坐的椅子不算擋路
  const up = dy / time + 7 * time, end = time * Math.max(0, 1 - 0.4 / Math.hypot(dx, dz));
  arcFrom.copy(from);
  for (let k = 1; k <= 5; k++) {
    const t = end * k / 5, early = end * (k - 1) / 5 < WAD.clear;
    arcTo.set(from.x + dx * t / time, from.y + up * t - 7 * t * t, from.z + dz * t / time);
    if (!sightline(arcFrom, arcTo, o => !early || !o || o.anchored)) return false;
    arcFrom.copy(arcTo);
  }
  return true;
}
function sightline(a, b, test = () => true) {                 // 兩點中間有沒有東西。test 收到擋路的那件（牆是 undefined），回傳 false 就當沒看到
  Object.assign(beam.origin, xyz(a)); beam.dir.x = b.x - a.x; beam.dir.y = b.y - a.y; beam.dir.z = b.z - a.z;
  return !world.castRay(beam, 1, true, undefined, PAPER, undefined, undefined, c => test(c.parent().userData));
}
const passable = (b, o) => o && !o.anchored && (b.t < WAD.clear || b.t > 5 && !breaking.heavy(o));   // 在椅子上彈很久下不來的，就讓它穿過去
function crossing(b, far, x, z, wide, low, high) {            // 這一格走過的線段有沒有碰到站在 (x, z) 的人，回傳走多遠碰到，沒有就是 Infinity
  const dx = x - b.p.x, dz = z - b.p.z, flat = way.x * way.x + way.z * way.z, s = flat ? clamp((dx * way.x + dz * way.z) / flat, 0, far) : 0, y = b.p.y + way.y * s;
  return y > low && y < high && Math.hypot(dx - way.x * s, dz - way.z * s) < wide ? s : Infinity;
}
function tap(b, normal, strength, more) { on({ type: 'land', kind: 'paper', fx: [], pos: xyz(b.p), dir: xyz(way), strength, size: { x: 0.15, y: 0.15, z: 0.15 }, color: 0xfbfaf5, mass: 0.1, surface: 'prop', normal: xyz(normal), ...more }); }
function flyBall(b, dt) {
  b.t += dt; b.v.y -= 14 * dt;
  const speed = b.v.length(), r = WAD.radius;
  way.copy(b.v).divideScalar(speed || 1);
  Object.assign(beam.origin, xyz(b.p)); Object.assign(beam.dir, xyz(way));
  const hit = world.castRayAndGetNormal(beam, speed * dt + r, true, undefined, PAPER, undefined, undefined, c => !passable(b, c.parent().userData)), stuck = hit && face3.copy(hit.normal).lengthSq() < 0.5;   // stuck：一出生就在別的東西裡面
  const far = hit && !stuck ? Math.max(0, hit.timeOfImpact - r) : speed * dt;
  if (!b.spent && speed > 3) {                                // 彈過的、快停下來的不算打中
    let who = null, near = b.by ? crossing(b, far, px, pz, WAD.reach, py, py + war.tall) : Infinity;
    if (!b.by) for (const p of people) {
      if (p.rag || b.only && !p.foe) continue;
      const s = crossing(b, far, p.x, p.z, WAD.wide * p.size, 0, p.at[HEAD].y + 0.4 * p.size);
      if (s < near) { near = s; who = p; }
    }
    if (near < Infinity) {
      b.p.addScaledVector(way, near); b.spent = true;
      tap(b, face3.copy(way).negate(), 0.18);
      war.hit(b, who, xyz(way));
      b.v.x *= -0.2; b.v.z *= -0.2; b.v.y = 1.5;
      return;
    }
  }
  b.p.addScaledVector(way, far);
  if (stuck) { if (!hit.collider.parent().userData) b.v.negate(); }
  else if (hit) {
    const o = hit.collider.parent().userData, up = face3.y > 0.6, wobbly = o && !o.anchored && !breaking.heavy(o), into = b.v.dot(face3);   // wobbly：椅子、螢幕這種會動的，不能停在上面，不然它被推走紙屑就浮在半空
    if (!b.spent) { b.spent = true; war.missed(b, !!o); }
    if (speed > 3) tap(b, face3, Math.min(0.18, speed * 0.014));
    b.v.addScaledVector(face3, -1.35 * Math.min(0, into));     // 往回彈三成五，貼著面的速度剩六成
    b.v.addScaledVector(v2.copy(b.v).addScaledVector(face3, -b.v.dot(face3)), -0.4);
    if (up && wobbly) { b.v.y = Math.max(b.v.y, 1.6); b.v.x += rand(-1.2, 1.2); b.v.z += rand(-1.2, 1.2); }
    else if (up && b.v.lengthSq() < 0.3) { b.rest = true; b.at = clock; b.p.y += r * 0.8 - (hit.timeOfImpact - far) * -way.y; }
  }
  if (b.p.y < r * 0.8) {                                      // 貼著地面飛時角度太平，上面那條射線碰不到地板，在這裡補：要有摩擦、要停下來，不然會一直滑
    if (!b.spent) { b.spent = true; war.missed(b, false); }
    b.p.y = r * 0.8; b.v.y = Math.abs(b.v.y) * 0.3; b.v.x *= 0.6; b.v.z *= 0.6;
    if (b.v.lengthSq() < 0.3) { b.rest = true; b.at = clock; }
  }
  if (b.t > 12) b.on = false;                                  // 卡住了：不要一直占著
}
function stepWarBalls(dt) {
  balls.forEach((b, i) => {
    if (b.on && !b.rest) flyBall(b, dt);
    if (!b.on) m1.makeScale(0, 0, 0);
    else m1.makeRotationFromEuler(e1.set(b.rest ? 1 : b.p.x * 9, i, b.rest ? 2 : b.p.z * 9)).setPosition(b.p);
    ballMesh.setMatrixAt(i, m1);
    ballMesh.setColorAt(i, b.by && !b.rest ? THEIRS : WHITE);  // 同事丟來的、還在飛的是黃的
  });
  ballMesh.instanceMatrix.needsUpdate = ballMesh.instanceColor.needsUpdate = true;
}

function litter(visit) {                                       // 收拾用：地上的紙屑，每顆問一次 visit(x, y, z, 顏色, 大小)，回傳 true 就清掉
  for (const b of balls) if (b.on && b.rest && visit(b.p.x, b.p.y, b.p.z, 0xfbfaf5, 0.12)) b.on = false;
}

// ---- 動作：每個狀態一個目標姿勢，現在的姿勢平滑地追過去；從布偶爬起來也是同一套 ----
const goalOff = vec(), goal = Array.from({ length: BONES }, () => new THREE.Quaternion()), qBend = new THREE.Quaternion(), m1 = new THREE.Matrix4();
const bend = (x, z = 0) => qBend.setFromEuler(e1.set(x, 0, z));
const euler = (bone, x, y, z, order) => goal[bone].setFromEuler(e1.set(x, y, z, order));
const arm = (i, pitch, out, elbow, inward = 0) => { const s = i ? -1 : 1; euler(ARM + i, pitch, 0, s * out, 'ZXY'); euler(FORE + i, elbow, 0, -s * inward, 'ZXY'); };
const leg = (i, pitch, knee, out = 0.03) => { euler(LEG + i, pitch, 0, (i ? -1 : 1) * out, 'ZXY'); euler(SHIN + i, knee, 0, 0, 'ZXY'); };
function pose(p, dt) {
  const t = clock * 1 + p.phase, s = Math.sin(t * 1.7), { state } = p;
  let hip = 0.7, lean = 0.02, sway = 0, nod = 0.05, look = 0, tilt = 0, fwd = 0, twist = 0, rate = 11;
  if (clock < p.look.until || state === 'angry' || state === 'duck') {   // 轉頭看聲音來源
    const x = clock < p.look.until ? p.look.x : px, z = clock < p.look.until ? p.look.z : pz;
    look = clamp(turn(Math.atan2(x - p.x, z - p.z) - p.yaw), -1.2, 1.2);
  }
  arm(0, 0.02 + s * 0.03, 0.09, -0.12); arm(1, 0.02 - s * 0.03, 0.09, -0.12); leg(0, 0, 0.02); leg(1, 0, 0.02);
  if (p.sitting) {
    hip = 0.565; lean = 0.1; nod = 0.14; fwd = -0.05;
    const busy = Math.sin(t * 0.7) > -0.6;                    // 打字，偶爾停下來想一下
    arm(0, -0.75, -0.02, -0.85 + (busy ? Math.sin(t * 19) * 0.1 : 0)); arm(1, busy ? -0.75 : -1.6, -0.02, busy ? -0.85 + Math.sin(t * 23 + 1) * 0.1 : -1.9);
    leg(0, -1.55, 1.5); leg(1, -1.55, 1.5);
  } else if ((state === 'go' || state === 'run' || state === 'haul') && !p.pending || state === 'stick' && p.v > 0.3) {
    const w = p.stride, c = Math.sin(w), run = state === 'run' || state === 'haul' && p.panic || state === 'stick' && p.v > 2, k = run ? 0.95 : state === 'haul' && p.haste > 2 ? 0.7 : 0.5;
    rate = 28; lean = run ? 0.22 : 0.05; hip = 0.68 + Math.abs(Math.cos(w)) * (run ? 0.09 : 0.025);
    leg(0, c * k - lean, 0.1 + Math.max(0, Math.cos(w)) * k); leg(1, -c * k - lean, 0.1 + Math.max(0, -Math.cos(w)) * k);
    if (run && p.pal) { arm(0, -1.5 + c * 0.2, -0.05, -0.15); arm(1, -1.5 - c * 0.2, -0.05, -0.15); nod = -0.05; }   // 伸手追過去
    else if (run) { arm(0, -2.6 + Math.sin(w * 1.3) * 0.5, 0.35 + Math.cos(w * 1.7) * 0.3, -0.4); arm(1, -2.6 - Math.sin(w * 1.4) * 0.5, 0.35 + Math.sin(w * 1.6) * 0.3, -0.4); nod = -0.1; sway = c * 0.08; }   // 舉手亂揮
    else { arm(0, -c * 0.45, 0.07, -0.25); arm(1, c * 0.45, 0.07, -0.25); }
  } else if (state === 'idle') {
    const { act } = p.goal, talk = act === 'chat' && Math.sin(t * 0.9 + (p.mate && p.mate.id > p.id ? Math.PI : 0)) > 0;
    if (act === 'copy') { arm(0, -0.9 + s * 0.1, 0, -0.5); arm(1, -0.9 + Math.sin(t * 5) * 0.12, 0, -0.5); nod = 0.35; lean = 0.08; }
    if (act === 'phone') { arm(0, -1.0, 0.25, -2.1); tilt = 0.12; sway = s * 0.03; }
    if (act === 'think') { arm(0, -0.9, 0.05, -2.1); arm(1, -0.55, -0.1, -1.5, 0.6); tilt = s * 0.1; }
    if (act === 'chat') { nod = talk ? Math.sin(t * 6) * 0.08 : 0.05; if (talk) arm(0, -0.8 + Math.sin(t * 4) * 0.35, 0.2, -1.1); }
  } else if (state === 'stick' && (p.pal.rag || p.pal.state === 'getup')) {   // 蹲在他旁邊搖他
    const c = Math.sin(t * 9) * 0.18;
    hip = 0.34; lean = 0.45; nod = 0.3; leg(0, -2.1, 2.4, 0.1); leg(1, -1.6, 2.3, 0.1); arm(0, -1.1 + c, 0, -0.3); arm(1, -1.1 - c, 0, -0.3);
  } else if (state === 'alert') { hip = 0.7 + Math.max(0, Math.sin(Math.min(1, p.t / 0.28) * Math.PI)) * 0.16; rate = 22; arm(0, -1.1, 0.7, -1.4); arm(1, -1.1, 0.7, -1.4); lean = -0.12; }   // 跳起來
  else if (state === 'duck' || state === 'stick' && p.pal.state === 'duck' || p.pending && p.fear > 0.3) {   // 蹲著抱頭，每隔幾秒探頭看一下
    const peek = p.t > 1.2 && (p.t + p.phase) % 3.4 > 2.3;
    hip = peek ? 0.48 : 0.27; lean = peek ? 0.12 : 0.55; nod = peek ? -0.12 : 0.3;
    if (peek) { leg(0, -1.35 - lean, 1.75); leg(1, -1.35 - lean, 1.75); arm(0, -0.7, 0.2, -1.4); arm(1, -0.7, 0.2, -1.4); }
    else { leg(0, -2 - lean * 0.4, 2.45, 0.15); leg(1, -2 - lean * 0.4, 2.45, 0.15); arm(0, -2.3, 0.15, -1.9 + Math.sin(t * 30) * 0.05); arm(1, -2.3, 0.15, -1.9 + Math.sin(t * 31) * 0.05); look = 0; }
  } else if (state === 'toil' && p.goal.act === 'sweep') {    // 掃地：整個人跟著掃把左右擺
    const c = Math.sin(t * 8.5);
    rate = 20; lean = 0.26; nod = 0.3; twist = c * 0.4;
    arm(0, -0.55 + c * 0.12, -0.05, -0.75); arm(1, -0.7 - c * 0.12, -0.2, -0.95, 0.55); leg(0, -0.2, 0.15, 0.12); leg(1, 0.12, 0.1, 0.12);
  } else if (state === 'toil' && p.goal.act === 'tidy') {     // 扶正：兩手一直往上抬
    const c = Math.sin(t * 13);
    rate = 22; lean = 0.18 + c * 0.1; nod = 0.1; arm(0, -1.35 + c * 0.55, 0.1, -0.35); arm(1, -1.35 + c * 0.55, 0.1, -0.35);
  } else if (state === 'toil' && p.goal.act === 'unpack') {   // 蹲在箱子前，兩手輪流往外丟
    const c = Math.sin(t * 15);
    rate = 24; hip = 0.42; lean = 0.42; nod = 0.12; leg(0, -1.85, 2.2, 0.16); leg(1, -1.45, 2.1, 0.16);
    arm(0, -1.5 + c * 0.95, 0.1, -0.4); arm(1, -1.5 - c * 0.95, 0.1, -0.4);
  } else if (state === 'toil' && p.goal.act === 'aim') {      // 丟紙屑：手上捏一團，等時機
    if (p.windup) { rate = 24; const k = p.windup < 0.3; arm(0, k ? -2.9 : -0.8, 0.15, k ? -1.3 : -0.1); arm(1, k ? -1.2 : 0.3, 0.3, -0.3); lean = k ? -0.15 : 0.25; leg(1, k ? 0 : 0.35, 0.1); }
    else if (p.low) { hip = 0.3; lean = 0.32; nod = -0.05; leg(0, -2.1, 2.45, 0.15); leg(1, -1.75, 2.35, 0.15); arm(0, -1.1 + Math.sin(t * 9) * 0.12, 0.05, -1.7, 0.4); arm(1, -0.9, 0.05, -1.7, 0.4); }   // 蹲在桌子後面捏紙團
    else { arm(0, -1.1 + Math.sin(t * 9) * 0.12, 0.05, -1.7, 0.4); arm(1, -1.1 - Math.sin(t * 9) * 0.12, 0.05, -1.7, 0.4); hip = 0.66; lean = 0.12; tilt = Math.sin(t * 5) * 0.05; }
  } else if (state === 'angry' || state === 'toil' && p.goal.act === 'boss') {   // 插腰，偶爾伸手指人
    const point = Math.sin(t * 1.1) > 0.35;
    lean = -0.05; look *= 0.5; sway = Math.sin(t * 2.4) * 0.03; tilt = Math.sin(t * 5) * 0.05;
    arm(0, 0.25, 0.85, 0, 1.75);
    if (point) arm(1, -1.45 + Math.sin(t * 11) * 0.14, 0.05, -0.15); else arm(1, 0.25, 0.85, 0, 1.75);
  } else if (state === 'throw') { rate = 24; const k = p.t < 0.3; arm(0, k ? -2.9 : -0.8, 0.15, k ? -1.3 : -0.1); arm(1, k ? -1.2 : 0.3, 0.3, -0.3); lean = k ? -0.15 : 0.25; leg(1, k ? 0 : 0.35, 0.1); }
  else if (state === 'stumble') { rate = 18; const c = Math.sin(p.t * 24); sway = c * 0.18; lean = -0.15; arm(0, -0.4 + c * 0.7, 1.4, -0.3); arm(1, -0.4 - c * 0.7, 1.4, -0.3); leg(0, c * 0.4, 0.2); leg(1, -c * 0.4, 0.2); }
  else if (state === 'getup') {                               // 先撐成蹲姿，再站直
    if (p.t < 0.55) { rate = 7; hip = 0.3; lean = 0.9; nod = 0.2; leg(0, -2.2, 2.4, 0.12); leg(1, -1.7, 2.3, 0.12); arm(0, -1.2, 0.15, -0.1); arm(1, -1.2, 0.15, -0.1); }
    else { rate = 7.5; lean = 0.12; nod = 0.25; }
  } else if (state === 'shake') { rate = 20; look = Math.sin(p.t * 27) * 0.55 * Math.max(0, 1 - p.t * 1.1); sway = Math.sin(p.t * 6) * 0.07; arm(0, -2.2, 0.25, -2.0); }   // 扶著頭甩一甩
  if (p.pal && !p.pal.rag && Math.hypot(p.pal.x - p.x, p.pal.z - p.z) < 0.95 && (p.sitting || state === 'stick' && p.v < 0.3)) {   // 靠在他身上，站著就勾著他的手
    const s = (p.pal.x - p.x) * Math.cos(p.yaw) - (p.pal.z - p.z) * Math.sin(p.yaw) < 0 ? -1 : 1;
    sway = -s * (p.sitting ? 0.12 : 0.13); tilt = -s * 0.28;
    if (!p.sitting && p.pal.state !== 'duck') arm(s > 0 ? 0 : 1, -0.55, 0.45, -1.1);
  }
  if (p.mug && !p.sitting && state !== 'run') arm(1, state === 'idle' && Math.sin(t * 0.8) > 0.75 ? -1.35 : -0.55, 0, state === 'idle' && Math.sin(t * 0.8) > 0.75 ? -1.75 : -1.1);
  if (p.tool === 'box') { arm(0, -0.95, -0.03, -0.5); arm(1, -0.95, -0.03, -0.5); if (state === 'haul') lean = -0.06; }   // 抱著紙箱，身體往後仰
  else if (p.tool === 'broom' && state === 'haul') { arm(0, -0.15, 0.05, -1.1); arm(1, -0.6, -0.15, -1.1, 0.55); }           // 掃把提在身前，剛好離地
  if (p.hop > 0) { rate = 26; sway = (p.push.x * Math.cos(p.yaw) - p.push.z * Math.sin(p.yaw) > 0 ? -1 : 1) * 0.42; hip -= 0.06; }   // 側閃：身體往旁邊倒
  goal[TORSO].setFromEuler(e1.set(lean, p.yaw + twist, sway, 'YXZ'));
  euler(HEAD, nod - lean * 0.6, look, tilt, 'YXZ');
  if (p.climb && (state === 'go' || state === 'run' || state === 'haul' || state === 'stick') && map[cellAt(p.x, p.z)] === FURNITURE) hip += 0.5;   // 翻過家具
  goalOff.set(Math.sin(p.yaw) * fwd, hip * p.size, Math.cos(p.yaw) * fwd);
  const k = ease(rate, dt);
  p.off.lerp(goalOff, k);
  for (let i = 0; i < BONES; i++) p.q[i].slerp(goal[i], k);
}
function skeleton(p) {                                        // 從姿勢算出每一節的位置和角度
  p.at[0].set(p.x + p.off.x, p.off.y, p.z + p.off.z); p.wq[0].copy(p.q[0]);
  for (let i = 1; i < BONES; i++) {
    const a = PARENT[i];
    p.at[i].copy(p.joint[i]).multiplyScalar(p.size).applyQuaternion(p.wq[a]).add(p.at[a]);
    p.wq[i].multiplyQuaternions(p.wq[a], p.q[i]);
  }
}
const boneM = Array.from({ length: BONES }, () => new THREE.Matrix4()), HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0), squash = new THREE.Matrix4();
function draw() {
  let who = null;
  for (let i = 0; i < cubes.length; i++) {
    const { p, bone, mug, tool, local } = cubes[i];
    if (p !== who) {
      who = p;
      for (let b = 0; b < BONES; b++) boneM[b].compose(p.at[b], p.wq[b], v1.setScalar(p.size));
      if (p.flat !== 1) {                                     // 整個人對著地板壓扁，順便變胖
        const wide = 1 / Math.sqrt(p.flat);
        squash.makeScale(wide, p.flat, wide).setPosition(p.x * (1 - wide), 0, p.z * (1 - wide));
        for (const m of boneM) m.premultiply(squash);
      }
    }
    (mug && !p.mug || tool && tool !== p.tool ? HIDDEN : m1.multiplyMatrices(boneM[bone], local)).toArray(crowd.instanceMatrix.array, i * 16);
  }
  crowd.instanceMatrix.needsUpdate = true;
}

// ---- 頭上的星星 ----
const STARS = 4, starShape = new THREE.Shape(Array.from({ length: 10 }, (_, i) => new THREE.Vector2(Math.sin(i * Math.PI / 5), Math.cos(i * Math.PI / 5)).multiplyScalar(i % 2 ? 0.045 : 0.1)));
const starMesh = new THREE.InstancedMesh(new THREE.ExtrudeGeometry(starShape, { depth: 0.03, bevelEnabled: false }).translate(0, 0, -0.015), new THREE.MeshBasicMaterial({ color: 0xffd23c }), people.length * STARS);
starMesh.frustumCulled = false;
scene.add(starMesh);
function drawStars(dt) {
  let n = 0;
  for (const p of people) {
    const dizzy = p.state === 'down' || p.state === 'getup' || p.state === 'shake' && p.t < 0.4;
    p.stars = clamp(p.stars + (dizzy ? 4 : -5) * dt);
    if (!p.stars) continue;
    v1.set(0, 0.16 * p.size, 0).applyQuaternion(p.wq[HEAD]).add(p.at[HEAD]);
    for (let i = 0; i < STARS; i++) {
      const a = clock * 4.5 + i * Math.PI * 2 / STARS;
      m1.makeRotationY(a * 1.6).scale(v2.setScalar(p.stars * 1.15)).setPosition(v1.x + Math.sin(a) * 0.34, v1.y + 0.36 + Math.sin(a * 2) * 0.05, v1.z + Math.cos(a) * 0.34);
      starMesh.setMatrixAt(n++, m1);
    }
  }
  starMesh.count = n; starMesh.visible = n > 0;
  if (n) starMesh.instanceMatrix.needsUpdate = true;
}
function stepDoors(dt, fighting) {
  for (const d of doors) {
    if (!d.rec.anchored || d.rec.broken || d.rec.locked) continue;   // 被打過的門就歸 breaking.js 管，鎖住的不開
    const { home, mesh } = d.rec;
    let near = !!war;                                         // 紙屑大戰：裡面的門一直開著，不然紙屑過不去
    for (const p of people) if (!p.rag && (p.state === 'go' || p.state === 'run' || p.state === 'haul' || p.state === 'stick') && Math.hypot(p.x - home.x, p.z - home.z) < 0.95) near = true;
    if ((d.open > 0.01 || !fighting) && Math.hypot(px - home.x, pz - home.z) < TUNE.door) near = true;   // 主角走近也會開。正在揮或蓄力時不開，才打得爛；已經開著的不用關
    if (!near && d.open < 0.001) continue;
    d.open += ((near ? 1 : 0) - d.open) * ease(near ? 14 : 5, dt);
    if (d.open < 0.001) d.open = 0;
    q1.setFromAxisAngle(UP, d.open * 1.45);
    mesh.quaternion.copy(d.q).premultiply(q1);
    v1.copy(d.axis).multiplyScalar(d.half);
    mesh.position.copy(home).sub(v1).add(v1.applyQuaternion(q1));
  }
}

// ---- 每一格。player 是主角的剛體，fighting 是主角正在出手。要在 breaking.step() 之後呼叫 ----
let turnTo = 0, frame = 0;
const drops = [];                                             // 這一格掉在地上的掃把和紙箱，cleanup.js 會拿走
const NEXT = { x: 0, y: 0, z: 0 };
function step(dt, player, fighting = false) {
  clock += dt; frame++;
  const at = player.translation();
  pvx = clamp((at.x - px) / dt, -6, 6); pvz = clamp((at.z - pz) / dt, -6, 6); px = at.x; py = at.y; pz = at.z;
  terror = Math.max(0, terror - TUNE.settle * dt);
  if (dirty && clock > nextMap || clock > nextMap + 2) { refresh(); nextMap = clock + 0.7; }
  flyingThings();
  for (const p of people) { if (p.rag) tumble(p, dt); else live(p, dt); }
  spread(dt);
  for (const p of people) {                                   // 被打飛、嚇跑、去追師父：手上的東西掉了
    if (!p.tool || BUSY[p.state]) continue;
    const v = p.rag ? p.rag.parts[0].v : v1.set(0, 0, 0);
    drops.push({ tool: p.tool, hit: !!p.rag, x: p.at[TORSO].x + Math.sin(p.yaw) * 0.35, y: p.at[TORSO].y + 0.1, z: p.at[TORSO].z + Math.cos(p.yaw) * 0.35, yaw: p.yaw, v: xyz(v) });
    p.tool = null;
  }
  for (let n = 0; n < people.length; n++) {                   // 每格最多找一條路
    const p = people[turnTo++ % people.length];
    if (!p.pending || p.rag) continue;
    p.lost = !findPath(p, p.goal.x, p.goal.z); p.pending = false; p.t = 0;
    break;
  }
  const one = people[frame % people.length];                  // 每格輪一個人檢查
  if (!one.rag) {
    if (one.state === 'run' || one.state === 'stick' && one.v > 2) kickChairs(one);
    if ((one.state === 'go' || one.state === 'run' || one.state === 'haul') && !one.pending && blockedAhead(one)) one.pending = true;   // 路被擋住，重找
    if (walls[cellAt(one.x, one.z)] === WALL && !one.sitting) { const i = nearFree(one.x, one.z); if (i >= 0) { one.x += (cellX(i) - one.x) * 0.3; one.z += (cellZ(i) - one.z) * 0.3; } }
  }
  for (const p of people) {
    if (p.flat !== 1) spring(p, dt);
    if (!p.rag) { pose(p, dt); NEXT.x = p.x; NEXT.z = p.z; p.body.setNextKinematicTranslation(NEXT); }
    skeleton(p);
  }
  draw(); drawStars(dt); stepBalls(dt); stepBubbles(dt); stepDoors(dt, fighting);
}

// ---- 開場：大部分坐著，有人在茶水間、影印、聊天 ----
for (let i = desks.length - 1; i > 0; i--) { const j = Math.floor(srnd() * (i + 1)); [desks[i], desks[j]] = [desks[j], desks[i]]; }
desks.sort((a, b) => (a.who === 'guest') - (b.who === 'guest'));   // 另一間的椅子平常沒人坐，自己的椅子壞了才會去
for (const p of [slim, big]) { const i = desks.findIndex(s => s.who === p.build.who); if (i >= 0) desks.unshift(...desks.splice(i, 1)); }   // 這兩個位子排到最前面
if (throne) { desks.push(desks[DENNIS + 2]); desks[DENNIS + 2] = throne; }   // 下面第 i 個人拿第 i + 2 個位子
people.forEach((p, i) => {
  i = p.duo ? i - 14 : i + 2;
  if (desks[i]) { p.seat = desks[i]; desks[i].owner = p; }
  const put = (x, z, yaw, act, time) => { p.x = x; p.z = z; p.yaw = yaw; Object.assign(p.goal, { x, z, yaw, act, time }); setState(p, 'idle', time); };
  i = p.id;
  if (p.duo && p.seat) { p.x = p.seat.x; p.z = p.seat.z; p.yaw = p.seat.yaw; p.sitting = true; setState(p, 'work', 60 + srnd() * 60); }
  else if (i === 12 || i === 13) { const [x, z] = CORNERS[0], s = i === 12 ? 1 : -1; put(x + 0.42 * s, z, -s * Math.PI / 2, 'chat', 30); p.mug = i === 12; p.mate = people[25 - i]; }
  else if (i >= 9 || !p.seat) { const spot = SPOTS[[0, 14, 15][i - 9] ?? i % SPOTS.length]; put(...spot, 10 + srnd() * 20); p.mug = spot[3] === 'drink'; }
  else { p.x = p.seat.x; p.z = p.seat.z; p.yaw = p.seat.yaw; p.sitting = true; setState(p, 'work', 15 + srnd() * 50); }
  p.body.setTranslation({ x: p.x, y: 0, z: p.z }, true);
  pose(p, 1); skeleton(p);
});
draw(); drawStars(0); stepBalls(0);

// ---- 紙屑大戰：戰場是整個主辦公室。每間辦公室只叫一次；離開這個玩法會換一間新的，所以不用寫還原 ----
// rules 是 paper.js 給的：style 同事丟得多準（見 CASUAL）、tall 主角現在多高、hit(b, 誰) 打中人（主角是 null）、missed(b, 是不是被家具擋住)。hit 還會收到飛的方向
function place(p, x, z) {                                     // 直接放到那裡
  if (p.rag) dropRagdoll(p);
  if (p.mate) { p.mate.mate = null; p.mate = null; }
  p.x = x; p.z = z; p.sitting = p.mug = p.pending = p.lost = false; p.path.length = p.step = p.windup = 0; p.off.set(0, 0.7, 0);
  Object.assign(p.goal, { x, z, act: 'wait' });
  p.body.setTranslation({ x, y: 0, z }, true);
  setState(p, 'idle', rand(2, 6));
}
function enclose(rules, { x, z }) {                           // (x, z)：主角在哪
  war = rules; px = x; pz = z;
  makeBalls(WAD.count, WAD.radius);
  for (const { rec, q } of doors.map(d => (d.rec.exit && (d.open = 0), d))) {
    if (rec.exit) { rec.mesh.position.copy(rec.home); rec.mesh.quaternion.copy(q); rec.locked = true; }   // 門可能剛好開著：先放回門框再鎖，不然永遠停在開著的位置
    else if (!rec.locked) for (let i = 0; i < rec.body.numColliders(); i++) rec.body.collider(i).setEnabled(false);   // 裡面的門一直開著，看不見的門板不要擋到紙屑和倒地的人
  }
  refresh();
  const zone = new Uint8Array(N), was = inside.slice(), near = (x, z) => { const i = nearFree(x, z); return i >= 0 && !!zone[i]; };
  flood(nearFree(x, z), map, N, i => { zone[i] = 1; });       // 從主角腳下走得到的地方。隔屏和玻璃底下不算
  const outside = people.filter(p => !near(p.x, p.z)), lost = people.filter(p => p.state === 'go' && !near(p.goal.x, p.goal.z)), keep = (list, test) => list.splice(0, list.length, ...list.filter(test));
  keep(SPOTS, s => near(s[0], s[1])); keep(CORNERS, s => near(s[0], s[1])); keep(desks, s => near(s.x, s.z));
  for (let i = 0; i < N; i++) { inside[i] = zone[i]; if (!zone[i]) { walls[i] = WALL; reached[i] = 0; } }
  for (let n = 0; n < 2; n++) for (let i = W + 1, seen = inside.slice(); i < N - W - 1; i++) {   // 牆邊、隔屏底下還算在裡面，倒在那裡的人才不會被當成跑出去
    if (seen[i] && (!n || was[i] === 1)) for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) if (!inside[j]) inside[j] = 2;
  }
  refresh();
  for (const p of people) if (p.seat && !desks.includes(p.seat)) { p.seat.owner = null; p.seat = null; }
  for (const p of outside) {                                  // 在另一間、走道上的人搬進來，離主角遠一點
    let c = cellAt(LOBBY[0], LOBBY[1]);
    for (let n = 0; n < 80; n++) { c = open[Math.random() * openCount | 0]; if (Math.hypot(cellX(c) - x, cellZ(c) - z) > 4 && !taken(cellX(c), cellZ(c), p)) break; }
    place(p, cellX(c), cellZ(c));
  }
  for (const p of lost) if (!outside.includes(p)) backToWork(p);
}
function flinch(p, x, z, time) {                              // 被丟中沒倒：往 (x, z) 晃幾步，正要丟的那顆丟不出來
  p.push.set(x, 0, z).setLength(1.4); p.sitting = p.mug = p.pending = false; p.windup = 0;
  setState(p, 'stumble', time);
}
function dodge(p, x, z) { p.push.set(x, 0, z).setLength(2.6); p.hop = 0.3; }   // 紙屑飛過來：往 (x, z) 閃一步，手上的事照做
function cover(x, z, tx, tz) { const d = Math.hypot(tx - x, tz - z) || 1; return map[cellAt(x + (tx - x) / d * 0.55, z + (tz - z) / d * 0.55)] === FURNITURE; }   // 站在 (x, z)，朝 (tx, tz) 那邊有沒有貼著桌子、櫃子
function floor(p, vx, vy, vz) { p.ko = true; p.hop = 0; knock(p, vx, vy, vz, rand(4, 8)); }   // 倒地，躺到 rise()
function rise() { for (const p of people) if (p.ko) { p.ko = false; if (p.rag && p.state === 'down') p.until = p.t + rand(0, 0.5); } }   // 還在飛的，落地之後自己會站起來

// ---- 給 weapons.js 用：抓起來、噴滅火器 ----
// 抓著的時候是布偶：身體拉到主角頭上橫躺，手腳自己甩
// seek：面前 reach 公尺內最近的一個，cone 是最多偏多少（cos），side 越大越偏好正前方，keep 是上次挑的（差不多近就不換），low 是躺著的要排多後面，sees 是另外要通過的檢查。aimed：sight 這條線（從鏡頭穿過準星）指著的那一個
function seek({ origin, facing, reach, cone = 0.4, side = 0, keep = null, low = 0, sees = () => true }) {
  let p = null, near = Infinity;
  for (const o of people) {
    const dx = o.x - origin.x, dz = o.z - origin.z, d = Math.hypot(dx, dz), score = d + side * Math.abs(dx * facing.z - dz * facing.x) - (o === keep ? 0.5 : 0) + (o.rag ? low : 0);
    if (d < reach && score < near && dx * facing.x + dz * facing.z > d * cone && o.state !== 'held' && !walled(origin.x, origin.z, o.x, o.z) && sees(o)) { near = score; p = o; }
  }
  return p;
}
function aimed({ sight: { origin: o, direction: d }, origin, reach, sees = () => true }) {
  let who = null, near = Infinity;
  const touch = (x, y, z, r) => {                             // 線有沒有穿過這顆球，回傳多遠
    const t = (x - o.x) * d.x + (y - o.y) * d.y + (z - o.z) * d.z;
    return Math.hypot(o.x + d.x * t - x, o.y + d.y * t - y, o.z + d.z * t - z) < r ? t - r : Infinity;
  };
  for (const p of people) {
    if (Math.hypot(p.x - origin.x, p.z - origin.z) > reach || !sees(p)) continue;
    let t = Infinity;
    if (p.rag) for (const { body } of p.rag.parts) { const c = body.translation(); t = Math.min(t, touch(c.x, c.y, c.z, 0.2)); }
    else for (let y = 0.15, top = p.at[HEAD].y + 0.2; y < top; y += 0.2) t = Math.min(t, touch(p.x, y, p.z, 0.27));
    if (t < near && !walled(origin.x, origin.z, p.x, p.z)) { near = t; who = p; }
  }
  return who && { who, t: near };
}
function grab({ origin, facing, reach, who }) {               // who：指定抓誰，沒給就抓面前最近的
  const p = who ?? seek({ origin, facing, reach });
  if (!p) return null;
  knock(p, 0, 1, 0, 0);
  setState(p, 'held');
  yell(p, 'scared', 0.9, 0.9);
  return {
    mass: TUNE.mass,
    get held() { return p.state === 'held' && !!p.rag; },
    carry(x, y, z, yaw, sway, k, dt) {
      const { body } = p.rag.parts[0], t = body.translation(), pull = (0.25 + 0.75 * k) * 14;
      v1.set(x - t.x, y + 0.12 - t.y, z - t.z).multiplyScalar(pull).clampLength(0, 12);
      body.setLinvel(xyz(v1), true);
      q1.setFromEuler(e1.set(-Math.PI / 2 + sway * 2, yaw + Math.PI / 2, sway * 3, 'YXZ')).multiply(q2.copy(body.rotation()).invert());   // 還差多少角度
      const s = (q1.w < 0 ? -2 : 2) * 10;
      body.setAngvel({ x: q1.x * s, y: q1.y * s, z: q1.z * s }, true);
      p.rag.t = p.rag.still = 0; p.fear = 1;
    },
    throw(v) { knock(p, v.x, Math.max(v.y, 1.5), v.z, rand(4, 8)); yell(p, 'hurt', 1, 0.9); },
  };
}
function spray({ origin, facing, range, angle, speed, blocked }) {
  for (const p of people) {
    const dx = p.x - origin.x, dz = p.z - origin.z, d = Math.hypot(dx, dz) || 1;
    if (d > range || dx * facing.x + dz * facing.z < d * Math.cos(angle) || p.state === 'held' || blocked(p, { x: p.x, y: 0.9, z: p.z })) continue;
    if (p.rag) { for (const { body } of p.rag.parts) { const u = body.linvel(); if (u.x * facing.x + u.z * facing.z < 5) body.setLinvel({ x: u.x + dx / d * speed, y: u.y + 0.3, z: u.z + dz / d * speed }, true); } continue; }
    p.push.set(dx, 0, dz).setLength(3); p.fear = Math.min(1, p.fear + 0.2); p.sitting = false;
    if (p.state !== 'stumble') yell(p, 'scared', 0.5, 0.35);
    setState(p, 'stumble', 0.5);
  }
}

return {
  list: people, strike, stomp, seek, aimed, grab, spray, step, react, TUNE,
  // 收拾（cleanup.js）用的
  big, slim, drops, volley, send, release, lob, say, yell, litter, walled, taken, wander,
  calm: p => !!CALM[p.state], busy: p => !!BUSY[p.state],
  // 紙屑大戰（paper.js）用的
  enclose, place, flinch, dodge, cover, floor, rise, launch, thrown, sightline, indoors, emit, open: () => open.subarray(0, openCount),
  refresh() { dirty = true; },                                // 家具放回去了，路線圖要重算
  // 地圖：一格多大、格子編號和座標互換、牆、開場時的地圖、走得到的格子
  grid: { CELL, W, D, N, cellAt, cellX, cellZ, walls, planned, reached, WALL },
  isDoor: o => o.anchored && isDoor.has(o),                   // 還好好裝著的門。打下來之後就只是一塊板子
  stats() {
    const states = {};
    let bodies = people.length, joints = 0;
    for (const p of people) { states[p.state] = (states[p.state] ?? 0) + 1; if (p.rag) { bodies += p.rag.parts.length; joints += p.rag.joints.length; } }
    return { people: people.length, states, ragdolls: joints / 5, bodies, joints, bubbles: bubbles.filter(b => b.p).length, balls: balls.filter(b => b.on).length, textures: textures.size, knocks, stomps, arrivals, flights, searches, lost };
  },
};
}
