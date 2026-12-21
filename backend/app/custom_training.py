import io
import math
import os
import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Literal

import psycopg
import torch
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter()
custom_jobs: dict[str, dict[str, Any]] = {}
jobs_lock = threading.Lock()
torch.set_num_threads(1)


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


def db_connection():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise RuntimeError("DATABASE_URL no está configurada.")
    return psycopg.connect(url, sslmode="require", connect_timeout=8)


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
        extra_targets = []
        for index in range(output_features):
            frequency = index + 1
            extra_targets.append(torch.sin(math.pi * frequency * base[:, 0]) * torch.cos(math.pi * frequency * base[:, 1]))
        targets = torch.stack(extra_targets, dim=1)
    if input_features > 2:
        extra = torch.rand((count, input_features - 2), generator=generator) * 2 - 1
        features = torch.cat((base, extra), dim=1)
    else:
        features = base[:, :input_features]
    if kind != "regression":
        if output_features > 2 and kind != "spiral":
            angle = torch.atan2(base[:, 1], base[:, 0])
            targets = torch.remainder(torch.floor((angle + math.pi) / (2 * math.pi) * output_features), output_features).long()
        labels = [f"Clase {index + 1}" for index in range(output_features)]
        return features, targets, "classification", labels
    return features, targets, "regression", [f"Salida {index + 1}" for index in range(output_features)]

def activation_layer(name: str):
    return {
        "relu": torch.nn.ReLU,
        "tanh": torch.nn.Tanh,
        "sigmoid": torch.nn.Sigmoid,
        "leaky_relu": torch.nn.LeakyReLU,
    }[name]()


def build_network(hidden_layers: list[int], activation: str, task: str, input_features: int = 2, output_features: int | None = None):
    modules: list[torch.nn.Module] = []
    output_size = output_features if output_features is not None else (1 if task == "regression" else 2)
    sizes = [input_features, *hidden_layers, output_size]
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
        values = current[:12, :display_sizes[index + 1]].mean(dim=0).detach().tolist()
        layer_activations.append(values)
    connections = []
    for index, linear in enumerate(linear_layers):
        weights = linear.weight.detach()[:display_sizes[index + 1], :display_sizes[index]].cpu()
        edges = []
        for target in range(weights.shape[0]):
            for source in range(weights.shape[1]):
                edges.append({
                    "from": source,
                    "to": target,
                    "weight": round(float(weights[target, source]), 4),
                })
        connections.append(edges)
    return {
        "layer_sizes": display_sizes,
        "activations": [[round(float(v), 4) for v in layer] for layer in layer_activations],
        "connections": connections,
    }


