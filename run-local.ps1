# Start FastAPI Backend in a new window
Write-Host "Launching FastAPI Backend..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd backend; ..\.venv\Scripts\python -m uvicorn main:app --reload --port 8000"

# Start React/Vite Frontend in a new window
Write-Host "Launching React Frontend..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd frontend; npm install; npm run dev"
