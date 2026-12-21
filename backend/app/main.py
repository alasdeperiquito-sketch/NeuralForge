import os
import threading
import uuid
from datetime import datetime, timezone
from typing import Any

import torch
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

torch.set_num_threads(1)

app = FastAPI(
    title="NeuralForge API",
    description="Controlled PyTorch training engine for NeuralForge.",
    version="0.2.0",
)

origins = [
    "http://localhost:5173",
    "https://neuralforge-ltg6.onrender.com",
]
frontend_origin = os.getenv("FRONTEND_ORIGIN")
if frontend_origin:
    origins.extend(origin.strip() for origin in frontend_origin.split(",") if origin.strip())

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

jobs: dict[str, dict[str, Any]] = {}
jobs_lock = threading.Lock()


class TrainingRequest(BaseModel):
    model: str = Field(default="mlp-circles", pattern="^mlp-circles$")
    epochs: int = Field(default=20, ge=1, le=50)


def train_demo(job_id: str, epochs: int) -> None:
    try:
        generator = torch.Generator().manual_seed(42)
        features = torch.rand((1200, 2), generator=generator) * 2 - 1
        radius = torch.sqrt(torch.sum(features ** 2, dim=1))
        labels = (radius > 0.58).long()

        model = torch.nn.Sequential(
            torch.nn.Linear(2, 32),
            torch.nn.ReLU(),
            torch.nn.Linear(32, 32),
            torch.nn.ReLU(),
            torch.nn.Linear(32, 2),
        )
        optimizer = torch.optim.Adam(model.parameters(), lr=0.01)
        loss_fn = torch.nn.CrossEntropyLoss()

        with jobs_lock:
            jobs[job_id]["status"] = "running"
            jobs[job_id]["started_at"] = datetime.now(timezone.utc).isoformat()

        for epoch in range(epochs):
            model.train()
            optimizer.zero_grad()
            logits = model(features)
            loss = loss_fn(logits, labels)
            loss.backward()
            optimizer.step()

            model.eval()
            with torch.no_grad():
                predictions = model(features).argmax(dim=1)
                accuracy = (predictions == labels).float().mean().item()

            with jobs_lock:
                jobs[job_id]["progress"] = round((epoch + 1) / epochs * 100)
                jobs[job_id]["epoch"] = epoch + 1
                jobs[job_id]["loss"] = round(loss.item(), 5)
                jobs[job_id]["accuracy"] = round(accuracy * 100, 2)

        with jobs_lock:
            jobs[job_id]["status"] = "completed"
            jobs[job_id]["finished_at"] = datetime.now(timezone.utc).isoformat()
    except Exception as exc:
        with jobs_lock:
            jobs[job_id]["status"] = "failed"
            jobs[job_id]["error"] = str(exc)[:300]
            jobs[job_id]["finished_at"] = datetime.now(timezone.utc).isoformat()


@app.get("/")
async def root():
    return {"name": "NeuralForge API", "docs": "/docs", "health": "/health"}


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "service": "NeuralForge API",
        "version": app.version,
        "torch": torch.__version__,
        "device": "cpu",
    }


@app.get("/api/engine")
async def engine_status():
    return {
        "ready": True,
        "framework": "PyTorch",
        "torch_version": torch.__version__,
        "device": "CPU",
        "available_models": ["mlp-circles"],
        "limits": {"max_epochs": 50, "dataset": "synthetic-circles"},
    }


@app.post("/api/training/runs", status_code=202)
async def create_training_run(payload: TrainingRequest, background_tasks: BackgroundTasks):
    with jobs_lock:
        if any(job["status"] in ("queued", "running") for job in jobs.values()):
            raise HTTPException(status_code=409, detail="Ya hay un entrenamiento en curso.")
        job_id = str(uuid.uuid4())
        jobs[job_id] = {
            "id": job_id,
            "model": payload.model,
            "status": "queued",
            "epochs": payload.epochs,
            "epoch": 0,
            "progress": 0,
            "loss": None,
            "accuracy": None,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }

    background_tasks.add_task(train_demo, job_id, payload.epochs)
    return jobs[job_id]


@app.get("/api/training/runs/{job_id}")
async def get_training_run(job_id: str):
    with jobs_lock:
        job = jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Entrenamiento no encontrado.")
        return dict(job)
