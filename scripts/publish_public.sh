#!/usr/bin/env bash
# 開発用（Private）の main を、公開用（Public）へ「1コミットだけのPR」で反映する。
# 検討の経緯（Private のブランチ・PR・途中のコミット・議論）は Public に出さず、結果のファイルだけを出す。
# Public の main はルールで保護されている（PR と CI が必須）ため、直接 push ではなく PR を作る。
#
#   ranbiki-private のクローンの main で実行:
#     scripts/publish_public.sh "通知の設定を追加"           # 見出し（必須。Public のコミットとPRの題になる）
#     scripts/publish_public.sh "通知の設定を追加" "補足1行"  # 本文（任意）
#   → Public に publish/<日時> ブランチと PR を作る。CI が通ったら PR を「Squash and merge」する。
#
# 環境変数:
#   RANBIKI_PUBLIC_REPO  公開用リポジトリ（既定: a211chan/ranbiki）
#   DRY_RUN=1            push せず、反映される差分の一覧だけ表示する
# 必要なもの: git、gh（gh auth login 済み）
set -euo pipefail

TITLE="${1:-}"
BODY="${2:-}"
if [[ -z "$TITLE" ]]; then
  echo "使い方: scripts/publish_public.sh \"見出し\" [\"本文\"]" >&2
  exit 2
fi

PUBLIC_REPO="${RANBIKI_PUBLIC_REPO:-a211chan/ranbiki}"
AUTHOR_NAME="a211chan"
AUTHOR_EMAIL="156017917+a211chan@users.noreply.github.com"
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

# 1. Private の main が最新で、未コミットの変更が無いこと
if git remote get-url origin | grep -Eq "${PUBLIC_REPO}(\\.git)?/?$"; then
  echo "これは公開用のリポジトリです。ranbiki-private のクローンで実行してください" >&2; exit 1
fi
branch="$(git rev-parse --abbrev-ref HEAD)"
[[ "$branch" == "main" ]] || { echo "main で実行してください（いまは $branch）" >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "未コミットの変更があります" >&2; exit 1; }
git fetch -q origin main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || {
  echo "origin/main と一致していません（git pull してから実行してください）" >&2; exit 1; }

# 2. 公開してはいけないファイルが含まれていないこと
blocked="$(git ls-files | grep -E '^(\.env($|\.)|data/(preferences\.md|feeds\.txt|watchlist\.json|reader\.json|articles\.json|user_state\.json|categories\.json|summaries\.json|exposure\.json|schedule\.json|push_[a-z_]+\.json|feed_proposals\.json|feed_stats\.json|distill_state\.json|sync_state\.json|sync_archive\.jsonl|notebook_map\.json)$)|\.log$' | grep -v '^\.env\.example$' || true)"
if [[ -n "$blocked" ]]; then
  echo "公開できないファイルが Git で管理されています:" >&2
  echo "$blocked" >&2
  exit 1
fi

# 3. Public の main を取得し、ファイルを Private の main と同じにする
PUB="$(mktemp -d)"
trap 'rm -rf "$PUB"' EXIT
git clone -q --depth 1 "https://github.com/${PUBLIC_REPO}.git" "$PUB"
git -C "$PUB" rm -rq --ignore-unmatch .
git archive HEAD | tar -x -C "$PUB"
git -C "$PUB" add -A

if git -C "$PUB" diff --cached --quiet; then
  echo "Public はすでに同じ内容です。反映するものはありません"
  exit 0
fi
git -C "$PUB" diff --cached --stat | tail -n 20

if [[ "${DRY_RUN:-}" == "1" ]]; then
  echo "DRY_RUN のため push しません"
  exit 0
fi

# 4. 見出しだけの1コミットを publish/<日時> ブランチに push し、PR を作る
#    （作者は noreply。検討メモ・セッションのURL・Co-Authored-By は入れない）
msg="$TITLE"
[[ -n "$BODY" ]] && msg="$TITLE"$'\n\n'"$BODY"
pub_branch="publish/$(date +%Y%m%d-%H%M)"
git -C "$PUB" checkout -q -b "$pub_branch"
git -C "$PUB" -c user.name="$AUTHOR_NAME" -c user.email="$AUTHOR_EMAIL" commit -q -m "$msg"
git -C "$PUB" push -q origin "$pub_branch"
url="$(gh api "repos/${PUBLIC_REPO}/pulls" -f title="$TITLE" -f head="$pub_branch" -f base=main \
  -f body="${BODY:-$TITLE}" --jq .html_url)"
echo "Public に PR を作りました: $url"
echo "CI が通ったら「Squash and merge」し、ブランチを削除してください"
