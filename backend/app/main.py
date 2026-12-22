import io
import os
import threading
import uuid
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MALLOC_ARENA_MAX", "2")
from datetime import datetime, timezone
from typing import Any

import psycopg
import torch
from fastapi import BackgroundTasks, Cookie, Depends, FastAPI, Header, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from .auth import require_user, verify_access_token
from .custom_training import build_network, router as custom_training_router, start_training_worker
from .text_training import router as text_training_router
from .api_access import router as api_access_router
from .runtime import TORCH_TRAINING_LOCK

torch.set_num_threads(1)
torch.set_num_interop_threads(1)

app = FastAPI(
    title="NeuralForge API",
    description="Controlled PyTorch training and model inference engine for NeuralForge.",
    version="0.5.0",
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
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "Authorization", "X-NeuralForge-Guest"],
)

jobs: dict[str, dict[str, Any]] = {}
jobs_lock = threading.Lock()
app.include_router(custom_training_router)
app.include_router(text_training_router)
app.include_router(api_access_router)

@app.on_event("startup")
async def start_inline_custom_training_worker():
    # Keep custom MLP training operational without a separately billed Render
    # worker. The API already loads PyTorch; the worker thread shares that process.
    # Set ENABLE_INLINE_CUSTOM_TRAINING_WORKER=false if a dedicated worker is deployed.
    if os.getenv("ENABLE_INLINE_CUSTOM_TRAINING_WORKER", "true").lower() in ("1", "true", "yes", "on"):
        start_training_worker()


class TrainingRequest(BaseModel):
    model: str = Field(default="mlp-circles", pattern="^mlp-circles$")
    epochs: int = Field(default=20, ge=1, le=50)


class PredictionRequest(BaseModel):
    inputs: list[float] | None = None
    x: float | None = Field(default=None, ge=-1, le=1)
    y: float | None = Field(default=None, ge=-1, le=1)


def database_connection():
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        raise HTTPException(
            status_code=503,
            detail="La biblioteca persistente no está configurada. Añade DATABASE_URL en el backend de Render.",
        )
    try:
        return psycopg.connect(database_url, sslmode="require", connect_timeout=8)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="No se pudo conectar con la base de datos de modelos.") from exc


def build_mlp() -> torch.nn.Sequential:
    return torch.nn.Sequential(
        torch.nn.Linear(2, 32),
        torch.nn.ReLU(),
        torch.nn.Linear(32, 32),
        torch.nn.ReLU(),
        torch.nn.Linear(32, 2),
    )


