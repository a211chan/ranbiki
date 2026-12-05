#!/usr/bin/env bash
# Ranbiki 常駐化（launchd LaunchAgents）
#
#   scripts/launchd/service.sh install    # ビルド → plist配置 → 起動（再実行で更新）
#   scripts/launchd/service.sh restart    # 再ビルドせずサーバーだけ再起動
#   scripts/launchd/service.sh fetch      # ニュース取得を今すぐ1回実行
#   scripts/launchd/service.sh plan       # 自動更新の時刻（朝・昼・夜）を今の閲覧傾向で決め直す
#   scripts/launchd/service.sh status     # 稼働状況
#   scripts/launchd/service.sh logs       # ログ追跡
#   scripts/launchd/service.sh uninstall  # 停止して plist を削除
#
# 環境変数で上書き可:
#   RANBIKI_HOST (既定 127.0.0.1 … Tailscale Serve 経由のみ公開。LANへ直接出すなら 0.0.0.0)
#   RANBIKI_PORT (既定 3000) / RANBIKI_TICK_SECONDS (既定 900 … 自動更新の時刻を確認する間隔)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEMPLATES="$ROOT/scripts/launchd"
AGENTS="$HOME/Library/LaunchAgents"
LOG_DIR="$HOME/Library/Logs/ranbiki"
DOMAIN="gui/$(id -u)"
LABELS=(com.ranbiki.server com.ranbiki.fetch)

HOST="${RANBIKI_HOST:-127.0.0.1}"
PORT="${RANBIKI_PORT:-3000}"
TICK="${RANBIKI_TICK_SECONDS:-900}"

log() { printf '\033[36m[ranbiki]\033[0m %s\n' "$*"; }
die() { printf '\033[31m[ranbiki]\033[0m %s\n' "$*" >&2; exit 1; }

is_loaded() { launchctl print "$DOMAIN/$1" >/dev/null 2>&1; }

unload() {
  for label in "${LABELS[@]}"; do
    if is_loaded "$label"; then
      launchctl bootout "$DOMAIN/$label" 2>/dev/null || true
      log "停止: $label"
    fi
  done
}

render() {
  local label="$1" node="$2" path="$3"
  sed -e "s|__ROOT__|$ROOT|g" \
      -e "s|__NODE__|$node|g" \
      -e "s|__PATH__|$path|g" \
      -e "s|__HOST__|$HOST|g" \
      -e "s|__PORT__|$PORT|g" \
      -e "s|__TICK__|$TICK|g" \
      -e "s|__LOG_DIR__|$LOG_DIR|g" \
      "$TEMPLATES/$label.plist.template" > "$AGENTS/$label.plist"
  plutil -lint "$AGENTS/$label.plist" >/dev/null || die "plist が不正です: $AGENTS/$label.plist"
}

cmd_install() {
  local node
  node="$(command -v node)" || die "node が見つかりません"
  [[ "$PORT" =~ ^[0-9]+$ ]] || die "RANBIKI_PORT が数値ではありません"
  [[ "$TICK" =~ ^[0-9]+$ && "$TICK" -ge 60 ]] || die "RANBIKI_TICK_SECONDS は 60 以上の秒数"
  # launchd は最小限の PATH で起動するため、node / python のある場所を明示する
  local path="$(dirname "$node"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

  cd "$ROOT"
  [[ -d node_modules ]] || { log "npm install"; npm install; }
  if [[ ! -x .venv/bin/python ]]; then
    log "Python venv を作成"
    python3 -m venv .venv
  fi
  .venv/bin/pip install -q -r requirements.txt

  mkdir -p "$LOG_DIR"
  log "npm run build"
  # ビルドは稼働中サーバーと同じ .next に書き込むため、失敗すると稼働中のサーバーも壊れる
  if ! npm run build >"$LOG_DIR/build.log" 2>&1; then
    tail -n 20 "$LOG_DIR/build.log" >&2
    die "ビルドに失敗しました（全文: $LOG_DIR/build.log）。修正して install を再実行するまでサーバーは正常に応答しない可能性があります"
  fi

  mkdir -p "$AGENTS" "$LOG_DIR"
  unload
  for label in "${LABELS[@]}"; do
    render "$label" "$node" "$path"
    launchctl bootstrap "$DOMAIN" "$AGENTS/$label.plist"
    log "登録: $label"
  done
  log "サーバー: http://$HOST:$PORT  / 自動更新: 1日3回（朝・昼・夜、${TICK}秒ごとに確認）  / ログ: $LOG_DIR"
}

cmd_restart() {
  is_loaded com.ranbiki.server || die "未インストールです（install を実行してください）"
  launchctl kickstart -k "$DOMAIN/com.ranbiki.server"
  log "サーバーを再起動しました"
}

cmd_fetch() {
  mkdir -p "$LOG_DIR"
  log "取得を開始します（ログ: $LOG_DIR/fetch.log にも記録）"
  "$ROOT/scripts/run_fetch.sh" 2>&1 | tee -a "$LOG_DIR/fetch.log"
}

cmd_plan() {
  "$ROOT/scripts/run_schedule.sh" plan --force
  "$ROOT/scripts/run_schedule.sh" status
}

cmd_status() {
  for label in "${LABELS[@]}"; do
    if is_loaded "$label"; then
      launchctl print "$DOMAIN/$label" \
        | awk -v l="$label" '/^\tstate =|^\tpid =|^\tlast exit code =/ {gsub(/^\t/,""); s=s"  "$0} END {print l":"s}'
    else
      echo "$label: 未登録"
    fi
  done
}

cmd_logs() {
  mkdir -p "$LOG_DIR"
  touch "$LOG_DIR/server.log" "$LOG_DIR/fetch.log"
  tail -n 50 -f "$LOG_DIR/server.log" "$LOG_DIR/fetch.log"
}

cmd_uninstall() {
  unload
  for label in "${LABELS[@]}"; do rm -f "$AGENTS/$label.plist"; done
  log "削除しました（ログは $LOG_DIR に残しています）"
}

case "${1:-}" in
  install) cmd_install ;;
  restart) cmd_restart ;;
  fetch) cmd_fetch ;;
  plan) cmd_plan ;;
  status) cmd_status ;;
  logs) cmd_logs ;;
  uninstall) cmd_uninstall ;;
  *) sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
