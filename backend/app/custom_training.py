import io
import math
import os
import threading
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Literal

import psycopg
import torch
from fastapi import APIRouter, Depends, HTTPException
from psycopg.rows import dict_row
from pydantic import BaseModel, Field

from .auth import require_user
from .runtime import TORCH_TRAINING_LOCK

router = APIRouter()
torch.set_num_threads(1)
_worker_thread: threading.Thread | None = None
_worker_guard = threading.Lock()
WORKER_ID = str(uuid.uuid4())


class CustomTrainingRequest(BaseModel):
    name: str = Field(default="Mi red neuronal", min_length=1, max_length=80)
    dataset: Literal["xor", "circles", "spiral", "regression"] = "xor"
    hidden_layers: list[int] = Field(default=[16, 16], min_length=1, max_length=4)
    activation: Literal["relu", "tanh", "sigmoid", "leaky_relu"] = "relu"
    optimizer: Literal["adam", "sgd"] = "adam"
    epochs: int = Field(default=40, ge=1, le=200)
    learning_rate: float = Field(default=0.01, ge=0.0001, le=0.1)
    input_features: int = Field(default=2, ge=1, le=16)
    output_features: int = Field(default=2, ge=1, le=10)


class UploadedTrainingRequest(BaseModel):
    name: str = Field(default="Modelo de mi dataset", min_length=1, max_length=80)
    features: list[list[float]] = Field(min_length=2, max_length=10000)
    targets: list[float] = Field(min_length=2, max_length=10000)
    input_features: int = Field(ge=1, le=16)
    task: Literal["classification", "regression"]
    class_labels: list[str] = Field(default=[], max_length=10)
    hidden_layers: list[int] = Field(default=[32, 16], min_length=1, max_length=4)
    activation: Literal["relu", "tanh", "sigmoid", "leaky_relu"] = "relu"
    optimizer: Literal["adam", "sgd"] = "adam"
    epochs: int = Field(default=40, ge=1, le=200)
    learning_rate: float = Field(default=0.01, ge=0.0001, le=0.1)


def db_connection():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise RuntimeError("DATABASE_URL no está configurada.")
    return psycopg.connect(url, sslmode="require", connect_timeout=8, row_factory=dict_row)


def make_dataset(kind: str, count: int = 1200, input_features: int = 2, output_features: int = 2):
    generator = torch.Generator().manual_seed(42)
    base = torch.rand((count, 2), generator=generator) * 2 - 1
    if kind == "spiral" and output_features == 2:
        half = count // 2
        parts, labels = [], []
        for cls in (0, 1):
            t = torch.rand(half, generator=generator) * (math.pi * 4)
            radius = t / (math.pi * 4)
            angle = t + cls * math.pi
            points = torch.stack((radius * torch.cos(angle), radius * torch.sin(angle)), dim=1)
            parts.append(points + torch.randn((half, 2), generator=generator) * 0.06)
            labels.append(torch.full((half,), cls, dtype=torch.long))
        base, targets = torch.cat(parts), torch.cat(labels)
    elif kind == "xor":
        targets = ((base[:, 0] * base[:, 1]) > 0).long()
    elif kind == "circles":
        targets = (torch.linalg.vector_norm(base, dim=1) > 0.58).long()
    elif kind == "spiral":
        angles = torch.atan2(base[:, 1], base[:, 0])
        targets = torch.remainder(torch.floor((angles + math.pi) / (2 * math.pi) * output_features), output_features).long()
    else:
        targets = torch.stack([
            torch.sin(math.pi * (index + 1) * base[:, 0]) * torch.cos(math.pi * (index + 1) * base[:, 1])
            for index in range(output_features)
        ], dim=1)
    if input_features > 2:
        extra = torch.rand((count, input_features - 2), generator=generator) * 2 - 1
        features = torch.cat((base, extra), dim=1)
    else:
        features = base[:, :input_features]
    if kind != "regression":
        if output_features > 2 and kind != "spiral":
            angle = torch.atan2(base[:, 1], base[:, 0])
            targets = torch.remainder(torch.floor((angle + math.pi) / (2 * math.pi) * output_features), output_features).long()
        return features, targets, "classification", [f"Clase {i + 1}" for i in range(output_features)]
    return features, targets, "regression", [f"Salida {i + 1}" for i in range(output_features)]


def activation_layer(name: str):
    return {"relu": torch.nn.ReLU, "tanh": torch.nn.Tanh, "sigmoid": torch.nn.Sigmoid, "leaky_relu": torch.nn.LeakyReLU}[name]()


