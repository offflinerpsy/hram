#!/bin/sh
# Установка роя «МОЛЬБА» на Linux-хосте. Только stdlib, без venv.
# Профиль (state/profile.json) должен быть скопирован с Mac.
# Пакет с Mac собирать так (отсекает мусорные AppleDouble ._файлы):
#   COPYFILE_DISABLE=1 tar czf /tmp/molba.tgz --exclude .venv --exclude __pycache__ --exclude '._*' --exclude '.DS_Store' --exclude 'state/molba.db*' --exclude gemma_out .
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORKERS="${WORKERS:-200}"

if [ ! -f "$ROOT/state/profile.json" ]; then
  echo "НЕТ ПРОФИЛЯ: скопируй с Mac:  bb terminal run --machine 'Linux · Base2026 US' ..."
  exit 1
fi

if command -v systemctl >/dev/null 2>&1; then
  mkdir -p ~/.config/systemd/user
  sed "s|__ROOT__|$ROOT|g; s|__WORKERS__|$WORKERS|g" "$ROOT/deploy/molba.service" > ~/.config/systemd/user/molba.service
  systemctl --user daemon-reload
  systemctl --user enable --now molba
  echo "molba: systemctl --user start|stop|status molba (workers=$WORKERS)"
else
  cd "$ROOT"
  nohup python3 run_engine.py start --workers "$WORKERS" > state/nohup.log 2>&1 &
  echo "molba запущен без systemd, workers=$WORKERS"
fi
