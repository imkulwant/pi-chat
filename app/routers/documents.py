"""Document upload + management."""
from __future__ import annotations

import re
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile

from .. import db, documents as docproc, rag

router = APIRouter(prefix="/api/documents", tags=["documents"])

UPLOAD_DIR = Path(__file__).resolve().parent.parent.parent / "data" / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def _safe_name(name: str) -> str:
    name = Path(name).name
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", name)
    return name or "file"


@router.post("/upload")
async def upload(file: UploadFile = File(...)):
    filename = file.filename or "upload"
    ext = Path(filename).suffix.lower()
    if ext not in docproc.SUPPORTED_EXTS:
        raise HTTPException(status_code=400, detail=f"Unsupported file type: {ext}")

    data = await file.read()
    size = len(data)

    try:
        text = docproc.extract_text(filename, data)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to extract text: {e}")

    chunks = rag.chunk_text(text)

    safe = _safe_name(filename)
    stored = UPLOAD_DIR / safe
    i = 1
    while stored.exists():
        stored = UPLOAD_DIR / f"{stored.stem}_{i}{stored.suffix}"
        i += 1
    stored.write_bytes(data)

    doc_id = db.add_document(filename, str(stored), size, len(chunks))

    try:
        added = rag.add_chunks(doc_id, filename, chunks)
    except Exception as e:
        # Roll back
        db.delete_document(doc_id)
        try:
            stored.unlink()
        except Exception:
            pass
        raise HTTPException(status_code=500, detail=f"Embedding failed: {e}")

    return {"id": doc_id, "filename": filename, "size": size, "chunks": added}


@router.get("")
def list_documents():
    return db.list_documents()


@router.delete("/{doc_id}")
def delete_document(doc_id: int):
    doc = db.get_document(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="not found")
    try:
        rag.delete_document_chunks(doc_id)
    except Exception:
        pass
    try:
        p = Path(doc["stored_path"])
        if p.exists():
            p.unlink()
    except Exception:
        pass
    db.delete_document(doc_id)
    return {"ok": True}
