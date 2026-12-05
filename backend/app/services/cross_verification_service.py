"""Service for cross-verifying scheme guidelines against application forms."""

from __future__ import annotations

import os
import re
import json
import httpx
from datetime import datetime
from typing import Dict, Any, List, Optional
from fastapi import HTTPException
from pydantic import ValidationError

from app.core.config import settings
from app.core.logging import get_logger
from app.schemas.guidelines import (
    GuidelinesCrossVerifyResponse,
    RequirementVerificationItem,
    VerificationSummary,
)
from app.services.gemma_client import _repair_and_parse_json

logger = get_logger(__name__)

GEMINI_MODELS = [
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-1.5-flash",
]

OLLAMA_HOST = os.getenv("OLLAMA_HOST", settings.OLLAMA_HOST or "http://localhost:11434").rstrip("/")
OLLAMA_URL = f"{OLLAMA_HOST}/api/generate"
CANDIDATE_MODELS = list(dict.fromkeys([
    os.getenv("OLLAMA_MODEL", settings.OLLAMA_MODEL or "gemma"),
    "gemma",
    "gemma:latest",
    "gemma4:latest",
    "gemma:4",
    "gemma2",
]))


def _normalize_status(raw_status: str) -> str:
    """Normalize status string to standard classifications."""
    s = (raw_status or "").strip().lower()
    if "partially" in s or "partial" in s:
        return "Partially Satisfied"
    if "unable" in s or "unverifiable" in s or "verify" in s:
        return "Unable to Verify"
    if "not" in s or "un-" in s or "unsatisfied" in s or "missing" in s or "fail" in s or "violate" in s:
        return "Not Satisfied"
    if "satisfied" in s or "eligible" in s or "pass" in s or "fulfilled" in s or "confirmed" in s:
        return "Satisfied"
    return "Unable to Verify"


def _build_cross_verification_prompt(
    guidelines_text: str,
    form_text: str,
    language: str,
) -> str:
    now = datetime.now()
    current_date_str = now.strftime("%B %d, %Y")
    current_year = now.year

    # Trim to avoid excessive payload if documents are extraordinarily large
    trimmed_guidelines = guidelines_text[:45000]
    trimmed_form = form_text[:30000]

    return f"""
You are CivicAI's senior cross-verification and compliance officer.
Your task is to perform an intelligent, rigorous cross-verification between:
1. GOVERNMENT SCHEME GUIDELINES: The official rules, eligibility criteria, mandatory conditions, income/land ceilings, exclusion criteria, and required documentation.
2. APPLICATION FORM: The applicant's submitted form (which may be completely filled, partially filled, missing fields, or contain contradictory data).

CURRENT METRICS & TEMPORAL ANCHORS:
- Today's Date: {current_date_str}
- Current Year: {current_year}
- All ages, certificate validity windows (e.g. 90-day validity rules), and deadlines must be calculated relative to {current_year} and {current_date_str}.

INTELLIGENCE & ACCURACY REQUIREMENTS:
1. Understand Meaning & Context: Do NOT rely on mere keyword matching. Understand the actual legal criteria in the guidelines and whether the facts stated in the application form satisfy or violate them.
2. Status Classifications: Every requirement MUST be classified into EXACTLY one of these four statuses:
   - "Satisfied": The form contains sufficient, verified information that fulfills the guideline requirement.
   - "Partially Satisfied": Relevant information is present, but it is incomplete, insufficient, lacks required attestation/co-ownership, or leaves crucial sub-details unverified.
   - "Not Satisfied": The required information or field is completely missing/blank OR the applicant's data explicitly violates/contradicts the guideline criteria.
   - "Unable to Verify": The requirement cannot be reliably evaluated because the guideline is ambiguous, requires external physical/departmental inspection, or the form does not provide enough context.
3. No Hallucinations: Do not fabricate applicant details or guideline clauses.
4. Distinguish Missing vs. Violating: Clearly specify in the explanation whether a requirement failed because data was missing or because applicant data directly violated the rule.
5. Traceability: For each requirement, pinpoint the specific guideline clause/section and the specific form field or section used.
6. Target Language: Provide all explanations, requirements text, and form descriptions in {language}. Keep the "status" field strictly as one of the 4 English enum strings: "Satisfied", "Partially Satisfied", "Not Satisfied", or "Unable to Verify".

---
SCHEME GUIDELINES TEXT:
{trimmed_guidelines}
---

APPLICATION FORM TEXT:
{trimmed_form}
---

You MUST output ONLY a valid raw JSON object (no markdown block, no preamble, no trailing commentary) following this schema:
{{
  "scheme_name": "Full official name of the scheme",
  "requirements": [
    {{
      "requirement_id": "REQ-1",
      "requirement": "Clear statement of the requirement/condition",
      "category": "Eligibility | Landholding | Income | Identity | Documentation | Exclusion",
      "status": "Satisfied" | "Partially Satisfied" | "Not Satisfied" | "Unable to Verify",
      "extracted_form_info": "Specific data found in form, or statement that information is missing/blank",
      "form_field": "Field or section name in the application form",
      "guideline_reference": "Section, clause, or page reference in the guidelines",
      "explanation": "Concise reasoning for the assigned status"
    }}
  ]
}}
"""


