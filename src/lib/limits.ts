/** 嗜好プロファイル（data/preferences.md）の上限文字数。保存・チューニングのAIへの指示・外部AIの改善案・画面の表示で共通 */
export const PREFERENCES_LIMIT = 1000;

/**
 * これより古い記事はフィードに出さない（日数）。取得バッチ scripts/fetch_news.py の HIDE_AFTER_DAYS と同じ値にする。
 * バッチは1日3回なので、次の更新までに期限を過ぎた記事は画面側でも外す
 */
export const FEED_HIDE_AFTER_DAYS = 7;
