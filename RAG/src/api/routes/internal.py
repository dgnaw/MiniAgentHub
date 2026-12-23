"""Internal API routes consumed exclusively by MiniAgentHub-Backend."""

from __future__ import annotations

import hmac
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel

from src import storage
from src.config import settings
from src.ingestion import (
    ALLOWED_EXTENSIONS,
    connect_to_pgvector,
    delete_doc_vectors,
    delete_store_vectors,
    delete_user_file_vectors,
    ingest_bytes,
    preview_chunks_from_bytes,
    upsert_prebuilt_chunks,
)
from src.prompt_context import format_context
from src.retrieval.types import RetrievalResult
from src.retrieval_factory import retrieve, retrieve_multi

router = APIRouter()


def verify_internal_key(x_internal_api_key: str = Header(default="")) -> None:
    expected = (settings.rag_internal_api_key or "").strip()
    if not expected:
        raise HTTPException(status_code=500, detail="RAG_INTERNAL_API_KEY is not configured")
    if not hmac.compare_digest(x_internal_api_key or "", expected):
        raise HTTPException(status_code=401, detail="Invalid internal API key")


class RetrieveRequest(BaseModel):
    query: str
    namespace: str
    top_k: int | None = None


class RetrieveMultiRequest(BaseModel):
    query: str
    store_ids: list[str]
    top_k: int | None = None


class DeleteDocumentRequest(BaseModel):
    namespace: str
    file_name: str


class ChunkPayload(BaseModel):
    chunk_no: int = 1
    page_content: str
    metadata: dict[str, Any] = {}


class UpsertChunksRequest(BaseModel):
    store_id: str
    doc_id: str
    file_name: str
    chunks: list[ChunkPayload]


@router.get("/health")
async def health():
    return {
        "status": "ok",
        "embedding_model": settings.embedding_model,
        "hybrid_enabled": settings.hybrid_enabled,
    }


@router.post("/preview-chunks", dependencies=[Depends(verify_internal_key)])
async def preview_chunks(
    file: UploadFile = File(...),
    file_name: str | None = Form(default=None),
    splitter_type: str = Form(default="recursive"),
    chunk_size: int = Form(default=1200),
    chunk_overlap: int = Form(default=200),
    custom_separator: str | None = Form(default=None),
    preview_limit: int = Form(default=20),
):
    target_name = Path(file_name or file.filename or "").name
    ext = Path(target_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type {ext}. Allowed: {sorted(ALLOWED_EXTENSIONS)}",
        )
    content = await file.read()
    return preview_chunks_from_bytes(
        target_name,
        content,
        splitter_type=splitter_type,
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        custom_separator=custom_separator,
        preview_limit=preview_limit,
    )


@router.post("/process-file", dependencies=[Depends(verify_internal_key)])
async def process_file(
    file: UploadFile = File(...),
    file_name: str | None = Form(default=None),
    splitter_type: str = Form(default="recursive"),
    chunk_size: int = Form(default=1200),
    chunk_overlap: int = Form(default=200),
    custom_separator: str | None = Form(default=None),
):
    target_name = Path(file_name or file.filename or "").name
    ext = Path(target_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type {ext}. Allowed: {sorted(ALLOWED_EXTENSIONS)}",
        )
    content = await file.read()
    return preview_chunks_from_bytes(
        target_name,
        content,
        splitter_type=splitter_type,
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        custom_separator=custom_separator,
        preview_limit=None,
    )


@router.post("/upsert-chunks", dependencies=[Depends(verify_internal_key)])
async def upsert_chunks(req: UpsertChunksRequest):
    namespace = f"store:{req.store_id}"
    count = upsert_prebuilt_chunks(
        namespace=namespace,
        doc_id=req.doc_id,
        file_name=req.file_name,
        chunks=[c.model_dump() for c in req.chunks],
    )
    return {
        "store_id": req.store_id,
        "doc_id": req.doc_id,
        "upserted_chunks": count,
    }


@router.delete("/stores/{store_id}", dependencies=[Depends(verify_internal_key)])
async def delete_store(store_id: str):
    namespace = f"store:{store_id}"
    vectorstore = connect_to_pgvector()
    delete_store_vectors(vectorstore, namespace)
    return {"deleted": True, "store_id": store_id}


@router.delete("/stores/{store_id}/docs/{doc_id}", dependencies=[Depends(verify_internal_key)])
async def delete_store_doc(store_id: str, doc_id: str):
    namespace = f"store:{store_id}"
    vectorstore = connect_to_pgvector()
    delete_doc_vectors(vectorstore, namespace, doc_id)
    return {"deleted": True, "store_id": store_id, "doc_id": doc_id}


@router.post("/retrieve-multi", dependencies=[Depends(verify_internal_key)])
async def retrieve_multi_stores(req: RetrieveMultiRequest):
    namespaces = [f"store:{sid}" for sid in req.store_ids if sid]
    pairs, elapsed_ms = retrieve_multi(req.query, namespaces=namespaces, k=req.top_k)
    chunks_only = [chunk for _, chunk in pairs]
    context = format_context(
        RetrievalResult(
            chunks=chunks_only,
            query_used=req.query,
            strategy="dense+lexical" if settings.hybrid_enabled else "dense",
        )
    )
    sources = list(dict.fromkeys(c.source for c in chunks_only if c.source))
    return {
        "context": context,
        "sources": sources,
        "elapsed_ms": elapsed_ms,
        "chunks": [
            {
                "store_id": ns.removeprefix("store:"),
                "text": c.text,
                "source": c.source,
                "score": round(float(c.score), 4),
                "chunk_id": c.chunk_id,
            }
            for ns, c in pairs
        ],
    }


# Legacy single-namespace endpoints kept for compatibility
@router.post("/ingest", dependencies=[Depends(verify_internal_key)])
async def ingest_document(
    file: UploadFile = File(...),
    namespace: str = Form(...),
    file_name: str | None = Form(default=None),
):
    target_name = Path(file_name or file.filename or "").name
    ext = Path(target_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type {ext}. Allowed: {sorted(ALLOWED_EXTENSIONS)}",
        )

    content = await file.read()
    chunk_count = ingest_bytes(namespace=namespace, file_name=target_name, data=content)
    return {
        "namespace": namespace,
        "file_name": target_name,
        "chunk_count": chunk_count,
    }


@router.delete("/documents", dependencies=[Depends(verify_internal_key)])
async def delete_document(req: DeleteDocumentRequest):
    storage.remove(req.namespace, req.file_name)
    vectorstore = connect_to_pgvector()
    delete_user_file_vectors(vectorstore, user_id=req.namespace, file_name=req.file_name)
    return {
        "deleted": True,
        "namespace": req.namespace,
        "file_name": req.file_name,
    }


@router.post("/retrieve", dependencies=[Depends(verify_internal_key)])
async def retrieve_chunks(req: RetrieveRequest):
    result = retrieve(req.query, user_id=req.namespace, k=req.top_k)
    context = format_context(result)
    sources = list(dict.fromkeys(c.source for c in result.chunks if c.source))
    return {
        "context": context,
        "sources": sources,
        "chunks": [
            {
                "text": c.text,
                "source": c.source,
                "score": c.score,
                "chunk_id": c.chunk_id,
            }
            for c in result.chunks
        ],
    }
