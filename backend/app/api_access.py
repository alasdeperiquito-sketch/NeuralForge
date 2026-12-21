from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import secrets
import time
import uuid
import zipfile
from datetime import datetime, timezone
from typing import Literal

import psycopg
import torch
from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .auth import require_user, verify_access_token
from .custom_training import build_network
from .text_training import CharTransformer
from .runtime import TORCH_TRAINING_LOCK

router = APIRouter(tags=["engine", "api-access"])
torch.set_num_threads(1)


def db():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise HTTPException(status_code=503, detail="La base de datos no está configurada.")
    return psycopg.connect(url, sslmode="require", connect_timeout=8)



def require_account(authorization: str | None = Header(default=None)) -> str:
    """API credentials are persistent, so only real Supabase accounts may manage them."""
    return verify_access_token(authorization)


def _key_hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _api_owner(authorization: str | None = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer nf_live_"):
        raise HTTPException(status_code=401, detail="API key no válida.")
    token = authorization[7:].strip()
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            "select id,user_id from public.neuralforge_api_keys where key_hash=%s and revoked_at is null",
            (_key_hash(token),),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=401, detail="API key no válida o revocada.")
        cur.execute("update public.neuralforge_api_keys set last_used_at=now() where id=%s", (row[0],))
    return str(row[1])


class CreateKeyRequest(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class ChatRequest(BaseModel):
    model: str = Field(min_length=1, max_length=80)
    messages: list[dict] = Field(min_length=1, max_length=20)
    max_tokens: int = Field(default=120, ge=1, le=300)
    temperature: float = Field(default=0.8, ge=0.1, le=1.5)


class PredictRequest(BaseModel):
    inputs: list[float] = Field(min_length=1, max_length=16)


class ImportModelRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=120)
    archive_base64: str = Field(min_length=1, max_length=28_000_000)


def _generate_text_unlocked(row, prompt: str, max_tokens: int, temperature: float = 0.8) -> str:
    arch = row["architecture"]
    chars = arch.get("chars") or []
    if not chars:
        raise HTTPException(status_code=422, detail="El modelo no contiene un vocabulario compatible.")
    stoi = {ch: i for i, ch in enumerate(chars)}
    unknown = sorted(set(ch for ch in prompt if ch not in stoi))
    if unknown:
        preview = "".join(unknown[:12])
        raise HTTPException(status_code=422, detail=f"El prompt contiene caracteres que el modelo no conoce: {preview!r}. Usa texto presente en su dataset.")
    model = CharTransformer(
        len(chars), int(arch["block_size"]), int(arch["embedding_size"]),
        int(arch["attention_heads"]), int(arch["layers"])
    )
    model.load_state_dict(torch.load(io.BytesIO(bytes(row["weights"])), map_location="cpu", weights_only=True))
    model.eval()
    context = torch.tensor([[stoi[ch] for ch in prompt]], dtype=torch.long) if prompt else torch.zeros((1, 1), dtype=torch.long)
    generated = context
    with torch.inference_mode():
        for _ in range(max_tokens):
            logits = model(generated[:, -int(arch["block_size"]):])[:, -1, :]
            probs = torch.softmax(logits / max(temperature, 0.1), dim=-1)
            generated = torch.cat((generated, torch.multinomial(probs, 1)), dim=1)
    return "".join(chars[int(token)] for token in generated[0].tolist())


def _generate_text(row, prompt: str, max_tokens: int, temperature: float = 0.8) -> str:
    # Text inference shares the same memory slot as training.
    with TORCH_TRAINING_LOCK:
        return _generate_text_unlocked(row, prompt, max_tokens, temperature)


@router.get("/api/keys")
async def list_api_keys(user_id: str = Depends(require_account)):
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """select id,name,key_prefix,created_at,last_used_at,revoked_at
               from public.neuralforge_api_keys where user_id=%s order by created_at desc""",
            (user_id,),
        )
        rows = cur.fetchall()
    return {"keys": [
        {"id": str(r[0]), "name": r[1], "prefix": r[2],
         "created_at": r[3].isoformat(), "last_used_at": r[4].isoformat() if r[4] else None,
         "revoked": r[5] is not None}
        for r in rows
    ]}


