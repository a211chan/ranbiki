# 挿絵の仕分けと Gemini への依頼文

Ranbiki の絵は、まず自作の SVG / CSS だけで完成した状態にしてある。質感が要る絵だけを Gemini で作り、**画像を置いてビルドすれば入れ替わる**ようにした。画像が無い・読み込めないときは SVG に戻る。

**いまの状態（2026-12-26）:** `ranbiki-hero` と `archive-empty` の2枚とも、下の依頼文で生成した画像に差し替え済み。作り直すときも同じ手順で入れ替えられる。

## 1. 仕分け

判断の基準は3つ。①拡大しても線が鮮明であるべきもの、②色・大きさ・文字が状態で変わるもの、③動くものは自作。④素材の質感や手描きの味が主役で、動かないものだけ Gemini に任せる。

| 素材 | 使う場所 | 難易度 | 担当 | 実装 |
| --- | --- | --- | --- | --- |
| 陶製の蘭引（本番の絵） | 蒸留の一滴 | 高（釉薬・焼き物の質感・火の照り） | **Gemini** | `ranbiki-hero.webp`（差し替え済み） |
| 空の書庫の挿絵 | 書庫（記事が無いとき） | 中（手描きの味） | **Gemini（任意）** | `archive-empty.webp`（差し替え済み） |
| 蘭引の予備の絵 | 蒸留の一滴（画像が読めないとき） | 中 | 自作 SVG | `StillScene.tsx` の `Ranbiki` |
| 雫・残像・波紋・水面・灯り | 蒸留の一滴 | 中（動く） | 自作 SVG + CSS | `StillScene.tsx`、`globals.css` の `distill-*` |
| 蘭引の線画 | 各画面の見出し | 低 | 自作 SVG | `RanbikiLogo.tsx` の `StillMark` |
| 「蘭引」の文字 | 各画面の見出し | 低 | 書体（Noto Serif JP） | 生成画像の文字は崩れることがあり、読み上げもできないため |
| 朱印（九十四・特濃 / 82） | 一覧・一滴・詳細 | 低（数字が変わる） | 自作 CSS | `ScoreStamp.tsx` |
| 巻物の枠 | 調律 | 低（長さが変わる） | 自作 CSS | `TuneChat.tsx` の `ProfileScroll` |
| 壺の送信ボタン | 調律 | 低 | 自作 SVG | `TuneChat.tsx` の `SendJar` |
| タブの筆の下線・罫線・札 | 全体 | 低 | 自作 CSS | `CategoryTabs.tsx`、`CategoryPill.tsx` |
| メニューや操作のアイコン | 全体 | 低 | lucide-react | 既存のライブラリ |
| アプリアイコン | ホーム画面・ファビコン | — | 自作 SVG | 三段のマークの形のまま、色を琥珀に（docs/DESIGN.md 1章） |

## 2. 蘭引の形の決まり（SVG・画像で共通）

どちらの絵でも、次の輪郭を崩さない。

1. **器は上下二段だけ。** 上は蓋つきの縦長の器、下は胴が丸く張った釜。三段に見える帯や段を足さない。合わせ目は細い線か、細い帯1本まで。
2. **側管は右に1本だけ。** 上の器の下寄りから出て、右下へまっすぐ下がる。先へ行くほど細い。左側に管や注ぎ口を付けない。
3. **側管の先は何にも触れない。** 先の真下は空けておく（雫と水面はアプリが描く）。
4. **真横から見た姿**で、全体が切れずに入る。

> モックの「蒸留の一滴」の絵は、胴の継ぎ目が2本あって三段に見え、左右に管が付いている。ここでは依頼の指定「上下二段＋側管」を優先した。

## 3. 依頼文

共通の手順: Gemini アプリまたは Google AI Studio で画像生成を選び、下の枠の中をそのまま貼る。1回で決めず、4枚ほど出して 2章の決まりに合うものを選ぶ。

文字の指示は英語のほうが形の条件が伝わりやすいと考え、英語で書いてある（これは経験則で、公式の推奨ではない）。

### 3-1. `ranbiki-hero`（必須・1枚）

| 項目 | 指定 |
| --- | --- |
| 配置先 | 蒸留の一滴の上半分（`StillScene.tsx`） |
| 比率・大きさ | 縦長 4:5。書き出しは 864×1080px、300KB 以下の WebP |
| 透過 | 不要。背景を単色 `#141D26` にする（端はアプリ側でぼかしてなじませる）。透過 PNG が作れるモデルなら透過でもよい |
| 側管の先の位置 | 左から 86%、上から 52% が目安。ずれても 4章の手順で合わせられる |
| 余白 | 上下左右に 10% 以上。端はぼかしで消えるため |

