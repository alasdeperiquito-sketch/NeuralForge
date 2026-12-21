from __future__ import annotations

import io
import os
import threading
import time
import uuid
from datetime import datetime, timezone

import psycopg
import torch
from fastapi import APIRouter, Depends, HTTPException
from psycopg.rows import dict_row
from pydantic import BaseModel, Field

from .auth import require_user
from .runtime import TORCH_TRAINING_LOCK

router = APIRouter(prefix="/api/text", tags=["text-lab"])
torch.set_num_threads(1)
_worker: threading.Thread | None = None
_worker_lock = threading.Lock()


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
        _, length = tokens.shape
        positions = torch.arange(length, device=tokens.device)
        x = self.token_embedding(tokens) + self.position_embedding(positions)[None, :, :]
        mask = torch.triu(torch.ones(length, length, device=tokens.device, dtype=torch.bool), diagonal=1)
        return self.head(self.norm(self.transformer(x, mask=mask)))


def db():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise RuntimeError("DATABASE_URL no está configurada.")
    return psycopg.connect(url, sslmode="require", connect_timeout=8, row_factory=dict_row)


def public_job(row):
    return {
        "id": str(row["id"]), "model_id": str(row["model_id"]), "name": row["name"],
        "model": row["trainer_type"], "dataset": row["dataset"], "status": row["status"],
        "epochs": row["epochs"], "epoch": row["epoch"], "progress": row["progress"],
        "loss": row["loss"], "accuracy": row["accuracy"], "rmse": row["rmse"],
        "error": row["error"], "created_at": row["created_at"].isoformat() if row["created_at"] else None,
        "updated_at": row["updated_at"].isoformat() if row["updated_at"] else None,
        "started_at": row["started_at"].isoformat() if row.get("started_at") else None,
    }


def create_text_job(payload: TextTrainRequest, user_id: str):
    job_id, model_id = uuid.uuid4(), uuid.uuid4()
    config = payload.model_dump()
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """insert into public.neuralforge_training_jobs
               (id, model_id, name, trainer_type, dataset, status, config, epochs, user_id)
               values (%s,%s,%s,'text-transformer','text','queued',%s,%s,%s) returning *""",
            (job_id, model_id, payload.name, psycopg.types.json.Jsonb(config), payload.epochs, user_id),
        )
        return public_job(cur.fetchone())


def claim_text_job():
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """select id from public.neuralforge_training_jobs
               where status='queued' and trainer_type='text-transformer'
               order by created_at limit 1 for update skip locked"""
        )
        row = cur.fetchone()
        if not row:
            return None
        cur.execute(
            """update public.neuralforge_training_jobs set status='running',
               started_at=coalesce(started_at,now()), heartbeat_at=now(), updated_at=now()
               where id=%s returning *""", (row["id"],)
        )
        return cur.fetchone()


def save_progress(job_id, **values):
    allowed = {"epoch", "progress", "loss", "status", "error", "checkpoint", "finished_at"}
    values = {k:v for k,v in values.items() if k in allowed}
    if not values:
        return
    sets, params = [], []
    for key, value in values.items():
        sets.append(f"{key}=%s")
        params.append(value)
    sets.extend(["heartbeat_at=now()", "updated_at=now()"])
    params.append(job_id)
    with db() as conn, conn.cursor() as cur:
        cur.execute(f"update public.neuralforge_training_jobs set {', '.join(sets)} where id=%s", params)


def current_status(job_id):
    with db() as conn, conn.cursor() as cur:
        cur.execute("select status from public.neuralforge_training_jobs where id=%s", (job_id,))
        row=cur.fetchone()
        return row["status"] if row else None


