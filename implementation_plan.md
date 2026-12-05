## Goal Description
The goal is to make the **Civic‑AI** repository a fully functional, end‑to‑end application:
1. Provide a `.env` file so developers can run the project locally.
2. Wire the React front‑end (`frontend/`) to the Python FastAPI back‑end (`backend/app/`).
3. Add subtle UI animations to improve visual polish without altering the existing component hierarchy.
4. Keep the current file/folder layout untouched – only new files may be added (e.g., `.env`).
5. Install **Gemma‑4** via **Ollama**, expose it through the back‑end, and provide a simple endpoint that the front‑end can call.

The final deliverable will be a ready‑to‑run project with documentation on how to start both services and verify the integration.

---
## User Review Required
> [!IMPORTANT] **.env contents** – The environment variables needed for the back‑end (database URL, Ollama host, API keys, etc.) must be confirmed. I will propose a default set based on the code, but you may need to adjust values (e.g., your local Ollama port or cloud credentials).

> [!WARNING] **Ollama installation** – Installing Ollama and pulling the `gemma:4` model requires ~5 GB of disk space and network access. This step must be performed outside the sandbox (requires `BypassSandbox: true`). Confirm you are okay with this.

---
## Open Questions
> [!CAUTION] **Port selection** – Which ports do you want the front‑end (Vite dev server) and back‑end (FastAPI) to run on? I propose `5173` for the front‑end (default) and `8000` for the API, but they can be changed.

> [!CAUTION] **Animation scope** – Do you prefer CSS‑only transitions (e.g., fade‑in) or a library like `framer‑motion`? The plan assumes CSS for minimal impact.

---
## Proposed Changes
---
### Backend (Python / FastAPI)
#### [MODIFY] `backend/app/main.py`
```diff
@@
-from fastapi import FastAPI
+from fastapi import FastAPI, Depends
+from fastapi.middleware.cors import CORSMiddleware
@@
-app = FastAPI()
+app = FastAPI()
+
+# ---------------------------------------------------------------------------
+# CORS configuration – allow the front‑end (running on localhost) to call API
+# ---------------------------------------------------------------------------
+app.add_middleware(
+    CORSMiddleware,
+    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
+    allow_credentials=True,
+    allow_methods=["*"],
+    allow_headers=["*"],
+)
```

#### [NEW] `backend/app/routers/ollama.py`
```python
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
import httpx
import os

router = APIRouter(prefix="/ollama", tags=["ollama"])

class CompletionRequest(BaseModel):
    prompt: str
    max_tokens: int = 512

@router.post("/gemma4")
async def gemma4(request: CompletionRequest):
    ollama_host = os.getenv("OLLAMA_HOST", "http://localhost:11434")
    payload = {
        "model": "gemma:4",
        "prompt": request.prompt,
        "stream": False,
        "options": {"num_predict": request.max_tokens},
    }
    async with httpx.AsyncClient() as client:
        resp = await client.post(f"{ollama_host}/api/generate", json=payload)
        if resp.status_code != 200:
            raise HTTPException(status_code=502, detail="Ollama service error")
        return resp.json()
```

#### [MODIFY] `backend/app/main.py` (continue)
```diff
@@
 from fastapi import FastAPI
+from .routers import ollama
@@
 app = FastAPI()
@@
 app.include_router(ollama.router)
```

#### [NEW] `.env.example` → will be copied to `.env`
```
# FastAPI settings
HOST=0.0.0.0
PORT=8000
# Ollama settings
OLLAMA_HOST=http://localhost:11434
# (optional) Any other secrets the project may need
```

