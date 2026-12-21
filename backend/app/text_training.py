from __future__ import annotations

import threading
import uuid
from typing import Literal

import torch
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/text", tags=["text-lab"])
torch.set_num_threads(1)
_jobs: dict[str, dict] = {}
_lock = threading.Lock()


class TextTrainRequest(BaseModel):
    name: str = Field(default="Mi primer modelo de texto", min_length=1, max_length=80)
    text: str = Field(min_length=200, max_length=500_000)
    epochs: int = Field(default=30, ge=1, le=200)
    block_size: int = Field(default=64, ge=16, le=128)
    embedding_size: int = Field(default=64, ge=32, le=128)
    attention_heads: int = Field(default=4, ge=1, le=8)
    layers: int = Field(default=2, ge=1, le=4)
    learning_rate: float = Field(default=0.0005, ge=0.00001, le=0.01)


class GenerateRequest(BaseModel):
    prompt: str = Field(default="", max_length=1000)
    max_new_tokens: int = Field(default=120, ge=1, le=300)


class CharTransformer(torch.nn.Module):
    def __init__(self, vocab_size: int, block_size: int, embedding_size: int, heads: int, layers: int):
        super().__init__()
        self.token_embedding = torch.nn.Embedding(vocab_size, embedding_size)
        self.position_embedding = torch.nn.Embedding(block_size, embedding_size)
        layer = torch.nn.TransformerEncoderLayer(
            d_model=embedding_size, nhead=heads, dim_feedforward=embedding_size * 4,
            dropout=0.1, batch_first=True, norm_first=True, activation="gelu"
        )
        self.transformer = torch.nn.TransformerEncoder(layer, num_layers=layers)
        self.norm = torch.nn.LayerNorm(embedding_size)
        self.head = torch.nn.Linear(embedding_size, vocab_size)

    def forward(self, tokens: torch.Tensor):
        batch, length = tokens.shape
        positions = torch.arange(length, device=tokens.device)
        x = self.token_embedding(tokens) + self.position_embedding(positions)[None, :, :]
        mask = torch.triu(torch.ones(length, length, device=tokens.device, dtype=torch.bool), diagonal=1)
        x = self.transformer(x, mask=mask)
        return self.head(self.norm(x))


def _train(job_id: str, cfg: dict):
    try:
        text = cfg["text"]
        chars = sorted(set(text))
        if len(chars) < 2 or len(chars) > 256:
            raise ValueError("El vocabulario de caracteres debe contener entre 2 y 256 símbolos.")
        stoi = {ch: i for i, ch in enumerate(chars)}
        itos = {i: ch for ch, i in stoi.items()}
        encoded = torch.tensor([stoi[ch] for ch in text], dtype=torch.long)
        split = int(len(encoded) * 0.8)
        if split >= len(encoded):
            split = len(encoded) - 1
        train_data, val_data = encoded[:split], encoded[split:]
        if len(train_data) <= cfg["block_size"] or len(val_data) <= cfg["block_size"] + 1:
            raise ValueError("Añade más texto: hacen falta suficientes caracteres para entrenamiento y validación.")
        model = CharTransformer(len(chars), cfg["block_size"], cfg["embedding_size"], cfg["attention_heads"], cfg["layers"])
        optimizer = torch.optim.AdamW(model.parameters(), lr=cfg["learning_rate"])
        device = torch.device("cpu")
        model.to(device)
        batch_size = 16
        steps_per_epoch = 10

        def batch(source):
            max_start = len(source) - cfg["block_size"] - 1
            starts = torch.randint(0, max_start + 1, (batch_size,))
            x = torch.stack([source[s:s + cfg["block_size"]] for s in starts])
            y = torch.stack([source[s + 1:s + cfg["block_size"] + 1] for s in starts])
            return x.to(device), y.to(device)

        with _lock:
            _jobs[job_id].update(status="running", vocab_size=len(chars), device=str(device))
        for epoch in range(cfg["epochs"]):
            model.train()
            running = 0.0
            for _ in range(steps_per_epoch):
                xb, yb = batch(train_data)
                logits = model(xb)
                loss = torch.nn.functional.cross_entropy(logits.reshape(-1, len(chars)), yb.reshape(-1))
                optimizer.zero_grad(set_to_none=True)
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optimizer.step()
                running += float(loss.item())
            model.eval()
            with torch.no_grad():
                vx, vy = batch(val_data)
                val_loss = float(torch.nn.functional.cross_entropy(model(vx).reshape(-1, len(chars)), vy.reshape(-1)).item())
            with _lock:
                _jobs[job_id].update(
                    epoch=epoch + 1, progress=round((epoch + 1) / cfg["epochs"] * 100, 1),
                    loss=round(running / steps_per_epoch, 5), validation_loss=round(val_loss, 5)
                )
        with _lock:
            _jobs[job_id].update(status="completed", model=model, stoi=stoi, itos=itos, block_size=cfg["block_size"], name=cfg["name"])
    except Exception as exc:
        with _lock:
            if job_id in _jobs:
                _jobs[job_id].update(status="failed", error=str(exc)[:300])


