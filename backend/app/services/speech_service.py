import io
import structlog

logger = structlog.get_logger(__name__)

# Ensure PyAV compatibility with faster-whisper across all av versions (av 14+ removed metadata_errors)
try:
    import av
    _orig_av_open = av.open
    def _safe_av_open(*args, **kwargs):
        kwargs.pop("metadata_errors", None)
        return _orig_av_open(*args, **kwargs)
    av.open = _safe_av_open
except Exception:
    pass

_model = None

def get_whisper_model():
    global _model
    if _model is None:
        logger.info("Loading faster-whisper base model...")
        from faster_whisper import WhisperModel
        _model = WhisperModel("base", device="cpu", compute_type="int8")
    return _model

def transcribe(audio_bytes: bytes, language_hint: str | None) -> str:
    lang_map = {
        "English": "en",
        "Hindi": "hi",
        "Bengali": "bn",
        # Odia is not an official ISO code in standard Whisper; None lets Whisper auto-detect
        "Odia": None, 
    }
    whisper_lang = lang_map.get(language_hint) if language_hint else None
    
    audio_file = io.BytesIO(audio_bytes)
    
    model = get_whisper_model()
    
    kwargs = {"beam_size": 5}
    if whisper_lang:
        kwargs["language"] = whisper_lang
        
    segments, info = model.transcribe(audio_file, **kwargs)
    
    text = " ".join([segment.text for segment in segments])
    return text.strip()
