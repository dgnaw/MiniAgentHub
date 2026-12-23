from contextlib import asynccontextmanager
import logging

from dotenv import load_dotenv

load_dotenv()

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.api.routes.internal import router as internal_router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(message)s",
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        logging.info("MiniAgentHub RAG Microservice ready to serve")
        yield
    finally:
        pass


app = FastAPI(title="MiniAgentHub RAG Service", lifespan=lifespan)
app.include_router(internal_router, prefix="/internal")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5000", "http://127.0.0.1:5000"],
    allow_headers=["Content-Type", "X-Internal-API-Key"],
    allow_methods=["GET", "POST", "DELETE"],
)
