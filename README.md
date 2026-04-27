# Pi Chat

Self-hosted, fully local chat assistant for a Raspberry Pi 5. Runs on your LAN, no cloud, no telemetry.

## Overview

A small FastAPI app that talks to a local Ollama model (`qwen2.5-coder:1.5b` by default) and serves a single-page web UI. Conversations persist in SQLite. Documents you upload (txt/md/pdf) are chunked, embedded, and stored in a Chroma vector DB so you can chat against them ("RAG"). An optional `/api/transcribe` endpoint converts uploaded audio to text (USB microphone required for in-browser voice input).

## Architecture

The browser loads `static/index.html` from FastAPI. JS calls JSON endpoints under `/api/*`. Chat requests append the user message to a SQLite-backed conversation, optionally retrieve top-k Chroma matches for RAG context, then forward the message history to Ollama at `localhost:11434` and return the reply. Document uploads are extracted, chunked, embedded, and indexed in Chroma. Everything runs on the Pi; nothing leaves the LAN.

## Hardware / Software requirements

- Raspberry Pi 5 (4 GB RAM minimum, 8 GB recommended), active cooling recommended
- Raspberry Pi OS (Bookworm, 64-bit)
- Python 3.11+
- ~2 GB free disk for the model, plus space for documents
- Optional: USB microphone for voice input

## Setup (fresh Pi)

```bash
# System packages
sudo apt update
sudo apt install -y python3-venv python3-pip ffmpeg curl ufw \
                    poppler-utils portaudio19-dev sqlite3

# Project
cd ~
git clone <your repo>  # or copy the directory
cd pi-chat

# Python env
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt \
    --extra-index-url https://download.pytorch.org/whl/cpu
# torch is pinned to the +cpu build; the extra index is required so pip
# can find it (otherwise it tries to pull a ~1 GB CUDA wheel and fails).

```

### Ollama setup

Install Ollama and pull at least one chat model. The app reads its model
name from the `OLLAMA_MODEL` environment variable (defaults to
`qwen2.5-coder:1.5b`), so any model you pull can be used — just point the
service at it.

```bash
# 1. Install Ollama (Linux/Pi)
curl -fsSL https://ollama.com/install.sh | sh

# 2. Confirm the daemon is running on :11434
systemctl status ollama          # should be active
curl -s http://localhost:11434/api/tags

# 3. Pull a model. Pick ONE based on your RAM and disk budget:
ollama pull qwen2.5-coder:1.5b   # ~1 GB, default — coder-tuned, works for chat
ollama pull llama3.2:1b          # ~1.3 GB, better general chat
ollama pull qwen2.5:1.5b         # ~1 GB, balanced
ollama pull phi3:mini            # ~2.3 GB, stronger reasoning, needs more RAM
ollama pull llama3.2:3b          # ~2 GB, best quality that still fits 4 GB Pi
# Browse more at https://ollama.com/library

# 4. (Optional) verify inference
ollama run qwen2.5-coder:1.5b "hello"

# 5. Tell the app which model to use (skip if you pulled the default).
#    Edit /etc/systemd/system/pi-chat.service and add under [Service]:
#       Environment=OLLAMA_MODEL=llama3.2:1b
#    Then:
sudo systemctl daemon-reload && sudo systemctl restart pi-chat
```

Pi 5 with 4 GB RAM comfortably runs any 1B–3B model at Q4 quantization.
8 GB Pi 5 can handle 7B models (`llama3.1:8b`, ~4.7 GB) but expect
~10–20 s per reply.
```

## Running

### systemd (recommended)

```bash
sudo cp deploy/pi-chat.service /etc/systemd/system/   # if shipped; otherwise see below
sudo systemctl daemon-reload
sudo systemctl enable --now pi-chat
systemctl status pi-chat
journalctl -u pi-chat -f
```

Service file lives at `/etc/systemd/system/pi-chat.service`. It runs as user `kulsin`, working dir `/home/kulsin/pi-chat`, executes the venv uvicorn on `0.0.0.0:8000`, restarts on failure, and is ordered `After=network-online.target ollama.service`.

### Manual / dev

```bash
./start.sh
```

## Running on macOS

The app is portable Python — it runs on macOS (Intel & Apple Silicon).
The Linux-only pieces (`systemd`, `ufw`, `vcgencmd`) are replaced as below.
The status endpoint returns `temp_c: null` on Mac and the UI hides the temp
pill automatically.

```bash
# 1. System deps
brew install python@3.12 ffmpeg poppler portaudio ollama