@router.post("/train", status_code=202)
async def train_text(payload: TextTrainRequest):
    if payload.embedding_size % payload.attention_heads != 0:
        raise HTTPException(status_code=422, detail="La dimensión de embeddings debe ser divisible por el número de cabezas.")
    if len(payload.text.strip()) < payload.block_size * 5 + 10:
        raise HTTPException(status_code=422, detail=f"Para un contexto de {payload.block_size}, añade al menos {payload.block_size * 5 + 10} caracteres para separar entrenamiento y validación.")
    with _lock:
        if any(job.get("status") in ("queued", "running") for job in _jobs.values()):
            raise HTTPException(status_code=409, detail="Ya hay un entrenamiento de texto activo. Espera a que termine.")
    job_id = str(uuid.uuid4())
    cfg = payload.model_dump()
    with _lock:
        _jobs[job_id] = {"id": job_id, "name": payload.name, "status": "queued", "epoch": 0, "epochs": payload.epochs, "progress": 0, "loss": None, "validation_loss": None}
    threading.Thread(target=_train, args=(job_id, cfg), daemon=True).start()
    return {k: v for k, v in _jobs[job_id].items() if k not in ("model", "stoi", "itos")}


@router.get("/jobs")
async def list_text_jobs():
    with _lock:
        return [
            {k: v for k, v in job.items() if k not in ("model", "stoi", "itos")}
            for job in sorted(_jobs.values(), key=lambda item: item.get("created_at", ""), reverse=True)
        ]


@router.get("/jobs/{job_id}")
async def get_text_job(job_id: str):
    with _lock:
        job = _jobs.get(job_id)
        if not job:
            raise HTTPException(status_code=404, detail="Entrenamiento de texto no encontrado.")
        return {k: v for k, v in job.items() if k not in ("model", "stoi", "itos")}


@router.post("/jobs/{job_id}/generate")
async def generate_text(job_id: str, payload: GenerateRequest):
    with _lock:
        job = _jobs.get(job_id)
        if not job or job.get("status") != "completed":
            raise HTTPException(status_code=409, detail="El modelo debe terminar de entrenarse antes de generar texto.")
        model, stoi, itos, block_size = job["model"], job["stoi"], job["itos"], job["block_size"]
    unknown = [ch for ch in payload.prompt if ch not in stoi]
    if unknown:
        raise HTTPException(status_code=422, detail="El prompt contiene caracteres que no aparecen en el dataset de entrenamiento.")
    context = torch.tensor([[stoi[ch] for ch in payload.prompt]], dtype=torch.long) if payload.prompt else torch.zeros((1, 1), dtype=torch.long)
    model.eval()
    generated = context
    with torch.no_grad():
        for _ in range(payload.max_new_tokens):
            window = generated[:, -block_size:]
            logits = model(window)[:, -1, :]
            probabilities = torch.softmax(logits, dim=-1)
            next_token = torch.multinomial(probabilities, num_samples=1)
            generated = torch.cat((generated, next_token), dim=1)
    result = "".join(itos[int(token)] for token in generated[0].tolist())
    return {"text": result, "generated_tokens": payload.max_new_tokens, "model": job["name"]}