@router.post("/api/keys", status_code=201)
async def create_api_key(payload: CreateKeyRequest, user_id: str = Depends(require_account)):
    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="El nombre de la clave no puede estar vacío.")
    with db() as conn, conn.cursor() as cur:
        cur.execute("select count(*) from public.neuralforge_api_keys where user_id=%s and revoked_at is null", (user_id,))
        if int(cur.fetchone()[0]) >= 10:
            raise HTTPException(status_code=409, detail="Puedes tener hasta 10 claves activas. Revoca una para crear otra.")
    token = "nf_live_" + secrets.token_urlsafe(32)
    prefix = token[:16]
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """insert into public.neuralforge_api_keys(user_id,name,key_prefix,key_hash)
               values (%s,%s,%s,%s) returning id,created_at""",
            (user_id, clean_name, prefix, _key_hash(token)),
        )
        row = cur.fetchone()
    return {"id": str(row[0]), "name": clean_name, "prefix": prefix,
            "key": token, "created_at": row[1].isoformat(),
            "warning": "Copia esta clave ahora. No volverá a mostrarse completa."}


@router.delete("/api/keys/{key_id}")
async def revoke_api_key(key_id: uuid.UUID, user_id: str = Depends(require_account)):
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """update public.neuralforge_api_keys set revoked_at=now()
               where id=%s and user_id=%s and revoked_at is null returning id""",
            (key_id, user_id),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Clave no encontrada o ya revocada.")
    return {"revoked": True, "id": str(row[0])}


@router.get("/v1/models")
async def public_api_models(user_id: str = Depends(_api_owner)):
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """select id,name,model_type,created_at from public.neuralforge_models
               where user_id=%s order by created_at desc limit 100""",
            (user_id,),
        )
        rows = cur.fetchall()
    return {"object": "list", "data": [
        {"id": str(r[0]), "object": "model", "created": int(r[3].timestamp()),
         "owned_by": "neuralforge", "name": r[1], "type": r[2]}
        for r in rows
    ]}


@router.post("/v1/models/{model_id}/predict")
async def public_model_prediction(model_id: uuid.UUID, payload: PredictRequest, user_id: str = Depends(_api_owner)):
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """select model_type,architecture,weights from public.neuralforge_models
               where id=%s and user_id=%s""",
            (model_id, user_id),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Modelo no encontrado en tu biblioteca.")
    model_type, architecture, weights = row
    if model_type == "text-transformer":
        raise HTTPException(status_code=400, detail="Los modelos de texto usan /v1/chat/completions.")
    try:
        if model_type == "mlp-circles":
            model = torch.nn.Sequential(
                torch.nn.Linear(2, 32), torch.nn.ReLU(),
                torch.nn.Linear(32, 32), torch.nn.ReLU(),
                torch.nn.Linear(32, 2),
            )
            task = "classification"
        else:
            task = architecture.get("task", "classification")
            model, _ = build_network(
                architecture.get("hidden_layers", [16, 16]),
                architecture.get("activation", "relu"), task,
                int(architecture.get("input_features", 2)),
                architecture.get("output_features"),
            )
        if len(payload.inputs) != int(architecture.get("input_features", 2)):
            raise HTTPException(status_code=422, detail=f"El modelo necesita {architecture.get('input_features', 2)} entradas.")
        model.load_state_dict(torch.load(io.BytesIO(bytes(weights)), map_location="cpu", weights_only=True))
        model.eval()
        with torch.inference_mode():
            output = model(torch.tensor([payload.inputs], dtype=torch.float32))[0]
            if task == "regression":
                return {"model_id": str(model_id), "task": task,
                        "predicted_values": [round(float(v), 6) for v in output.tolist()]}
            probabilities = torch.softmax(output, dim=0).tolist()
        labels = architecture.get("class_labels", ["Clase " + str(i) for i in range(len(probabilities))])
        index = int(max(range(len(probabilities)), key=lambda i: probabilities[i]))
        return {"model_id": str(model_id), "task": task, "predicted_index": index,
                "predicted_class": labels[index],
                "probabilities": [{"label": labels[i], "probability": round(float(v) * 100, 2)}
                                  for i, v in enumerate(probabilities)]}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail="No se pudo ejecutar el modelo con esas entradas.") from exc


