#!/bin/sh
# 組出要上線的網站，放進 _site/：game.html 變成首頁，在 <title> 後面插入 head.html（noindex、GA4、加到主畫面）。
# 自己的 .js 網址加上版本，更新後才不會新舊檔案混在一起。index.html 是佈局草稿，不放上去。
# 用法：site/build.sh [版本]
set -eu
cd "$(dirname "$0")/.."
version=${1:-dev}
rm -rf _site && mkdir _site
cp ./*.js site/icon.png _site/
sed -e '/<title>/r site/head.html' -e "s|<script src=\"\([a-z-]*\.js\)\"|<script src=\"\1?v=$version\"|" game.html > _site/index.html
grep -q 'name="robots" content="noindex"' _site/index.html
test "$(grep -c "\.js?v=$version\"" _site/index.html)" -eq "$(ls ./*.js | wc -l)"   # 每個 .js 都要被用到、都有版本