def train_claimed(row):
    cfg = row["config"]
    chars = sorted(set(cfg["text"]))
    if len(chars) < 2 or len(chars) > 256:
        raise ValueError("El vocabulario debe contener entre 2 y 256 caracteres.")
    stoi = {ch:i for i,ch in enumerate(chars)}
    encoded = torch.tensor([stoi[ch] for ch in cfg["text"]], dtype=torch.long)
    split = int(len(encoded)*0.8)
    train_data, val_data = encoded[:split], encoded[split:]
    block = cfg["block_size"]
    if len(train_data) <= block+1 or len(val_data) <= block+1:
        raise ValueError("Añade más texto para separar entrenamiento y validación.")
    model = CharTransformer(len(chars), block, cfg["embedding_size"], cfg["attention_heads"], cfg["layers"])
    optimizer = torch.optim.AdamW(model.parameters(), lr=cfg["learning_rate"])
    start_epoch = 0
    last_loss = None
    last_val_loss = None
    checkpoint = row.get("checkpoint")
    if checkpoint:
        saved = torch.load(io.BytesIO(checkpoint), map_location="cpu", weights_only=False)
        model.load_state_dict(saved["model"])
        optimizer.load_state_dict(saved["optimizer"])
        start_epoch = int(saved["epoch"])
        last_loss = saved.get("loss")
        last_val_loss = saved.get("validation_loss")

    def batch(source):
        max_start = len(source)-block-1
        starts = torch.randint(0,max_start+1,(16,))
        x=torch.stack([source[s:s+block] for s in starts])
        y=torch.stack([source[s+1:s+block+1] for s in starts])
        return x,y

    for epoch in range(start_epoch, cfg["epochs"]):
        state=current_status(row["id"])
        if state != "running":
            return
        model.train()
        total=0.0
        for _ in range(10):
            xb,yb=batch(train_data)
            logits=model(xb)
            loss=torch.nn.functional.cross_entropy(logits.reshape(-1,len(chars)),yb.reshape(-1))
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(),1.0)
            optimizer.step()
            total += float(loss.item())
        model.eval()
        with torch.inference_mode():
            vx,vy=batch(val_data)
            val_loss=float(torch.nn.functional.cross_entropy(model(vx).reshape(-1,len(chars)),vy.reshape(-1)).item())
        last_loss = round(total/10, 5)
        last_val_loss = round(val_loss, 5)
        buf=io.BytesIO()
        torch.save({"model":model.state_dict(),"optimizer":optimizer.state_dict(),"epoch":epoch+1,
                    "loss":last_loss,"validation_loss":last_val_loss},buf)
        save_progress(row["id"], epoch=epoch+1, progress=round((epoch+1)/cfg["epochs"]*100),
                      loss=last_loss, checkpoint=buf.getvalue())

    if current_status(row["id"]) != "running":
        return

    # Older checkpoints (including completed runs that failed only while saving
    # the model row) do not contain loss values. Recompute metrics without retraining.
    if last_loss is None or last_val_loss is None:
        model.eval()
        with torch.inference_mode():
            tx, ty = batch(train_data)
            vx, vy = batch(val_data)
            last_loss = float(torch.nn.functional.cross_entropy(
                model(tx).reshape(-1, len(chars)), ty.reshape(-1)
            ).item())
            last_val_loss = float(torch.nn.functional.cross_entropy(
                model(vx).reshape(-1, len(chars)), vy.reshape(-1)
            ).item())
    architecture = {
        "family":"Transformer decoder-only","task":"text-generation","tokenizer":"character",
        "chars":chars,"vocab_size":len(chars),"block_size":block,
        "embedding_size":cfg["embedding_size"],"attention_heads":cfg["attention_heads"],
        "layers":cfg["layers"],"dataset":"text"
    }
    weights=io.BytesIO()
    torch.save(model.state_dict(),weights)
    metrics={"epochs":cfg["epochs"],"loss":round(last_loss,5),"validation_loss":round(last_val_loss,5),
             "vocab_size":len(chars),"parameters":sum(p.numel() for p in model.parameters())}
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """insert into public.neuralforge_models (id,name,model_type,architecture,weights,metrics,user_id)
               values (%s,%s,'text-transformer',%s,%s,%s,%s)""",
            (row["model_id"],cfg["name"],psycopg.types.json.Jsonb(architecture),weights.getvalue(),
             psycopg.types.json.Jsonb(metrics),row["user_id"])
        )
    save_progress(row["id"],status="completed",progress=100,finished_at=datetime.now(timezone.utc))


def worker_loop():
    while True:
        try:
            row=claim_text_job()
            if row is None:
                time.sleep(2)
                continue
            try:
                with TORCH_TRAINING_LOCK:
                    train_claimed(row)
                if current_status(row["id"]) == "running":
                    save_progress(row["id"],status="completed",finished_at=datetime.now(timezone.utc))
            except Exception as exc:
                save_progress(row["id"],status="failed",error=str(exc)[:300],finished_at=datetime.now(timezone.utc))
        except Exception:
            time.sleep(5)


def start_text_worker():
    global _worker
    with _worker_lock:
        if _worker and _worker.is_alive():
            return
        _worker=threading.Thread(target=worker_loop,daemon=True,name="neuralforge-text-worker")
        _worker.start()


@router.post("/train",status_code=202)
async def train_text(payload: TextTrainRequest, user_id: str = Depends(require_user)):
    if payload.embedding_size % payload.attention_heads:
        raise HTTPException(status_code=422,detail="La dimensión de embeddings debe ser divisible por el número de cabezas.")
    if len(payload.text.strip()) < payload.block_size*5+10:
        raise HTTPException(status_code=422,detail=f"Añade al menos {payload.block_size*5+10} caracteres.")
    try:
        with db() as conn, conn.cursor() as cur:
            cur.execute("select id from public.neuralforge_training_jobs where trainer_type='text-transformer' and status in ('queued','running','paused') limit 1")
            if cur.fetchone():
                raise HTTPException(status_code=409,detail="Ya hay un entrenamiento de texto activo.")
        return create_text_job(payload, user_id)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503,detail="No se pudo guardar el trabajo de texto en la cola persistente.") from exc


