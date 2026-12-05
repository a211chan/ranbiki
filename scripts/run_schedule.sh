#!/usr/bin/env bash
# schedule.py を venv の Python で実行する（無ければ python3）。launchd とアプリの共通入口。
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$ROOT/.venv/bin/python"
[[ -x "$PY" ]] || PY="$(command -v python3)"
export PYTHONUNBUFFERED=1
exec "$PY" "$ROOT/scripts/schedule.py" "$@"
