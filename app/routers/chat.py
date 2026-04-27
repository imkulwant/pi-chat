"""Chat + conversation endpoints."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import db, llm, rag

router = APIRouter(prefix="/api", tags=["chat"])


class ChatRequest(BaseModel):
    conversation_id: int | None = None
    message: str
    use_rag: bool = False


class ConversationCreate(BaseModel):
    title: str | None = None


def _auto_title(msg: str, limit: int = 60) -> str:
    t = msg.strip().splitlines()[0] if msg.strip() else "New conversation"
    if len(t) > limit:
        t = t[: limit - 1].rstrip() + "…"
    return t or "New conversation"


@router.post("/chat")
async def chat(req: ChatRequest):
    if not req.message or not req.message.strip():
        raise HTTPException(status_code=400, detail="message is required")

    conv_id = req.conversation_id
    if conv_id is None:
        conv_id = db.create_conversation(_auto_title(req.message))
    elif db.get_conversation(conv_id) is None:
        raise HTTPException(status_code=404, detail="conversation not found")

    user_msg_id = db.add_message(conv_id, "user", req.message)

    rag_sources: list[dict] = []
    rag_context: str | None = None
    if req.use_rag:
        try:
            hits = rag.search(req.message, top_k=3)
        except Exception:
            hits = []
        if hits:
            rag_context = "\n\n---\n\n".join(
                f"[{h['filename']}] {h['text']}" for h in hits
            )
            seen = set()
            for h in hits:
                key = (h["document_id"], h["filename"])
                if key in seen:
                    continue
                seen.add(key)
                rag_sources.append({
                    "document_id": h["document_id"],
                    "filename": h["filename"],
                    "snippet": h["snippet"],
                })

    history = db.get_messages(conv_id)
    msgs = [{"role": m["role"], "content": m["content"]} for m in history]

    try:
        reply = await llm.chat(msgs, rag_context=rag_context)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"LLM error: {e}")

    asst_msg_id = db.add_message(conv_id, "assistant", reply)

    return {
        "conversation_id": conv_id,
        "user_message_id": user_msg_id,
        "assistant_message_id": asst_msg_id,
        "reply": reply,
        "rag_sources": rag_sources,
    }


@router.get("/conversations")
def list_conversations():
    return db.list_conversations()


@router.post("/conversations")
def create_conversation(req: ConversationCreate):
    title = (req.title or "New conversation").strip() or "New conversation"
    cid = db.create_conversation(title)
    return {"id": cid, "title": title}


@router.get("/conversations/{conv_id}")
def get_conversation(conv_id: int):
    conv = db.get_conversation(conv_id)
    if not conv:
        raise HTTPException(status_code=404, detail="not found")
    return conv


@router.delete("/conversations/{conv_id}")
def delete_conversation(conv_id: int):
    ok = db.delete_conversation(conv_id)
    if not ok:
        raise HTTPException(status_code=404, detail="not found")
    return {"ok": True}