def save_custom_model(model_id, name, model, architecture, metrics):
    buffer = io.BytesIO()
    torch.save(model.state_dict(), buffer)
    with db_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                insert into public.neuralforge_models
                    (id, name, model_type, architecture, weights, metrics)
                values (%s, %s, %s, %s, %s, %s)
                """,
                (
                    model_id, name, "mlp-custom",
                    psycopg.types.json.Jsonb(architecture),
                    buffer.getvalue(), psycopg.types.json.Jsonb(metrics),
                ),
            )


def run_custom_training(job_id: str, model_id: str, payload: CustomTrainingRequest):
    try:
        features, labels, task, class_labels = make_dataset(payload.dataset, input_features=payload.input_features, output_features=payload.output_features)
        model, sizes = build_network(payload.hidden_layers, payload.activation, task, payload.input_features, payload.output_features)
        optimizer_class = torch.optim.Adam if payload.optimizer == "adam" else torch.optim.SGD
        optimizer = optimizer_class(model.parameters(), lr=payload.learning_rate)
        loss_fn = torch.nn.MSELoss() if task == "regression" else torch.nn.CrossEntropyLoss()
        with jobs_lock:
            custom_jobs[job_id]["status"] = "running"
            custom_jobs[job_id]["started_at"] = datetime.now(timezone.utc).isoformat()

        for epoch in range(payload.epochs):
            model.train()
            optimizer.zero_grad()
            output = model(features)
            loss = loss_fn(output, labels.float() if task == "regression" else labels)
            loss.backward()
            optimizer.step()
            model.eval()
            with torch.no_grad():
                output = model(features)
                if task == "regression":
                    metric = float(torch.sqrt(torch.mean((output - labels) ** 2)).item())
                else:
                    metric = float((output.argmax(dim=1) == labels).float().mean().item() * 100)
                snapshot = network_snapshot(model, features, sizes)
            with jobs_lock:
                job = custom_jobs[job_id]
                job.update({
                    "epoch": epoch + 1,
                    "progress": round((epoch + 1) / payload.epochs * 100),
                    "loss": round(float(loss.item()), 6),
                    "accuracy": round(metric, 2) if task == "classification" else None,
                    "rmse": round(metric, 5) if task == "regression" else None,
                    "network": snapshot,
                })

        architecture = {
            "input_features": payload.input_features,
            "hidden_layers": payload.hidden_layers,
            "activation": payload.activation,
            "output_features": sizes[-1],
            "layers": sizes,
            "dataset": payload.dataset,
            "task": task,
            "class_labels": class_labels,
            "optimizer": payload.optimizer,
            "learning_rate": payload.learning_rate,
        }
        metrics = {
            "epochs": payload.epochs,
            "loss": round(float(loss.item()), 6),
            "accuracy": round(metric, 2) if task == "classification" else None,
            "rmse": round(metric, 5) if task == "regression" else None,
        }
        save_custom_model(model_id, payload.name, model, architecture, metrics)
        with jobs_lock:
            custom_jobs[job_id].update({
                "status": "completed",
                "model_id": model_id,
                "finished_at": datetime.now(timezone.utc).isoformat(),
            })
    except Exception as exc:
        with jobs_lock:
            custom_jobs[job_id].update({
                "status": "failed",
                "error": str(exc)[:300],
                "finished_at": datetime.now(timezone.utc).isoformat(),
            })


@router.post("/api/training/custom-runs", status_code=202)
async def create_custom_training(payload: CustomTrainingRequest):
    if not os.getenv("DATABASE_URL"):
        raise HTTPException(status_code=503, detail="Configura DATABASE_URL para guardar los modelos.")
    if payload.dataset == "regression" and payload.output_features < 1:
        raise HTTPException(status_code=422, detail="La regresión necesita al menos una salida.")
    if payload.dataset != "regression" and payload.output_features < 2:
        raise HTTPException(status_code=422, detail="La clasificación necesita al menos dos salidas (clases).")
    if any(width < 2 or width > 64 for width in payload.hidden_layers):
        raise HTTPException(status_code=422, detail="Cada capa oculta debe tener entre 2 y 64 neuronas.")
    with jobs_lock:
        if any(job["status"] in ("queued", "running") for job in custom_jobs.values()):
            raise HTTPException(status_code=409, detail="Ya hay un entrenamiento personalizado en curso.")
        job_id, model_id = str(uuid.uuid4()), str(uuid.uuid4())
        custom_jobs[job_id] = {
            "id": job_id, "model_id": model_id, "name": payload.name,
            "model": "mlp-custom", "dataset": payload.dataset,
            "status": "queued", "epochs": payload.epochs, "epoch": 0,
            "progress": 0, "loss": None, "accuracy": None, "rmse": None,
            "network": None, "created_at": datetime.now(timezone.utc).isoformat(),
        }
    thread = threading.Thread(target=run_custom_training, args=(job_id, model_id, payload), daemon=True)
    thread.start()
    return custom_jobs[job_id]


@router.get("/api/training/custom-runs/{job_id}")
async def get_custom_training(job_id: str):
    with jobs_lock:
        job = custom_jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Entrenamiento no encontrado.")
        return dict(job)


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


def run_uploaded_training(job_id: str, model_id: str, payload: UploadedTrainingRequest):
    try:
        features = torch.tensor(payload.features, dtype=torch.float32)
        if features.ndim != 2 or features.shape[1] != payload.input_features:
            raise ValueError("El número de columnas de entrada no coincide.")
        if len(payload.targets) != len(payload.features):
            raise ValueError("Cada fila necesita una etiqueta objetivo.")
        if not torch.isfinite(features).all():
            raise ValueError("El dataset contiene valores no válidos.")
        if payload.task == "classification":
            labels = torch.tensor(payload.targets, dtype=torch.long)
            if not payload.class_labels or len(payload.class_labels) < 2 or len(payload.class_labels) > 10:
                raise ValueError("La clasificación necesita entre 2 y 10 categorías.")
            if labels.min().item() < 0 or labels.max().item() >= len(payload.class_labels):
                raise ValueError("Hay etiquetas fuera del rango de categorías.")
            output_features = len(payload.class_labels)
            task = "classification"
        else:
            labels = torch.tensor(payload.targets, dtype=torch.float32).reshape(-1, 1)
            output_features = 1
            task = "regression"
        model, sizes = build_network(payload.hidden_layers, payload.activation, task, payload.input_features, output_features)
        optimizer_class = torch.optim.Adam if payload.optimizer == "adam" else torch.optim.SGD
        optimizer = optimizer_class(model.parameters(), lr=payload.learning_rate)
        loss_fn = torch.nn.MSELoss() if task == "regression" else torch.nn.CrossEntropyLoss()
        with jobs_lock:
            custom_jobs[job_id]["status"] = "running"
        for epoch in range(payload.epochs):
            model.train()
            optimizer.zero_grad()
            output = model(features)
            loss = loss_fn(output, labels if task == "classification" else labels)
            loss.backward()
            optimizer.step()
            model.eval()
            with torch.no_grad():
                output = model(features)
                metric = float(torch.sqrt(torch.mean((output - labels) ** 2)).item()) if task == "regression" else float((output.argmax(dim=1) == labels).float().mean().item() * 100)
                snapshot = network_snapshot(model, features, sizes)
            with jobs_lock:
                custom_jobs[job_id].update({
                    "epoch": epoch + 1, "progress": round((epoch + 1) / payload.epochs * 100),
                    "loss": round(float(loss.item()), 6),
                    "accuracy": round(metric, 2) if task == "classification" else None,
                    "rmse": round(metric, 5) if task == "regression" else None,
                    "network": snapshot,
                })
        architecture = {
            "input_features": payload.input_features, "hidden_layers": payload.hidden_layers,
            "activation": payload.activation, "output_features": output_features, "layers": sizes,
            "dataset": "uploaded", "task": task,
            "class_labels": payload.class_labels if task == "classification" else ["Valor"],
            "optimizer": payload.optimizer, "learning_rate": payload.learning_rate,
        }
        metrics = {
            "epochs": payload.epochs, "loss": round(float(loss.item()), 6),
            "accuracy": round(metric, 2) if task == "classification" else None,
            "rmse": round(metric, 5) if task == "regression" else None,
        }
        save_custom_model(model_id, payload.name, model, architecture, metrics)
        with jobs_lock:
            custom_jobs[job_id].update({"status": "completed", "model_id": model_id, "finished_at": datetime.now(timezone.utc).isoformat()})
    except Exception as exc:
        with jobs_lock:
            custom_jobs[job_id].update({"status": "failed", "error": str(exc)[:300], "finished_at": datetime.now(timezone.utc).isoformat()})


@router.post("/api/training/uploaded-runs", status_code=202)
async def create_uploaded_training(payload: UploadedTrainingRequest):
    if not os.getenv("DATABASE_URL"):
        raise HTTPException(status_code=503, detail="Configura DATABASE_URL para guardar los modelos.")
    if any(width < 2 or width > 64 for width in payload.hidden_layers):
        raise HTTPException(status_code=422, detail="Cada capa oculta debe tener entre 2 y 64 neuronas.")
    if any(len(row) != payload.input_features for row in payload.features):
        raise HTTPException(status_code=422, detail="Todas las filas deben tener el mismo número de entradas.")
    if len(payload.features) != len(payload.targets):
        raise HTTPException(status_code=422, detail="El número de etiquetas no coincide con las filas.")
    with jobs_lock:
        if any(job["status"] in ("queued", "running") for job in custom_jobs.values()):
            raise HTTPException(status_code=409, detail="Ya hay un entrenamiento personalizado en curso.")
        job_id, model_id = str(uuid.uuid4()), str(uuid.uuid4())
        custom_jobs[job_id] = {
            "id": job_id, "model_id": model_id, "name": payload.name, "model": "mlp-custom",
            "dataset": "uploaded", "status": "queued", "epochs": payload.epochs, "epoch": 0,
            "progress": 0, "loss": None, "accuracy": None, "rmse": None, "network": None,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
    threading.Thread(target=run_uploaded_training, args=(job_id, model_id, payload), daemon=True).start()
    return custom_jobs[job_id]
