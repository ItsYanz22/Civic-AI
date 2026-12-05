import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { getApiUrl, parseResponse, logError, logWarn } from '../config.js'
import './GuidelinesPanel.css'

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

export default function GuidelinesPanel({ initialSession, onSwitchToDocument }) {
  // Guidelines document state
  const [guidelineFile, setGuidelineFile] = useState(null)
  const [guidelineDragActive, setGuidelineDragActive] = useState(false)
  const guidelineInputRef = useRef(null)

  // Application form document state
  const [formFile, setFormFile] = useState(initialSession?.file || null)
  const [formDragActive, setFormDragActive] = useState(false)
  const formInputRef = useRef(null)

  // Form reference from Step 1 (Add Document)
  const [linkedSessionId, setLinkedSessionId] = useState(initialSession?.sessionId || null)
  const [linkedFormName, setLinkedFormName] = useState(initialSession?.fileName || null)

  // Configuration & runtime state
  const [language, setLanguage] = useState('English')
  const [provider, setProvider] = useState('gemini')
  const [status, setStatus] = useState('idle') // idle | verifying | done | error
  const [errorMsg, setErrorMsg] = useState('')
  const [report, setReport] = useState(null)
  const [statusFilter, setStatusFilter] = useState('all')

  // Sample presets from backend
  const [presets, setPresets] = useState([])
  const [activePresetId, setActivePresetId] = useState(null)
  const [loadingPreset, setLoadingPreset] = useState(false)

  // If initialSession updates from props
  useEffect(() => {
    if (initialSession?.sessionId) {
      setLinkedSessionId(initialSession.sessionId)
      setLinkedFormName(initialSession.fileName || 'Previously Analyzed Document')
    }
    if (initialSession?.file) {
      setFormFile(initialSession.file)
    }
  }, [initialSession])

  // Fetch sample presets
  useEffect(() => {
    fetch(getApiUrl('/api/v1/guidelines/samples'))
      .then(res => res.ok ? res.json() : [])
      .then(data => setPresets(data))
      .catch(err => logWarn('Could not load guidelines sample presets:', err))
  }, [])

  // Handle Preset selection
  const handleSelectPreset = (preset) => {
    setActivePresetId(preset.id)
    setGuidelineFile(null)
    setFormFile(null)
    setLinkedSessionId(null)
    setLinkedFormName(preset.form_filename)
    setErrorMsg('')
  }

  // Guidelines drag & drop handlers
  const handleGuidelineDrag = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === "dragenter" || e.type === "dragover") {
      setGuidelineDragActive(true)
    } else if (e.type === "dragleave") {
      setGuidelineDragActive(false)
    }
  }

  const handleGuidelineDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setGuidelineDragActive(false)
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setGuidelineFile(e.dataTransfer.files[0])
      setActivePresetId(null)
    }
  }

  // Form drag & drop handlers
  const handleFormDrag = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === "dragenter" || e.type === "dragover") {
      setFormDragActive(true)
    } else if (e.type === "dragleave") {
      setFormDragActive(false)
    }
  }

  const handleFormDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setFormDragActive(false)
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setFormFile(e.dataTransfer.files[0])
      setLinkedSessionId(null)
      setLinkedFormName(e.dataTransfer.files[0].name)
      setActivePresetId(null)
    }
  }

  // Submit cross-verification
  const handleSubmit = async (e) => {
    e.preventDefault()

    const hasGuideline = Boolean(guidelineFile || activePresetId)
    const hasForm = Boolean(formFile || linkedSessionId || activePresetId)

    if (!hasGuideline) {
      setErrorMsg('Please upload a scheme guidelines document or select a sample preset.')
      return
    }

    if (!hasForm) {
      setErrorMsg('Please attach or upload an application form to cross-reference.')
      return
    }

    setStatus('verifying')
    setErrorMsg('')

    const formData = new FormData()
    formData.append('language', language)
    formData.append('provider', provider)

    if (guidelineFile) {
      formData.append('guideline_file', guidelineFile)
    } else if (activePresetId) {
      formData.append('guideline_sample_id', activePresetId)
    }

    if (formFile) {
      formData.append('form_file', formFile)
    } else if (linkedSessionId) {
      formData.append('session_id', linkedSessionId)
    } else if (activePresetId) {
      formData.append('form_sample_id', activePresetId)
    }

    try {
      const res = await fetch(getApiUrl('/api/v1/guidelines/cross-verify'), {
        method: 'POST',
        body: formData,
      })

      const { ok, data } = await parseResponse(res)
      if (!ok) {
        const msg = data?.error?.message || data?.detail || 'Cross-verification failed'
        if (msg.includes('GEMINI_API_KEY') || msg.includes('Key is missing')) {
          throw new Error('Gemini API key is not configured in .env. Please set GEMINI_API_KEY or select Local (Gemma 4).')
        }
        throw new Error(msg)
      }

      setReport(data)
      setStatus('done')
    } catch (err) {
      logError(err)
      setErrorMsg(err.message)
      setStatus('error')
    }
  }

  // Filter requirements
  const filteredRequirements = report?.requirements?.filter(item => {
    if (statusFilter === 'all') return true
    return item.status === statusFilter
  }) || []

  return (
    <div className="guidelines-panel">
      {/* Configuration & Form */}
      <form onSubmit={handleSubmit} className="demo-upload-form" style={{ marginBottom: '1.5rem' }}>
        
        {/* Provider Toggle */}
        <div className="provider-toggle">
          <span className="toggle-label">AI Provider:</span>
          <div className="toggle-buttons">
            <button
              type="button"
              className={`toggle-btn ${provider === 'gemma-local' ? 'active' : ''}`}
              onClick={() => setProvider('gemma-local')}
            >
              Local (Gemma 4)
            </button>
            <button
              type="button"
              className={`toggle-btn ${provider === 'gemini' ? 'active' : ''}`}
              onClick={() => setProvider('gemini')}
            >
              Gemini API
            </button>
          </div>
          <span className="toggle-disclaimer">
            {provider === 'gemma-local' ? 'Private & offline semantic auditing.' : 'High-accuracy cloud inference with multimodal context window.'}
          </span>
        </div>

        {/* Quick Demo Pre-sets */}
        {presets.length > 0 && (
          <div className="sample-presets-bar" style={{ marginBottom: '1.25rem' }}>
            <span className="toggle-label" style={{ display: 'block', marginBottom: '8px', fontSize: '13px', color: '#94a3b8' }}>
              Quick Demo Scheme Presets (1-Click Test Pairs):
            </span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`sample-pill-btn ${activePresetId === p.id ? 'active' : ''}`}
                  onClick={() => handleSelectPreset(p)}
                  disabled={loadingPreset || status === 'verifying'}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '20px',
                    fontSize: '13px',
                    cursor: 'pointer',
                    border: activePresetId === p.id ? '1px solid var(--saffron-500)' : '1px solid rgba(255,255,255,0.18)',
                    background: activePresetId === p.id ? 'rgba(226, 147, 46, 0.18)' : 'rgba(255,255,255,0.06)',
                    color: activePresetId === p.id ? 'var(--saffron-500)' : '#e2e8f0',
                    fontWeight: activePresetId === p.id ? 600 : 400,
                    transition: 'all 0.15s ease',
                  }}
                  title={p.description}
                >
                  ⚖️ {p.title}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Linked Form Notification Bar if step 1 was done */}
        {linkedSessionId && !formFile && !activePresetId && (
          <div className="linked-form-bar" style={{ marginBottom: '1rem' }}>
            <div>
              <span>✓ Form Linked from Add Document: </span>
              <span className="form-name">{linkedFormName || 'Application Form'}</span>
            </div>
            <button
              type="button"
              className="change-btn"
              onClick={() => {
                setLinkedSessionId(null)
                setLinkedFormName(null)
              }}
            >
              Upload Different Form
            </button>
          </div>
        )}

        {/* Dual Upload Grid */}
        <div className="dual-upload-grid">
          {/* Box 1: Scheme Guidelines (New Feature) */}
          <div className="upload-card-wrapper">
            <div className="upload-card-label">
              <span className="upload-step-pill">1</span>
              <span>Scheme Guidelines (PDF / Notice)</span>
            </div>
            <div
              className={`drag-zone ${guidelineDragActive ? 'active' : ''} ${guidelineFile || (activePresetId && !guidelineFile) ? 'has-file' : ''}`}
              onDragEnter={handleGuidelineDrag}
              onDragLeave={handleGuidelineDrag}
              onDragOver={handleGuidelineDrag}
              onDrop={handleGuidelineDrop}
              onClick={() => guidelineInputRef.current?.click()}
            >
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                onChange={(e) => {
                  if (e.target.files?.[0]) {
                    setGuidelineFile(e.target.files[0])
                    setActivePresetId(null)
                  }
                }}
                ref={guidelineInputRef}
                style={{ display: 'none' }}
              />
              <p>
                {guidelineFile
                  ? `📋 ${guidelineFile.name}`
                  : activePresetId
                  ? `📋 Bundled ${activePresetId.toUpperCase()} Guidelines`
                  : "Drag & drop Scheme Guidelines PDF, or click to select"}
              </p>
            </div>
          </div>

          {/* Box 2: Application Form */}
          <div className="upload-card-wrapper">
            <div className="upload-card-label">
              <span className="upload-step-pill">2</span>
              <span>Application Form (Submitted Form)</span>
            </div>
            <div
              className={`drag-zone ${formDragActive ? 'active' : ''} ${formFile || linkedSessionId || activePresetId ? 'has-file' : ''}`}
              onDragEnter={handleFormDrag}
              onDragLeave={handleFormDrag}
              onDragOver={handleFormDrag}
              onDrop={handleFormDrop}
              onClick={() => formInputRef.current?.click()}
            >
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                onChange={(e) => {
                  if (e.target.files?.[0]) {
                    setFormFile(e.target.files[0])
                    setLinkedSessionId(null)
                    setLinkedFormName(e.target.files[0].name)
                    setActivePresetId(null)
                  }
                }}
                ref={formInputRef}
                style={{ display: 'none' }}
              />
              <p>
                {formFile
                  ? `📄 ${formFile.name}`
                  : linkedSessionId
                  ? `📄 Linked Form: ${linkedFormName || 'From Add Document'}`
                  : activePresetId
                  ? `📄 Bundled ${activePresetId.toUpperCase()} Sample Form`
                  : "Drag & drop Application Form PDF, or click to select"}
              </p>
            </div>
          </div>
        </div>

        {/* Controls Bar: Language + Cross-Verify Submit */}
        <div className="controls-row" style={{ marginTop: '1rem', display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="select-wrapper">
            <select value={language} onChange={e => setLanguage(e.target.value)}>
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
              <option value="Bengali">Bengali</option>
              <option value="Odia">Odia</option>
            </select>
          </div>

          <motion.button
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            type="submit"
            className="analyze-btn"
            disabled={status === 'verifying' || (!guidelineFile && !activePresetId)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span>Cross-Verify Compliance</span>
          </motion.button>

          {status === 'done' && (
            <button
              type="button"
              className="cross-verify-shortcut-btn"
              onClick={() => {
                setStatus('idle')
                setReport(null)
              }}
            >
              ↺ Reset Verification
            </button>
          )}
        </div>
      </form>

      {/* Output / Results Section */}
      <div className="demo-output" style={{ width: '100%' }}>
        {status === 'idle' && (
          <div className="demo-empty">
            <p>
              Upload a government scheme guidelines document and an application form above to see CivicAI's intelligent, requirement-by-requirement compliance verification.
            </p>
          </div>
        )}

        {status === 'verifying' && (
          <div className="demo-loading-skeleton">
            <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ repeat: Infinity, duration: 1.5 }} className="skeleton-line" style={{ width: '45%' }} />
            <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ repeat: Infinity, duration: 1.5, delay: 0.2 }} className="skeleton-line" />
            <motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ repeat: Infinity, duration: 1.5, delay: 0.4 }} className="skeleton-line" style={{ width: '75%' }} />
            <p style={{ marginTop: '12px', color: 'var(--ink-500)', fontSize: '14.5px' }}>
              Extracting scheme guidelines & cross-referencing criteria against application form...
            </p>
          </div>
        )}

        {status === 'error' && (
          <div className="demo-empty" style={{ color: '#ef4444' }}>
            <p>Error: {errorMsg}</p>
          </div>
        )}

        {status === 'done' && report && (
          <motion.div
            variants={containerVariants}
            initial="hidden"
            animate="show"
            className="cv-summary-card"
          >
            {/* Summary Top Banner */}
            <div className="cv-summary-top">
              <div>
                <span className="cv-scheme-badge">Compliance Audit Report</span>
                <h3 className="cv-scheme-title">{report.scheme_name || "Scheme Cross-Verification"}</h3>
                <p style={{ fontSize: '13px', color: 'var(--ink-500)', marginTop: '4px' }}>
                  Comparing <strong>{report.summary?.guideline_title || "Guidelines"}</strong> vs <strong>{report.summary?.form_title || "Application Form"}</strong>
                </p>
              </div>

              <div className="cv-score-pill">
                <span className="cv-score-num">{report.summary?.compliance_percentage ?? 0}%</span>
                <span className="cv-score-label">Eligibility Compliance</span>
              </div>
            </div>

            {/* 5 Required Summary Metric Counters */}
            <div className="cv-metrics-row">
              <div
                className={`cv-metric-box ${statusFilter === 'all' ? 'active' : ''}`}
                onClick={() => setStatusFilter('all')}
              >
                <span className="cv-metric-val">{report.summary?.total_requirements ?? 0}</span>
                <span className="cv-metric-name">Total Requirements</span>
              </div>

              <div
                className={`cv-metric-box val-satisfied ${statusFilter === 'Satisfied' ? 'active' : ''}`}
                onClick={() => setStatusFilter('Satisfied')}
              >
                <span className="cv-metric-val">{report.summary?.satisfied ?? 0}</span>
                <span className="cv-metric-name">Satisfied</span>
              </div>

              <div
                className={`cv-metric-box val-partially ${statusFilter === 'Partially Satisfied' ? 'active' : ''}`}
                onClick={() => setStatusFilter('Partially Satisfied')}
              >
                <span className="cv-metric-val">{report.summary?.partially_satisfied ?? 0}</span>
                <span className="cv-metric-name">Partially Satisfied</span>
              </div>

              <div
                className={`cv-metric-box val-unsatisfied ${statusFilter === 'Not Satisfied' ? 'active' : ''}`}
                onClick={() => setStatusFilter('Not Satisfied')}
              >
                <span className="cv-metric-val">{report.summary?.not_satisfied ?? 0}</span>
                <span className="cv-metric-name">Not Satisfied</span>
              </div>

              <div
                className={`cv-metric-box val-unable ${statusFilter === 'Unable to Verify' ? 'active' : ''}`}
                onClick={() => setStatusFilter('Unable to Verify')}
              >
                <span className="cv-metric-val">{report.summary?.unable_to_verify ?? 0}</span>
                <span className="cv-metric-name">Unable to Verify</span>
              </div>
            </div>

            {/* Filter Tabs */}
            <div className="cv-filter-bar">
              <button
                type="button"
                className={`cv-filter-btn ${statusFilter === 'all' ? 'active' : ''}`}
                onClick={() => setStatusFilter('all')}
              >
                All ({report.requirements?.length || 0})
              </button>
              <button
                type="button"
                className={`cv-filter-btn ${statusFilter === 'Satisfied' ? 'active' : ''}`}
                onClick={() => setStatusFilter('Satisfied')}
              >
                Satisfied ({report.summary?.satisfied || 0})
              </button>
              <button
                type="button"
                className={`cv-filter-btn ${statusFilter === 'Partially Satisfied' ? 'active' : ''}`}
                onClick={() => setStatusFilter('Partially Satisfied')}
              >
                Partially Satisfied ({report.summary?.partially_satisfied || 0})
              </button>
              <button
                type="button"
                className={`cv-filter-btn ${statusFilter === 'Not Satisfied' ? 'active' : ''}`}
                onClick={() => setStatusFilter('Not Satisfied')}
              >
                Not Satisfied ({report.summary?.not_satisfied || 0})
              </button>
              <button
                type="button"
                className={`cv-filter-btn ${statusFilter === 'Unable to Verify' ? 'active' : ''}`}
                onClick={() => setStatusFilter('Unable to Verify')}
              >
                Unable to Verify ({report.summary?.unable_to_verify || 0})
              </button>
            </div>

            {/* Requirement-by-Requirement Report */}
            <div className="cv-reqs-list">
              <AnimatePresence mode="popLayout">
                {filteredRequirements.map((item, idx) => {
                  const statusClass =
                    item.status === 'Satisfied'
                      ? 'satisfied'
                      : item.status === 'Partially Satisfied'
                      ? 'partially'
                      : item.status === 'Not Satisfied'
                      ? 'unsatisfied'
                      : 'unable'

                  return (
                    <motion.div
                      key={item.requirement_id || idx}
                      variants={itemVariants}
                      layout
                      initial="hidden"
                      animate="show"
                      exit={{ opacity: 0, scale: 0.95 }}
                      className={`cv-req-card status-border-${statusClass}`}
                    >
                      {/* Top Header of Card */}
                      <div className="cv-req-head">
                        <div className="cv-req-title-row">
                          <span className="cv-req-id">{item.requirement_id}</span>
                          {item.category && (
                            <span className="cv-category-pill">{item.category}</span>
                          )}
                        </div>

                        {/* Status Badge */}
                        <span className={`cv-status-badge status-badge-${statusClass}`}>
                          {item.status === 'Satisfied' && (
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          )}
                          {item.status === 'Partially Satisfied' && (
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <circle cx="12" cy="12" r="10" />
                              <line x1="12" y1="8" x2="12" y2="12" />
                              <line x1="12" y1="16" x2="12.01" y2="16" />
                            </svg>
                          )}
                          {item.status === 'Not Satisfied' && (
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                              <line x1="18" y1="6" x2="6" y2="18" />
                              <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                          )}
                          {item.status === 'Unable to Verify' && (
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <circle cx="12" cy="12" r="10" />
                              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                              <line x1="12" y1="17" x2="12.01" y2="17" />
                            </svg>
                          )}
                          <span>{item.status}</span>
                        </span>
                      </div>

                      {/* Content Comparison Grid */}
                      <div className="cv-req-grid">
                        {/* Column 1: Guideline Requirement */}
                        <div className="cv-column-block">
                          <span className="cv-col-label">Scheme Guideline Requirement</span>
                          <p className="cv-col-text">{item.requirement}</p>
                          {item.guideline_reference && (
                            <div className="cv-col-citation">
                              <span>📖 Reference: </span>
                              <strong>{item.guideline_reference}</strong>
                            </div>
                          )}
                        </div>

                        {/* Column 2: Extracted Form Information */}
                        <div className="cv-column-block">
                          <span className="cv-col-label">Extracted Form Information</span>
                          <p className="cv-col-text" style={{ color: item.status === 'Not Satisfied' ? 'var(--seal-600)' : 'inherit' }}>
                            {item.extracted_form_info}
                          </p>
                          {item.form_field && (
                            <div className="cv-col-citation">
                              <span>📋 Form Field: </span>
                              <strong>{item.form_field}</strong>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Explanation */}
                      <div className="cv-explanation-block">
                        <span className="cv-col-label">Verification Assessment & Analysis</span>
                        <p className="cv-explanation-text">{item.explanation}</p>
                      </div>
                    </motion.div>
                  )
                })}
              </AnimatePresence>

              {filteredRequirements.length === 0 && (
                <div style={{ textAlign: 'center', padding: '30px', color: 'var(--ink-500)' }}>
                  No requirements match the "{statusFilter}" status filter.
                </div>
              )}
            </div>
          </motion.div>
        )}
      </div>
    </div>
  )
}
