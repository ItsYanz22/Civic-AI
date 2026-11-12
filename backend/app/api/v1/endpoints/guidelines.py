"""Guidelines-Form Cross-Verification API Endpoints."""

from __future__ import annotations

import re
import uuid
from pathlib import Path
from typing import Optional, Dict, Any, List

from fastapi import APIRouter, UploadFile, File, Form, HTTPException, BackgroundTasks
from fastapi.responses import FileResponse

from app.core.logging import get_logger
from app.core.state import session_store, document_store
from app.services.document_parser import parse_document
from app.services.cloudinary_service import upload_document
from app.services.snowflake_service import log_analysis_session
from app.services.cross_verification_service import cross_verify_guidelines_and_form

logger = get_logger(__name__)

router = APIRouter()

MAX_FILE_SIZE = 15 * 1024 * 1024  # 15MB

# Path to data directory
DATA_DIR = Path(__file__).resolve().parent.parent.parent.parent.parent / "data"

# Registered Sample Scheme Pairs
SAMPLE_SCHEME_PRESETS = [
    {
        "id": "pmkisan",
        "title": "PM-KISAN Samman Nidhi",
        "category": "Agriculture & Farmers",
        "guideline_filename": "RevisedPM-KISANOperationalGuidelines(English).pdf",
        "guideline_rel_path": "pmkisan/RevisedPM-KISANOperationalGuidelines(English).pdf",
        "form_filename": "pmkisan_sample_application_form.pdf",
        "form_rel_path": "sample_forms/pmkisan_sample_application_form.pdf",
        "description": "Cross-references PM-KISAN Operational Guidelines against a real farmer application form (simulates missing Aadhaar and valid landholding).",
    },
    {
        "id": "pmay",
        "title": "Pradhan Mantri Awas Yojana (PMAY-U)",
        "category": "Housing & Urban",
        "guideline_filename": "RevisedFAQ_PMAY.pdf",
        "guideline_rel_path": "pmay/RevisedFAQ_PMAY.pdf",
        "form_filename": "pmay_sample_application_form.pdf",
        "form_rel_path": "sample_forms/pmay_sample_application_form.pdf",
        "description": "Verifies EWS income thresholds, property co-ownership, and certificate validity requirements against PMAY urban guidelines.",
    },
]


def _extract_text_from_session(session_id: str) -> Optional[str]:
    """Retrieve original extracted document text from stored session history."""
    history = session_store.get(session_id)
    if not history or not isinstance(history, list) or len(history) == 0:
        return None

    first_msg = history[0].get("content", "")
    # Look for Document Text block
    match = re.search(r"Document Text:\s*---\s*(.*?)\s*---\s*Perform the following tasks:", first_msg, re.DOTALL)
    if match:
        return match.group(1).strip()
    return None


@router.get("/samples")
async def list_sample_guideline_presets():
    """List bundled sample scheme presets with matching guidelines and application forms."""
    results = []
    for preset in SAMPLE_SCHEME_PRESETS:
        g_path = DATA_DIR / preset["guideline_rel_path"]
        f_path = DATA_DIR / preset["form_rel_path"]
        results.append({
            "id": preset["id"],
            "title": preset["title"],
            "category": preset["category"],
            "description": preset["description"],
            "guideline_filename": preset["guideline_filename"],
            "form_filename": preset["form_filename"],
            "guideline_available": g_path.exists(),
            "form_available": f_path.exists(),
        })
    return results


@router.get("/samples/{preset_id}/download-guideline")
async def download_sample_guideline(preset_id: str):
    """Download the sample guideline PDF for immediate viewing."""
    preset = next((p for p in SAMPLE_SCHEME_PRESETS if p["id"] == preset_id), None)
    if not preset:
        raise HTTPException(status_code=404, detail="Sample preset not found.")

    path = DATA_DIR / preset["guideline_rel_path"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="Guideline file not found on server.")

    return FileResponse(
        path=str(path),
        filename=preset["guideline_filename"],
        media_type="application/pdf",
    )


@router.get("/samples/{preset_id}/download-form")
async def download_sample_form(preset_id: str):
    """Download the sample application form PDF for immediate viewing."""
    preset = next((p for p in SAMPLE_SCHEME_PRESETS if p["id"] == preset_id), None)
    if not preset:
        raise HTTPException(status_code=404, detail="Sample preset not found.")

    path = DATA_DIR / preset["form_rel_path"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="Form file not found on server.")

    return FileResponse(
        path=str(path),
        filename=preset["form_filename"],
        media_type="application/pdf",
    )


