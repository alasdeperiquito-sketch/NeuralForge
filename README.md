# NeuralForge

**Professional AI and Neural Network Development Platform.**

NeuralForge is an AI development environment that combines a Python code editor with a visual node-based workflow editor.

## Project structure

- `frontend/` — React + TypeScript + Vite interface.
- `backend/` — FastAPI service (Python).
- The visual workflow editor will use React Flow.
- PyTorch integration and training workers will be added in later milestones.

## Development

### Frontend

```bash
cd frontend
npm install
npm run dev
```

### Backend

```bash
cd backend
python -m venv .venv
# Activate the virtual environment, then:
pip install -r requirements.txt
uvicorn app.main:app --reload
```

The API health check is available at `http://localhost:8000/health`.

## Current milestone

Initial repository scaffold and first Dark Laboratory IDE layout.