def build_network(hidden_layers: list[int], activation: str, task: str, input_features: int = 2, output_features: int | None = None):
    output_size = output_features if output_features is not None else (1 if task == "regression" else 2)
    sizes = [input_features, *hidden_layers, output_size]
    modules: list[torch.nn.Module] = []
    for index in range(len(sizes) - 1):
        modules.append(torch.nn.Linear(sizes[index], sizes[index + 1]))
        if index < len(sizes) - 2:
            modules.append(activation_layer(activation))
    return torch.nn.Sequential(*modules), sizes


def network_snapshot(model, features, sizes):
    display_sizes = [min(size, 16) for size in sizes]
    probe = features[:12]
    layer_activations = [probe[:1, :display_sizes[0]].squeeze(0).detach().tolist()]
    current = probe
    linear_layers = [layer for layer in model if isinstance(layer, torch.nn.Linear)]
    activation_layers = [layer for layer in model if not isinstance(layer, torch.nn.Linear)]
    for index, linear in enumerate(linear_layers):
        current = linear(current)
        if index < len(activation_layers):
            current = activation_layers[index](current)
        layer_activations.append(current[:12, :display_sizes[index + 1]].mean(dim=0).detach().tolist())
    connections = []
    for index, linear in enumerate(linear_layers):
        weights = linear.weight.detach()[:display_sizes[index + 1], :display_sizes[index]].cpu()
        connections.append([
            {"from": source, "to": target, "weight": round(float(weights[target, source]), 4)}
            for target in range(weights.shape[0]) for source in range(weights.shape[1])
        ])
    return {
        "layer_sizes": display_sizes,
        "activations": [[round(float(v), 4) for v in layer] for layer in layer_activations],
        "connections": connections,
    }


def save_custom_model(model_id, name, model, architecture, metrics, user_id):
    buffer = io.BytesIO()
    torch.save(model.state_dict(), buffer)
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute(
            """insert into public.neuralforge_models (id, name, model_type, architecture, weights, metrics, user_id)
               values (%s, %s, %s, %s, %s, %s, %s)
               on conflict (id) do update set name=excluded.name, architecture=excluded.architecture,
                 weights=excluded.weights, metrics=excluded.metrics""",
            (model_id, name, "mlp-custom", psycopg.types.json.Jsonb(architecture),
             buffer.getvalue(), psycopg.types.json.Jsonb(metrics), user_id),
        )


def append_job_log(job_id, level: str, message: str):
    entry = {"time": datetime.now(timezone.utc).isoformat(), "level": level, "message": message[:500]}
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute("update public.neuralforge_training_jobs set logs=coalesce(logs, '[]'::jsonb) || %s::jsonb where id=%s", (psycopg.types.json.Jsonb([entry]), job_id))


def public_job(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(row["id"]), "model_id": str(row["model_id"]), "name": row["name"],
        "model": row["trainer_type"], "dataset": row["dataset"], "status": row["status"],
        "epochs": row["epochs"], "epoch": row["epoch"], "progress": row["progress"],
        "loss": row["loss"], "accuracy": row["accuracy"], "rmse": row["rmse"],
        "network": row["network"], "error": row["error"],
        "created_at": row["created_at"].isoformat() if row["created_at"] else None,
        "started_at": row["started_at"].isoformat() if row["started_at"] else None,
        "updated_at": row["updated_at"].isoformat() if row["updated_at"] else None,
        "finished_at": row["finished_at"].isoformat() if row["finished_at"] else None,
    }


def create_job(name: str, dataset: str, epochs: int, config: dict[str, Any], user_id: str) -> dict[str, Any]:
    job_id, model_id = uuid.uuid4(), uuid.uuid4()
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute(
            """insert into public.neuralforge_training_jobs
               (id, model_id, name, trainer_type, dataset, status, config, epochs, user_id)
               values (%s,%s,%s,'mlp',%s,'queued',%s,%s,%s) returning *""",
            (job_id, model_id, name, dataset, psycopg.types.json.Jsonb(config), epochs, user_id),
        )
        return public_job(cursor.fetchone())


def claim_job():
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute(
            """select id from public.neuralforge_training_jobs
               where status='queued' and trainer_type='mlp' order by created_at limit 1
               for update skip locked"""
        )
        selected = cursor.fetchone()
        if not selected:
            return None
        cursor.execute(
            """update public.neuralforge_training_jobs
               set status='running', worker_id=%s, started_at=coalesce(started_at, now()),
                   heartbeat_at=now(), updated_at=now()
               where id=%s returning *""",
            (WORKER_ID, selected["id"]),
        )
        return cursor.fetchone()


