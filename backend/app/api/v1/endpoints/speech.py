from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

from app.core.logging import get_logger
from app.services.speech_service import transcribe
from app.services.tts_service import synthesize

logger = get_logger(__name__)

router = APIRouter()

MAX_FILE_SIZE = 10 * 1024 * 1024  # 10MB


@router.post("/transcribe")
async def transcribe_endpoint(
    file: UploadFile = File(...),
    language: str = Form("English")
):
    content = await file.read()
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="File too large. Maximum size is 10MB.")
        
    try:
        text = transcribe(content, language)
        logger.info("speech.transcribe.success", chars=len(text), language=language)
        return {"text": text}
    except Exception as e:
        logger.error(f"Speech transcription failed: {e}")
        raise HTTPException(status_code=500, detail=f"Speech transcription failed: {str(e)}")


class SynthesizeRequest(BaseModel):
    text: str
    language: str = "English"


@router.post("/synthesize")
async def synthesize_endpoint(request: SynthesizeRequest):
    try:
        audio_bytes = synthesize(request.text, request.language)
        media_type = "audio/wav" if audio_bytes.startswith(b"RIFF") else "audio/mpeg"
        logger.info("speech.synthesize.success", bytes_len=len(audio_bytes), media_type=media_type)
        return Response(content=audio_bytes, media_type=media_type)
    except Exception as e:
        logger.error(f"Speech synthesis failed: {e}")
        raise HTTPException(status_code=500, detail=f"Speech synthesis failed: {str(e)}")
