"""Shared process-wide coordination for memory-intensive PyTorch training."""
import threading

# The free Render instance has a 512 MiB memory ceiling. Running two training
# workers at once can exceed it because PyTorch and model activations overlap.
# A single shared lock serializes all training pipelines in this API process.
TORCH_TRAINING_LOCK = threading.Lock()