@router.post("/v1/chat/completions")
async def public_chat_completion(payload: ChatRequest, user_id: str = Depends(_api_owner)):
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """select id,name,architecture,weights from public.neuralforge_models
               where id::text=%s and user_id=%s and model_type='text-transformer'""",
            (payload.model, user_id),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Modelo de texto no encontrado en tu biblioteca.")
    safe_messages = []
    for message in payload.messages:
        role = str(message.get("role", "user"))[:16]
        content = message.get("content", "")
        if not isinstance(content, str):
            raise HTTPException(status_code=422, detail="El contenido de cada mensaje debe ser texto.")
        safe_messages.append(content)
    prompt = "".join(safe_messages)[-1200:]
    result = _generate_text(
        {"architecture": row[2], "weights": row[3]}, prompt,
        payload.max_tokens, payload.temperature
    )
    completion_id = "nf-" + uuid.uuid4().hex
    return {
        "id": completion_id, "object": "chat.completion",
        "created": int(time.time()), "model": payload.model,
        "choices": [{"index": 0, "message": {"role": "assistant", "content": result[len(prompt):]},
                     "finish_reason": "length"}],
        "usage": {"prompt_characters": len(prompt), "completion_characters": len(result) - len(prompt),
                  "total_characters": len(result)},
        "model_name": row[1],
        "note": "Modelo de generación por caracteres; su calidad y vocabulario dependen del dataset de entrenamiento."
    }


@router.post("/api/chat/{model_id}")
async def workspace_chat(model_id: uuid.UUID, payload: ChatRequest, user_id: str = Depends(require_user)):
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """select id,name,architecture,weights from public.neuralforge_models
               where id=%s and user_id=%s and model_type='text-transformer'""",
            (model_id, user_id),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Modelo de texto no encontrado.")
    safe_messages = []
    for message in payload.messages:
        content = message.get("content", "")
        if not isinstance(content, str):
            raise HTTPException(status_code=422, detail="El contenido debe ser texto.")
        safe_messages.append(content)
    prompt = "".join(safe_messages)[-1200:]
    result = _generate_text({"architecture": row[2], "weights": row[3]}, prompt,
                            payload.max_tokens, payload.temperature)
    return {"model": str(row[0]), "model_name": row[1], "text": result[len(prompt):]}


@router.get("/api/models/{model_id}/export")
async def export_model(model_id: uuid.UUID, user_id: str = Depends(require_user)):
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """select id,name,model_type,architecture,weights,metrics,created_at
               from public.neuralforge_models where id=%s and user_id=%s""",
            (model_id, user_id),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Modelo no encontrado.")
    archive = io.BytesIO()
    metadata = {"id": str(row[0]), "name": row[1], "model_type": row[2],
                "architecture": row[3], "metrics": row[5],
                "created_at": row[6].isoformat(), "format": "neuralforge-model-v1"}
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("model.json", json.dumps(metadata, ensure_ascii=False))
        zf.writestr("weights.pt", bytes(row[4]))
    safe_name = "".join(c for c in row[1] if c.isalnum() or c in "-_ ")[:48].strip() or "model"
    return Response(
        content=archive.getvalue(), media_type="application/vnd.neuralforge.model",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.nfmodel"'}
    )