def update_progress(job_id, **values):
    allowed = {"epoch", "progress", "loss", "accuracy", "rmse", "network", "checkpoint", "status", "error", "finished_at"}
    values = {key: value for key, value in values.items() if key in allowed}
    if not values:
        return
    assignments, params = [], []
    for key, value in values.items():
        assignments.append(f"{key}=%s")
        if key == "network" and value is not None:
            value = psycopg.types.json.Jsonb(value)
        params.append(value)
    assignments.extend(["heartbeat_at=now()", "updated_at=now()"])
    params.append(job_id)
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute(f"update public.neuralforge_training_jobs set {', '.join(assignments)} where id=%s", params)


def current_status(job_id):
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute("select status from public.neuralforge_training_jobs where id=%s", (job_id,))
        return cursor.fetchone()


def run_claimed_job(row):
    job_id = row["id"]
    config = row["config"]
    kind = config["kind"]
    if kind == "synthetic":
        payload = config["payload"]
        features, labels, task, class_labels = make_dataset(
            payload["dataset"], input_features=payload["input_features"], output_features=payload["output_features"]
        )
        input_features, output_features = payload["input_features"], payload["output_features"]
        name, dataset = payload["name"], payload["dataset"]
    else:
        payload = config["payload"]
        features = torch.tensor(payload["features"], dtype=torch.float32)
        if features.ndim != 2 or features.shape[1] != payload["input_features"] or not torch.isfinite(features).all():
            raise ValueError("El dataset contiene entradas no válidas.")
        if len(payload["targets"]) != len(payload["features"]):
            raise ValueError("El número de etiquetas no coincide con las filas.")
        if payload["task"] == "classification":
            labels = torch.tensor(payload["targets"], dtype=torch.long)
            class_labels = payload["class_labels"]
            if not class_labels or len(class_labels) < 2 or len(class_labels) > 10:
                raise ValueError("La clasificación necesita entre 2 y 10 categorías.")
            if labels.min().item() < 0 or labels.max().item() >= len(class_labels):
                raise ValueError("Hay etiquetas fuera del rango de categorías.")
            output_features, task = len(class_labels), "classification"
        else:
            labels = torch.tensor(payload["targets"], dtype=torch.float32).reshape(-1, 1)
            output_features, task, class_labels = 1, "regression", ["Valor"]
        input_features, name, dataset = payload["input_features"], payload["name"], "uploaded"

    model, sizes = build_network(payload["hidden_layers"], payload["activation"], task, input_features, output_features)
    optimizer_class = torch.optim.Adam if payload["optimizer"] == "adam" else torch.optim.SGD
    optimizer = optimizer_class(model.parameters(), lr=payload["learning_rate"])
    loss_fn = torch.nn.MSELoss() if task == "regression" else torch.nn.CrossEntropyLoss()
    start_epoch = 0
    status = current_status(job_id)
    checkpoint = row["checkpoint"] if row else None
    append_job_log(job_id, "info", "Worker iniciado · dataset cargado · motor PyTorch en CPU")
    append_job_log(job_id, "info", "Arquitectura de red creada y optimizador preparado")
    if checkpoint:
        saved = torch.load(io.BytesIO(checkpoint), map_location="cpu", weights_only=False)
        model.load_state_dict(saved["model"])
        optimizer.load_state_dict(saved["optimizer"])
        start_epoch = int(saved["epoch"])
        append_job_log(job_id, "success", f"Checkpoint restaurado · época {start_epoch}")

    final_loss, metric = 0.0, 0.0
    for epoch in range(start_epoch, payload["epochs"]):
        state = current_status(job_id)
        if not state or state["status"] == "cancelled":
            return
        if state["status"] == "paused":
            return
        model.train()
        optimizer.zero_grad()
        output = model(features)
        loss = loss_fn(output, labels.float() if task == "regression" else labels)
        loss.backward()
        optimizer.step()
        model.eval()
        with torch.inference_mode():
            output = model(features)
            metric = float(torch.sqrt(torch.mean((output - labels) ** 2)).item()) if task == "regression" else float((output.argmax(dim=1) == labels).float().mean().item() * 100)
            snapshot = network_snapshot(model, features, sizes)
        final_loss = float(loss.item())
        checkpoint_buffer = io.BytesIO()
        torch.save({"model": model.state_dict(), "optimizer": optimizer.state_dict(), "epoch": epoch + 1}, checkpoint_buffer)
        update_progress(
            job_id, epoch=epoch + 1, progress=round((epoch + 1) / payload["epochs"] * 100),
            loss=round(final_loss, 6), accuracy=round(metric, 2) if task == "classification" else None,
            rmse=round(metric, 5) if task == "regression" else None, network=snapshot,
            checkpoint=checkpoint_buffer.getvalue(),
        )
        append_job_log(job_id, "info", f"Época {epoch + 1} completada · loss {final_loss:.6f} · checkpoint guardado")

    architecture = {
        "input_features": input_features, "hidden_layers": payload["hidden_layers"],
        "activation": payload["activation"], "output_features": output_features, "layers": sizes,
        "dataset": dataset, "task": task, "class_labels": class_labels,
        "optimizer": payload["optimizer"], "learning_rate": payload["learning_rate"],
    }
    metrics = {
        "epochs": payload["epochs"], "loss": round(final_loss, 6),
        "accuracy": round(metric, 2) if task == "classification" else None,
        "rmse": round(metric, 5) if task == "regression" else None,
    }
    append_job_log(job_id, "info", "Guardando pesos, arquitectura y métricas…")
    save_custom_model(row["model_id"], name, model, architecture, metrics, str(row["user_id"]))
    append_job_log(job_id, "success", "Modelo guardado correctamente en PostgreSQL.")
    update_progress(job_id, status="completed", progress=100, finished_at=datetime.now(timezone.utc))


