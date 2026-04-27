"""ChromaDB + sentence-transformers RAG."""
from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

CHROMA_DIR = Path(__file__).resolve().parent.parent / "data" / "chroma"
CHROMA_DIR.mkdir(parents=True, exist_ok=True)

_lock = threading.Lock()
_embedder = None
_client = None
_collection = None


def get_embedder():
    global _embedder
    with _lock:
        if _embedder is None:
            from sentence_transformers import SentenceTransformer
            _embedder = SentenceTransformer("all-MiniLM-L6-v2")
    return _embedder


def get_collection():
    global _client, _collection
    with _lock:
        if _collection is None:
            import chromadb
            _client = chromadb.PersistentClient(path=str(CHROMA_DIR))
            _collection = _client.get_or_create_collection("documents")
    return _collection


def chunk_text(text: str, chunk_size: int = 2000, overlap: int = 200) -> list[str]:
    text = text.strip()
    if not text:
        return []
    chunks: list[str] = []
    start = 0
    n = len(text)
    while start < n:
        end = min(start + chunk_size, n)
        chunks.append(text[start:end])
        if end >= n:
            break
        start = end - overlap
        if start < 0:
            start = 0
    return chunks


def embed_texts(texts: list[str]) -> list[list[float]]:
    model = get_embedder()
    vecs = model.encode(texts, convert_to_numpy=True, show_progress_bar=False)
    return vecs.tolist()


def add_chunks(document_id: int, filename: str, chunks: list[str]) -> int:
    if not chunks:
        return 0
    coll = get_collection()
    embeds = embed_texts(chunks)
    ids = [f"doc{document_id}_chunk{i}" for i in range(len(chunks))]
    metadatas = [
        {"document_id": document_id, "filename": filename, "chunk_index": i}
        for i in range(len(chunks))
    ]
    coll.add(ids=ids, embeddings=embeds, documents=chunks, metadatas=metadatas)
    return len(chunks)


def delete_document_chunks(document_id: int) -> None:
    coll = get_collection()
    try:
        coll.delete(where={"document_id": document_id})
    except Exception:
        pass


def search(query: str, top_k: int = 3) -> list[dict[str, Any]]:
    coll = get_collection()
    if coll.count() == 0:
        return []
    qvec = embed_texts([query])[0]
    res = coll.query(query_embeddings=[qvec], n_results=top_k)
    out: list[dict[str, Any]] = []
    docs = (res.get("documents") or [[]])[0]
    metas = (res.get("metadatas") or [[]])[0]
    for doc, meta in zip(docs, metas):
        out.append({
            "document_id": meta.get("document_id"),
            "filename": meta.get("filename"),
            "snippet": doc[:300],
            "text": doc,
        })
    return out
