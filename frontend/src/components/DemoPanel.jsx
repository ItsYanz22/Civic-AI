import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import ChatPanel from './ChatPanel.jsx'
import GuidelinesPanel from './GuidelinesPanel.jsx'
import { getApiUrl, parseResponse, logError, logWarn } from '../config.js'
import {
  IconGovernment,
  IconScale,
  IconFileText,
  IconCpu,
  IconCloud,
  IconCheckCircle,
  IconAlertTriangle,
  IconSpinner,
} from './Icons.jsx'
import './DemoPanel.css'

const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.15 }
  }
}

const itemVariants = {
  hidden: { opacity: 0, y: 15 },
  show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 300, damping: 24 } }
}

const ChecklistItem = ({ item, isMissing }) => {
  const [checked, setChecked] = useState(false);

  return (
    <li
      style={{ display: 'flex', flexDirection: 'column', gap: '4px', cursor: 'pointer', userSelect: 'none' }}
      onClick={() => setChecked(!checked)}
      className="checklist-item-row"
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
        <div style={{ position: 'relative', marginTop: '2px', flex: 'none', width: '15px', height: '15px' }}>
          <span className="checklist-box" aria-hidden="true" style={{ 
            borderColor: isMissing ? (checked ? '#16a34a' : '#ef4444') : (checked ? '#16a34a' : ''),
            background: checked ? '#16a34a' : 'transparent',
            display: 'inline-block',
            margin: 0,
            width: '100%',
            height: '100%'
          }} />
          {checked && (
            <svg style={{ position: 'absolute', top: 1, left: 2, pointerEvents: 'none' }} width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
        </div>
        <span style={{ color: isMissing ? (checked ? 'inherit' : '#991b1b') : 'inherit', textDecoration: checked ? 'line-through' : 'none', opacity: checked ? 0.6 : 1 }}>{item}</span>
      </div>
      <div style={{ marginLeft: '25px', fontSize: '13px', fontWeight: '600', marginTop: '2px' }}>
        {checked ? (
          <span style={{ color: '#16a34a' }}>Fulfilled</span>
        ) : (
          <span style={{ color: '#ef4444' }}>Not Fulfilled</span>
        )}
      </div>
    </li>
  );
};

export default function DemoPanel() {
  const [activeTab, setActiveTab] = useState('document') // 'document' | 'guidelines'
  const [crossVerifySession, setCrossVerifySession] = useState(null)
  const [file, setFile] = useState(null)
  const [language, setLanguage] = useState('English')
  const [provider, setProvider] = useState('gemma-local') // Default to local Gemma 4
  const [status, setStatus] = useState('idle') // idle | reading | done | error
  const [errorMsg, setErrorMsg] = useState('')
  const [docResult, setDocResult] = useState(null)
  const [dragActive, setDragActive] = useState(false)
  const [samples, setSamples] = useState([])
  const [activeSampleId, setActiveSampleId] = useState(null)
  const [loadingSample, setLoadingSample] = useState(false)
  
  const fileInputRef = useRef(null)

  useEffect(() => {
    async function loadSamples() {
      try {
        const res = await fetch(getApiUrl('/api/v1/samples'))
        const { ok, data } = await parseResponse(res)
        if (ok && Array.isArray(data)) {
          setSamples(data)
        }
      } catch (err) {
        logWarn('Could not load sample list:', err)
      }
    }
    loadSamples()
  }, [])

  const handleSelectSample = async (sample) => {
    try {
      setActiveSampleId(sample.id)
      setLoadingSample(true)
      const res = await fetch(getApiUrl(`/api/v1/samples/${sample.id}/download`))
      if (!res.ok) throw new Error('Failed to load sample document')
      const blob = await res.blob()
      const sampleFile = new File([blob], sample.filename, { type: 'application/pdf' })
      setFile(sampleFile)
      setErrorMsg('')
    } catch (err) {
      logError(err)
      setErrorMsg('Failed to load sample document.')
    } finally {
      setLoadingSample(false)
    }
  }

  const handleDrag = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true)
    } else if (e.type === "dragleave") {
      setDragActive(false)
    }
  }

  const handleDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setFile(e.dataTransfer.files[0])
      setActiveSampleId(null)
    }
  }

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      setFile(e.target.files[0])
      setActiveSampleId(null)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!file) return

    setStatus('reading')
    setErrorMsg('')
    
    const formData = new FormData()
    formData.append('file', file)
    formData.append('language', language)
    formData.append('provider', provider)

    try {
      const res = await fetch(getApiUrl('/api/v1/analyze'), {
        method: 'POST',
        body: formData,
      })
      
      const { ok, data } = await parseResponse(res)
      if (!ok) {
        const msg = data?.error?.message || data?.detail || 'Document analysis failed.'
        if (msg.includes('GEMINI_API_KEY') || msg.includes('Key is missing')) {
          throw new Error('Gemini API key is not configured in .env. Please set GEMINI_API_KEY or select Local (Gemma 4).')
        }
        throw new Error(msg)
      }
      
      setDocResult(data)
      setStatus('done')
    } catch (err) {
      logError(err)
      setErrorMsg(err.message || 'Error occurred during document analysis.')
      setStatus('error')
    }
  }

  return (
    <section className="demo" id="demo">
      <div className="wrap">
        <p className="eyebrow">Document Verification</p>
        <h2 className="demo-title">Public Service Document Processing</h2>
        <p className="demo-sub">
          Submit any citizen notice, certificate, or application form to generate a verified plain-language summary, eligibility review, and action checklist.
        </p>

        {/* Top Tab Switcher */}
        <div className="demo-tabs-nav">
          <button 
            type="button" 
            className={`demo-tab-nav-btn ${activeTab === 'document' ? 'active' : ''}`}
            onClick={() => setActiveTab('document')}
          >
            <IconFileText size={16} />
            <span>Document Analysis</span>
          </button>
          <button 
            type="button" 
            className={`demo-tab-nav-btn ${activeTab === 'guidelines' ? 'active' : ''}`}
            onClick={() => setActiveTab('guidelines')}
          >
            <IconScale size={16} />
            <span>Guidelines Cross-Verification</span>
          </button>
        </div>

        <div className="demo-body" style={{ display: 'flex', flexDirection: 'column' }}>
          {activeTab === 'guidelines' ? (
            <GuidelinesPanel
              initialSession={crossVerifySession}
              onSwitchToDocument={() => setActiveTab('document')}
            />
          ) : (
            <>
              <form className="demo-upload-form" onSubmit={handleSubmit} style={{ marginBottom: '2rem' }}>
                <div className="provider-toggle">
                  <span className="toggle-label">Inference Engine:</span>
                  <div className="toggle-buttons">
                    <button 
                      type="button" 
                      className={`toggle-btn ${provider === 'gemma-local' ? 'active' : ''}`} 
                      onClick={() => setProvider('gemma-local')}
                    >
                      <IconCpu size={14} style={{ marginRight: '6px', verticalAlign: '-2px' }} />
                      <span>Local (Gemma 4)</span>
                    </button>
                    <button 
                      type="button" 
                      className={`toggle-btn ${provider === 'gemini' ? 'active' : ''}`} 
                      onClick={() => setProvider('gemini')}
                    >
                      <IconCloud size={14} style={{ marginRight: '6px', verticalAlign: '-2px' }} />
                      <span>Gemini Cloud API</span>
                    </button>
                  </div>
                  <span className="toggle-disclaimer">
                    {provider === 'gemma-local' ? 'On-device private inference.' : 'Multimodal cloud inference.'}
                  </span>
                </div>

                {samples.length > 0 && (
                  <div className="sample-presets-bar" style={{ marginBottom: '1.25rem' }}>
                    <span className="toggle-label" style={{ display: 'block', marginBottom: '8px', fontSize: '13px', color: '#94a3b8' }}>
                      Sample Government Schemes (1-Click Presets):
                    </span>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {samples.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className={`sample-pill-btn ${activeSampleId === s.id ? 'active' : ''}`}
                          onClick={() => handleSelectSample(s)}
                          disabled={loadingSample || status === 'reading'}
                          style={{
                            padding: '8px 16px',
                            borderRadius: '20px',
                            fontSize: '13px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            border: activeSampleId === s.id ? '1px solid var(--saffron-500)' : '1px solid rgba(255,255,255,0.18)',
                            background: activeSampleId === s.id ? 'rgba(226, 147, 46, 0.18)' : 'rgba(255,255,255,0.06)',
                            color: activeSampleId === s.id ? 'var(--saffron-500)' : '#e2e8f0',
                            fontWeight: activeSampleId === s.id ? 600 : 400,
                          }}
                        >
                          <IconGovernment size={14} />
                          <span>{s.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="controls-row">
                  <div 
                    className={`drag-zone ${dragActive ? 'active' : ''} ${file ? 'has-file' : ''}`}
                    onDragEnter={handleDrag}
                    onDragLeave={handleDrag}
                    onDragOver={handleDrag}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <input 
                      type="file" 
                      accept=".pdf,.png,.jpg,.jpeg" 
                      onChange={handleFileChange} 
                      ref={fileInputRef}
                      style={{ display: 'none' }}
                      aria-label="Upload document file"
                    />
                    <IconFileText size={24} style={{ color: 'var(--ink-500)', marginBottom: '8px' }} />
                    <p>{file ? file.name : "Drag & drop an official notice or document, or click to browse"}</p>
                  </div>
                  
                  <div className="select-wrapper" style={{ minWidth: '180px' }}>
                    <label htmlFor="language-select" className="toggle-label" style={{ display: 'block', marginBottom: '6px', fontSize: '12px' }}>
                      Output Language:
                    </label>
                    <select id="language-select" value={language} onChange={e => setLanguage(e.target.value)} className="lang-select" style={{ width: '100%' }}>
                      <option value="English">English</option>
                      <option value="Hindi">Hindi (हिन्दी)</option>
                      <option value="Bengali">Bengali (বাংলা)</option>
                      <option value="Odia">Odia (ଓଡ଼ିଆ)</option>
                    </select>
                  </div>
                  
                  <motion.button 
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    type="submit" 
                    className="analyze-btn"
                    disabled={!file || status === 'reading'}
                  >
                    {status === 'reading' ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        <IconSpinner size={16} /> Analyzing...
                      </span>
                    ) : (
                      'Analyze Document'
                    )}
                  </motion.button>
                </div>
              </form>

              <div className="demo-output" style={{ width: '100%' }}>
                {status === 'idle' && (
                  <div className="demo-empty">
                    <p>Upload a document above or choose a sample scheme preset to generate verified findings.</p>
                  </div>
                )}

                {status === 'reading' && (
                  <div className="demo-loading-skeleton">
                    <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ repeat: Infinity, duration: 1.5 }} className="skeleton-line" style={{ width: '40%' }} />
                    <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ repeat: Infinity, duration: 1.5, delay: 0.2 }} className="skeleton-line" />
                    <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ repeat: Infinity, duration: 1.5, delay: 0.4 }} className="skeleton-line" style={{ width: '80%' }} />
                    <p>Analyzing document with {provider === 'gemma-local' ? 'Gemma 4' : 'Gemini'}...</p>
                  </div>
                )}
                
                {status === 'error' && (
                  <div className="demo-empty" style={{ color: '#ef4444', border: '1px solid #fecaca', background: '#fee2e2' }}>
                    <p><IconAlertTriangle size={18} style={{ verticalAlign: '-3px', marginRight: '6px' }} /> {errorMsg}</p>
                  </div>
                )}

                {status === 'done' && docResult && (
                  <div className="demo-result" style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
                    <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap' }}>
                      <motion.div variants={containerVariants} initial="hidden" animate="show" style={{ flex: '1 1 300px' }}>
                        {docResult.document_url && (
                          <motion.div variants={itemVariants} className="doc-link-container">
                            <a 
                              href={docResult.document_url} 
                              target="_blank" 
                              rel="noopener noreferrer" 
                              className="doc-link"
                            >
                              <IconFileText size={14} style={{ verticalAlign: '-2px', marginRight: '6px' }} />
                              <span>View Original Document Source</span>
                            </a>
                          </motion.div>
                        )}

                        <motion.div variants={itemVariants} className="result-block">
                          <span className="result-label">Plain Language Explanation</span>
                          <p>{docResult.explanation}</p>
                        </motion.div>

                        <motion.div variants={itemVariants} className={`result-block eligibility eligibility-${docResult.eligibility.status}`}>
                          <span className="result-label">Eligibility Assessment</span>
                          <p>{docResult.eligibility.text}</p>
                        </motion.div>

                        <motion.div variants={itemVariants} className="result-block">
                          <span className="result-label">Procedural Action Checklist</span>
                          <ul className="checklist">
                            {docResult.checklist.map((item, idx) => (
                              <ChecklistItem key={idx} item={item} isMissing={false} />
                            ))}
                          </ul>
                        </motion.div>
                        
                        {docResult.missing_documents && docResult.missing_documents.length > 0 && (
                          <motion.div variants={itemVariants} className="result-block" style={{ borderLeftColor: '#ef4444' }}>
                            <span className="result-label" style={{ color: '#ef4444' }}>Required Missing Documents</span>
                            <ul className="checklist">
                              {docResult.missing_documents.map((item, idx) => (
                                <ChecklistItem key={idx} item={item} isMissing={true} />
                              ))}
                            </ul>
                          </motion.div>
                        )}
                      </motion.div>
                      
                      <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.6 }} style={{ flex: '1 1 300px', background: '#f8fafc', padding: '1.5rem', borderRadius: '8px' }}>
                        <ChatPanel sessionId={docResult.session_id} provider={provider} currentLanguage={language} />
                      </motion.div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
