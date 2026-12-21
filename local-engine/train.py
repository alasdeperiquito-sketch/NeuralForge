from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
from pathlib import Path

import torch
from torch import nn

torch.set_num_threads(max(1, min(4, os.cpu_count() or 1)))


def emit(event: dict):
    print(json.dumps(event, ensure_ascii=False), flush=True)


def make_dataset(kind: str, count: int, inputs: int, outputs: int):
    generator = torch.Generator().manual_seed(42)
    base = torch.rand((count, 2), generator=generator) * 2 - 1
    if kind == "spiral" and outputs == 2:
        halves, targets = [], []
        for cls in (0, 1):
            t = torch.rand(count // 2, generator=generator) * (math.pi * 4)
            radius, angle = t / (math.pi * 4), t + cls * math.pi
            halves.append(torch.stack((radius * torch.cos(angle), radius * torch.sin(angle)), dim=1)
                          + torch.randn((count // 2, 2), generator=generator) * 0.06)
            targets.append(torch.full((count // 2,), cls, dtype=torch.long))
        base, y = torch.cat(halves), torch.cat(targets)
    elif kind == "xor":
        y = ((base[:, 0] * base[:, 1]) > 0).long()
    elif kind == "circles":
        y = (torch.linalg.vector_norm(base, dim=1) > 0.58).long()
    elif kind == "spiral":
        angle = torch.atan2(base[:, 1], base[:, 0])
        y = torch.remainder(torch.floor((angle + math.pi) / (2 * math.pi) * outputs), outputs).long()
    else:
        y = torch.stack([
            torch.sin(math.pi * (i + 1) * base[:, 0]) * torch.cos(math.pi * (i + 1) * base[:, 1])
            for i in range(outputs)
        ], dim=1)
    if inputs > 2:
        extra = torch.rand((count, inputs - 2), generator=generator) * 2 - 1
        x = torch.cat((base, extra), dim=1)
    else:
        x = base[:, :inputs]
    if kind != "regression":
        if outputs > 2 and kind != "spiral":
            angle = torch.atan2(base[:, 1], base[:, 0])
            y = torch.remainder(torch.floor((angle + math.pi) / (2 * math.pi) * outputs), outputs).long()
        return x, y, "classification"
    return x, y.float(), "regression"


def make_model(cfg: dict, task: str):
    activations = {"relu": nn.ReLU, "tanh": nn.Tanh, "sigmoid": nn.Sigmoid, "leaky_relu": nn.LeakyReLU}
    sizes = [cfg["input_features"], *cfg["hidden_layers"], cfg["output_features"]]
    modules = []
    for i in range(len(sizes) - 1):
        modules.append(nn.Linear(sizes[i], sizes[i + 1]))
        if i < len(sizes) - 2:
            modules.append(activations[cfg["activation"]]())
    return nn.Sequential(*modules), sizes


def main():
    parser = argparse.ArgumentParser(description="NeuralForge offline PyTorch trainer")
    parser.add_argument("--config", required=True, help="Ruta a un archivo JSON de configuración")
    parser.add_argument("--output", default="neuralforge-local", help="Carpeta para modelos y checkpoints")
    parser.add_argument("--resume", action="store_true", help="Continuar desde el último checkpoint")
    args = parser.parse_args()

    cfg = json.loads(Path(args.config).read_text(encoding="utf-8"))
    required = ["name", "dataset", "hidden_layers", "activation", "optimizer", "epochs", "learning_rate", "input_features", "output_features"]
    missing = [key for key in required if key not in cfg]
    if missing:
        raise ValueError("Faltan campos de configuración: " + ", ".join(missing))
    if cfg["dataset"] not in ("xor", "circles", "spiral", "regression"):
        raise ValueError("Dataset no compatible con el motor offline.")
    if not 1 <= len(cfg["hidden_layers"]) <= 4 or any(not 2 <= int(n) <= 128 for n in cfg["hidden_layers"]):
        raise ValueError("Usa entre 1 y 4 capas ocultas con 2–128 neuronas.")
    if cfg["activation"] not in ("relu", "tanh", "sigmoid", "leaky_relu"):
        raise ValueError("Activación no compatible.")
    if cfg["optimizer"] not in ("adam", "sgd"):
        raise ValueError("Optimizador no compatible.")
    if not 1 <= int(cfg["epochs"]) <= 5000 or not 1 <= int(cfg["input_features"]) <= 16:
        raise ValueError("Épocas o entradas fuera de rango.")
    if not 1 <= int(cfg["output_features"]) <= 10:
        raise ValueError("Salidas fuera de rango.")
    if not 0.000001 <= float(cfg["learning_rate"]) <= 0.1:
        raise ValueError("Learning rate fuera de rango.")
    if cfg["dataset"] != "regression" and int(cfg["output_features"]) < 2:
        raise ValueError("Clasificación necesita al menos dos salidas.")

    out = Path(args.output)
    out.mkdir(parents=True, exist_ok=True)
    safe_name = re.sub(r"[^a-zA-Z0-9_-]+", "_", cfg["name"]).strip("_")[:48] or "model"
    checkpoint_path = out / f"{safe_name}.checkpoint.pt"
    model_path = out / f"{safe_name}.pt"
    metrics_path = out / f"{safe_name}.metrics.json"

    x, y, task = make_dataset(cfg["dataset"], int(cfg.get("samples", 1200)), int(cfg["input_features"]), int(cfg["output_features"]))
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model, sizes = make_model(cfg, task)
    model.to(device)
    x, y = x.to(device), y.to(device)
    optimizer_type = torch.optim.Adam if cfg["optimizer"] == "adam" else torch.optim.SGD
    optimizer = optimizer_type(model.parameters(), lr=float(cfg["learning_rate"]))
    loss_fn = nn.MSELoss() if task == "regression" else nn.CrossEntropyLoss()
    start_epoch = 0

    if args.resume and checkpoint_path.exists():
        saved = torch.load(checkpoint_path, map_location=device, weights_only=False)
        model.load_state_dict(saved["model"])
        optimizer.load_state_dict(saved["optimizer"])
        start_epoch = int(saved["epoch"])
        emit({"event": "resumed", "epoch": start_epoch, "device": str(device)})

    emit({"event": "started", "device": str(device), "architecture": sizes, "total_epochs": cfg["epochs"]})
    final_metrics = {}
    for epoch in range(start_epoch, int(cfg["epochs"])):
        model.train()
        optimizer.zero_grad()
        prediction = model(x)
        loss = loss_fn(prediction, y.float() if task == "regression" else y)
        loss.backward()
        optimizer.step()
        model.eval()
        with torch.no_grad():
            prediction = model(x)
            metric = float(torch.sqrt(torch.mean((prediction - y) ** 2)).item()) if task == "regression" else float((prediction.argmax(dim=1) == y).float().mean().item() * 100)
        final_metrics = {
            "epoch": epoch + 1, "epochs": int(cfg["epochs"]),
            "loss": round(float(loss.item()), 7),
            "accuracy": round(metric, 3) if task == "classification" else None,
            "rmse": round(metric, 6) if task == "regression" else None,
        }
        torch.save({"model": model.state_dict(), "optimizer": optimizer.state_dict(), "epoch": epoch + 1, "config": cfg}, checkpoint_path)
        emit({"event": "progress", **final_metrics})

    torch.save({"state_dict": model.state_dict(), "architecture": sizes, "config": cfg, "task": task}, model_path)
    metrics_path.write_text(json.dumps(final_metrics, indent=2), encoding="utf-8")
    checkpoint_path.unlink(missing_ok=True)
    emit({"event": "completed", "model": str(model_path), "metrics": str(metrics_path), "device": str(device)})


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        emit({"event": "error", "message": str(exc)})
        sys.exit(1)
