# 同事收拾：設計和進度

給接手的 session 看的。規格在 `plan-cleanup.md`，這份只記「怎麼做、做到哪」。功能完成、使用者試玩過之後可以刪掉。

## 進度（六個步驟照 `plan-cleanup.md`）

| 步驟 | 狀態 |
| --- | --- |
| 1. 復原單一物件 | 寫完 |
| 2. 清掉圓圈內的垃圾 | 寫完 |
| 3. 分區和派工（`cleanup.js`） | 寫完 |
| 4. 掃把、紙箱、動作、台詞（`people.js`） | 寫完 |
| 5. 發火、丟紙屑、打爛紙箱 | 寫完 |
| 6. 天色、灑水、衝分 | 寫完 |

六步都寫完，測試和程式檢查做完、找到的問題也修了。**等使用者試玩。**

## 測試結果（2026-12-23）

- 瀏覽器（修正之前的版本 ace7a71）：計畫的 4 項都通過，沒有錯誤訊息。639 件分成 82 區。
- 修正之後的版本沒有再開瀏覽器，改用 Node 照 `update()` 的順序跑真的 `office`、`breaking`、`people`、`chaos`、`effects`、`cleanup`：全毀後沒人打擾，發洩約 150 秒、衝分約 140 秒全部復原，件數和剛體數不變，沒有收不完的區；第三次砸會發火。
- **沒測過**：`weapons.js`、`rush.js` 的實際計分（×1.5、紙箱 100 分）、聲音、掃把走路的姿勢、連玩 10 分鐘的記憶體、主角站在桌子原位上。

## 已知、沒有處理的

- 主角站著不動時，被他擋住去路的區（實測 3～5 區）會等他走開才收，走開後約 1 分鐘內收完。
- 主角一直跑的時候，發火的人只追著跑、很少丟（要站定才丟）。想要更有壓力就改 `aim()`。
- 收完後會有幾件偏離原位 10～30 公分，低於 `TUNE.moved`，不會再去扶正。

## 各檔新增的東西

- `breaking.js`
  - `rec.first`：開場的原稿（模型、角度、零件、碰撞、有沒有固定、外框），永遠不刪。`rec.full` 是原本的 hp。
  - `embody(rec)` 照原稿重做剛體和零件；`restore(rec, fresh)`：`fresh` 整個換新（`rec.fresh = true`），不然只搬回原位、傷痕留著。
  - `stash(rec)`：好好的東西先收起來（`away` 和 `broken` 都是 true，不發事件）；`remove(rec)`：整個拿掉（紙箱用）；`smash(rec)`：直接打爛。
  - `strayed(rec)`：`[離原位幾公尺, 歪幾弧度]`；`apart(a, b, gap)`：兩個外框有沒有分開。
  - `break` 事件多了 `fresh`、`crate`。
- 五個垃圾來源都有 `litter(visit)`：每一塊問一次 `visit(x, y, z, 顏色, 大小)`，回傳 true 就清掉。在 `breaking`、`weapons`、`effects`、`chaos`、`people`。`effects` 給的顏色是函式（要用到才算）。
- `effects.js`：`wipe(test)` 擦地上的水漥和污漬（裂痕留著）、`poof(x, y, z, size)` 一小團灰。
- `chaos.js`：`renew(rec)` 換新後讓設備可以再發瘋；`destroyed` 會往下掉、`peak` 是最高到過幾成；灑水、黃昏、橫幅都有恢復的門檻；橫幅改成同事崩潰的話。`rec.crate` 的東西不算進毀損。

- `people.js`
  - 新狀態 `haul`（走去工作）、`toil`（原地做事），在 `live()`；姿勢在 `pose()`；`BUSY` 是這兩個狀態。
  - `send(p, x, z, 面向, 做什麼, 速度)` 派人走過去；`release(p)` 工作結束回去過生活；`lob(p)` 叫他丟一顆紙屑（全體共用 `volley.gap` 的間隔）；`drops` 是這一格掉在地上的工具。
  - `p.tool`（`broom`／`box`）決定手上看得到什麼，方塊在建 `cubes` 的地方。
  - `grid.planned`：開場時的地圖。收拾的人和紙箱只站「東西都歸位之後也是空的」格子。
  - 紙屑 40 顆、不會自己消失；平常生氣亂丟的也共用同一個間隔，距離改成 3～7 公尺。
- `rush.js`：`fresh` ×1.5、`crate` 100 分，最高分 key 改成 `office-best-60-restock`，結算用 `chaos.peak`。
- `voices.js`：`plop`、`broom`、`parcel` 三個音效（`GADGETS`）。`office.js`：多回傳 `boxes`、`propMat`（做紙箱和掃把的模型用），佈置和亂數沒動。
- Console：`game.cleanup.reset()` 全部馬上復原、`game.cleanup.stats()` 看現況、`game.breaking.smash(rec)` 打爛一件、`game.breaking.restore(rec, true)` 復原一件。

## `cleanup.js` 的設計

- `createCleanup({ ... })`，在 `game.html` 的 `update()` 最後叫 `step(dt, player)`（一定要在 `breaking.step` 之後）。數字都在 `TUNE`。
- **分區**：以大件為中心，1.8 公尺內、沒隔牆的歸同一區；桌上的東西跟著桌子（`under`）；沒東西的地板用 2 公尺格子。每一格地板也標好屬於哪一區，垃圾落在哪格就算哪區的。
- **階段不用另外記**，從現況推：有垃圾 → 要掃；有壞的、受傷的 → 要紙箱；只有移位的 → 直接扶正。所以工作斷在哪裡，接手的人都能接。
- **工作**記在 `p.job`：`sweep`、`carry`、`pelt`（丟紙屑）、`rage`（發火）、`boss`（師父）。人的狀態用 `haul`（走過去）和 `toil`（原地做事）；一離開這兩個狀態（被打、嚇跑）就算工作斷了：工具掉在地上，那一區 4 秒後才能再派人。
- **紙箱**：抱著的時候是人身上的方塊；放下、丟下、被打飛時變成真的物件（`rec.crate = true`），固定幾個輪流用。被打到飛出去的一定會摔爛，掉在地上完好的可以撿起來再用。
- **放東西之前**：主角 1.5 公尺內就等；同事站在那裡請他讓開；別區滾過來擋到的先 `stash`；主角手上拿的不動。每格最多放 3 件。
- **不會卡住的保險**：每個步驟最多 40 秒；找不到路就換人，同一區失敗 3 次改成站在原地遠遠地收；放了 4 次都站不穩的東西先不管，等下次被打再說。
- 重要函式：`survey()` 看現況、`dispatch()` 派工、`DUTY` 各種工作、`nextItem()`／`roomFor()`／`place()` 放東西、`visit()`／`count()` 掃垃圾、`anger()` 發火。
- 「第三次發火」照使用者說的「同一區被砸第三次」算，第一次砸也算一次（`TUNE.smashes`）。