def save_model(model_id: str, model: torch.nn.Module, epochs: int, loss: float, accuracy: float, user_id: str) -> None:
    buffer = io.BytesIO()
    torch.save(model.state_dict(), buffer)
    architecture = {
        "input_features": 2,
        "layers": [
            {"type": "Linear", "in_features": 2, "out_features": 32},
            {"type": "ReLU"},
            {"type": "Linear", "in_features": 32, "out_features": 32},
            {"type": "ReLU"},
            {"type": "Linear", "in_features": 32, "out_features": 2},
        ],
        "dataset": "synthetic-circles",
        "class_labels": ["Dentro", "Fuera"],
    }
    metrics = {"epochs": epochs, "loss": loss, "accuracy": accuracy}
    name = f"MLP Círculos · {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}"

    with database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                insert into public.neuralforge_models
                    (id, name, model_type, architecture, weights, metrics, user_id)
                values (%s, %s, %s, %s, %s, %s, %s)
                """,
                (model_id, name, "mlp-circles",
                 psycopg.types.json.Jsonb(architecture), buffer.getvalue(),
                 psycopg.types.json.Jsonb(metrics), user_id),
            )


def _train_demo_unlocked(job_id: str, model_id: str, epochs: int, user_id: str) -> None:
    try:
        generator = torch.Generator().manual_seed(42)
        features = torch.rand((1200, 2), generator=generator) * 2 - 1
        radius = torch.sqrt(torch.sum(features ** 2, dim=1))
        labels = (radius > 0.58).long()

        model = build_mlp()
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
            with torch.inference_mode():
                predictions = model(features).argmax(dim=1)
                accuracy = (predictions == labels).float().mean().item()

            with jobs_lock:
                jobs[job_id]["progress"] = round((epoch + 1) / epochs * 100)
                jobs[job_id]["epoch"] = epoch + 1
                jobs[job_id]["loss"] = round(loss.item(), 5)
                jobs[job_id]["accuracy"] = round(accuracy * 100, 2)

        final_loss = round(loss.item(), 5)
        final_accuracy = round(accuracy * 100, 2)
        save_model(model_id, model, epochs, final_loss, final_accuracy, user_id)

        with jobs_lock:
            jobs[job_id]["status"] = "completed"
            jobs[job_id]["model_id"] = model_id
            jobs[job_id]["finished_at"] = datetime.now(timezone.utc).isoformat()
    except Exception as exc:
        with jobs_lock:
            jobs[job_id]["status"] = "failed"
            jobs[job_id]["error"] = str(exc)[:300]
            jobs[job_id]["finished_at"] = datetime.now(timezone.utc).isoformat()


def train_demo(job_id: str, model_id: str, epochs: int, user_id: str) -> None:
    # Share the same PyTorch training slot as the custom and text workers.
    with TORCH_TRAINING_LOCK:
        _train_demo_unlocked(job_id, model_id, epochs, user_id)


@app.get("/api/session/guest")
async def create_guest_session(response: Response, nf_guest: str | None = Cookie(default=None)):
    try:
        guest_id = str(uuid.UUID(nf_guest or ""))
    except ValueError:
        guest_id = str(uuid.uuid4())
    same_site = "none" if os.getenv("RENDER") else "lax"
    response.set_cookie(
        key="nf_guest", value=guest_id, max_age=60 * 60 * 24 * 365,
        httponly=True, secure=(same_site == "none"), samesite=same_site, path="/",
    )
    # Return the same opaque UUID so the frontend can send it in a header if
    # the browser blocks third-party cookies between Lovable and Render.
    return {"guest": True, "guest_id": guest_id}


@app.post("/api/session/sync")
async def sync_guest_session(
    response: Response,
    authorization: str | None = Header(default=None),
    nf_guest: str | None = Cookie(default=None),
):
    user_id = verify_access_token(authorization)
    try:
        guest_id = str(uuid.UUID(nf_guest or ""))
    except ValueError:
        return {"models_synced": 0, "jobs_synced": 0}
    if guest_id == user_id:
        return {"models_synced": 0, "jobs_synced": 0}
    with database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute("update public.neuralforge_models set user_id=%s where user_id=%s", (user_id, guest_id))
            models_synced = cursor.rowcount
            cursor.execute("update public.neuralforge_training_jobs set user_id=%s where user_id=%s", (user_id, guest_id))
            jobs_synced = cursor.rowcount
    if response is not None:
        response.delete_cookie("nf_guest", path="/", secure=bool(os.getenv("RENDER")), samesite="none" if os.getenv("RENDER") else "lax")
    return {"models_synced": models_synced, "jobs_synced": jobs_synced}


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
        "persistence": bool(os.getenv("DATABASE_URL")),
        "available_models": ["mlp-circles", "mlp-custom", "text-transformer"],
        "runtime": "stateless-pytorch",
        "model_loading": "on-demand",
        "limits": {"max_epochs": 50, "dataset": "synthetic-circles"},
    }


@app.post("/api/training/runs", status_code=202)
async def create_training_run(payload: TrainingRequest, background_tasks: BackgroundTasks, user_id: str = Depends(require_user)):
    if not os.getenv("DATABASE_URL"):
        raise HTTPException(
            status_code=503,
            detail="Configura DATABASE_URL en Render para guardar los modelos entrenados.",
        )
    with jobs_lock:
        if any(job["status"] in ("queued", "running") for job in jobs.values()):
            raise HTTPException(status_code=409, detail="Ya hay un entrenamiento en curso.")
        job_id = str(uuid.uuid4())
        model_id = str(uuid.uuid4())
        jobs[job_id] = {
            "id": job_id,
            "model_id": model_id,
            "model": payload.model,
            "status": "queued",
            "epochs": payload.epochs,
            "epoch": 0,
            "progress": 0,
            "loss": None,
            "accuracy": None,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "user_id": user_id,
        }

    background_tasks.add_task(train_demo, job_id, model_id, payload.epochs, user_id)
    return jobs[job_id]


@app.get("/api/training/runs/{job_id}")
async def get_training_run(job_id: str, user_id: str = Depends(require_user)):
    with jobs_lock:
        job = jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Entrenamiento no encontrado.")
        return dict(job)


@app.get("/api/models")
async def list_models(user_id: str = Depends(require_user)):
    with database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                select id, name, model_type, architecture, metrics, created_at
                from public.neuralforge_models where user_id = %s
                order by created_at desc
                limit 100
                """, (user_id,)
            )
            rows = cursor.fetchall()
    return {
        "models": [
            {
                "id": str(row[0]),
                "name": row[1],
                "model_type": row[2],
                "architecture": row[3],
                "metrics": row[4],
                "created_at": row[5].isoformat(),
            }
            for row in rows
        ]
    }


