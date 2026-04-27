#!/usr/bin/env bash
# Manual / dev launcher for Pi Chat. Use systemd (pi-chat.service) for production.
set -euo pipefail
cd "$(dirname "$0")"
exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
