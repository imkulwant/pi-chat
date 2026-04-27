"""Ollama client."""
from __future__ import annotations

import os

import httpx

OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")
MODEL = os.environ.get("OLLAMA_MODEL", "qwen2.5-coder:1.5b")


async def chat(messages: list[dict[str, str]], rag_context: str | None = None) -> str:
    """Send chat to ollama; messages = [{role, content}, ...]. Returns assistant text."""
    payload_messages: list[dict[str, str]] = []
    if rag_context:
        payload_messages.append({
            "role": "system",
            "content": (
                f"Relevant context:\n{rag_context}\n\n"
                "Answer the user using this context when relevant."
            ),
        })
    payload_messages.extend(messages)

    async with httpx.AsyncClient(timeout=300.0) as client:
        r = await client.post(
            f"{OLLAMA_URL}/api/chat",
            json={"model": MODEL, "messages": payload_messages, "stream": False},
        )
        r.raise_for_status()
        data = r.json()
        return data.get("message", {}).get("content", "").strip()


async def ollama_ok() -> bool:
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            r = await client.get(f"{OLLAMA_URL}/api/tags")
            return r.status_code == 200
    except Exception:
        return False