@app.get("/api/models/{model_id}")
async def get_model(model_id: uuid.UUID, user_id: str = Depends(require_user)):
    with database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                select id, name, model_type, architecture, metrics, created_at
                from public.neuralforge_models where id = %s and user_id = %s
                """,
                (model_id, user_id),
            )
            row = cursor.fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Modelo no encontrado.")
    return {
        "id": str(row[0]),
        "name": row[1],
        "model_type": row[2],
        "architecture": row[3],
        "metrics": row[4],
        "created_at": row[5].isoformat(),
    }


@app.delete("/api/models/{model_id}")
async def delete_model(model_id: uuid.UUID, user_id: str = Depends(require_user)):
    with database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "delete from public.neuralforge_models where id = %s and user_id = %s returning id",
                (model_id, user_id),
            )
            deleted = cursor.fetchone()
    if deleted is None:
        raise HTTPException(status_code=404, detail="Modelo no encontrado.")
    return {"deleted": True, "model_id": str(deleted[0])}


@app.post("/api/models/{model_id}/predict")
async def predict(model_id: uuid.UUID, payload: PredictionRequest, user_id: str = Depends(require_user)):
    with database_connection() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "select model_type, weights, architecture from public.neuralforge_models where id = %s and user_id = %s",
                (model_id, user_id),
            )
            row = cursor.fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Modelo no encontrado.")

    try:
        if row[0] == "mlp-custom":
            architecture = row[2]
            task = architecture.get("task", "classification")
            model, _ = build_network(
                architecture.get("hidden_layers", [16, 16]),
                architecture.get("activation", "relu"),
                task,
                architecture.get("input_features", 2),
                architecture.get("output_features"),
            )
        elif row[0] == "mlp-circles":
            architecture = {"task": "classification", "class_labels": ["Dentro", "Fuera"]}
            model = build_mlp()
            task = "classification"
        else:
            raise HTTPException(status_code=400, detail="Esta arquitectura todavía no tiene soporte de predicción.")

        state = torch.load(io.BytesIO(bytes(row[1])), map_location="cpu", weights_only=True)
        model.load_state_dict(state)
        model.eval()
        input_values = payload.inputs if payload.inputs is not None else [payload.x, payload.y]
        if any(value is None for value in input_values):
            raise HTTPException(status_code=422, detail="Debes indicar todos los valores de entrada.")
        expected_inputs = int(architecture.get("input_features", 2))
        if len(input_values) != expected_inputs:
            raise HTTPException(status_code=422, detail=f"Este modelo necesita {expected_inputs} entradas.")
        if any(float(value) < -1 or float(value) > 1 for value in input_values):
            raise HTTPException(status_code=422, detail="Cada entrada debe estar entre -1 y 1.")
        with torch.inference_mode():
            values = torch.tensor([input_values], dtype=torch.float32)
            linear_layers = [layer for layer in model if isinstance(layer, torch.nn.Linear)]
            activation_layers = [layer for layer in model if not isinstance(layer, torch.nn.Linear)]
            current = values
            activations = [current[0].tolist()]
            for index, linear in enumerate(linear_layers):
                current = linear(current)
                if index < len(activation_layers):
                    current = activation_layers[index](current)
                activations.append(current[0].tolist())
            output = current
            display_sizes = [min(len(layer_values), 16) for layer_values in activations]
            display_activations = [[round(float(value), 5) for value in layer_values[:display_sizes[index]]] for index, layer_values in enumerate(activations)]
            connections = []
            for index, linear in enumerate(linear_layers):
                weights = linear.weight.detach()[:display_sizes[index + 1], :display_sizes[index]].cpu()
                edges = []
                for target in range(weights.shape[0]):
                    for source in range(weights.shape[1]):
                        edges.append({"from": source, "to": target, "weight": round(float(weights[target, source]), 5)})
                connections.append(edges)
            network = {"layer_sizes": display_sizes, "activations": display_activations, "connections": connections}
            if task == "regression":
                predicted_values = [round(float(value), 6) for value in output[0].tolist()]
                return {"model_id": str(model_id), "input": {"values": input_values}, "task": "regression", "predicted_value": predicted_values[0], "predicted_values": predicted_values, "network": network}
            probabilities = torch.softmax(output, dim=1)[0].tolist()
            network["activations"][-1] = [round(float(value), 5) for value in probabilities[:display_sizes[-1]]]
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="No se pudo cargar el modelo guardado.") from exc

    labels = architecture.get("class_labels", ["Clase 0", "Clase 1"])
    predicted_index = int(max(range(len(probabilities)), key=lambda index: probabilities[index]))
    return {
        "model_id": str(model_id),
        "input": {"values": input_values},
        "task": "classification",
        "predicted_class": labels[predicted_index],
        "predicted_index": predicted_index,
        "probabilities": [
            {"label": labels[index], "probability": round(float(probability) * 100, 2)}
            for index, probability in enumerate(probabilities)
        ],
        "network": network,
    }
