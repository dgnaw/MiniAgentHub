import logging as log
import os
import tempfile as tmp
from functools import lru_cache
from pathlib import Path
from typing import Any

from langchain_community.document_loaders import Docx2txtLoader, PyPDFLoader, TextLoader
from langchain_core.documents import Document
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_postgres.vectorstores import PGVector
from langchain_text_splitters import (
    CharacterTextSplitter,
    MarkdownTextSplitter,
    RecursiveCharacterTextSplitter,
)
from sqlalchemy import text

from src import storage
from src.config import settings

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".md", ".csv"}


def _normalize_pg_url(url: str) -> str:
    """Ensure SQLAlchemy + psycopg3 dialect prefix for langchain-postgres."""
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://"):]
    if url.startswith("postgresql://") and "+psycopg" not in url:
        return "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


def load_documents_from_bytes(file_name: str, data: bytes) -> list[Document]:
    suffix = Path(file_name).suffix.lower()
    if suffix not in ALLOWED_EXTENSIONS:
        raise ValueError(f"Unsupported file extension: {suffix}")

    temp = tmp.NamedTemporaryFile(suffix=suffix, delete=False)
    temp.write(data)
    temp.close()
    try:
        loaders = {
            ".pdf": PyPDFLoader,
            ".docx": Docx2txtLoader,
            ".txt": lambda path: TextLoader(path, encoding="utf-8"),
            ".md": lambda path: TextLoader(path, encoding="utf-8"),
            ".csv": lambda path: TextLoader(path, encoding="utf-8"),
        }
        return loaders[suffix](temp.name).load()
    except Exception as e:
        log.error("Error loading document %s: %s", file_name, e)
        raise
    finally:
        if os.path.exists(temp.name):
            os.unlink(temp.name)


def load_documents(namespace: str, file_name: str) -> list[Document]:
    data = storage.download(namespace, file_name)
    return load_documents_from_bytes(file_name, data)


def split_documents_with_config(
    documents: list[Document],
    *,
    splitter_type: str = "recursive",
    chunk_size: int | None = None,
    chunk_overlap: int | None = None,
    custom_separator: str | None = None,
) -> list[Document]:
    size = max(100, int(chunk_size or settings.chunk_size))
    overlap = max(0, min(int(chunk_overlap if chunk_overlap is not None else settings.chunk_overlap), size - 1))

    st = (splitter_type or "recursive").strip().lower()
    if st == "markdown":
        if custom_separator and custom_separator.strip():
            # Allow user-specified separator like "\n---\n" or "\n\n"
            sep = custom_separator.replace("\\n", "\n")
            splitter = CharacterTextSplitter(
                separator=sep,
                chunk_size=size,
                chunk_overlap=overlap,
            )
        else:
            splitter = MarkdownTextSplitter(
                chunk_size=size,
                chunk_overlap=overlap,
            )
    else:
        splitter = RecursiveCharacterTextSplitter(
            chunk_size=size,
            chunk_overlap=overlap,
        )

    chunks = splitter.split_documents(documents)
    log.info(
        "Split %d documents into %d chunks (splitter=%s, size=%d, overlap=%d)",
        len(documents),
        len(chunks),
        st,
        size,
        overlap,
    )
    return chunks


def split_documents(documents: list[Document]) -> list[Document]:
    return split_documents_with_config(documents)


def preview_chunks_from_bytes(
    file_name: str,
    data: bytes,
    *,
    splitter_type: str = "recursive",
    chunk_size: int | None = None,
    chunk_overlap: int | None = None,
    custom_separator: str | None = None,
    preview_limit: int | None = None,
) -> dict[str, Any]:
    documents = load_documents_from_bytes(file_name, data)
    chunks = split_documents_with_config(
        documents,
        splitter_type=splitter_type,
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        custom_separator=custom_separator,
    )

    total_chunks = len(chunks)
    total_chars = sum(len(c.page_content or "") for c in chunks)
    selected = chunks[:preview_limit] if preview_limit and preview_limit > 0 else chunks

    serialized = []
    for idx, chunk in enumerate(selected, start=1):
        meta = dict(chunk.metadata or {})
        meta.pop("source", None)
        meta["file_name"] = file_name
        serialized.append(
            {
                "chunk_no": idx,
                "page_content": chunk.page_content,
                "metadata": meta,
            }
        )

    return {
        "total_chunks": total_chunks,
        "total_chars": total_chars,
        "chunks": serialized,
    }


@lru_cache(maxsize=1)
def get_embeddings() -> HuggingFaceEmbeddings:
    return HuggingFaceEmbeddings(
        model_name=settings.embedding_model,
        model_kwargs={"device": settings.embedding_device},
        encode_kwargs={"normalize_embeddings": True},
    )


@lru_cache(maxsize=1)
def connect_to_pgvector() -> PGVector:
    try:
        embedding_model = get_embeddings()
        vectorstore = PGVector(
            embeddings=embedding_model,
            collection_name="documents",
            connection=_normalize_pg_url(settings.database_url),
            use_jsonb=True,
        )
        log.info("Connected to PGVector database")
    except Exception as e:
        log.error("Error connecting to PGVector: %s", e)
        raise
    return vectorstore


