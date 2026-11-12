import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import ReactMarkdown from 'react-markdown'

export default function ChatPanel({ sessionId, provider, currentLanguage }) {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  
  const [isRecording, setIsRecording] = useState(false)
  const [speechError, setSpeechError] = useState('')
  const [synthesizingIds, setSynthesizingIds] = useState(new Set())
  
  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])

  // Show a warning if we are not in a secure context (which blocks the mic)
  useEffect(() => {
    if (window.isSecureContext === false && window.location.hostname !== 'localhost') {
      setSpeechError('Warning: Microphone requires a secure HTTPS context.')
    }
  }, [])

  const startRecording = async () => {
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
        
        if (audioBlob.size < 100) {
          setSpeechError('Recording too short or empty.')
          return
        }

        setSpeechError('')
        const formData = new FormData()
        formData.append('file', audioBlob, 'voice.webm')
        formData.append('language', currentLanguage)

        try {
          const res = await fetch('/api/v1/speech/transcribe', {
            method: 'POST',
            body: formData
          })
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}))
            throw new Error(errData?.detail || 'Transcription failed')
          }
          const data = await res.json()
          if (data.text) {
            setInput(prev => prev + (prev ? ' ' : '') + data.text)
          }
        } catch (err) {
          console.error(err)
          setSpeechError(err.message)
        }
      }

      mediaRecorder.start()
      setIsRecording(true)
      setSpeechError('')
    } catch (err) {
      console.error(err)
      setSpeechError(`Error: ${err.message}`)
      setIsRecording(false)
    }
  }

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop()
      setIsRecording(false)
    }
  }

  const playSynthesizedSpeech = async (text, idx) => {
    setSynthesizingIds(prev => {
      const next = new Set(prev)
      next.add(idx)
      return next
    })
    
    try {
      const res = await fetch('/api/v1/speech/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, language: currentLanguage })
      })
      
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData?.detail || 'Synthesis failed')
      }
      
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      
      audio.onended = () => {
        URL.revokeObjectURL(url)
      }
      await audio.play()
    } catch (err) {
      console.error("Playback error:", err)
      setSpeechError(`Audio playback error: ${err.message}`)
    } finally {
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
      // NOTE: Added language field here so Phase 1 updates will receive it
      const res = await fetch('/api/v1/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ session_id: sessionId, message: userMsg, provider: provider, language: currentLanguage })
      })

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        const errorMsg = errData?.error?.message || errData?.detail || 'Chat request failed'
        throw new Error(errorMsg)
      }
      const data = await res.json()
      
      setMessages(prev => [...prev, { role: 'assistant', content: data.reply }])
    } catch (err) {
      console.error(err)
      setMessages(prev => [...prev, { role: 'system', content: `Error: ${err.message}` }])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="chat-panel" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <h3 style={{ marginTop: 0, marginBottom: '1rem', fontSize: '1.1rem' }}>Ask a follow-up question</h3>
      
      {speechError && (
        <div style={{ color: '#ef4444', fontSize: '0.85rem', marginBottom: '0.5rem', fontWeight: 500 }}>{speechError}</div>
      )}

      <div className="chat-messages" style={{ flex: 1, overflowY: 'auto', minHeight: '200px', maxHeight: '400px', marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {messages.length === 0 ? (
          <p style={{ color: '#64748b', fontStyle: 'italic', fontSize: '0.9rem' }}>No messages yet. Ask something about the document!</p>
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
                
                {/* Custom TTS Listen Button for assistant replies */}
                {m.role === 'assistant' && (
                  <button 
                    onClick={() => playSynthesizedSpeech(m.content, idx)}
                    disabled={synthesizingIds.has(idx)}
                    title="Listen aloud"
                    style={{
                      background: 'none', border: 'none', cursor: synthesizingIds.has(idx) ? 'wait' : 'pointer', padding: '4px',
                      position: 'absolute', right: '-30px', top: '50%', transform: 'translateY(-50%)',
                      opacity: synthesizingIds.has(idx) ? 0.3 : 0.6
                    }}
                  >
                    {synthesizingIds.has(idx) ? '⏳' : '🔊'}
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
          placeholder="Ask a question..."
          style={{ flex: 1, padding: '0.75rem', borderRadius: '24px', border: '1px solid #cbd5e1' }}
          disabled={loading}
        />
        
        {/* Push-to-Talk Mic Button */}
        {navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (
          <motion.button
            type="button"
            onMouseDown={startRecording}
            onMouseUp={stopRecording}
            onMouseLeave={stopRecording}
            onTouchStart={startRecording}
            onTouchEnd={stopRecording}
            className={`mic-btn ${isRecording ? 'listening' : ''}`}
            title="Hold to dictate message"
            style={{
              width: '40px', height: '40px', borderRadius: '50%', border: 'none', 
              background: isRecording ? '#ef4444' : '#f1f5f9', color: isRecording ? 'white' : 'black',
              cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem',
              userSelect: 'none', WebkitUserSelect: 'none'
            }}
          >
            🎤
          </motion.button>
        )}

        <motion.button 
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          type="submit" 
          disabled={loading || !input.trim()}
          className="chat-btn-send"
          style={{ padding: '0.75rem 1.25rem', borderRadius: '24px', cursor: 'pointer' }}
        >
          Send
        </motion.button>
      </form>
    </div>
  )
}