@router.get("/jobs")
async def list_text_jobs(user_id: str = Depends(require_user)):
    with db() as conn, conn.cursor() as cur:
        cur.execute("select * from public.neuralforge_training_jobs where trainer_type='text-transformer' and user_id=%s order by created_at desc limit 100",(user_id,))
        return [public_job(row) for row in cur.fetchall()]


@router.get("/jobs/{job_id}")
async def get_text_job(job_id: str, user_id: str = Depends(require_user)):
    with db() as conn, conn.cursor() as cur:
        cur.execute("select * from public.neuralforge_training_jobs where id=%s and trainer_type='text-transformer' and user_id=%s",(job_id,user_id))
        row=cur.fetchone()
    if not row:
        raise HTTPException(status_code=404,detail="Entrenamiento de texto no encontrado.")
    return public_job(row)


@router.post("/jobs/{job_id}/generate")
async def generate_text(job_id: str, payload: GenerateRequest, user_id: str = Depends(require_user)):
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """select j.status,m.id as model_id,m.architecture,m.weights,m.name
               from public.neuralforge_training_jobs j join public.neuralforge_models m on m.id=j.model_id
               where j.id=%s and j.trainer_type='text-transformer' and j.user_id=%s and m.user_id=%s""",(job_id,user_id,user_id)
        )
        row=cur.fetchone()
    if not row or row["status"]!="completed":
        raise HTTPException(status_code=409,detail="El modelo debe terminar de entrenarse antes de generar texto.")
    arch=row["architecture"]; chars=arch["chars"]; stoi={ch:i for i,ch in enumerate(chars)}
    model=CharTransformer(len(chars),arch["block_size"],arch["embedding_size"],arch["attention_heads"],arch["layers"])
    model.load_state_dict(torch.load(io.BytesIO(bytes(row["weights"])),map_location="cpu",weights_only=True))
    unknown=[ch for ch in payload.prompt if ch not in stoi]
    if unknown:
        raise HTTPException(status_code=422,detail="El prompt contiene caracteres que no aparecen en el dataset.")
    context=torch.tensor([[stoi[ch] for ch in payload.prompt]],dtype=torch.long) if payload.prompt else torch.zeros((1,1),dtype=torch.long)
    generated=context
    model.eval()
    with torch.inference_mode():
        for _ in range(payload.max_new_tokens):
            logits=model(generated[:,-arch["block_size"]:])[:,-1,:]
            generated=torch.cat((generated,torch.multinomial(torch.softmax(logits,dim=-1),1)),dim=1)
    result="".join(chars[int(token)] for token in generated[0].tolist())
    return {"text":result,"model":row["name"],"model_id":str(row["model_id"])}


@router.post("/models/{model_id}/generate")
async def generate_saved_text_model(model_id: str, payload: GenerateRequest, user_id: str = Depends(require_user)):
    with db() as conn, conn.cursor() as cur:
        cur.execute("select name, architecture, weights from public.neuralforge_models where id=%s and model_type='text-transformer' and user_id=%s", (model_id,user_id))
        row=cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Modelo de texto no encontrado.")
    arch=row["architecture"]; chars=arch["chars"]; stoi={ch:i for i,ch in enumerate(chars)}
    unknown=[ch for ch in payload.prompt if ch not in stoi]
    if unknown:
        raise HTTPException(status_code=422, detail="El prompt contiene caracteres que no aparecen en el dataset.")
    model=CharTransformer(len(chars),arch["block_size"],arch["embedding_size"],arch["attention_heads"],arch["layers"])
    model.load_state_dict(torch.load(io.BytesIO(bytes(row["weights"])),map_location="cpu",weights_only=True))
    context=torch.tensor([[stoi[ch] for ch in payload.prompt]],dtype=torch.long) if payload.prompt else torch.zeros((1,1),dtype=torch.long)
    generated=context; model.eval()
    with torch.inference_mode():
        for _ in range(payload.max_new_tokens):
            logits=model(generated[:,-arch["block_size"]:])[:,-1,:]
            generated=torch.cat((generated,torch.multinomial(torch.softmax(logits,dim=-1),1)),dim=1)
    return {"text":"".join(chars[int(token)] for token in generated[0].tolist()),"model":row["name"],"model_id":model_id}