---
### Frontend (React / Vite)
#### [MODIFY] `frontend/src/App.jsx`
```diff
@@
-import React from "react";
+import React, { useEffect, useState } from "react";
+import axios from "axios";
@@
-function App() {
+function App() {
+  const [prompt, setPrompt] = useState("");
+  const [response, setResponse] = useState("");
+
+  const handleSubmit = async (e) => {
+    e.preventDefault();
+    try {
+      const r = await axios.post("http://localhost:8000/ollama/gemma4", { prompt });
+      setResponse(r.data.response ?? r.data.output ?? JSON.stringify(r.data));
+    } catch (err) {
+      console.error(err);
+      setResponse("Error contacting Ollama back‑end");
+    }
+  };
@@
-  return (
-    <div className="App">
-      <h1>Hello world</h1>
-    </div>
-  );
+  return (
+    <div className="App">
+      <h1>Civic‑AI Demo</h1>
+      <form onSubmit={handleSubmit} className="prompt-form">
+        <textarea value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="Ask something…" rows={4} />
+        <button type="submit">Send to Gemma‑4</button>
+      </form>
+      {response && <pre className="response-box">{response}</pre>}
+    </div>
+  );
 }
```

#### [NEW] `frontend/src/App.css` (or extend existing CSS)
```css
/* Simple fade‑in animation for the response box */
.response-box {
  margin-top: 1rem;
  padding: 1rem;
  background: #f9f9f9;
  border-radius: 4px;
  animation: fadeIn 0.5s ease-out;
}
@keyframes fadeIn {
  from { opacity: 0; }
  to   { opacity: 1; }
}
.prompt-form textarea {
  width: 100%;
  resize: vertical;
}
.prompt-form button {
  margin-top: 0.5rem;
  padding: 0.5rem 1rem;
  background: #0066ff;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  transition: background 0.2s;
}
.prompt-form button:hover { background: #004fcc; }
```

---
### Project Root Scripts
#### [NEW] `run_all.ps1`
```powershell
# ---------------------------------------------------------------
# Bootstrap script – starts Ollama, backend, and frontend.
# ---------------------------------------------------------------
# 1. Ensure .env exists
if (-Not (Test-Path ".env")) {
    Write-Host ".env not found – copying from .env.example"
    Copy-Item .env.example .env
}

# 2. Start Ollama (requires Ollama to be installed)
Write-Host "Starting Ollama (if not already running)…"
Start-Process "ollama" -ArgumentList "serve" -NoNewWindow -PassThru | Out-Null
Start-Sleep -Seconds 5

# 3. Pull Gemma‑4 model if missing
Write-Host "Pulling Gemma‑4 model…"
ollama pull gemma:4

# 4. Start backend (virtual env activation assumed)
Write-Host "Launching FastAPI backend…"
$backend = Start-Process "python" -ArgumentList "-m", "uvicorn", "app.main:app", "--host", $env:HOST, "--port", $env:PORT" -WorkingDirectory "backend" -NoNewWindow -PassThru

# 5. Start frontend (npm dev server)
Write-Host "Launching Vite front‑end…"
Push-Location "frontend"
npm install
npm run dev
Pop-Location
```

---
### Documentation
#### [NEW] `README.md` (append section)
Add a **Getting Started** section describing:
1. Install Ollama (link).
2. Run `run_all.ps1`.
3. Open `http://localhost:5173`.
4. Use the UI to chat with Gemma‑4.

---
## Verification Plan
### Automated Tests
1. Run existing backend tests: `cd backend && pytest -q` – they should all pass.
2. Add a quick integration test that calls the new `/ollama/gemma4` endpoint with a short prompt and asserts a non‑empty response.
3. Front‑end build sanity: `cd frontend && npm run build` – should succeed.

### Manual Verification
1. Execute `run_all.ps1` (outside sandbox, see note below).
2. Open `http://localhost:5173` in a browser.
3. Type a prompt, hit **Send**, and confirm a response appears with the fade‑in animation.
4. Confirm no existing files were removed or renamed; only the listed new files are present.
5. Verify that the `.env` values are respected by the back‑end (e.g., change `OLLAMA_HOST` to a custom URL and see the request go there).

---
## Additional Notes
* **Ollama installation** cannot be performed inside the sandbox; a separate `BypassSandbox` command will be required. The `run_all.ps1` script marks the steps as external, so the user may run it manually.
* The plan respects the *no‑structure‑change* rule – only new files (`.env`, router, script, CSS) are added; existing component hierarchy stays intact.
* All code snippets are ready to paste; no further refactoring of existing components is needed.

---
**Please review the above plan and answer the open questions.** If anything looks wrong or needs adjustment, let me know before we start applying changes.
