"""Voice transcription endpoint."""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile

from .. import stt

router = APIRouter(prefix="/api", tags=["voice"])


@router.post("/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    data = await audio.read()
    if not data:
        raise HTTPException(status_code=400, detail="empty audio")
    suffix = Path(audio.filename or "audio.webm").suffix or ".webm"
    try:
        text = stt.transcribe(data, suffix=suffix)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"transcription failed: {e}")
    return {"text": text}