@router.post("/cross-verify")
async def cross_verify_guidelines(
    background_tasks: BackgroundTasks,
    guideline_file: Optional[UploadFile] = File(None),
    form_file: Optional[UploadFile] = File(None),
    session_id: Optional[str] = Form(None),
    guideline_sample_id: Optional[str] = Form(None),
    form_sample_id: Optional[str] = Form(None),
    language: str = Form("English"),
    provider: str = Form("gemini"),
):
    """
    Intelligently cross-reference government scheme guidelines against an application form.
    
    Accepts:
    1. Guideline: uploaded file OR sample preset ID.
    2. Form: uploaded file OR session_id from previous 'Add Document' upload OR sample preset ID.
    """
    # 1. Resolve Guidelines Text
    guidelines_text = ""
    guideline_name = "Scheme Guidelines"
    guideline_url = None

    if guideline_file is not None and guideline_file.filename:
        content = await guideline_file.read()
        if len(content) > MAX_FILE_SIZE:
            raise HTTPException(status_code=413, detail="Guidelines document exceeds 15MB limit.")
        guideline_name = guideline_file.filename
        guidelines_text = await parse_document(content, guideline_name)
        # Upload fail-softly
        upload_res = upload_document(content, guideline_name, str(uuid.uuid4()))
        if upload_res:
            guideline_url = upload_res.get("url")

    elif guideline_sample_id:
        preset = next((p for p in SAMPLE_SCHEME_PRESETS if p["id"] == guideline_sample_id), None)
        if not preset:
            raise HTTPException(status_code=404, detail=f"Unknown guideline sample ID: {guideline_sample_id}")
        path = DATA_DIR / preset["guideline_rel_path"]
        if not path.exists():
            raise HTTPException(status_code=404, detail="Sample guideline document not found.")
        content = path.read_bytes()
        guideline_name = preset["guideline_filename"]
        guidelines_text = await parse_document(content, guideline_name)
    else:
        raise HTTPException(
            status_code=400,
            detail="No guidelines document provided. Please upload a guideline file or select a sample preset.",
        )

    if not guidelines_text.strip():
        raise HTTPException(
            status_code=400,
            detail="Could not extract readable text from the guidelines document.",
        )

    # 2. Resolve Application Form Text
    form_text = ""
    form_name = "Application Form"
    form_url = None

    if form_file is not None and form_file.filename:
        content = await form_file.read()
        if len(content) > MAX_FILE_SIZE:
            raise HTTPException(status_code=413, detail="Application form document exceeds 15MB limit.")
        form_name = form_file.filename
        form_text = await parse_document(content, form_name)
        upload_res = upload_document(content, form_name, str(uuid.uuid4()))
        if upload_res:
            form_url = upload_res.get("url")

    elif session_id:
        extracted = _extract_text_from_session(session_id)
        if extracted:
            form_text = extracted
            form_name = f"Previously Analyzed Document ({session_id[:8]})"
            prev_doc = document_store.get(session_id)
            if prev_doc:
                form_url = prev_doc.get("url")
        else:
            raise HTTPException(
                status_code=404,
                detail="Could not locate extracted form text for the provided session ID. Please re-upload the form or choose a sample.",
            )

    elif form_sample_id:
        preset = next((p for p in SAMPLE_SCHEME_PRESETS if p["id"] == form_sample_id), None)
        if not preset:
            raise HTTPException(status_code=404, detail=f"Unknown form sample ID: {form_sample_id}")
        path = DATA_DIR / preset["form_rel_path"]
        if not path.exists():
            raise HTTPException(status_code=404, detail="Sample application form document not found.")
        content = path.read_bytes()
        form_name = preset["form_filename"]
        form_text = await parse_document(content, form_name)
    else:
        raise HTTPException(
            status_code=400,
            detail="No application form provided. Please upload an application form, select a sample form, or provide a session ID from 'Add Document'.",
        )

    if not form_text.strip():
        raise HTTPException(
            status_code=400,
            detail="Could not extract readable text from the application form.",
        )

    # 3. Perform Cross-Verification
    result = await cross_verify_guidelines_and_form(
        guidelines_text=guidelines_text,
        form_text=form_text,
        language=language,
        provider=provider,
        guideline_filename=guideline_name,
        form_filename=form_name,
    )

    new_session_id = str(uuid.uuid4())
    result["session_id"] = new_session_id
    result["guideline_url"] = guideline_url
    result["form_url"] = form_url

    # Store in session_store for follow-up or chat
    session_store[new_session_id] = [
        {
            "role": "user",
            "content": f"Cross-verify guidelines '{guideline_name}' against application form '{form_name}'.",
        },
        {"role": "assistant", "content": str(result)},
    ]

    # Fail-soft audit logging
    background_tasks.add_task(
        log_analysis_session,
        new_session_id,
        f"{guideline_name} vs {form_name}",
        language,
        provider,
        result.get("summary", {}),
    )

    return result
