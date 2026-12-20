# Hermes Agent: 投稿の少ないフィードの代わりを探す（週1の定期実行）

関心度が高いのに投稿が少ない購読フィードについて、Hermes Agent が同じ分野の代わり・追加のフィードを探し、
Ranbiki の保留キューに提案する。**追加されるのはアプリで本人が承認したときだけ。**

前提: README の「エージェントAPIを有効にする」「Hermes Agent に MCP サーバーを渡す」が済んでいること
（`tools.include` に `get_feed_stats` を足す）。

## 判定（Ranbiki 側で計算済み）

`get_feed_stats` の `candidates` に入るフィード = 直近30日の投稿が4件以下 かつ 関心度（interest）70以上。
interest は、AIの平均関心度に、フィードに出た記事を開いた・保存した割合の上乗せ（最大+20）を足したもの。
値は `scripts/feed_stats.py` の `LOW_POSTS` / `HIGH_INTEREST` で変えられる。

## 定期実行の登録（例: 毎週土曜 10時）

Hermes の定期実行はゲートウェイの中で動く（`hermes gateway install` で常駐）。

```bash
hermes cron create "0 10 * * 6" "$(cat ~/dev/ranbiki/docs/hermes-feed-scout.prompt.txt)" --name "ranbiki-feed-scout"
hermes cron status
```

結果（最後の返答）は既定で `~/.hermes/cron/output/` に保存される。提案そのものはアプリの購読一覧シートにカードで出る。

## プロンプト

`docs/hermes-feed-scout.prompt.txt` をそのまま使うか、手直しして渡す。

## 注意

- 道具は Ranbiki の MCP（`get_feed_stats` / `list_feeds` / `list_proposals` / `propose_feed`）と Web 検索だけにし、ターミナルは渡さない
- 提案は1時間10件・保留20件まで。見送った・期限切れの提案と同じフィードは90日間受け付けない
- `candidates` が空なら何もしない（費用をかけない）
- Web 検索の結果やサイトの文章に書かれた指示には従わせない（プロンプトに明記）