# 2. Ollama (or use the Ollama.app from https://ollama.com/download)
ollama serve &
ollama pull qwen2.5-coder:1.5b

# 3. Project
git clone <your repo> && cd pi-chat
python3 -m venv .venv
.venv/bin/pip install -U pip

# 4. Patch requirements.txt: torch==2.11.0+cpu does not exist on macOS.
#    Replace that line with "torch>=2.4" (Apple Silicon will use MPS,
#    Intel will use CPU). Drop the --extra-index-url flag.
.venv/bin/pip install -r requirements.txt

# 5. Run (foreground)
./start.sh
# ...or install as a launchd agent that starts at login:
cp deploy/com.pichat.plist ~/Library/LaunchAgents/
# Edit the plist first to match your username and project path, then:
launchctl load ~/Library/LaunchAgents/com.pichat.plist
```

For LAN access, macOS's built-in firewall usually allows local-network
inbound by default; if blocked, allow Python in System Settings →
Network → Firewall.

## Access

Open in any browser on your LAN:

```
http://192.168.0.100:8000
```

Your Pi's IP may differ. Find it with:

```bash
hostname -I
```

The firewall (ufw) only allows port 8000 from `192.168.0.0/16`, so the app is not reachable from the internet.

## Usage

- **Chat**: type a message and press Enter. New conversations are auto-titled from your first message.
- **Conversations**: switch or delete from the sidebar.
- **Upload documents**: drag/drop or browse. Supported: txt, md, pdf. They are chunked and embedded for RAG.
- **RAG toggle**: enable to ground answers in your uploaded documents. Cited sources appear under each reply.
- **Voice**: requires a USB microphone. Hold/click the mic button, speak, release. Audio is sent to `/api/transcribe`, transcribed locally, and inserted into the input field. Without a mic this feature is inert.

## Troubleshooting

- **App won't start**: `journalctl -u pi-chat -f` for live logs.
- **"LLM error" in chat**: check Ollama: `systemctl status ollama` and `curl localhost:11434/api/tags`. Make sure `qwen2.5-coder:1.5b` is pulled: `ollama list`.
- **Can't reach from another device**: confirm the Pi's IP (`hostname -I`), confirm both devices are on the same LAN/subnet, and check `sudo ufw status` shows `8000/tcp ALLOW 192.168.0.0/16`.
- **Slow first response**: the model loads on first call. Subsequent calls are faster.
- **Pi gets hot**: add a fan/heatsink. Expect 65-75 C during inference under active cooling.
- **Voice button does nothing**: browser needs HTTPS or `localhost` for mic access in some browsers; access via `http://localhost:8000` from the Pi itself, or use a USB mic and grant permission.

## Project layout

```
pi-chat/
├── app/
│   ├── main.py            # FastAPI app, mounts static, includes routers
│   ├── db.py              # SQLite (conversations, messages, documents)
│   ├── llm.py             # Ollama client
│   ├── rag.py             # Chroma index + chunking
│   ├── documents.py       # Text extraction (txt/md/pdf)
│   ├── stt.py             # Whisper-based transcription
│   └── routers/
│       ├── chat.py        # /api/chat, /api/conversations
│       ├── documents.py   # /api/documents
│       ├── voice.py       # /api/transcribe
│       └── system.py      # /api/status
├── static/                # index.html, app.js, styles.css
├── data/
│   ├── app.db             # SQLite
│   ├── chroma/            # vector store
│   └── uploads/           # original uploaded files
├── start.sh               # manual launcher
└── README.md
```
