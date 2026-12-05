import os
import json
import httpx
from datetime import datetime
from typing import Dict, Any, List
from pydantic import ValidationError
from fastapi import HTTPException
from app.services.ai_provider import AIProvider
from app.services.gemma_client import AnalyzeResponseSchema, _repair_and_parse_json
from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

GEMINI_MODELS = [
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-1.5-flash",
]

def _get_system_instruction() -> dict:
    now = datetime.now()
    current_date_str = now.strftime("%B %d, %Y")
    current_year = now.year
    return {
        "parts": [{
            "text": (
                f"You are CivicAI, an intelligent and accurate public service assistant.\n"
                f"CURRENT TEMPORAL ANCHOR & METRICS:\n"
                f"- Today's date: {current_date_str}.\n"
                f"- Current Year: {current_year}.\n"
                f"- Temporal Rules: Always calculate the user's age, deadlines, and scheme eligibility relative to {current_year} and {current_date_str}.\n"
                f"- For example: A person born in 2008 is 18 years old in {current_year}. NEVER assume the current year is 2024 or any other past year."
            )
        }]
    }

class GeminiProvider(AIProvider):
    def __init__(self):
        raw_key = settings.GEMINI_API_KEY or os.environ.get("GEMINI_API_KEY", "")
        self.api_key = raw_key.strip("\"' \r\n\t")
        if not self.api_key:
            raise HTTPException(
                status_code=400, 
                detail="Gemini API Key is missing. Please set GEMINI_API_KEY in .env to use the Gemini provider."
            )

    async def _post_with_fallback(self, client: httpx.AsyncClient, payload: dict) -> dict:
        # Inject system temporal instruction into every request
        if "system_instruction" not in payload:
            payload["system_instruction"] = _get_system_instruction()

        last_error = None
        for model in GEMINI_MODELS:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={self.api_key}"
            try:
                res = await client.post(url, json=payload)
                if res.status_code == 404:
                    logger.warning(f"Model {model} returned 404, attempting fallback to next model...")
                    continue
                res.raise_for_status()
                return res.json()
            except httpx.HTTPStatusError as e:
                last_error = e
                if e.response.status_code == 404:
                    continue
                raise
            except Exception as e:
                last_error = e
                raise
        if last_error:
            raise last_error
        raise RuntimeError("No Gemini models succeeded.")

    async def generate_json(self, prompt: str) -> Dict[str, Any]:
        full_prompt = (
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
        
        payload = {
            "contents": [{"parts": [{"text": full_prompt}]}]
        }
        
        async with httpx.AsyncClient(timeout=120.0) as client:
            try:
                data = await self._post_with_fallback(client, payload)
                
                candidates = data.get("candidates", [])
                if not candidates:
                    raise ValueError("No candidates returned by Gemini API.")
                parts = candidates[0].get("content", {}).get("parts", [])
                result_text = "".join(p.get("text", "") for p in parts if p.get("text"))
                if not result_text:
                    raise ValueError("Empty response text from Gemini API.")
                
                parsed = _repair_and_parse_json(result_text)
                AnalyzeResponseSchema(**parsed)
                return parsed
            except Exception as e:
                logger.error(f"Gemini API JSON generation failed: {e}")
                err_detail = "Failed to generate valid response from Gemini API."
                if hasattr(e, 'response') and e.response:
                    try:
                        err_json = e.response.json()
                        err_detail = err_json.get("error", {}).get("message", err_detail)
                    except Exception:
                        pass
                raise HTTPException(status_code=500, detail=err_detail)

    async def chat(self, history: List[Dict[str, str]], new_message: str) -> str:
        contents = []
        for msg in history:
            role = "user" if msg["role"] == "user" else "model"
            if msg["role"] == "system":
                continue
            contents.append({
                "role": role,
                "parts": [{"text": msg["content"]}]
            })
            
        contents.append({
            "role": "user",
            "parts": [{"text": new_message}]
        })
        
        payload = {"contents": contents}
        
        async with httpx.AsyncClient(timeout=120.0) as client:
            try:
                data = await self._post_with_fallback(client, payload)
                candidates = data.get("candidates", [])
                if not candidates:
                    raise ValueError("No candidates returned by Gemini API.")
                parts = candidates[0].get("content", {}).get("parts", [])
                reply = "".join(p.get("text", "") for p in parts if p.get("text"))
                return reply
            except Exception as e:
                logger.error(f"Gemini API chat failed: {e}")
                err_detail = "Failed to get chat response from Gemini API."
                if hasattr(e, 'response') and e.response:
                    try:
                        err_json = e.response.json()
                        err_detail = err_json.get("error", {}).get("message", err_detail)
                    except Exception:
                        pass
                raise HTTPException(status_code=500, detail=err_detail)
