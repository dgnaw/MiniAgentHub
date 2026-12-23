from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Optional LLM setting (only needed if using standalone RAG chain)
    groq_api_key: str = ""
    groq_model: str = "qwen/qwen3.8-27b"

    # Embedding setting (100% Free local multilingual model)
    embedding_model: str = "BAAI/bge-m3"
    embedding_device: str = "cpu"

    # Chunking
    chunk_size: int = 1200
    chunk_overlap: int = 200

    top_k: int = 5
    score_threshold: float = 0.0

    # Hybrid lexical boost on dense top-N
    hybrid_enabled: bool = True
    hybrid_candidates: int = 20
    hybrid_max_df_ratio: float = 0.02
    hybrid_rrf_k: int = 60
    hybrid_digit_weight: float = 2.0

    # PostgreSQL + pgvector connection (shared with MiniAgentHub or dedicated)
    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/miniagenthub"

    # Local document storage directory (replaces Supabase Storage)
    storage_dir: str = "./rag_storage"

    # Internal service authentication key shared with MiniAgentHub-Backend
    rag_internal_api_key: str = "miniagenthub-internal-rag-secret"

    # Optional LangSmith tracing
    langsmith_tracing: str = "false"
    langsmith_endpoint: str = "https://api.smith.langchain.com"
    langsmith_api_key: str = ""
    langsmith_project: str = "miniagenthub-rag"
    langsmith_agent_id: str = ""
    langsmith_agent_environment: str = "local"

    model_config = {"env_file": ".env", "extra": "ignore"}


settings = Settings()
