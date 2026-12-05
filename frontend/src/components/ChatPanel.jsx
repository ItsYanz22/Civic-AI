import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import ReactMarkdown from 'react-markdown'
import { getApiUrl, parseResponse, logError } from '../config.js'
import {
  IconCpu,
  IconCloud,
  IconMicrophone,
  IconVolume,
  IconSpinner,
  IconAlertTriangle,
} from './Icons.jsx'

export default function ChatPanel({ sessionId, provider, currentLanguage }) {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  
  const [isRecording, setIsRecording] = useState(false)
  const [speechError, setSpeechError] = useState('')
  const [synthesizingIds, setSynthesizingIds] = useState(new Set())
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  
  const recognitionRef = useRef(null)
  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])
  const recordTimerRef = useRef(null)

  // Show a warning if we are not in a secure context (which blocks the mic)
  useEffect(() => {
    if (window.isSecureContext === false && window.location.hostname !== 'localhost') {
      setSpeechError('Microphone requires a secure HTTPS context or localhost.')
    }
  }, [])

  // Timer for active recording
  useEffect(() => {
    if (isRecording) {
      setRecordingSeconds(0)
      recordTimerRef.current = setInterval(() => {
        setRecordingSeconds(prev => prev + 1)
      }, 1000)
    } else {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current)
    }
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current)
    }
  }, [isRecording])

  const startRecording = async () => {
    if (isRecording) return
    setSpeechError('')

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition()
        recognitionRef.current = recognition
        recognition.continuous = false
        recognition.interimResults = true

        const langMap = {
          Hindi: 'hi-IN',
          Bengali: 'bn-IN',
          Odia: 'or-IN',
          English: 'en-IN'
        }
        recognition.lang = langMap[currentLanguage] || 'en-IN'

        recognition.onstart = () => {
          setIsRecording(true)
        }

        recognition.onresult = (event) => {
          let transcript = ''
          for (let i = 0; i < event.results.length; i++) {
            transcript += event.results[i][0].transcript
          }
          if (transcript) {
            setInput(transcript)
          }
        }

        recognition.onerror = (e) => {
          logError('Speech recognition error:', e.error)
          setIsRecording(false)
          if (e.error === 'not-allowed') {
            setSpeechError('Microphone access was denied. Please allow microphone permissions.')
          } else if (e.error !== 'no-speech') {
            setSpeechError(`Voice input: ${e.error}`)
          }
        }

        recognition.onend = () => {
          setIsRecording(false)
        }

        recognition.start()
        return
      } catch (err) {
        logError('Failed SpeechRecognition init, falling back to MediaRecorder:', err)
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mediaRecorder = new MediaRecorder(stream)
      mediaRecorderRef.current = mediaRecorder
      audioChunksRef.current = []

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data)
        }
      }

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop())
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' })
        
        if (audioBlob.size < 200) {
          setSpeechError('Recording was too short. Please speak clearly.')
          return
        }

        const formData = new FormData()
        formData.append('file', audioBlob, 'voice.webm')
        formData.append('language', currentLanguage || 'English')

        try {
          const res = await fetch(getApiUrl('/api/v1/speech/transcribe'), {
            method: 'POST',
            body: formData
          })
          const { ok, data } = await parseResponse(res)
          if (ok && data?.text) {
            setInput(prev => prev + (prev ? ' ' : '') + data.text)
          } else {
            setSpeechError(data?.error?.message || data?.detail || 'Voice transcription failed')
          }
        } catch (err) {
          logError('Server STT error:', err)
          setSpeechError('Voice transcription could not be completed.')
        }
      }

      mediaRecorder.start()
      setIsRecording(true)
      setSpeechError('')
    } catch (err) {
      logError('Microphone error:', err)
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setSpeechError('Microphone access was denied. Please allow microphone access in your browser.')
      } else {
        setSpeechError(`Microphone error: ${err.message}`)
      }
      setIsRecording(false)
    }
  }

  const stopRecording = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch (e) {
        /* ignore */
      }
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop()
    }
    setIsRecording(false)
  }

  const toggleRecording = (e) => {
    e.preventDefault()
    if (isRecording) {
      stopRecording()
    } else {
      startRecording()
    }
  }

  const playSynthesizedSpeech = async (text, idx) => {
    setSynthesizingIds(prev => {
      const next = new Set(prev)
      next.add(idx)
      return next
    })

    const plainText = text.replace(/[#*`_~[\]()]/g, '').trim()

    // 1. Browser SpeechSynthesis (instant, offline)
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance(plainText)
        const langMap = {
          Hindi: 'hi-IN',
          Bengali: 'bn-IN',
          Odia: 'or-IN',
          English: 'en-IN'
        }
        utterance.lang = langMap[currentLanguage] || 'en-IN'
        utterance.rate = 0.95
        utterance.onend = () => {
          setSynthesizingIds(prev => {
            const next = new Set(prev)
            next.delete(idx)
            return next
          })
        }
        utterance.onerror = () => {
          setSynthesizingIds(prev => {
            const next = new Set(prev)
            next.delete(idx)
            return next
          })
        }
        window.speechSynthesis.speak(utterance)
        return
      } catch (err) {
        logError('SpeechSynthesis error:', err)
      }
    }
    
    // 2. Server audio synthesis fallback
    try {
      const res = await fetch(getApiUrl('/api/v1/speech/synthesize'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: plainText, language: currentLanguage || 'English' })
      })
      
      if (!res.ok) {
        throw new Error('Server synthesis unavailable')
      }
      
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      
      audio.onended = () => {
        URL.revokeObjectURL(url)
        setSynthesizingIds(prev => {
          const next = new Set(prev)
          next.delete(idx)
          return next
        })
      }
      audio.onerror = () => {
        setSynthesizingIds(prev => {
          const next = new Set(prev)
          next.delete(idx)
          return next
        })
      }
      await audio.play()
    } catch (err) {
      logError('Server TTS playback error:', err)
      setSpeechError('Audio readout failed.')
      setSynthesizingIds(prev => {
        const next = new Set(prev)
        next.delete(idx)
        return next
      })
    }
  }

  const handleSend = async (e) => {
    e.preventDefault()
    if (!input.trim() || loading) return

    const userMsg = input.trim()
    setInput('')
    setMessages(prev => [...prev, { role: 'user', content: userMsg }])
    setLoading(true)

    try {
      const res = await fetch(getApiUrl('/api/v1/chat'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ 
          session_id: sessionId, 
          message: userMsg, 
          provider: provider || 'gemini', 
          language: currentLanguage || 'English' 
        })
      })

      const { ok, data } = await parseResponse(res)
      if (!ok) {
        const errorMsg = data?.error?.message || data?.detail || 'Chat request failed.'
        throw new Error(errorMsg)
      }
      
      setMessages(prev => [...prev, { role: 'assistant', content: data.reply }])
    } catch (err) {
      logError('Chat error:', err)
      setMessages(prev => [...prev, { role: 'system', content: `Unable to receive response: ${err.message}` }])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="chat-panel" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <h3 style={{ margin: 0, fontSize: '1.1rem' }}>Official Document Follow-Up</h3>
        <span style={{ fontSize: '12px', color: '#64748b', background: '#f1f5f9', padding: '4px 10px', borderRadius: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          {provider === 'gemma-local' ? <IconCpu size={12} /> : <IconCloud size={12} />}
          <span>{provider === 'gemma-local' ? 'Gemma 4 Local' : 'Gemini Cloud'}</span>
        </span>
      </div>
      
      {speechError && (
        <div style={{ color: '#ef4444', fontSize: '0.85rem', marginBottom: '0.5rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px' }}>
          <IconAlertTriangle size={15} />
          <span>{speechError}</span>
        </div>
      )}

      {isRecording && (
        <motion.div 
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          style={{ 
            display: 'flex', 
            alignItems: 'center', 
            gap: '8px', 
            padding: '6px 12px', 
            background: '#fee2e2', 
            border: '1px solid #f87171',
            borderRadius: '16px', 
            color: '#991b1b', 
            fontSize: '13px', 
            marginBottom: '0.75rem',
            width: 'fit-content'
          }}
        >
          <span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: '#dc2626', animation: 'pulse 1s infinite' }} />
          <span>Listening ({recordingSeconds}s) — Click mic to finish</span>
        </motion.div>
      )}

      <div className="chat-messages" style={{ flex: 1, overflowY: 'auto', minHeight: '200px', maxHeight: '400px', marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {messages.length === 0 ? (
          <p style={{ color: '#64748b', fontStyle: 'italic', fontSize: '0.9rem' }}>
            No questions logged yet. Ask specific questions about clause requirements, exemptions, or deadlines.
          </p>
        ) : (
          <AnimatePresence>
            {messages.map((m, idx) => (
              <motion.div 
                key={idx} 
                layout
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                className={m.role === 'user' ? 'chat-bubble-user' : (m.role === 'assistant' ? 'chat-bubble-assistant' : 'chat-bubble-system')}
                style={{
                  alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                  padding: '0.75rem 1rem',
                  borderRadius: '12px',
                  maxWidth: '85%',
                  position: 'relative'
                }}
              >
                {m.role === 'assistant' ? (
                  <div className="markdown-body">
                    <ReactMarkdown>{m.content}</ReactMarkdown>
                  </div>
                ) : (
                  m.content
                )}
                
                {/* Official TTS Audio Playback Button */}
                {m.role === 'assistant' && (
                  <button 
                    type="button"
                    onClick={() => playSynthesizedSpeech(m.content, idx)}
                    disabled={synthesizingIds.has(idx)}
                    title="Listen aloud (Text-to-Speech)"
                    aria-label="Listen aloud"
                    style={{
                      background: 'none', border: 'none', cursor: synthesizingIds.has(idx) ? 'wait' : 'pointer', padding: '4px',
                      position: 'absolute', right: '-30px', top: '50%', transform: 'translateY(-50%)',
                      opacity: synthesizingIds.has(idx) ? 0.3 : 0.7,
                      color: 'var(--ink-700)'
                    }}
                  >
                    {synthesizingIds.has(idx) ? <IconSpinner size={15} /> : <IconVolume size={15} />}
                  </button>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        )}
        
        {loading && (
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="chat-bubble-system"
            style={{ alignSelf: 'flex-start', padding: '0.75rem 1rem', borderRadius: '12px' }}
          >
            <span className="typing-indicator" aria-hidden="true">
               <span className="dot"></span>
               <span className="dot"></span>
               <span className="dot"></span>
            </span>
          </motion.div>
        )}
      </div>

      <form onSubmit={handleSend} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <input 
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Ask a question about this document..."
          style={{ flex: 1, padding: '0.75rem', borderRadius: '24px', border: '1px solid #cbd5e1' }}
          disabled={loading}
          aria-label="Ask document question"
        />
        
        {/* Click-or-Hold Push-to-Talk Mic Button */}
        <motion.button
          type="button"
          onClick={toggleRecording}
          className={`mic-btn ${isRecording ? 'listening' : ''}`}
          title={isRecording ? 'Click to stop dictating' : 'Click to dictate message (Voice)'}
          aria-label={isRecording ? 'Stop voice recording' : 'Start voice input'}
          whileHover={{ scale: 1.08 }}
          whileTap={{ scale: 0.92 }}
          style={{
            width: '42px', height: '42px', borderRadius: '50%', border: 'none', 
            background: isRecording ? '#dc2626' : 'var(--paper-100, #f1ead8)', 
            color: isRecording ? 'white' : 'var(--ink-900, #1c2a48)',
            cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            userSelect: 'none', WebkitUserSelect: 'none',
            boxShadow: isRecording ? '0 0 12px rgba(220, 38, 38, 0.4)' : 'none',
            transition: 'background 0.2s ease'
          }}
        >
          <IconMicrophone size={18} />
        </motion.button>

        <motion.button 
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          type="submit" 
          disabled={loading || !input.trim()}
          className="chat-btn-send"
          aria-label="Send message"
          style={{ padding: '0.75rem 1.25rem', borderRadius: '24px', cursor: 'pointer' }}
        >
          Send
        </motion.button>
      </form>
    </div>
  )
}