def worker_loop():
    while True:
        try:
            row = claim_job()
            if row is None:
                time.sleep(2)
                continue
            try:
                with TORCH_TRAINING_LOCK:
                    run_claimed_job(row)
                state = current_status(row["id"])
                if state and state["status"] == "running":
                    update_progress(row["id"], status="completed", finished_at=datetime.now(timezone.utc))
            except Exception as exc:
                update_progress(row["id"], status="failed", error=str(exc)[:300], finished_at=datetime.now(timezone.utc))
        except Exception:
            time.sleep(5)


def start_training_worker():
    global _worker_thread
    with _worker_guard:
        if _worker_thread and _worker_thread.is_alive():
            return
        try:
            with db_connection() as connection, connection.cursor() as cursor:
                # A process restart re-queues interrupted work; the last epoch checkpoint is restored by the worker.
                cursor.execute(
                    """update public.neuralforge_training_jobs set status='queued', worker_id=null,
                       updated_at=now() where status='running'"""
                )
        except Exception:
            return
        _worker_thread = threading.Thread(target=worker_loop, daemon=True, name="neuralforge-training-worker")
        _worker_thread.start()


@router.post("/api/training/custom-runs", status_code=202)
async def create_custom_training(payload: CustomTrainingRequest, user_id: str = Depends(require_user)):
    if not os.getenv("DATABASE_URL"):
        raise HTTPException(status_code=503, detail="Configura DATABASE_URL para guardar los modelos.")
    if payload.dataset != "regression" and payload.output_features < 2:
        raise HTTPException(status_code=422, detail="La clasificación necesita al menos dos salidas.")
    if any(width < 2 or width > 64 for width in payload.hidden_layers):
        raise HTTPException(status_code=422, detail="Cada capa oculta debe tener entre 2 y 64 neuronas.")
    config = {"kind": "synthetic", "payload": payload.model_dump()}
    try:
        return create_job(payload.name, payload.dataset, payload.epochs, config, user_id)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="No se pudo añadir el entrenamiento a la cola persistente.") from exc


@router.post("/api/training/uploaded-runs", status_code=202)
async def create_uploaded_training(payload: UploadedTrainingRequest, user_id: str = Depends(require_user)):
    if not os.getenv("DATABASE_URL"):
        raise HTTPException(status_code=503, detail="Configura DATABASE_URL para guardar los modelos.")
    if any(width < 2 or width > 64 for width in payload.hidden_layers):
        raise HTTPException(status_code=422, detail="Cada capa oculta debe tener entre 2 y 64 neuronas.")
    if any(len(row) != payload.input_features for row in payload.features):
        raise HTTPException(status_code=422, detail="Todas las filas deben tener el mismo número de entradas.")
    if len(payload.features) != len(payload.targets):
        raise HTTPException(status_code=422, detail="El número de etiquetas no coincide con las filas.")
    config = {"kind": "uploaded", "payload": payload.model_dump()}
    try:
        return create_job(payload.name, "uploaded", payload.epochs, config, user_id)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="No se pudo añadir el entrenamiento a la cola persistente.") from exc


@router.get("/api/training/custom-runs/{job_id}")
async def get_custom_training(job_id: str, user_id: str = Depends(require_user)):
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute("select id, model_id, name, trainer_type, dataset, status, epochs, epoch, progress, loss, accuracy, rmse, network, error, created_at, started_at, updated_at, finished_at from public.neuralforge_training_jobs where id=%s and user_id=%s", (job_id, user_id))
        row = cursor.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Entrenamiento no encontrado.")
    return public_job(row)