async def _call_gemini_cross_verify(prompt: str) -> Dict[str, Any]:
    raw_key = settings.GEMINI_API_KEY or os.environ.get("GEMINI_API_KEY", "")
    api_key = raw_key.strip("\"' \r\n\t")
    if not api_key:
        raise HTTPException(
            status_code=400,
            detail="Gemini API Key is missing. Please set GEMINI_API_KEY in .env.",
        )

    now = datetime.now()
    system_instruction = {
        "parts": [{
            "text": (
                f"You are CivicAI Compliance Auditor. Today is {now.strftime('%B %d, %Y')} ({now.year}). "
                "Evaluate legal scheme guidelines against submitted application forms with rigorous accuracy."
            )
        }]
    }

    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "system_instruction": system_instruction,
    }

    last_error = None
    async with httpx.AsyncClient(timeout=120.0) as client:
        for model in GEMINI_MODELS:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
            try:
                res = await client.post(url, json=payload)
                if res.status_code in (404, 429, 503):
                    logger.warning(f"Model {model} returned HTTP {res.status_code}, trying next model...")
                    last_error = HTTPException(status_code=res.status_code, detail=f"Model {model} returned {res.status_code}: {res.text[:150]}")
                    continue
                res.raise_for_status()
                data = res.json()
                candidates = data.get("candidates", [])
                if not candidates:
                    raise ValueError(f"No candidates returned by Gemini ({model}).")
                parts = candidates[0].get("content", {}).get("parts", [])
                result_text = "".join(p.get("text", "") for p in parts if p.get("text"))
                if not result_text.strip():
                    raise ValueError("Empty response text from Gemini API.")
                return _repair_and_parse_json(result_text)
            except Exception as e:
                logger.warning(f"Gemini call to {model} failed: {e}")
                last_error = e
                continue

    if last_error:
        raise HTTPException(status_code=500, detail=f"Gemini API request failed across all models: {str(last_error)}")
    raise HTTPException(status_code=500, detail="Gemini API request failed.")


async def _call_gemma_cross_verify(prompt: str) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=120.0) as client:
        for model in CANDIDATE_MODELS:
            try:
                res = await client.post(
                    OLLAMA_URL,
                    json={
                        "model": model,
                        "prompt": prompt,
                        "stream": False,
                        "format": "json",
                    },
                )
                if res.status_code == 404:
                    logger.warning(f"Ollama cross-verify model '{model}' not found, trying next...")
                    continue
                res.raise_for_status()
                text = res.json().get("response", "")
                return _repair_and_parse_json(text)
            except HTTPException:
                raise
            except Exception as e:
                logger.warning(f"Gemma cross-verify attempt with '{model}' failed: {e}")
                continue

    raise HTTPException(status_code=500, detail="Local Gemma cross-verification failed across all candidate models. Ensure 'ollama serve' is running.")


