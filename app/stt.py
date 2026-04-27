"""Speech-to-text via faster-whisper."""
from __future__ import annotations

import subprocess
import tempfile
import threading
from pathlib import Path

_lock = threading.Lock()
_model = None


def get_model():
    global _model
    with _lock:
        if _model is None:
            from faster_whisper import WhisperModel
            _model = WhisperModel("tiny.en", device="cpu", compute_type="int8")
    return _model


def _to_wav(input_bytes: bytes, suffix: str = ".bin") -> Path:
    """Convert any input to 16kHz mono wav using ffmpeg."""
    tmp_in = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    tmp_in.write(input_bytes)
    tmp_in.flush()
    tmp_in.close()
    tmp_out = tempfile.NamedTemporaryFile(delete=False, suffix=".wav")
    tmp_out.close()
    cmd = [
        "ffmpeg", "-y", "-i", tmp_in.name,
        "-ar", "16000", "-ac", "1", "-f", "wav", tmp_out.name,
    ]
    subprocess.run(cmd, check=True, capture_output=True)
    return Path(tmp_out.name)


def transcribe(audio_bytes: bytes, suffix: str = ".webm") -> str:
    wav_path = _to_wav(audio_bytes, suffix=suffix)
    try:
        model = get_model()
        segments, _info = model.transcribe(str(wav_path), beam_size=1)
        return "".join(seg.text for seg in segments).strip()
    finally:
        try:
            wav_path.unlink()
        except Exception:
            pass
