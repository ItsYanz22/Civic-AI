import io
from fastapi.testclient import TestClient
from app.main import app
from app.services.tts_service import synthesize

client = TestClient(app)

def test_speech_synthesize_endpoint_english():
    response = client.post("/api/v1/speech/synthesize", json={
        "text": "Hello, this is a test from CivicAI.",
        "language": "English"
    })
    assert response.status_code == 200
    assert len(response.content) > 100
    assert response.headers["content-type"].startswith("audio/")

def test_speech_synthesize_endpoint_hindi():
    response = client.post("/api/v1/speech/synthesize", json={
        "text": "नमस्ते, यह एक परीक्षण है।",
        "language": "Hindi"
    })
    assert response.status_code == 200
    assert len(response.content) > 100

def test_speech_synthesize_endpoint_bengali():
    response = client.post("/api/v1/speech/synthesize", json={
        "text": "নমস্কার, এটি একটি পরীক্ষা।",
        "language": "Bengali"
    })
    assert response.status_code == 200
    assert len(response.content) > 100

def test_speech_synthesize_endpoint_odia():
    response = client.post("/api/v1/speech/synthesize", json={
        "text": "ନମସ୍କାର, ଏହା ଏକ ପରୀକ୍ଷା |",
        "language": "Odia"
    })
    assert response.status_code == 200
    assert len(response.content) > 100

def test_speech_transcribe_endpoint():
    # Synthesize a short english sentence to mp3 bytes
    audio_bytes = synthesize("Hello world", "English")
    
    # Post to transcribe endpoint
    response = client.post(
        "/api/v1/speech/transcribe",
        files={"file": ("audio.mp3", io.BytesIO(audio_bytes), "audio/mpeg")},
        data={"language": "English"}
    )
    assert response.status_code == 200
    data = response.json()
    assert "text" in data
    assert len(data["text"]) > 0
    print(f"Transcribed output: {data['text']}")