```text
Create a single illustration, portrait 4:5 aspect ratio.

SUBJECT: one antique Japanese ceramic still called a "ranbiki" (Edo period, used to distill flower water), seen exactly from the side at eye level, sitting on a small square terracotta charcoal brazier.

SILHOUETTE (most important, follow it exactly):
- The still is made of exactly TWO stacked ceramic vessels, not three.
- Upper vessel: tall, slightly tapered cylinder with rounded shoulders, closed by one shallow domed lid with one small round knob.
- Lower vessel: a wide, round-bellied pot, clearly wider than the upper vessel.
- The two vessels meet at one thin seam. No extra bands, tiers or rings that could read as a third section.
- Exactly ONE side spout: a slim, straight tube that leaves the RIGHT side of the upper vessel near its bottom and slopes down to the right, getting thinner toward the tip.
- The left side has no spout and no tube.
- The tip of the spout ends in empty space at about 86% from the left edge and 52% from the top edge. It touches nothing, and the area directly below it is empty.

MATERIAL AND LIGHT: warm taupe-brown glazed stoneware with fine crackle, a few small hand-painted white plum blossoms scattered on both vessels, soft highlights on the left. A low charcoal fire glows orange inside the brazier and warms the underside of the lower pot. Quiet, dark, night-time mood. Two very faint wisps of steam near the lid.

STYLE: refined semi-realistic digital painting with thin dark outlines, calm and premium, like an illustration in a museum catalogue.

BACKGROUND: one perfectly flat solid color, dark indigo #141D26, from edge to edge. No gradient, no texture, no floor line.

COMPOSITION: the whole object is visible with at least 10% empty margin on every side. The still is slightly left of center so the spout has room on the right.

The image contains only the still and its brazier. The spout is dry: no liquid, no droplet, no water surface, no ripples, no cup. There is no lettering, no signature, no frame, no phone or user interface, no person or hand, and no glass or metal laboratory equipment.
```

**NG（出たら選ばない）**

- 三段に見える、左にも管がある、側管が2本ある、側管が上向き・水平
- 雫・水・受け皿・湯気の濃いかたまりが描かれている（アプリの雫と二重になる）
- 文字・落款・枠・スマホの画面が入っている
- 背景に模様や明るい部分がある、蓋や台座が画面の端で切れている
- ガラスの蒸留器、西洋のアランビック、急須や土瓶に見える

**惜しいときの追加の指示（続けて送る）**

```text
Keep everything the same, but fix the silhouette: there must be exactly two stacked vessels with one thin seam between them, and exactly one spout on the right side sloping down. Remove any third band, any left spout, and any liquid.
```

### 3-2. `archive-empty`（任意・1枚）

| 項目 | 指定 |
| --- | --- |
| 配置先 | 書庫に記事が無いときの中央（`Feed.tsx` の `EmptyState`）。表示は 160×160px |
| 比率・大きさ | 正方形 1:1。書き出しは 480×480px、80KB 以下の WebP |
| 透過 | 不要。背景を単色 `#141D26` にする |

```text
Create a single small illustration, square 1:1 aspect ratio.

SUBJECT: an empty old Japanese wooden book box (a simple paulownia "honbako") with its front panel open and empty shelves inside, and one closed traditional thread-bound book resting beside it.

STYLE: delicate line drawing with thin, slightly uneven brush-like strokes in pale gold #E0B15E and warm ivory #F3EBDA, with very light flat shading. Minimal, quiet, few details, readable at a small size.

BACKGROUND: one perfectly flat solid color, dark indigo #141D26, from edge to edge.

COMPOSITION: centered, with at least 15% empty margin on every side.

There is no lettering on the book or the box, no signature, no frame, no person, and no other objects.
```

**NG:** 読める・読めないにかかわらず文字がある、線が細かすぎて 160px でつぶれる、背景が単色でない。

## 4. 差し替えの手順

1. 選んだ画像を縮小して WebP にする（Mac mini のリポジトリの直下で。`~/Downloads/hero.png` は保存した場所に読み替える）。

   ```bash
   node -e 'require("sharp")(process.argv[1]).resize(864,1080,{fit:"cover"}).webp({quality:82}).toFile("public/art/ranbiki-hero.webp").then(i=>console.log(i.size))' ~/Downloads/hero.png
   ```

   `archive-empty` は `resize(480,480,…)` と出力名を変える。
2. 側管の先の位置を測る。画像を開き、先端の座標を画像の幅・高さで割る（例: 864×1080 で先端が 730, 575 なら `x: 0.845, y: 0.532`）。
3. `src/lib/art.ts` の `HERO_TIP` にその値を書く。画像のほうが動いて、雫と波紋の位置にぴったり合う。
4. `npm run build` のあと `npm run service:restart`。下のメニューの「蒸留」で確かめる（閉じた後でも開ける）。
5. 元に戻すときは、画像を消してもう一度ビルドする。

使える形式は `.avif` / `.webp` / `.png` / `.jpg`（複数あるときはこの順で1つだけ使う）。中身が変わると URL も変わるので、端末に古い画像は残らない。

## 5. 確認した仕様と、未確認のこと

- 確認済み: 画像生成は 4:5 と 1:1 を含む縦横比に対応し、生成画像には見えない電子透かし SynthID が入る（[Gemini API の画像生成](https://ai.google.dev/gemini-api/docs/image-generation)）。
- 確認済み: 透過 PNG の生成は、Google Cloud の文書では `gemini-nano-banana-3` の機能として載っている（[透過画像の生成](https://docs.cloud.google.com/gemini/platform/models/capabilities/transparent-images)）。ほかのモデルや Gemini アプリで使えるかは確認できていないので、背景を単色にする頼み方にした。
- 確認済み: この依頼文で生成した画像は、2章の形の決まり（上下二段・右に側管1本）を守れていた。側管の先は指定の 86%・52% に対して 81%・53% で、`HERO_TIP` で合わせた。
- 確認済み: 生成画像の背景は指定の `#141D26` より少し明るく（`#182129` 前後）、そのままでは灯りを隠すため、背景を抜いた透過 WebP にして置いた。単色のまま置いても、端はぼかしてなじむ。