async def cross_verify_guidelines_and_form(
    guidelines_text: str,
    form_text: str,
    language: str = "English",
    provider: str = "gemini",
    guideline_filename: Optional[str] = None,
    form_filename: Optional[str] = None,
) -> Dict[str, Any]:
    """Execute cross-verification and return a structured report."""
    if not guidelines_text.strip():
        raise HTTPException(status_code=400, detail="Guidelines document contains no readable text.")
    if not form_text.strip():
        raise HTTPException(status_code=400, detail="Application form contains no readable text.")

    prompt = _build_cross_verification_prompt(guidelines_text, form_text, language)

    # Route provider
    norm_provider = (provider or "gemini").lower().strip()
    if norm_provider in ("gemma-local", "gemma", "ollama", "local"):
        try:
            raw_result = await _call_gemma_cross_verify(prompt)
        except Exception as ge:
            logger.warning(f"Local Gemma failed, falling back to Gemini API: {ge}")
            raw_result = await _call_gemini_cross_verify(prompt)
    else:
        raw_result = await _call_gemini_cross_verify(prompt)

    # Extract requirements array
    raw_reqs = raw_result.get("requirements", [])
    if not isinstance(raw_reqs, list) or len(raw_reqs) == 0:
        logger.warning("No requirements parsed from LLM, checking raw keys...")
        # Fallback if wrapped under a different key
        for k, v in raw_result.items():
            if isinstance(v, list) and len(v) > 0 and isinstance(v[0], dict):
                raw_reqs = v
                break

    parsed_items: List[RequirementVerificationItem] = []
    satisfied_cnt = 0
    partially_cnt = 0
    not_satisfied_cnt = 0
    unable_cnt = 0

    for idx, item in enumerate(raw_reqs, start=1):
        if not isinstance(item, dict):
            continue
        req_id = str(item.get("requirement_id") or f"REQ-{idx}")
        req_desc = str(item.get("requirement") or f"Requirement {idx}")
        category = str(item.get("category") or "General Eligibility")
        status = _normalize_status(item.get("status", "Unable to Verify"))
        extracted_info = str(item.get("extracted_form_info") or "Information not specified in form.")
        form_field = str(item.get("form_field") or "General / Unspecified Field")
        guideline_ref = str(item.get("guideline_reference") or "Guidelines Document")
        explanation = str(item.get("explanation") or "Evaluated against submitted form data.")

        if status == "Satisfied":
            satisfied_cnt += 1
        elif status == "Partially Satisfied":
            partially_cnt += 1
        elif status == "Not Satisfied":
            not_satisfied_cnt += 1
        else:
            unable_cnt += 1

        parsed_items.append(
            RequirementVerificationItem(
                requirement_id=req_id,
                requirement=req_desc,
                category=category,
                status=status,
                extracted_form_info=extracted_info,
                form_field=form_field,
                guideline_reference=guideline_ref,
                explanation=explanation,
            )
        )

    total_cnt = len(parsed_items)
    score = int(round((satisfied_cnt + 0.5 * partially_cnt) / max(1, total_cnt) * 100)) if total_cnt > 0 else 0
    scheme_name = str(raw_result.get("scheme_name") or "Government Scheme")

    summary = VerificationSummary(
        total_requirements=total_cnt,
        satisfied=satisfied_cnt,
        partially_satisfied=partially_cnt,
        not_satisfied=not_satisfied_cnt,
        unable_to_verify=unable_cnt,
        compliance_percentage=score,
        scheme_name=scheme_name,
        guideline_title=guideline_filename or "Scheme Guidelines",
        form_title=form_filename or "Application Form",
    )

    return {
        "scheme_name": scheme_name,
        "summary": summary.model_dump(),
        "requirements": [r.model_dump() for r in parsed_items],
    }
