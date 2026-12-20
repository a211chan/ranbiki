# Ranbiki デザインセット

Ranbiki の色・形・動き・部品の決まりをまとめたもの。数値は実装（`src/`）から拾った実値で、新しい画面や部品を作るときはここに合わせる。
必須の方針は [CLAUDE.md](../CLAUDE.md) の「UI/UX デザイン仕様」。このファイルはその具体値の参照先。

**一言でいうと:** 夜に読んでもまぶしくない灰紺（ディム）の背景に、生成り色の文字。カードは落ち着いた面の角丸で、カテゴリはくすみ色のベタ塗りピルで見分ける。動きはばねで柔らかく。片手で操作する Android 縦画面が基準。

---

## 1. ブランド

### マーク

<img src="../public/ranbiki.svg" alt="三段重ね蘭引マーク" width="96">

三段重ねの蘭引（上段の蓋・中段の冷却槽・下段の器）と、導管から落ちる雫。線の太さは均一、端と角は丸める。

| 項目 | 値 |
| --- | --- |
| viewBox | `0 0 64 64` |
| 線幅 | `2.6`（ファビコンのみ `3.4`） |
| 線端・角 | `round` / `round` |
| グラデーション | `#A7F3D0` → `#BFE3F0` → `#C4B5FD`（左上から右下、`(8,12)`→`(54,52)`） |

### ロゴ（マーク＋文字）

<img src="brand/ranbiki-logo.png" alt="Ranbiki ロゴ" width="360">

- 文字は「Ranbiki」。アプリ内では Noto Sans JP の semibold、`tracking-tight`、`zinc-50`。
- アプリ内ではマーク `size-9`（36px）と文字 `text-2xl` を `gap-2` で並べる（`RanbikiLogo` コンポーネント）。
- マークには `drop-shadow(0 0 10px rgb(196 181 253 / 0.35))` のほのかな光をつける。
- 和名「蘭引」は見出しの読み上げ（`aria-label`）や説明文で使い、ロゴには入れない。

### 使い方

- **背景は暗色に限る。** 白や明るい色の上に直接置かない（パステルの線が見えなくなる）。明るい場所に出すときは `#09090D` のタイルに載せる（ファビコンと同じ扱い）。アプリの背景 `#25262D` も暗色として扱ってよい。
- グラデーションの色・向きは変えない。単色にする場合は `#C4B5FD`（ラベンダー）。
- 形を伸縮・回転させない。最小サイズはマーク 16px（ファビコン版）、通常版は 24px 以上。

### ファイル

| 用途 | ファイル | 備考 |
| --- | --- | --- |
| 形状の定義（正） | `src/lib/ranbikiMark.ts` | ヘッダーと PNG アイコン生成が読む |
| ヘッダー用部品 | `src/components/RanbikiLogo.tsx` | `RanbikiMark` / `RanbikiLogo` |
| 透過 SVG | `public/ranbiki.svg` | manifest の SVG アイコン |
| ファビコン | `src/app/icon.svg`、`src/app/favicon.ico` | 暗色タイル付き・線を太く。ico は 16/32/48px |
| アプリアイコン | `src/app/icons/[size]/route.tsx` | 180/192/512px の PNG を生成。マークは 62% の大きさで、maskable の安全域に収まる |
| PWA マニフェスト | `public/manifest.json` | |
| README 用画像 | `docs/brand/ranbiki-logo.png`、`docs/brand/app-icon-512.png` | |

**形を変えるとき:** `ranbikiMark.ts` を直し、同じパスを `public/ranbiki.svg` と `src/app/icon.svg` に写す。そのあと `favicon.ico` と `docs/brand/` の PNG を作り直す（SVG から sharp で PNG 化 → `magick` で ico にまとめる）。

---

## 2. カラー

### 基本

