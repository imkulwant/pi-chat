#!/usr/bin/env bash
# Install or update the pi-chat systemd service.
# Edit User= and WorkingDirectory= in deploy/pi-chat.service first if your
# username or project path differs from the defaults (kulsin / ~/pi-chat).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sudo cp "$SCRIPT_DIR/pi-chat.service" /etc/systemd/system/pi-chat.service
sudo systemctl daemon-reload
sudo systemctl enable --now pi-chat
systemctl --no-pager status pi-chat | head -n 12
