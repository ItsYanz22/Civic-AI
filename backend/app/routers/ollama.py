from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
import httpx
import os
from typing import Optional, Dict, Any

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

router = APIRouter(prefix="/ollama", tags=["ollama"])

CANDIDATE_MODELS = [
    os.getenv("OLLAMA_MODEL", settings.OLLAMA_MODEL or "gemma"),
    "gemma",
    "gemma:latest",
    "gemma:4",
    "gemma2",
]


class CompletionRequest(BaseModel):
    prompt: str = Field(..., description="Prompt text to send to Gemma 4")
    max_tokens: int = Field(512, description="Maximum tokens to generate")
    model: Optional[str] = Field(None, description="Optional override model name")


@router.post("/gemma4")
async def gemma4(request: CompletionRequest) -> Dict[str, Any]:
    """Execute local inference against Ollama running Gemma 4."""
    ollama_host = os.getenv("OLLAMA_HOST", settings.OLLAMA_HOST or "http://localhost:11434").rstrip("/")
    models_to_try = [request.model] if request.model else CANDIDATE_MODELS
    # Remove duplicates while preserving order
    models_to_try = list(dict.fromkeys(m for m in models_to_try if m))

    last_error = None

    async with httpx.AsyncClient(timeout=120.0) as client:
        for model in models_to_try:
            payload = {
                "model": model,
                "prompt": request.prompt,
                "stream": False,
                "options": {"num_predict": request.max_tokens},
            }

            try:
                resp = await client.post(f"{ollama_host}/api/generate", json=payload)
                if resp.status_code == 404:
                    # Model not found on local Ollama, try next fallback
                    logger.warning(f"Ollama model '{model}' not found at {ollama_host}. Trying next fallback...")
                    continue

                if resp.status_code != 200:
                    logger.error(f"Ollama returned HTTP {resp.status_code}: {resp.text}")
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail=f"Ollama service error (HTTP {resp.status_code}): {resp.text}",
                    )

                data = resp.json()
                logger.info("ollama.generation.success", model=model, duration_ns=data.get("total_duration"))
                return data

            except httpx.ConnectError as e:
                logger.error("ollama.connection_error", host=ollama_host, error=str(e))
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail=f"Local Ollama server is not reachable at {ollama_host}. Run 'ollama serve' in your terminal.",
                )
            except httpx.TimeoutException as e:
                logger.error("ollama.timeout", host=ollama_host, error=str(e))
                raise HTTPException(
                    status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                    detail="Inference timed out after 120 seconds. Ensure your system has sufficient RAM for Gemma.",
                )
            except HTTPException:
                raise
            except Exception as e:
                last_error = e
                logger.error(f"Unexpected error communicating with Ollama: {e}")

    # If all models failed or were not found
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=(
            f"None of the candidate Gemma models ({', '.join(models_to_try)}) were found on Ollama at {ollama_host}. "
            "Please run 'ollama pull gemma' to download the model."
        ),
    )