| 役割 | 値 | 使いどころ |
| --- | --- | --- |
| 背景 | `#25262D`（灰紺） | `body`、`theme_color`、`background_color` |
| 面（カード） | `#2E3039`（`--surface`） | 記事カード |
| 面（シート・入力欄） | `#2E3039` を 80〜95% | ボトムシート、チャット入力欄 |
| 面（ドック） | `#3A3C46` を 90% | ドック |
| 本文 | `#DCD9D1`（zinc-200） | 既定の文字色 |
| 見出し | zinc-50 | タイトル・ロゴ文字 |
| 補足 | zinc-400 / zinc-500 | メタ情報、説明文 |
| 控えめ | zinc-600 | 補正理由など最も弱い文字 |
| 区切り線 | `white/10` | シート・ドック・入力欄の枠 |
| 薄い面 | `white/[0.04]`〜`white/[0.06]` | ドック、チップ、スケルトン |

**zinc の置き換え:** 真っ白・真っ黒を避けるため、`globals.css` の `@theme` で Tailwind の zinc を生成り寄りの灰に差し替えている（50 `#EDEAE3` / 100 `#E6E3DC` / 200 `#DCD9D1` / 300 `#C9C5BD` / 400 `#AAA79F` / 500 `#8F8D87` / 600 `#75736E` / 950 `#1D1E24`）。950 は明るい面（選択中のタブ・ドック、カテゴリのピル）に載せる濃い文字。

### アンビエント光

背景には固定の放射グラデーションを2つだけ、ごく弱く重ねる（`globals.css` の `body::before`）。夜に光らせすぎないため。

| 位置 | 色 |
| --- | --- |
| 左上 | `rgb(99 102 241 / 0.05)`（indigo） |
| 下 | `rgb(56 189 248 / 0.03)`（sky） |

### アクセント

| 役割 | 値 |
| --- | --- |
| 操作の強調（送信ボタン・ユーザーの吹き出し） | `violet-400` → `sky-400` のグラデーション |
| 主ボタン（取得） | `violet-300/10` の面、`violet-300/20` の枠、`violet-100` の文字 |
| 選択中のタブ・ドック | `zinc-100` の面、`zinc-950` の文字（光らせない） |
| ブランド | ミント `#A7F3D0` → ラベンダー `#C4B5FD`（ロゴとアイコンだけに使う） |

### カテゴリ色

`src/lib/categories.ts` の `CATEGORY_COLORS`。元のパステルを灰色（`150 150 156`）へ3割寄せたくすみ色で、RGB 値を `rgba(rgb, α)` で使う。見本の色玉は元のパステルのまま。

| カテゴリ | 色 | RGB | アイコン（lucide） |
| --- | --- | --- | --- |
| AI | <img src="brand/swatches/C4B5FD.svg" width="16" alt="#C4B5FD"> | `182 172 224` | Sparkles |
| テック | <img src="brand/swatches/93C5FD.svg" width="16" alt="#93C5FD"> | `148 183 224` | Cpu |
| 開発 | <img src="brand/swatches/86EFAC.svg" width="16" alt="#86EFAC"> | `139 212 167` | Code2 |
| 映像・配信 | <img src="brand/swatches/F9A8D4.svg" width="16" alt="#F9A8D4"> | `219 163 195` | Clapperboard |
| ビジネス | <img src="brand/swatches/FDE68A.svg" width="16" alt="#FDE68A"> | `222 206 143` | Briefcase |
| サイエンス | <img src="brand/swatches/67E8F9.svg" width="16" alt="#67E8F9"> | `117 207 221` | FlaskConical |
| ガジェット | <img src="brand/swatches/FDBA74.svg" width="16" alt="#FDBA74"> | `222 175 128` | Smartphone |
| 国際 | <img src="brand/swatches/A5B4FC.svg" width="16" alt="#A5B4FC"> | `160 171 223` | Globe2 |
| カルチャー | <img src="brand/swatches/FCA5A5.svg" width="16" alt="#FCA5A5"> | `221 160 162` | Palette |

カテゴリ色の透過度の目安:

未読を目立たせないため、開いたかどうかで色は変えない（開いた記事はタイトルを `zinc-50` → `zinc-300` にするだけ）。

| 用途 | 透過度 |
| --- | --- |
| カード背景（`--surface` の上に 150° のにじみ 始点→60%で透明） | 0.07 → 0 |
| カード枠 | なし |
| 透かしアイコン | 0.08 |
| カテゴリのピル（面 / 文字） | 1 / `zinc-950` |
| カードのスコア（文字） | 1 |
| 詳細シート上部のにじみ | 0.22 | — |
| 関心度バー | 0.90 | — |
| 「元記事を読む」ボタン | 0.95（文字は zinc-950） | — |
| 保存ボタン（枠 / 面） | 未保存 0.25 / 0.04、保存済み 0.60 / 0.18 | — |

