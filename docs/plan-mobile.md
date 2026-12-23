# 實作文件：手機版

2026-12-23 討論定案。給接手實作的模型看，看完這份和 `README.md` 就能動工。
自動攻擊、衝分、同事收拾都做完了，使用者也試玩過，所以現在可以做這份。

## 要做什麼

同一個 `game.html`，手機打開就能玩：左手滑動走路，右手點一下跳起來砸，其他的人物自己來。
做好之後會更新到 <https://wemee.github.io/office-smash/>，同事點網址就能玩。

### 使用者決定的（不要改）

- 手機**只有自動攻擊**，不提供手動。玩法有發洩和衝分，預設衝分。主角可以選男女。
- 橫式。手機直著拿時，**遊戲自己轉 90 度畫**，不要叫使用者去轉手機或解除直向鎖定。
- 手機太慢（每秒低於 30 格）時，**衝分的倒數跟著變慢**。
- 放在 GitHub Pages，網址公開，不加登入。
- 試玩的手機是 **iPhone 13**（390×844 點、3 倍解析度、60 Hz、有瀏海）。

### 提案（試玩後可能調整）

其餘的排版、數字和畫質。數字放在 `game.html` 開頭的 `TUNE.phone`，方便調。

## 分兩步，第一步做完要停下來給使用者用 iPhone 試

1. **能走能打，並顯示每秒幾格**：下面的 1～6。手機效能還沒測過，是最大的未知數，要先拿到數字。
2. **照數字調畫質，再收尾**：下面的 7～9。

---

## 第一步

### 1. 判斷手機

- `game.html` 已經有 `phone = matchMedia('(pointer: coarse)').matches`。再加一個：網址帶 `?phone` 也算手機，這樣在電腦上就能測。
- 手機時 `hands` 一律是 `auto`，不管 `office-hands` 存了什麼，也不要改寫它。
- `<body>` 加上 `phone` 這個 class，手機的樣式都掛在它下面，電腦版的畫面才不會變。

### 2. 直著拿時轉 90 度

`phone && innerHeight > innerWidth` 時，整個 `body` 用 CSS 轉 90 度，`body` 加上 `turned`。

- 遊戲的寬高改由一個 `view = { w, h, turned }` 提供，直著拿時 `w = innerHeight`、`h = innerWidth`。`game.html` 裡所有用到 `innerWidth`／`innerHeight` 的地方都改用它：`resize()`、`rush` 的 `project()`、準星的初始位置和 `moveCross()`。
- CSS：`position: fixed; left: 0; top: 0; width: var(--w); height: var(--h); transform-origin: 0 0; transform: translateX(var(--h)) rotate(90deg)`。`--w`、`--h` 是遊戲的寬高，由 `resize()` 寫入。
- 觸控座標換成遊戲座標：直著拿時 `x = clientY`、`y = innerWidth - clientX`。只寫一個函式，搖桿和左右半邊的判斷都用它。
- 避開瀏海的四個距離也要跟著換（`viewport` 要加 `viewport-fit=cover`）：

  | 遊戲的 | 橫著拿 | 直著拿（轉過的） |
  | --- | --- | --- |
  | 左 | `safe-area-inset-left` | `safe-area-inset-top` |
  | 右 | `safe-area-inset-right` | `safe-area-inset-bottom` |
  | 上 | `safe-area-inset-top` | `safe-area-inset-right` |
  | 下 | `safe-area-inset-bottom` | `safe-area-inset-left` |

- **`vw`、`vh`、`@media (max-height)` 看的是真的螢幕，轉了之後會錯**。會中的有 `#panel`、`#hint`、`#result .sheet`，和 `rush.js` 裡 `@media (max-height: 520px)` 那段（結算要在一個畫面看完）。`vw`／`vh` 改用 `--w`／`--h` 算；那段 `@media` 改成 class，由 `resize()` 在 `view.h <= 520` 時加上，電腦把視窗縮得很矮時也要跟現在一樣。
- `chaos.js` 的字用 `position: fixed`，外層有 transform 時會跟著轉，不用改。
- iPhone 轉向時，`resize` 當下的寬高有時還是舊的，0.3 秒後再量一次。玩到一半轉手機不能斷，也不能暫停。

### 3. 觸控