@router.post("/api/models/import", status_code=201)
async def import_model(payload: ImportModelRequest, user_id: str = Depends(require_user)):
    try:
        raw = base64.b64decode(payload.archive_base64, validate=True)
        if len(raw) > 20 * 1024 * 1024:
            raise ValueError("El archivo supera 20 MB.")
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            infos = zf.infolist()
            if len(infos) != 2 or {item.filename for item in infos} != {"model.json", "weights.pt"}:
                raise ValueError("El archivo no tiene el formato NeuralForge esperado.")
            if any(item.file_size > 20 * 1024 * 1024 for item in infos):
                raise ValueError("El contenido descomprimido supera 20 MB.")
            metadata = json.loads(zf.read("model.json"))
            weights = zf.read("weights.pt")
        if len(weights) > 20 * 1024 * 1024:
            raise ValueError("Los pesos superan 20 MB.")
        if metadata.get("format") != "neuralforge-model-v1":
            raise ValueError("Versión de archivo no compatible.")
        model_type = metadata.get("model_type")
        if model_type not in {"mlp-circles", "mlp-custom", "text-transformer"}:
            raise ValueError("Tipo de modelo no compatible.")
        if model_type == "text-transformer":
            arch = metadata.get("architecture") or {}
            chars = arch.get("chars")
            block_size = int(arch.get("block_size", 0))
            embedding_size = int(arch.get("embedding_size", 0))
            heads = int(arch.get("attention_heads", 0))
            layers = int(arch.get("layers", 0))
            if not isinstance(chars, list) or not 2 <= len(chars) <= 256:
                raise ValueError("Vocabulario no válido.")
            if not 16 <= block_size <= 128 or not 32 <= embedding_size <= 128:
                raise ValueError("Dimensiones del transformer fuera de los límites permitidos.")
            if not 1 <= heads <= 8 or embedding_size % heads or not 1 <= layers <= 4:
                raise ValueError("Configuración de atención no válida.")
            model = CharTransformer(len(chars), block_size, embedding_size, heads, layers)
            model.load_state_dict(torch.load(io.BytesIO(weights), map_location="cpu", weights_only=True))
        else:
            arch = metadata.get("architecture") or {}
            if model_type == "mlp-circles":
                model = torch.nn.Sequential(
                    torch.nn.Linear(2, 32), torch.nn.ReLU(),
                    torch.nn.Linear(32, 32), torch.nn.ReLU(),
                    torch.nn.Linear(32, 2),
                )
            else:
                hidden = arch.get("hidden_layers", [16, 16])
                activation = arch.get("activation", "relu")
                task = arch.get("task", "classification")
                inputs = int(arch.get("input_features", 2))
                outputs = int(arch.get("output_features", 2))
                if not isinstance(hidden, list) or not 1 <= len(hidden) <= 4 or any(not isinstance(v, int) or not 1 <= v <= 256 for v in hidden):
                    raise ValueError("Capas ocultas fuera de los límites permitidos.")
                if activation not in {"relu", "tanh", "sigmoid", "leaky_relu"} or task not in {"classification", "regression"}:
                    raise ValueError("Configuración MLP no válida.")
                if not 1 <= inputs <= 16 or not 1 <= outputs <= 10:
                    raise ValueError("Dimensiones MLP fuera de los límites permitidos.")
                model, _ = build_network(hidden, activation, task, inputs, outputs)
            model.load_state_dict(torch.load(io.BytesIO(weights), map_location="cpu", weights_only=True))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Archivo de modelo no válido: {str(exc)[:180]}") from exc
    new_id = uuid.uuid4()
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            """insert into public.neuralforge_models
               (id,name,model_type,architecture,weights,metrics,user_id)
               values (%s,%s,%s,%s,%s,%s,%s)""",
            (new_id, str(metadata.get("name", "Modelo importado"))[:80] + " · Importado",
             model_type, psycopg.types.json.Jsonb(metadata.get("architecture") or {}),
             weights, psycopg.types.json.Jsonb(metadata.get("metrics") or {}), user_id),
        )
    return {"id": str(new_id), "name": metadata.get("name", "Modelo importado"),
            "model_type": model_type, "imported": True}


@router.post("/api/engine/models/{model_id}/warmup")
async def warmup_model(model_id: uuid.UUID, user_id: str = Depends(require_user)):
    started = time.perf_counter()
    with db() as conn, conn.cursor() as cur:
        cur.execute(
            "select model_type,architecture,weights from public.neuralforge_models where id=%s and user_id=%s",
            (model_id, user_id),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Modelo no encontrado.")
    try:
        if row[0] == "text-transformer":
            arch = row[1]
            model = CharTransformer(len(arch["chars"]), arch["block_size"], arch["embedding_size"],
                                    arch["attention_heads"], arch["layers"])
            model.load_state_dict(torch.load(io.BytesIO(bytes(row[2])), map_location="cpu", weights_only=True))
            model.eval()
            with torch.inference_mode():
                model(torch.zeros((1, 1), dtype=torch.long))
        else:
            arch = row[1]
            if row[0] == "mlp-circles":
                from .main import build_mlp
                model = build_mlp()
            else:
                model, _ = build_network(arch.get("hidden_layers", [16,16]),
                    arch.get("activation", "relu"), arch.get("task", "classification"),
                    int(arch.get("input_features", 2)), arch.get("output_features"))
            model.load_state_dict(torch.load(io.BytesIO(bytes(row[2])), map_location="cpu", weights_only=True))
            model.eval()
            with torch.inference_mode():
                model(torch.zeros((1, int(arch.get("input_features", 2))), dtype=torch.float32))
    except Exception as exc:
        raise HTTPException(status_code=422, detail="El motor no pudo cargar esta arquitectura.") from exc
    return {"ready": True, "model_id": str(model_id), "device": "CPU",
            "load_ms": round((time.perf_counter() - started) * 1000, 2)}