既読カードはさらに `saturate-[0.35]` で彩度を落とし、タイトルを zinc-400 にする。

### 状態色

| 状態 | 面 / 枠 / 文字 |
| --- | --- |
| 実行中 | `violet-300/[0.07]` / `violet-300/20` / `violet-100` |
| 成功 | `emerald-300/[0.07]` / `emerald-300/20` / `emerald-100` |
| 失敗・注意 | `amber-300/[0.07]` / `amber-300/20` / `amber-100` |
| スコア加点 / 減点 | `emerald-300/80` / `rose-300/80` |

失敗にも赤ではなく amber を使い、画面の柔らかさを保つ。

---

## 3. タイポグラフィ

| 用途 | フォント |
| --- | --- |
| 本文・見出し | Noto Sans JP（400/500/600/700）、`--font-sans` |
| 数値・コード | Geist Mono、`--font-mono` |

| 要素 | サイズ / 太さ |
| --- | --- |
| ロゴ文字 | `text-2xl` semibold |
| シートの記事タイトル | `text-xl` bold |
| シート見出し | `text-lg` bold |
| 横長カードのタイトル | `text-lg` semibold、3行まで |
| 通常カードのタイトル | `15px` semibold、4行まで |
| 本文（要約・チャット入力） | `15px`、`leading-relaxed` |
| ボタン・タブ | `text-sm` medium〜semibold |
| メタ情報・ピル | `11px` / `text-xs` |

- 数値（スコア・件数）は `tabular-nums` で桁をそろえる。
- 行間は見出し `leading-snug`、本文 `leading-relaxed`。

---

## 4. 形・質感

### 角丸

| 要素 | 角丸 |
| --- | --- |
| 記事カード・プロファイル枠・チャットの吹き出し | `rounded-3xl`（24px） |
| ボトムシート上辺 | `rounded-t-[2rem]`（32px） |
| チャット入力欄 | `rounded-[1.75rem]`（28px） |
| シート内ボタン・バナー | `rounded-2xl`（16px） |
| タブ・ドック・チップ・丸ボタン | `rounded-full` |
| 吹き出しの話者側の角 | `rounded-br-lg`（自分）/ `rounded-bl-lg`（AI） |

### ガラス

| 階層 | ぼかし | 例 |
| --- | --- | --- |
| バナー | `backdrop-blur-xl` | 取得バナー（記事カードはぼかさない不透明の面） |
| 浮いている面 | `backdrop-blur-2xl` | ドック（＋`backdrop-saturate-150`）、シート、入力欄 |
| シートの背後 | `bg-black/60` + `backdrop-blur-sm` | |

### 影

| 要素 | 影 |
| --- | --- |
| ドック | `0 8px 32px rgb(0 0 0 / 0.3)` |
| チャット入力欄 | `0 8px 32px rgb(0 0 0 / 0.4)` |

影は「暗く落とす」より「淡く光らせる」を優先する。

---

## 5. レイアウト

- 画面幅は `max-w-xl` で中央寄せ、左右の余白は `px-4`。
- 上下は safe area を足す: 上 `pt-[calc(1rem+env(safe-area-inset-top))]`、ドック下 `pb-[calc(1rem+env(safe-area-inset-bottom))]`。
- ドックに隠れないよう本文の下に `pb-32` を確保する。
- **Bento グリッド:** `grid-cols-2 gap-3 grid-flow-dense`。横長カード（`col-span-2`）は「先頭（スコア80以上のとき）」と「7件ごと」。通常カードは `min-h-44`、横長は `min-h-48`。
- カテゴリタブは上部に sticky で固定し、`#25262D` から透明へのグラデーションで下のカードを自然に隠す。
- ボトムシートの最大高さは `88dvh`。

---

## 6. 部品