- 用 pointer 事件，記住每根手指的 `pointerId`，走路和跳砸才能同時按。
- **左半邊**：手指按下的地方出現虛擬搖桿，可以往任何方向走。半徑約 50 px，中間 10 px 不算（站著不動會蓄力，手指微微晃動不能當成在走）；超過就是全速，不分快慢。手指滑出圈外時，圈跟著手指走。
- **右半邊**：按下的那一刻就是 `slam()`，不要等放開。
- 按下時是搖桿或跳砸的手指，之後滑到按鈕上也不算按到按鈕。
- 搖桿的方向加進 `update()` 的 `want` 和 `turnByKeys()` 的 `x`、`z`，兩個地方共用一個函式。`want` 後面本來就會正規化，也會呼叫 `act()` 讓倒數開始。
- `pointercancel`（來電、系統手勢）要當成放開。`pause()` 要把搖桿和手指全部清掉，不然回來會自己一直走。
- 玩的時候 `touchstart` 要用 `{ passive: false }` 加 `preventDefault()`，擋掉縮放、長按選單、從螢幕邊緣滑回上一頁。這樣瀏覽器就不會送 `click`，所以**玩的時候會用到的按鈕（暫停、武器）要用 `pointerdown`**。選單畫面不要擋，按鈕照舊用 `click`，聲音也要靠它才能打開。
- 手機時，現有的 `mousedown`、`mousemove`、`mouseup` 直接不處理，不然點一下會砸兩次。
- CSS：`touch-action: none`、`overscroll-behavior: none`、`-webkit-touch-callout: none`。

### 4. 排版

以遊戲畫面 844×390 來算，Safari 橫式有網址列，高度只剩 340 左右，**以 340 放得下為準**。

| 位置 | 放什麼 |
| --- | --- |
| 上方中間 | 分數那一排，縮小到約八成 |
| 左上角 | 暫停鈕，44×44（手機沒有 Esc） |
| 右邊緣，從上往下 | 五把武器直排，每格至少 44 高，不顯示數字鍵。放右邊是因為右手拇指搆得到，正下方搆不到 |
| 下方中間 | 怒氣條、武器說明 |

- 右下角留空，那是拇指點跳砸的地方。
- **同事的對話框要放大約 1.6 倍**。照現在的鏡頭，字在手機上只有 8～10 px，看不清楚，而台詞是這遊戲的重點。大小在 `people.js` 的 `texture()`（`w / 230`、`(h + 26) / 230`），從 `createPeople` 傳一個倍率進去，疊在一起時往上挪的計算會自己跟上。
- 「暴走！」的字從 88 px 改成約 56 px。
- 開始畫面：不顯示「操作」那排和「操作設定」按鈕；三排剩「玩法」「主角」兩排。
- 開始／暫停畫面加一排小按鈕：**靜音、音樂、重來**，手機沒有 M、N、R 鍵。重來就是 `location.reload()`。
- 提示不要出現鍵盤、滑鼠的字。`writeHint()` 換成一行：左邊滑動＝走路（靠近就會自己打）、放開＝蓄力重擊、點右邊＝跳起來砸、右邊那排＝換武器。`cueText()` 裡「按 Enter 或直接走也能開始」也要換掉。

### 5. 倒數跟著變慢

`setAnimationLoop` 裡的 `rush.step(real)` 改成 `rush.step(Math.min(real, 1 / 30))`。

原因：遊戲每格最多前進 1/30 秒，低於 30 格時遊戲會變慢，倒數卻照真實時間走。每秒 20 格的手機，60 秒只玩得到 40 秒的份量。改了之後 30 格以上完全不變，慢動作和打擊停頓也一樣不會讓倒數變慢。電腦一起套用，最高分的 key 不用換。`rush.js` 和 `README.md` 寫「真實時間」的地方要一起改。

### 6. 先用保守的畫質，並顯示數字

- 手機的起始值：解析度倍率上限 1.5（電腦是 2）、陰影貼圖 2048（電腦是 4096）、地上碎片上限 `SCRAP` 2000（電腦是 6000，從 `createBreaking` 傳進去）。
- 網址帶 `?fps` 時，左下角顯示：現在每秒幾格、這一局的平均和最低（以一秒為單位）、計算和繪圖各花幾毫秒、解析度倍率、`view` 的寬高。**一局結束後數字要留著**，使用者截圖就能回報。
- Safari 的 `performance.now()` 只準到 1 毫秒，要累加很多格再平均。

### 給使用者試

在專案資料夾跑 `python3 -m http.server 8000`，iPhone 連同一個 Wi-Fi，開 `http://<Mac 的 IP>:8000/game.html?fps`。同一個網路的人都連得到，試完要關掉。這一步先不要放上 GitHub Pages。

請使用者回報：

1. 衝分玩一局、發洩砸 3 分鐘，兩張有數字的截圖。
2. 直向鎖定開著和關著各試一次，畫面方向對不對。
3. 走路和跳砸順不順手，武器會不會誤觸，對話框看不看得清楚。
4. 按「再玩一局」到可以玩，大概等幾秒（現在是整頁重新載入；第一次開要下載約 1.5 MB）。

