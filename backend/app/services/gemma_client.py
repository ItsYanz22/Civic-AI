import json
import os
import re
import httpx
from datetime import datetime
from pydantic import BaseModel, ValidationError
from typing import List, Dict, Any, Optional
from app.core.logging import get_logger

logger = get_logger(__name__)

OLLAMA_HOST = os.getenv("OLLAMA_HOST", "http://localhost:11434").rstrip("/")
OLLAMA_URL = f"{OLLAMA_HOST}/api/generate"
OLLAMA_CHAT_URL = f"{OLLAMA_HOST}/api/chat"
DEFAULT_MODEL = os.getenv("OLLAMA_MODEL", "gemma")

CANDIDATE_MODELS = list(dict.fromkeys([
    DEFAULT_MODEL,
    "gemma",
    "gemma:latest",
    "gemma4:latest",
    "gemma:4",
    "gemma2",
]))


class EligibilitySchema(BaseModel):
    status: str
    text: str


class AnalyzeResponseSchema(BaseModel):
    explanation: str
    eligibility: EligibilitySchema
    checklist: List[str]
    missing_documents: List[str]


async def call_gemma_json(prompt: str, max_retries: int = 2) -> Dict[str, Any]:
    """
    Calls Gemma local Ollama instance and expects a JSON response matching AnalyzeResponseSchema.
    Includes fallback model retry and JSON repair pass.
    """
    now = datetime.now()
    current_date_str = now.strftime("%B %d, %Y")
    current_year = now.year

    full_prompt = (
        f"CURRENT TEMPORAL METRICS: Today is {current_date_str} (Year: {current_year}). "
        f"Always calculate age and eligibility relative to {current_year}.\n\n"
        f"{prompt}\n\n"
        "You MUST output valid JSON. No markdown formatting block (like ```json), no preamble, no trailing text. "
        "Just the raw JSON object matching this schema:\n"
        "{\n"
        '  "explanation": "string",\n'
        '  "eligibility": {"status": "likely|action-needed|confirmed", "text": "string"},\n'
        '  "checklist": ["string", "string"],\n'
        '  "missing_documents": ["string", "string"]\n'
        "}\n"
    )

    async with httpx.AsyncClient(timeout=120.0) as client:
        for model in CANDIDATE_MODELS:
            for attempt in range(max_retries + 1):
                try:
                    response = await client.post(
                        OLLAMA_URL,
                        json={
                            "model": model,
                            "prompt": full_prompt,
                            "stream": False,
                            "format": "json",
                        },
                    )
                    if response.status_code == 404:
                        logger.warning(f"Ollama model '{model}' not found, trying next candidate...")
                        break

                    response.raise_for_status()
                    result_text = response.json().get("response", "")

                    parsed = _repair_and_parse_json(result_text)
                    AnalyzeResponseSchema(**parsed)
                    return parsed

                except (json.JSONDecodeError, ValidationError) as e:
                    logger.warning(
                        f"Gemma ({model}) JSON parse/validation failed on attempt {attempt+1}: {e}"
                    )
                    if attempt == max_retries:
                        break
                    continue
                except httpx.ConnectError as e:
                    logger.error(f"Cannot connect to Ollama at {OLLAMA_HOST}: {e}")
                    raise RuntimeError(f"Ollama is not running at {OLLAMA_HOST}. Start it with 'ollama serve'.")
                except Exception as e:
                    logger.error(f"Error communicating with Ollama ({model}): {e}")
                    break

    raise RuntimeError("Failed to generate valid JSON from local Gemma model. Ensure 'ollama serve' is running and 'ollama pull gemma' has completed.")


async def call_gemma_chat(history: List[Dict[str, str]], new_message: str) -> str:
    """
    Basic conversational call carrying previous context with strict temporal grounding.
    """
    now = datetime.now()
    current_date_str = now.strftime("%B %d, %Y")
    current_year = now.year

    messages = [
        {
            "role": "system",
            "content": (
                f"You are CivicAI, a helpful public service assistant.\n"
                f"CURRENT TEMPORAL METRICS:\n"
                f"- Today's exact date: {current_date_str}.\n"
                f"- Current Year: {current_year}.\n"
                f"- Rules: Always calculate user age, scheme validity, and deadlines using {current_year} and {current_date_str}.\n"
                f"- For example: A person born in 2008 is currently 18 years old in {current_year}. Never assume it is 2024 or any past year."
            ),
        }
    ]

    for msg in history:
        messages.append({"role": msg.get("role", "user"), "content": msg.get("content", "")})

    messages.append({"role": "user", "content": new_message})

    async with httpx.AsyncClient(timeout=120.0) as client:
        for model in CANDIDATE_MODELS:
            try:
                response = await client.post(
                    OLLAMA_CHAT_URL,
                    json={
                        "model": model,
                        "messages": messages,
                        "stream": False,
                    },
                )
                if response.status_code == 404:
                    logger.warning(f"Ollama chat model '{model}' not found, trying next candidate...")
                    continue

                response.raise_for_status()
                return response.json().get("message", {}).get("content", "")
            except httpx.ConnectError as e:
                logger.error(f"Cannot connect to Ollama Chat API at {OLLAMA_HOST}: {e}")
                raise RuntimeError(f"Ollama server is unreachable at {OLLAMA_HOST}. Start it with 'ollama serve'.")
            except Exception as e:
                logger.error(f"Error communicating with Ollama Chat API ({model}): {e}")

    raise RuntimeError("Failed to get response from local Gemma chat model. Ensure Ollama is running.")


def _repair_and_parse_json(text: str) -> Dict[str, Any]:
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass

    match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if match:
        try:
            return json.loads(match.group(1))
        except json.JSONDecodeError:
            pass

    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            return json.loads(text[start : end + 1])
        except json.JSONDecodeError:
            pass

    raise json.JSONDecodeError("Could not repair JSON", text, 0)