| 部品 | ファイル | 要点 |
| --- | --- | --- |
| ヘッダー | `AppShell.tsx` | 左にロゴと状況（「◯分前に蒸留 · N件」（未読数は出さない））、右に「取得」ボタン |
| カテゴリタブ | `CategoryTabs.tsx` | 横スクロールするピル。選択中は白い面が `layoutId="category-pill"` で滑って移動。「あとで」「保存」だけ件数を出す。一覧の横スワイプでも隣のタブへ移り（`useTabSwipe.ts`）、選択中のピルが隠れていれば列を横にスクロールして見せる |
| スワイプのヒント | `SwipeHint.tsx` | フィード・フォローを初めて開いたときだけタブの下に出る薄いガラスの帯。左右矢印が小さく揺れる。× かスワイプで以後出さない |
| 記事カード | `ArticleCard.tsx` | 灰紺の面にカテゴリ色がうっすらにじむ。左上にくすみ色ベタ塗りのカテゴリのピル（未読の点は付けない）、右上に保存印とカテゴリ色のスコア、右下に大きな透かしアイコン（線幅 1.25） |
| 記事詳細 | `ArticleSheet.tsx` | 上部にカテゴリ色のにじみ。関心度バー、補正の内訳、「保存」と「元記事を読む」の2ボタン |
| ボトムシート | `BottomSheet.tsx` | つまみ（`h-1.5 w-10 white/20`）を下にドラッグ、背景タップ、Esc で閉じる |
| 取得バナー | `FetchBanner.tsx` | 実行中は下辺を光が流れる。成功は5秒、失敗は10秒で自動的に消える |
| ドック | `Dock.tsx` | 下部に浮くピル（`#3A3C46`、`max-w-sm`）。「フィード」「フォロー」「チューニング」。タップで画面を切り替える（横スワイプはタブ切り替え用）。選択中は `zinc-100` の面が `layoutId="dock-active"` で移動 |
| AIチューニング | `TuneChat.tsx` | 上にたためるプロファイル枠、吹き出し、下に固定の入力欄と丸い送信ボタン |
| 空の状態 | `Feed.tsx` | 線幅 1.25 の大きめアイコン（`size-10`）と短い一文、zinc-500 |
| 読み込み中 | `Feed.tsx` | カードと同じ形の `white/[0.04]` に `animate-pulse` |

### アイコン

- すべて lucide-react。UI 内は `size-4`（16px）、ドックは 18px、小さな印は `size-3.5`。
- 透かしと空状態は `strokeWidth={1.25}` の細線で、主張を抑える。

---

## 7. モーション

Framer Motion を使い、基本はばね（spring）。

| 動き | 設定 |
| --- | --- |
| タブ・ドックの選択移動 | spring 420 / 34 |
| タブ切り替え時の一覧 | 切り替えた向きに `x: ±32 → 0`（spring 420 / 34）、抜ける側は 0.12 秒で消える |
| カードの出現 | spring 260 / 24、`y: 24 → 0`、`scale: 0.96 → 1`、0.05秒ずつずらす |
| シートの展開 | spring 320 / 34、`y: 100% → 0` |
| シートを閉じる判定 | 下へ 120px 以上、または速度 600 以上 |
| バナー | spring 320 / 32、高さ 0 から展開 |
| チャットの吹き出し | spring 320 / 28 |
| 保存アイコン | spring 500 / 18、`scale 0.4 / rotate -20° → 1 / 0°` |
| 関心度バー | 0.2秒待ってから 0.7秒 easeOut で伸びる |
| 画面切り替え | 0.22秒 easeOut、`y: 12 → 0`（退場は `y: -8`） |
| 押したとき | `whileTap` で `scale 0.94〜0.97` |

（表の「420 / 34」は stiffness / damping。）

---

## 8. アクセシビリティ

- 装飾のアイコン・マークは `aria-hidden`。ロゴ見出しは `aria-label="Ranbiki 蘭引"`。
- カードの `aria-label` に「既読:」「保存済み:」を前置きし、見た目の状態を読み上げでも伝える。
- 選択状態は `aria-pressed`（タブ・保存）/ `aria-current="page"`（ドック）で表す。
- 進捗バナーは `role="status"` と `aria-live="polite"`。
- 文字色は背景 `#25262D` に対して zinc-400 以上を本文に使い、zinc-500/600 は補足だけにする。
