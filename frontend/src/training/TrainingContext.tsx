import { createContext, useCallback, useContext, useEffect, useState, type ReactNode, type Dispatch, type SetStateAction } from "react";
import { apiFetch } from "../lib/api";

const API = "https://neuralforge-api-qtzm.onrender.com";
const STORAGE_KEY = "neuralforge.activeTrainingJob";

export type NetworkSnapshot = {
  layer_sizes: number[];
  activations: number[][];
  connections: Array<Array<{ from: number; to: number; weight: number }>>;
};
export type TrainingJob = {
  id: string;
  model_id?: string;
  status: "queued" | "running" | "completed" | "failed";
  name: string;
  dataset: string;
  epochs: number;
  epoch: number;
  progress: number;
  loss: number | null;
  accuracy: number | null;
  rmse?: number | null;
  network: NetworkSnapshot | null;
  error?: string;
};
type TrainingValue = { job: TrainingJob | null; setJob: Dispatch<SetStateAction<TrainingJob | null>> };
const TrainingContext = createContext<TrainingValue | null>(null);

export function TrainingProvider({ children }: { children: ReactNode }) {
  const [job, setJobState] = useState<TrainingJob | null>(null);

  const setJob = useCallback<Dispatch<SetStateAction<TrainingJob | null>>>((next) => {
    setJobState(current => {
      const resolved = typeof next === "function" ? next(current) : next;
      try {
        if (resolved?.id) sessionStorage.setItem(STORAGE_KEY, resolved.id);
        else sessionStorage.removeItem(STORAGE_KEY);
      } catch { /* Storage may be unavailable; in-memory state still works. */ }
      return resolved;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function restore() {
      let id = "";
      try { id = sessionStorage.getItem(STORAGE_KEY) ?? ""; } catch { return; }
      if (!id) return;
      try {
        const response = await apiFetch(`${API}/api/training/custom-runs/${encodeURIComponent(id)}`);
        if (!response.ok) {
          if (response.status === 404) sessionStorage.removeItem(STORAGE_KEY);
          return;
        }
        const restored: TrainingJob = await response.json();
        if (!cancelled) setJob(restored);
      } catch { /* A temporary API outage should not erase the saved job ID. */ }
    }
    void restore();
    return () => { cancelled = true; };
  }, [setJob]);

  useEffect(() => {
    if (!job || !["queued", "running"].includes(job.status)) return;
    let active = true;
    const timer = window.setInterval(async () => {
      try {
        const response = await apiFetch(`${API}/api/training/custom-runs/${encodeURIComponent(job.id)}`);
        if (!response.ok) return;
        const updated: TrainingJob = await response.json();
        if (active) setJob(updated);
      } catch { /* Keep last known progress while temporarily offline. */ }
    }, 850);
    return () => { active = false; window.clearInterval(timer); };
  }, [job?.id, job?.status, setJob]);

  return <TrainingContext.Provider value={{ job, setJob }}>{children}</TrainingContext.Provider>;
}

export function useTraining() {
  const value = useContext(TrainingContext);
  if (!value) throw new Error("useTraining debe usarse dentro de TrainingProvider");
  return value;
}
