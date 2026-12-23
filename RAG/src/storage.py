"""Local filesystem storage adapter for RAG documents (replaces Supabase Storage).

Every file is isolated under `{storage_dir}/{safe_namespace}/{safe_file_name}`.
"""

from __future__ import annotations

import logging as log
import re
from datetime import datetime, timezone
from pathlib import Path

from src.config import settings


def _safe_namespace(namespace: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "_", namespace.strip())
    if not cleaned or cleaned in {".", ".."}:
        raise ValueError(f"Invalid namespace: {namespace!r}")
    return cleaned


def _object_path(namespace: str, file_name: str) -> Path:
    name = Path(file_name).name
    if not name or name in {".", ".."}:
        raise ValueError(f"Invalid file name: {file_name!r}")
    root = Path(settings.storage_dir).resolve()
    target = (root / _safe_namespace(namespace) / name).resolve()
    if root not in target.parents:
        raise ValueError(f"Path traversal detected for {file_name!r}")
    return target


def download(namespace: str, file_name: str) -> bytes:
    path = _object_path(namespace, file_name)
    if not path.is_file():
        raise FileNotFoundError(f"Document not found: {namespace}/{file_name}")
    log.info("Reading local RAG file %s", path)
    return path.read_bytes()


def list_files(namespace: str) -> list[dict]:
    ns_dir = (Path(settings.storage_dir).resolve() / _safe_namespace(namespace))
    if not ns_dir.is_dir():
        return []
    files = []
    for item in sorted(ns_dir.iterdir()):
        if not item.is_file():
            continue
        stat = item.stat()
        files.append(
            {
                "name": item.name,
                "size": stat.st_size,
                "created_at": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
            }
        )
    return files


def upload(namespace: str, file_name: str, content: bytes) -> None:
    path = _object_path(namespace, file_name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    log.info("Stored local RAG file %s (%d bytes)", path, len(content))


def remove(namespace: str, file_name: str) -> None:
    path = _object_path(namespace, file_name)
    if path.is_file():
        path.unlink()
        log.info("Removed local RAG file %s", path)
