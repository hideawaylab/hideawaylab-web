#!/usr/bin/env bash
set -euo pipefail

# Hideaway Lab — Oracle Cloud Always Free 1-Minute Auto-Deploy Watcher
# Checks origin/main via outbound HTTPS (no port 22 or GitHub SSH key needed).
# Only rebuilds & restarts PM2 when a new commit actually arrives on origin/main.

REPO_DIR="${HOME}/hideawaylab-web"
LOG_FILE="${HOME}/hideaway-deploy.log"
LOCK_FILE="/tmp/hideaway-auto-deploy.lock"
PM2_APP_NAME="hideaway-web"

# Ensure node / npm / pm2 are discoverable inside minimal cron environments
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${HOME}/.local/bin:${HOME}/.npm-global/bin:${PATH:-}"
if [ -d "${HOME}/.nvm/versions/node" ]; then
  LATEST_NVM_BIN="$(ls -d "${HOME}"/.nvm/versions/node/*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "${LATEST_NVM_BIN}" ]; then
    export PATH="${LATEST_NVM_BIN}:${PATH}"
  fi
fi

# Non-blocking exclusive lock so overlapping cron ticks never collide during builds
exec 9>"${LOCK_FILE}"
if ! flock -n 9; then
  exit 0
fi

cd "${REPO_DIR}"

# Quietly check remote main without polluting logs when nothing changed
git fetch origin main --quiet || exit 0

LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse origin/main)"

if [ "${LOCAL_SHA}" = "${REMOTE_SHA}" ]; then
  exit 0
fi

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "${LOG_FILE}"
}

log "🚀 새 커밋 감지: ${LOCAL_SHA:0:7} -> ${REMOTE_SHA:0:7} (자동 배포 시작)"

NEED_INSTALL=0
if git diff --name-only "${LOCAL_SHA}" "${REMOTE_SHA}" | grep -qE '^package(-lock)?\.json$'; then
  NEED_INSTALL=1
fi

git checkout -- package-lock.json 2>/dev/null || true
git pull --ff-only origin main >> "${LOG_FILE}" 2>&1 || {
  log "⚠️ ff-only pull 실패, origin/main 기준으로 동기화합니다."
  git reset --hard origin/main >> "${LOG_FILE}" 2>&1
}

if [ "${NEED_INSTALL}" -eq 1 ]; then
  log "📦 package.json 변경 감지 → npm install 실행"
  if ! npm install >> "${LOG_FILE}" 2>&1; then
    log "❌ npm install 실패 — 기존 라이브 서버는 유지됩니다."
    exit 1
  fi
fi

log "🔨 npm run build 실행 중..."
if ! npm run build >> "${LOG_FILE}" 2>&1; then
  log "❌ npm run build 실패 — 기존 라이브 서버는 유지됩니다."
  exit 1
fi

log "♻️ pm2 restart ${PM2_APP_NAME} --update-env 실행"
pm2 restart "${PM2_APP_NAME}" --update-env >> "${LOG_FILE}" 2>&1
log "✅ 자동 배포 완료! (${REMOTE_SHA:0:7})"

# Keep log file trimmed to latest 2000 lines
if [ -f "${LOG_FILE}" ]; then
  tail -n 2000 "${LOG_FILE}" > "${LOG_FILE}.tmp" && mv "${LOG_FILE}.tmp" "${LOG_FILE}"
fi
