"""SQLite helpers for conversations, messages, documents."""
from __future__ import annotations

import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "app.db"
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

_lock = threading.Lock()
_conn: sqlite3.Connection | None = None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_conn() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
        _conn.row_factory = sqlite3.Row
        _conn.execute("PRAGMA foreign_keys = ON")
    return _conn


def init_db() -> None:
    with _lock:
        c = get_conn()
        c.executescript(
            """
            CREATE TABLE IF NOT EXISTS conversations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id INTEGER NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS documents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL,
                stored_path TEXT NOT NULL,
                size INTEGER NOT NULL,
                chunks INTEGER NOT NULL DEFAULT 0,
                uploaded_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);
            """
        )
        c.commit()


# --- conversations ---

def create_conversation(title: str) -> int:
    with _lock:
        c = get_conn()
        now = _now()
        cur = c.execute(
            "INSERT INTO conversations (title, created_at, updated_at) VALUES (?, ?, ?)",
            (title, now, now),
        )
        c.commit()
        return cur.lastrowid


def list_conversations() -> list[dict[str, Any]]:
    with _lock:
        c = get_conn()
        rows = c.execute(
            """
            SELECT c.id, c.title, c.created_at, c.updated_at,
                   (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
            FROM conversations c
            ORDER BY c.updated_at DESC
            """
        ).fetchall()
        return [dict(r) for r in rows]


def get_conversation(conv_id: int) -> dict[str, Any] | None:
    with _lock:
        c = get_conn()
        row = c.execute("SELECT id, title, created_at, updated_at FROM conversations WHERE id=?", (conv_id,)).fetchone()
        if not row:
            return None
        msgs = c.execute(
            "SELECT id, role, content, created_at FROM messages WHERE conversation_id=? ORDER BY id ASC",
            (conv_id,),
        ).fetchall()
        d = dict(row)
        d["messages"] = [dict(m) for m in msgs]
        return d


def delete_conversation(conv_id: int) -> bool:
    with _lock:
        c = get_conn()
        cur = c.execute("DELETE FROM conversations WHERE id=?", (conv_id,))
        c.commit()
        return cur.rowcount > 0


def touch_conversation(conv_id: int) -> None:
    with _lock:
        c = get_conn()
        c.execute("UPDATE conversations SET updated_at=? WHERE id=?", (_now(), conv_id))
        c.commit()


def update_conversation_title(conv_id: int, title: str) -> None:
    with _lock:
        c = get_conn()
        c.execute("UPDATE conversations SET title=? WHERE id=?", (title, conv_id))
        c.commit()


# --- messages ---

def add_message(conv_id: int, role: str, content: str) -> int:
    with _lock:
        c = get_conn()
        now = _now()
        cur = c.execute(
            "INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)",
            (conv_id, role, content, now),
        )
        c.execute("UPDATE conversations SET updated_at=? WHERE id=?", (now, conv_id))
        c.commit()
        return cur.lastrowid


def get_messages(conv_id: int) -> list[dict[str, Any]]:
    with _lock:
        c = get_conn()
        rows = c.execute(
            "SELECT id, role, content, created_at FROM messages WHERE conversation_id=? ORDER BY id ASC",
            (conv_id,),
        ).fetchall()
        return [dict(r) for r in rows]


# --- documents ---

def add_document(filename: str, stored_path: str, size: int, chunks: int) -> int:
    with _lock:
        c = get_conn()
        cur = c.execute(
            "INSERT INTO documents (filename, stored_path, size, chunks, uploaded_at) VALUES (?, ?, ?, ?, ?)",
            (filename, stored_path, size, chunks, _now()),
        )
        c.commit()
        return cur.lastrowid


def list_documents() -> list[dict[str, Any]]:
    with _lock:
        c = get_conn()
        rows = c.execute(
            "SELECT id, filename, size, chunks, uploaded_at FROM documents ORDER BY uploaded_at DESC"
        ).fetchall()
        return [dict(r) for r in rows]


def get_document(doc_id: int) -> dict[str, Any] | None:
    with _lock:
        c = get_conn()
        row = c.execute(
            "SELECT id, filename, stored_path, size, chunks, uploaded_at FROM documents WHERE id=?",
            (doc_id,),
        ).fetchone()
        return dict(row) if row else None


def delete_document(doc_id: int) -> bool:
    with _lock:
        c = get_conn()
        cur = c.execute("DELETE FROM documents WHERE id=?", (doc_id,))
        c.commit()
        return cur.rowcount > 0
