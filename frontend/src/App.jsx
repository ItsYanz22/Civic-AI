import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import Header from './components/Header.jsx';
import Hero from './components/Hero.jsx';
import HowItWorks from './components/HowItWorks.jsx';
import Features from './components/Features.jsx';
import DemoPanel from './components/DemoPanel.jsx';
import Impact from './components/Impact.jsx';
import Footer from './components/Footer.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { getApiUrl, parseResponse, logError } from './config.js';
import {
  IconCpu,
  IconCloud,
  IconMicrophone,
  IconVolume,
  IconShield,
  IconAlertTriangle,
  IconSpinner,
} from './components/Icons.jsx';
import './App.css';

export default function App() {
  const [provider, setProvider] = useState('gemma-local'); // 'gemma-local' | 'gemini'
  const [language, setLanguage] = useState('English');
  const [prompt, setPrompt] = useState('');
  const [response, setResponse] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Voice interaction state
  const [isRecording, setIsRecording] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);

  // Recording timer
  useEffect(() => {
    if (isRecording) {
      setRecordingSeconds(0);
      timerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording]);

  // Cleanup speech synthesis on unmount
  useEffect(() => {
    return () => {
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Native Speech-to-Text with dual fallback
  const startRecording = async () => {
    if (isRecording) return;
    setErrorMsg('');

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    // 1. Try Browser-Native Web Speech API (Instant, high-accuracy, zero server lag)
    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognitionRef.current = recognition;
        recognition.continuous = false;
        recognition.interimResults = true;

        const langMap = {
          Hindi: 'hi-IN',
          Bengali: 'bn-IN',
          Odia: 'or-IN',
          English: 'en-IN',
        };
        recognition.lang = langMap[language] || 'en-IN';

        recognition.onstart = () => {
          setIsRecording(true);
        };

        recognition.onresult = (event) => {
          let currentTranscript = '';
          for (let i = 0; i < event.results.length; i++) {
            currentTranscript += event.results[i][0].transcript;
          }
          if (currentTranscript) {
            setPrompt(currentTranscript);
          }
        };

        recognition.onerror = (e) => {
          logError('Speech recognition error:', e.error);
          setIsRecording(false);
          if (e.error === 'not-allowed') {
            setErrorMsg('Microphone access was denied. Please allow microphone permissions.');
          } else if (e.error !== 'no-speech') {
            setErrorMsg(`Voice input status: ${e.error}`);
          }
        };

        recognition.onend = () => {
          setIsRecording(false);
        };

        recognition.start();
        return;
      } catch (err) {
        logError('Failed to initialize SpeechRecognition, falling back to MediaRecorder:', err);
      }
    }

    // 2. Fallback to MediaRecorder & backend /api/v1/speech/transcribe
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });

        if (audioBlob.size < 200) {
          setErrorMsg('Voice recording too short. Please speak clearly.');
          return;
        }

        const formData = new FormData();
        formData.append('file', audioBlob, 'voice.webm');
        formData.append('language', language);

        try {
          const res = await fetch(getApiUrl('/api/v1/speech/transcribe'), {
            method: 'POST',
            body: formData,
          });

          const { ok, data } = await parseResponse(res);
          if (ok && data?.text) {
            setPrompt((prev) => (prev ? `${prev} ${data.text}` : data.text));
          } else {
            setErrorMsg(data?.error?.message || data?.detail || 'Voice transcription failed.');
          }
        } catch (err) {
          logError('Server STT failed:', err);
          setErrorMsg('Voice transcription failed. You can also type your question.');
        }
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch (err) {
      logError('Microphone access error:', err);
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setErrorMsg('Microphone access was denied. Please enable microphone permissions in your browser settings.');
      } else {
        setErrorMsg(`Microphone error: ${err.message}`);
      }
      setIsRecording(false);
    }
  };

  const stopRecording = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
        /* ignore */
      }
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const toggleRecording = (e) => {
    e.preventDefault();
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  // Text-to-Speech (Listen Aloud) with clean fallback
  const speakResponse = async () => {
    if (!response || isSpeaking) return;

    setIsSpeaking(true);
    const plainText = response.replace(/[#*`_~[\]()]/g, '').trim();

    // 1. Try Browser-native SpeechSynthesis (Reliable, fast, offline)
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(plainText);
        const langMap = {
          Hindi: 'hi-IN',
          Bengali: 'bn-IN',
          Odia: 'or-IN',
          English: 'en-IN',
        };
        utterance.lang = langMap[language] || 'en-IN';
        utterance.rate = 0.95;

        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);

        window.speechSynthesis.speak(utterance);
        return;
      } catch (err) {
        logError('Browser SpeechSynthesis error:', err);
      }
    }

    // 2. Server audio synthesis fallback
    try {
      const res = await fetch(getApiUrl('/api/v1/speech/synthesize'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: plainText, language }),
      });

      if (!res.ok) {
        throw new Error('Audio synthesis failed');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);

      audio.onended = () => {
        URL.revokeObjectURL(url);
        setIsSpeaking(false);
      };
      audio.onerror = () => {
        setIsSpeaking(false);
      };

      await audio.play();
    } catch (err) {
      logError('TTS playback failed:', err);
      setIsSpeaking(false);
      setErrorMsg('Audio playback could not be started.');
    }
  };

  // Submit Prompt to AI (Gemma 4 or Gemini)
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!prompt.trim() || loading) return;

    setLoading(true);
    setErrorMsg('');
    setResponse('');

    try {
      let resultText = '';

      if (provider === 'gemma-local') {
        // Query local Ollama Gemma 4
        const res = await fetch(getApiUrl('/ollama/gemma4'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: `[Language: ${language}]\nAnswer this civic inquiry clearly and helpfully:\n${prompt}`,
          }),
        });

        const { ok, data } = await parseResponse(res);
        if (!ok) {
          throw new Error(
            data?.detail ||
            data?.error?.message ||
            'Local Gemma 4 server is unreachable. Run "ollama serve" and "ollama pull gemma".'
          );
        }

        resultText = data.response || data.output || (typeof data === 'string' ? data : JSON.stringify(data));
      } else {
        // Query Gemini API
        const res = await fetch(getApiUrl('/api/v1/chat'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: prompt,
            provider: 'gemini',
            language,
          }),
        });

        const { ok, data } = await parseResponse(res);
        if (!ok) {
          const msg = data?.error?.message || data?.detail || 'Gemini API request failed.';
          if (msg.includes('GEMINI_API_KEY') || msg.includes('Key is missing')) {
            throw new Error('Gemini API key is not configured in .env. Please set GEMINI_API_KEY or switch to Local (Gemma 4).');
          }
          throw new Error(msg);
        }

        resultText = data.reply || (typeof data === 'string' ? data : JSON.stringify(data));
      }

      setResponse(resultText);
    } catch (err) {
      logError('AI query error:', err);
      setErrorMsg(err.message || 'Error communicating with AI assistant.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Header />
      <main>
        <Hero />
        <HowItWorks />
        <Features />
        <ErrorBoundary>
          <DemoPanel />
        </ErrorBoundary>

        {/* Instant Citizen AI Assistant Section */}
        <section className="assistant-section" id="assistant">
          <div className="wrap">
            <div className="assistant-header">
              <span className="eyebrow">Public Service AI Assistance</span>
              <h2 className="assistant-title">Official Civic Inquiry Assistant</h2>
              <p className="assistant-sub">
                Ask questions regarding government schemes, documentation, requirements, or deadlines using voice dictation or text.
              </p>
            </div>

            <div className="assistant-card">
              <div className="assistant-toolbar">
                <div className="provider-toggle">
                  <span className="toggle-label">Inference Engine:</span>
                  <div className="toggle-buttons">
                    <button
                      type="button"
                      className={`toggle-btn ${provider === 'gemma-local' ? 'active' : ''}`}
                      onClick={() => setProvider('gemma-local')}
                    >
                      <IconCpu size={15} />
                      <span>Local (Gemma 4)</span>
                    </button>
                    <button
                      type="button"
                      className={`toggle-btn ${provider === 'gemini' ? 'active' : ''}`}
                      onClick={() => setProvider('gemini')}
                    >
                      <IconCloud size={15} />
                      <span>Gemini Cloud</span>
                    </button>
                  </div>
                </div>

                <div className="lang-picker">
                  <label htmlFor="assistant-lang" className="toggle-label">
                    Response Language:
                  </label>
                  <select
                    id="assistant-lang"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="lang-select"
                  >
                    <option value="English">English</option>
                    <option value="Hindi">Hindi (हिन्दी)</option>
                    <option value="Bengali">Bengali (বাংলা)</option>
                    <option value="Odia">Odia (ଓଡ଼ିଆ)</option>
                  </select>
                </div>
              </div>

              {errorMsg && (
                <div className="assistant-error-banner" role="alert">
                  <IconAlertTriangle size={18} />
                  <span>{errorMsg}</span>
                </div>
              )}

              {isRecording && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="recording-banner"
                >
                  <span className="rec-pulse-dot" />
                  <span>Listening actively ({recordingSeconds}s) — Click the microphone icon to finish</span>
                </motion.div>
              )}

              <form onSubmit={handleSubmit} className="assistant-form">
                <div className="assistant-input-wrapper">
                  <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder={`Enter your civic inquiry in ${language}... (e.g. "What documents are required for PM Awas Yojana?") or click the microphone to speak.`}
                    rows={3}
                    className="assistant-textarea"
                    disabled={loading}
                    aria-label="Civic inquiry prompt input"
                  />

                  {/* Speech Dictation Button */}
                  <motion.button
                    type="button"
                    onClick={toggleRecording}
                    className={`assistant-mic-btn ${isRecording ? 'recording' : ''}`}
                    title={isRecording ? 'Click to stop voice dictation' : 'Click to speak (Voice-to-Text)'}
                    aria-label={isRecording ? 'Stop voice recording' : 'Start voice dictation'}
                    whileHover={{ scale: 1.08 }}
                    whileTap={{ scale: 0.92 }}
                  >
                    <IconMicrophone size={19} />
                  </motion.button>
                </div>

                <div className="assistant-action-row">
                  <span className="engine-badge">
                    <IconShield size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: '4px' }} />
                    {provider === 'gemma-local' ? 'On-Device Private Model' : 'Multimodal Public Service Model'}
                  </span>
                  <motion.button
                    type="submit"
                    disabled={loading || !prompt.trim()}
                    className="btn btn-primary assistant-submit-btn"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                  >
                    {loading ? (
                      <span className="btn-loading-state">
                        <IconSpinner size={15} />
                        <span>Querying {provider === 'gemma-local' ? 'Gemma 4' : 'Gemini'}...</span>
                      </span>
                    ) : (
                      `Consult ${provider === 'gemma-local' ? 'Gemma 4' : 'Gemini'}`
                    )}
                  </motion.button>
                </div>
              </form>

              <AnimatePresence>
                {response && (
                  <motion.div
                    initial={{ opacity: 0, y: 15 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3 }}
                    className="assistant-response-card"
                  >
                    <div className="assistant-response-head">
                      <span className="doc-stamp">
                        OFFICIAL RESPONSE — {provider === 'gemma-local' ? 'GEMMA 4 LOCAL' : 'GEMINI API'}
                      </span>
                      <button
                        type="button"
                        onClick={speakResponse}
                        disabled={isSpeaking}
                        className={`speak-btn ${isSpeaking ? 'speaking' : ''}`}
                        title="Listen to response (Text-to-Speech)"
                        aria-label="Read response aloud"
                      >
                        <IconVolume size={15} />
                        <span>{isSpeaking ? 'Reading aloud...' : 'Listen Aloud'}</span>
                      </button>
                    </div>
                    <div className="assistant-response-body markdown-body">
                      <ReactMarkdown>{response}</ReactMarkdown>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </section>

        <Impact />
      </main>
      <Footer />
    </>
  );
}