**做到這裡停下來，等使用者的數字。**

---

## 第二步

### 7. 照數字調畫質

目標：iPhone 13 衝分一局平均 50 格以上、最低 30 格以上；連玩 5 分鐘手機變熱後，平均還有 45 格以上。

- 已經達標：解析度倍率試著調回 2，畫面比較清楚，還達標就留著。
- 繪圖太慢，依序試：解析度倍率 1.25 → 1、陰影貼圖 1024、`PCFSoftShadowMap` 改 `PCFShadowMap`、陰影每兩格更新一次。
- 計算太慢，依序試：`SCRAP` 1000、會動的碎片 `LIVE` 260 → 140、`weapons.js` 的 `DIVE.most` 調低。
- 同事的手機不一定跟 iPhone 13 一樣快，所以加一個簡單的保險：連續 3 秒平均低於 40 格，解析度倍率降一級，最低到 1，只降不升。其他的不要自動調。

### 8. 收尾

- **加到主畫面**（iPhone 沒有網址列，畫面比較大）：`apple-mobile-web-app-capable`、`mobile-web-app-capable`、`apple-mobile-web-app-status-bar-style`（`black-translucent`）、`apple-mobile-web-app-title`，加一張 180×180 的 `icon.png`（`apple-touch-icon`）。iPhone 上用 Safari 開的時候，開始畫面放一行小字教怎麼加。從主畫面開的最高分跟 Safari 分開存，這是 iPhone 的限制，不用處理。
- **Android**：開始時試著進全螢幕，失敗就算了。iPhone 和 iPad 不要用，往下滑會離開全螢幕，跟搖桿衝突。
- **震動**：跳砸落地、大東西碎掉時 `navigator.vibrate?.(15)`，至少隔 0.15 秒。只有 Android 有，iPhone 的網頁不支援。
- 手機開靜音就沒有聲音，這是要的，不要硬放出來。
- `README.md` 補手機的操作、`TUNE.phone`、`?phone`、`?fps`，拿掉「手機版還沒做」。`docs/HANDOFF.md` 更新進度。

### 9. 上線（使用者說可以才做，push 就等於公開）

網站的 repo 在 `~/Documents/workspace/wemee.github.io`，遊戲放在 `public/office-smash/`，push 到 `main` 會自動部署。

- `game.html` 複製成那邊的 `index.html`，但**那邊的 `<head>` 多了一段 `noindex` 和 GA4，要留著**，不要整個蓋掉。
- 其他複製 `game.html` 用到的 `.js` 和新的 `icon.png`。這個專案的 `index.html`（佈局草稿）、`docs/`、`README.md` 不要放上去。
- GitHub Pages 會快取 10 分鐘，剛更新完可能新舊檔案混在一起而出錯，等 10 分鐘再試。

---

## 不能弄壞的

- 電腦版的畫面和操作要跟現在完全一樣，除了第 5 項。
- `game.html` 要能直接點兩下用 `file://` 開。除了 CDN 的 three 和 rapier，不可以用 ES module 檔案。
- `office.js` 的亂數種子固定，不要在中間插東西，不然整間擺設會變。
- 遊戲裡不出現「PUA」、不放客戶或其他公司的名稱，用台灣用語。
- 動工前先確認 `git status` 是乾淨的，每完成一步就 commit 一次。

## 測試

只測這次改到的、只找問題，約 10 分鐘。手感和手機效能由使用者判斷。用 headless 瀏覽器開 `game.html?phone`，不會動到使用者的滑鼠。

1. 844×340 和 390×664（直的）兩種大小：開始、玩、暫停、結算都看得完整，沒有東西疊在一起或超出畫面。各截一張圖看。
2. 直的時候，往遊戲的右邊推搖桿，人真的往右走；點遊戲右半邊是跳砸，左半邊不是。
3. 兩根手指同時走路和跳砸；放開其中一根，另一根還有效。
4. 點一下只砸一次。暫停再繼續，人不會自己走。
5. 換武器和暫停按得到，而且不會同時跳砸。
6. 倒數：把每格拖慢到每秒 20 格左右，60 秒的一局大約要 90 秒；正常速度時還是 60 秒。
7. 電腦版（不帶 `?phone`）手動＋發洩開得起來，畫面跟之前一樣，沒有錯誤訊息。

沒有 Android 手機可以測，回報時照實說。

## 這次不做

直式玩法（鏡頭照現在的樣子，直的只看得到不到 4 公尺寬，橫的有約 18 公尺）、手機的手動操作、線上排行榜、包成 App、登入限制。
