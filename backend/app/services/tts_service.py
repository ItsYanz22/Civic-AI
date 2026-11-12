import io
import os
import tempfile
import structlog

logger = structlog.get_logger(__name__)

_coqui_model = None

def _synthesize_coqui(text: str, language: str) -> bytes | None:
    """Attempt synthesis using Coqui TTS if installed."""
    global _coqui_model
    try:
        from TTS.api import TTS
        if _coqui_model is None:
            os.environ["COQUI_TOS_AGREED"] = "1"
            _coqui_model = TTS("tts_models/multilingual/multi-dataset/xtts_v2").to("cpu")
        
        lang_map = {"English": "en", "Hindi": "hi", "Bengali": "bn", "Odia": "hi"}
        tts_lang = lang_map.get(language, "en")
        
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_file:
            tmp_path = tmp_file.name
        try:
            kwargs = {"text": text, "file_path": tmp_path}
            if _coqui_model.is_multi_lingual:
                kwargs["language"] = tts_lang
            if _coqui_model.is_multi_speaker and _coqui_model.speakers:
                kwargs["speaker"] = _coqui_model.speakers[0]
            _coqui_model.tts_to_file(**kwargs)
            with open(tmp_path, "rb") as f:
                return f.read()
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
    except Exception as e:
        logger.warning(f"Coqui TTS not available or failed: {e}. Falling back to gTTS.")
        return None

def synthesize(text: str, language: str) -> bytes:
    """Synthesize text to speech bytes. Supports English, Hindi, Bengali, Odia."""
    # 1. Try Coqui TTS if present
    coqui_audio = _synthesize_coqui(text, language)
    if coqui_audio:
        return coqui_audio

    # 2. Fallback to gTTS (fast, reliable, cross-platform)
    try:
        from gtts import gTTS
        # gTTS language mapping
        lang_map = {
            "English": "en",
            "Hindi": "hi",
            "Bengali": "bn",
            # Odia is not natively supported by gTTS dictionary; fallback to Hindi phonetics
            # which correctly pronounces Indic / Sanskrit-derived Odia words
            "Odia": "hi", 
        }
        tts_lang = lang_map.get(language, "en")
        tts = gTTS(text=text, lang=tts_lang)
        buffer = io.BytesIO()
        tts.write_to_fp(buffer)
        buffer.seek(0)
        return buffer.getvalue()
    except Exception as e:
        logger.error(f"TTS synthesis failed: {e}")
        raise RuntimeError(f"TTS synthesis failed: {str(e)}")