@router.get("/api/training/jobs")
async def list_training_jobs(user_id: str = Depends(require_user)):
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute("select id, model_id, name, trainer_type, dataset, status, epochs, epoch, progress, loss, accuracy, rmse, network, error, created_at, started_at, updated_at, finished_at from public.neuralforge_training_jobs where user_id=%s order by created_at desc limit 100", (user_id,))
        return [public_job(row) for row in cursor.fetchall()]


class ConsoleCommand(BaseModel):
    command: str = Field(min_length=1, max_length=40)


@router.get("/api/training/jobs/{job_id}/logs")
async def get_training_logs(job_id: str, user_id: str = Depends(require_user)):
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute("select logs from public.neuralforge_training_jobs where id=%s and user_id=%s", (job_id, user_id))
        row = cursor.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Entrenamiento no encontrado.")
    return {"logs": row["logs"] or []}


@router.post("/api/training/jobs/{job_id}/console")
async def run_console_command(job_id: str, payload: ConsoleCommand, user_id: str = Depends(require_user)):
    command = payload.command.strip().lower()
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute("select status, epoch, epochs, progress, loss, accuracy, rmse from public.neuralforge_training_jobs where id=%s and user_id=%s", (job_id, user_id))
        job = cursor.fetchone()
        if not job:
            raise HTTPException(status_code=404, detail="Entrenamiento no encontrado.")
        if command == "help":
            output = "Comandos disponibles: help, status, metrics, pause, resume, cancel."
        elif command == "status":
            output = f"Estado: {job['status']} · Época: {job['epoch']}/{job['epochs']} · Progreso: {job['progress']}%"
        elif command == "metrics":
            output = f"Loss: {job['loss']} · Accuracy: {job['accuracy']} · RMSE: {job['rmse']}"
        elif command in ("pause", "resume", "cancel"):
            transitions = {"pause": (("running",), "paused"), "resume": (("paused",), "queued"), "cancel": (("queued", "running", "paused"), "cancelled")}
            allowed, target = transitions[command]
            cursor.execute("update public.neuralforge_training_jobs set status=%s, updated_at=now(), finished_at=case when %s='cancelled' then now() else finished_at end where id=%s and user_id=%s and status=any(%s) returning status", (target, target, job_id, user_id, list(allowed)))
            if not cursor.fetchone():
                raise HTTPException(status_code=409, detail="Comando no válido para el estado actual.")
            output = f"Comando ejecutado · nuevo estado: {target}"
        else:
            raise HTTPException(status_code=400, detail="Comando no reconocido. Escribe help.")
    append_job_log(job_id, "command", "$ " + command + " · " + output)
    return {"command": command, "output": output}

@router.delete("/api/training/jobs/{job_id}")
async def delete_training_job(job_id: str, user_id: str = Depends(require_user)):
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute(
            """delete from public.neuralforge_training_jobs
               where id=%s and user_id=%s and status in ('completed','failed','cancelled')
               returning id""",
            (job_id, user_id),
        )
        deleted = cursor.fetchone()
    if not deleted:
        raise HTTPException(status_code=404, detail="No se encontró un registro terminado que puedas borrar.")
    return {"deleted": True, "id": str(deleted["id"])}


@router.delete("/api/training/jobs")
async def clear_training_history(user_id: str = Depends(require_user)):
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute(
            """delete from public.neuralforge_training_jobs
               where user_id=%s and status in ('completed','failed','cancelled')
               returning id""",
            (user_id,),
        )
        deleted = cursor.fetchall()
    return {"deleted": len(deleted)}


@router.post("/api/training/jobs/{job_id}/{action}")
async def control_training_job(job_id: str, action: Literal["pause", "resume", "cancel"], user_id: str = Depends(require_user)):
    transitions = {
        "pause": ("running", "paused"),
        "resume": ("paused", "queued"),
        "cancel": (("queued", "running", "paused"), "cancelled"),
    }
    allowed, target = transitions[action]
    if isinstance(allowed, str):
        allowed = (allowed,)
    with db_connection() as connection, connection.cursor() as cursor:
        cursor.execute(
            """update public.neuralforge_training_jobs set status=%s, updated_at=now(),
               finished_at=case when %s='cancelled' then now() else finished_at end
               where id=%s and user_id=%s and status = any(%s) returning *""",
            (target, target, job_id, user_id, list(allowed)),
        )
        row = cursor.fetchone()
    if not row:
        raise HTTPException(status_code=409, detail="No se puede aplicar esa acción al estado actual.")
    return public_job(row)
