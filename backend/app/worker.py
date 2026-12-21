"""Standalone NeuralForge background worker process.

The web API only writes jobs to PostgreSQL. This process polls the durable
training queue and executes PyTorch jobs outside the API memory limit.
"""
import os
import signal
import threading
import time

# Keep numerical libraries single-threaded on small CPU instances.
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MALLOC_ARENA_MAX", "2")

import torch

from .custom_training import start_training_worker
from .text_training import start_text_worker

torch.set_num_threads(1)
torch.set_num_interop_threads(1)

_shutdown = threading.Event()


def _stop(signum, frame):
    _shutdown.set()


def main():
    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    start_training_worker()
    start_text_worker()
    # Worker loops run in daemon threads; keep this process alive until Render
    # sends SIGTERM. Existing jobs are persisted in PostgreSQL and can resume.
    while not _shutdown.wait(1):
        pass


if __name__ == "__main__":
    main()
