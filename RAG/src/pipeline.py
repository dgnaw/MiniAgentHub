from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnableLambda, RunnablePassthrough
from src.llm_service import get_llm, get_prompt
from src.prompt_context import format_context
from src.retrieval_factory import retrieve
from functools import lru_cache

# Cache the RAG chain -> tránh việc tạo lại chain nhiều lần cho cùng một user_id, chỉ tạo 1 lần và cache lại
# TODO: Consider Redis or other caching mechanisms for production use
@lru_cache(maxsize=100)  
def get_or_create_rag_chain(user_id: str): 
    llm = get_llm()
    prompt = get_prompt()

    # Engine trả chunk có cấu trúc; việc dựng chuỗi cho prompt là của tầng này.
    # (Trước đây `{"context": retriever}` nhét thẳng str(list[Document]) vào prompt,
    # làm lộ user_id trong metadata.)
    def retrieve_context(question: str) -> str:
        return format_context(retrieve(question, user_id=user_id))

    rag_chain = (
        {"context": RunnableLambda(retrieve_context), "question": RunnablePassthrough()}
        | prompt
        | llm
        | StrOutputParser()
    )
    
    return rag_chain