def upsert_prebuilt_chunks(
    *,
    namespace: str,
    doc_id: str,
    file_name: str,
    chunks: list[dict[str, Any]],
) -> int:
    """Embed and upsert pre-split (and possibly user-edited) chunks into PGVector."""
    vectorstore = connect_to_pgvector()
    delete_doc_vectors(vectorstore, namespace, doc_id)

    if not chunks:
        _invalidate_corpus_stats(namespace)
        return 0

    docs: list[Document] = []
    for idx, item in enumerate(chunks, start=1):
        content = (item.get("page_content") or "").strip()
        if not content:
            continue
        meta = dict(item.get("metadata") or {})
        meta["user_id"] = namespace
        meta["namespace"] = namespace
        meta["doc_id"] = doc_id
        meta["file_name"] = file_name
        meta["chunk_no"] = item.get("chunk_no", idx)
        docs.append(Document(page_content=content, metadata=meta))

    if docs:
        vectorstore.add_documents(docs)

    _invalidate_corpus_stats(namespace)
    log.info("Upserted %d prebuilt chunks for namespace=%s doc_id=%s", len(docs), namespace, doc_id)
    return len(docs)


def ingest_bytes(namespace: str, file_name: str, data: bytes) -> int:
    """Store document, chunk, embed, and upsert into PGVector under `namespace`."""
    storage.upload(namespace, file_name, data)
    vectorstore = connect_to_pgvector()

    documents = load_documents_from_bytes(file_name, data)
    if not documents:
        log.warning("Empty document %s for namespace %s", file_name, namespace)
        return 0

    chunks = split_documents(documents)
    for chunk in chunks:
        chunk.metadata["user_id"] = namespace
        chunk.metadata["namespace"] = namespace
        chunk.metadata["file_name"] = file_name

    delete_user_file_vectors(vectorstore, namespace, file_name)
    vectorstore.add_documents(chunks)
    _invalidate_corpus_stats(namespace)
    log.info("Upserted %d chunks for namespace %s, file %s", len(chunks), namespace, file_name)
    return len(chunks)


def load_or_build(user_id: str = None, files_to_rebuild: list[str] = None) -> PGVector | None:
    vectorstore = connect_to_pgvector()
    if not user_id or not files_to_rebuild:
        log.warning("load_or_build requires namespace/user_id and files_to_rebuild")
        return None

    file_name = files_to_rebuild[0]
    documents = load_documents(user_id, file_name)
    if not documents:
        return None

    chunks = split_documents(documents)
    for chunk in chunks:
        chunk.metadata["user_id"] = user_id
        chunk.metadata["namespace"] = user_id
        chunk.metadata["file_name"] = file_name

    delete_user_file_vectors(vectorstore, user_id, file_name)
    vectorstore.add_documents(chunks)
    _invalidate_corpus_stats(user_id)
    return vectorstore


def delete_doc_vectors(vectorstore, namespace: str, doc_id: str) -> None:
    with vectorstore._engine.connect() as conn:
        statement = text(
            """
            DELETE FROM langchain_pg_embedding
            WHERE collection_id = (
                SELECT uuid
                FROM langchain_pg_collection
                WHERE name = :coll_name
            )
            AND cmetadata->>'user_id' = :uid
            AND cmetadata->>'doc_id' = :doc_id
            """
        )
        conn.execute(
            statement,
            {
                "coll_name": "documents",
                "uid": namespace,
                "doc_id": doc_id,
            },
        )
        conn.commit()
    _invalidate_corpus_stats(namespace)


def delete_store_vectors(vectorstore, namespace: str) -> None:
    with vectorstore._engine.connect() as conn:
        statement = text(
            """
            DELETE FROM langchain_pg_embedding
            WHERE collection_id = (
                SELECT uuid
                FROM langchain_pg_collection
                WHERE name = :coll_name
            )
            AND cmetadata->>'user_id' = :uid
            """
        )
        conn.execute(
            statement,
            {
                "coll_name": "documents",
                "uid": namespace,
            },
        )
        conn.commit()
    _invalidate_corpus_stats(namespace)


def delete_user_file_vectors(vectorstore, user_id: str, file_name: str) -> None:
    with vectorstore._engine.connect() as conn:
        statement = text(
            """
            DELETE FROM langchain_pg_embedding
            WHERE collection_id = (
                SELECT uuid
                FROM langchain_pg_collection
                WHERE name = :coll_name
            )
            AND cmetadata->>'user_id' = :uid
            AND cmetadata->>'file_name' = :fname
            """
        )
        conn.execute(
            statement,
            {
                "coll_name": "documents",
                "uid": user_id,
                "fname": file_name,
            },
        )
        conn.commit()

    _invalidate_corpus_stats(user_id)


def _invalidate_corpus_stats(user_id: str) -> None:
    from src.retrieval_factory import invalidate_corpus_stats

    invalidate_corpus_stats(user_id)
