# Bootstrap script for Civic-AI project
# ---------------------------------------------------------------
# 1. Ensure .env exists in root and backend
# 2. Start Ollama server (if not already running)
# 3. Ensure Gemma model is available in Ollama
# 4. Launch FastAPI backend
# 5. Launch Vite front‑end
# ---------------------------------------------------------------

Write-Host "=== Starting Civic-AI Setup & Launch ===" -ForegroundColor Cyan

# Step 1: Ensure .env exists
if (-Not (Test-Path ".env")) {
    Write-Host "[1/5] Root .env not found – copying from backend/.env.example..."
    Copy-Item "backend\.env.example" ".env" -Force
}
if (-Not (Test-Path "backend\.env")) {
    Write-Host "[1/5] backend/.env not found – creating backend/.env..."
    Copy-Item "backend\.env.example" "backend\.env" -Force
}

# Step 2: Start Ollama (if installed)
Write-Host "[2/5] Checking Ollama server..."
$ollamaCmd = Get-Command "ollama" -ErrorAction SilentlyContinue
if ($ollamaCmd) {
    Start-Process "ollama" -ArgumentList "serve" -NoNewWindow -PassThru | Out-Null
    Start-Sleep -Seconds 3

    # Step 3: Ensure Gemma model is present
    Write-Host "[3/5] Verifying local Gemma model in Ollama..."
    ollama pull gemma
} else {
    Write-Host "[2/5] Warning: Ollama CLI not found in PATH. Make sure Ollama is installed." -ForegroundColor Yellow
}

# Step 4: Locate Python executable and start FastAPI backend
Write-Host "[4/5] Launching FastAPI backend on http://localhost:8000..."
$pythonExe = "python"
if (Test-Path "backend\.venv\Scripts\python.exe") {
    $pythonExe = (Resolve-Path "backend\.venv\Scripts\python.exe").Path
} elseif (Test-Path ".venv\Scripts\python.exe") {
    $pythonExe = (Resolve-Path ".venv\Scripts\python.exe").Path
}

Start-Process $pythonExe -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload" -WorkingDirectory "backend"

# Step 5: Launch Vite front‑end
Write-Host "[5/5] Launching Vite frontend..." -ForegroundColor Green
Push-Location "frontend"
npm run dev
Pop-Location
