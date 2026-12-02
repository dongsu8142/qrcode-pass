#!/usr/bin/env zsh
set -e

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "=========================================================="
echo "🛡️  Ed25519 + TOTP 보안 QR 입장관리 시스템 시작"
echo "=========================================================="
echo "1. Python 백엔드 (QR 생성 및 3단계 검증 API) : http://localhost:8000"
echo "2. React (TypeScript) 사용자 & 검증기 웹 화면 : http://localhost:5173"
echo "=========================================================="

trap 'kill $(jobs -p) 2>/dev/null || true' EXIT

(cd "$ROOT_DIR/backend" && "$ROOT_DIR/venv/bin/uvicorn" app:app --host 127.0.0.1 --port 8000) &
(cd "$ROOT_DIR/frontend" && npm run dev) &

wait
