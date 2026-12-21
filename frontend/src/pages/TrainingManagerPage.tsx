import { apiFetch } from "../lib/api";
import { useCallback, useEffect, useState } from "react";
import { Activity, CheckCircle2, CirclePause, Clock3, Cpu, Database, Play, RefreshCw, Square, Zap, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";

const API = "https://neuralforge-api-qtzm.onrender.com";
type Job = {
  id: string; model_id: string; name: string; model: string; dataset: string; source?: "text";
  status: "queued" | "running" | "paused" | "completed" | "failed" | "cancelled";
  epochs: number; epoch: number; progress: number; loss: number | null;
  accuracy: number | null; rmse: number | null; error: string | null;
  created_at: string | null; started_at: string | null; updated_at: string | null;
};
const labels: Record<Job["status"], string> = {
  queued: "En cola", running: "Entrenando", paused: "Pausado",
  completed: "Completado", failed: "Error", cancelled: "Cancelado",
};
function when(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString();
}
function etaFor(job: Job, now: number) {
  if (job.status !== "running" || !job.started_at || job.progress <= 0 || job.progress >= 100) return null;
  const elapsed = Math.max(0, (now - new Date(job.started_at).getTime()) / 1000);
  if (!elapsed) return null;
  const seconds = Math.ceil(elapsed * (100 - job.progress) / job.progress);
  if (seconds < 60) return `~${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `~${minutes} min ${seconds % 60} s`;
  return `~${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export default function TrainingManagerPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [etaClock, setEtaClock] = useState(Date.now());
  const [clearing, setClearing] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ type: "delete"; id: string } | { type: "clear" } | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setEtaClock(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);
  const refresh = useCallback(async () => {
    try {
      const response = await apiFetch(`${API}/api/training/jobs`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo cargar la cola.");
      const unifiedJobs: Job[] = data.map((job: Job) => ({
        ...job,
        source: job.model === "text-transformer" ? "text" : undefined,
        model: job.model === "text-transformer" ? "Transformer decoder-only" : job.model,
        dataset: job.model === "text-transformer" ? "Dataset de texto" : job.dataset,
      }));
      setJobs(unifiedJobs);
      setError("");
    } catch (err) {
      setJobs([]);
      setError(err instanceof Error ? err.message : "Error de conexión con el motor.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 2500);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function act(id: string, action: "pause" | "resume" | "cancel") {
    setBusy(id);
    try {
      const response = await apiFetch(`${API}/api/training/jobs/${id}/${action}`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo ejecutar la acción.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al controlar el trabajo.");
    } finally { setBusy(null); }
  }

  async function deleteLog(id: string) {
    setBusy(id);
    try {
      const response = await apiFetch(`${API}/api/training/jobs/${id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo borrar el registro.");
      setJobs(current => current.filter(job => job.id !== id));
      setConfirmAction(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al borrar el registro.");
    } finally { setBusy(null); }
  }

  async function clearHistory() {
    setClearing(true);
    try {
      const response = await apiFetch(`${API}/api/training/jobs`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo borrar el historial.");
      setJobs(current => current.filter(job => ["queued", "running", "paused"].includes(job.status)));
      setConfirmAction(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al borrar el historial.");
    } finally { setClearing(false); }
  }

  const active = jobs.filter(job => job.status === "running").length;
  const queued = jobs.filter(job => job.status === "queued").length;
  const completed = jobs.filter(job => job.status === "completed").length;

  return <section className="route-page training-manager-route">
    <div className="page-kicker">NEURALFORGE / ENGINE CONTROL</div>
    <div className="manager-title-row"><div><h1>Training Manager</h1><p className="page-lead">Controla la cola persistente, pausa trabajos y continúa desde el último checkpoint guardado.</p></div><button className="secondary-action" onClick={refresh}><RefreshCw size={15}/> Actualizar</button></div>
    <div className="metric-grid">
      <article className="metric-card"><Activity/><span>En ejecución</span><strong>{active}</strong><small>Worker de entrenamiento</small></article>
      <article className="metric-card"><Clock3/><span>En cola</span><strong>{queued}</strong><small>Esperando su turno</small></article>
      <article className="metric-card"><CheckCircle2/><span>Completados</span><strong>{completed}</strong><small>En el historial</small></article>
      <article className="metric-card"><Database/><span>Persistencia</span><strong>PostgreSQL</strong><small>Estado y checkpoints</small></article>
    </div>
    {error && <div className="manager-alert" role="alert">{error}</div>}
    <div className="route-panel manager-queue-panel">
      <div className="training-panel-heading"><div><h2><Zap size={17}/> Cola de entrenamiento</h2><p>Los trabajos se guardan en la base de datos y se sincronizan con tu cuenta al registrarte.</p></div><div className="manager-actions"><button className="danger-action" onClick={() => setConfirmAction({ type: "clear" })} disabled={clearing || !jobs.some(job => ["completed", "failed", "cancelled"].includes(job.status))}><Trash2 size={14}/>{clearing ? "Borrando…" : "Borrar historial"}</button><span className="engine-pill online"><i/> Worker</span></div></div>
      {loading ? <div className="manager-empty">Conectando con el Training Manager…</div> : jobs.length === 0 ? <div className="manager-empty"><Cpu size={30}/><b>La cola está vacía</b><span>Cuando inicies un modelo desde Entrenamiento o Dataset Studio aparecerá aquí.</span><Link to="/training" className="open-trained-model">Crear un entrenamiento</Link></div> :
        <div className="manager-job-list">{jobs.map(job => <article className="manager-job" key={job.id}>
          <div className="manager-job-top"><div><b>{job.name}</b><small>{job.dataset} · {job.model} · {job.id.slice(0, 8)}{job.source === "text" ? " · Text Lab" : ""}</small></div><span className={`job-status ${job.status}`}>{labels[job.status]}</span></div>
          <div className="training-progress-track"><div style={{ width: `${job.progress}%` }}/></div>
          <div className="manager-job-meta"><span>{job.progress}% · Época {job.epoch}/{job.epochs}</span><span>{job.loss == null ? "Loss —" : `Loss ${job.loss}`}{job.accuracy != null ? ` · Accuracy ${job.accuracy}%` : job.rmse != null ? ` · RMSE ${job.rmse}` : ""}{etaFor(job, etaClock) ? ` · Restante ${etaFor(job, etaClock)}` : ""}</span></div>
          {job.error && <p className="training-error">{job.error}</p>}
          <div className="manager-job-bottom"><small>Creado: {when(job.created_at)}</small><div className="manager-actions">
            {job.status === "running" && <button className="secondary-action" disabled={busy === job.id} onClick={() => act(job.id, "pause")}><CirclePause size={14}/> Pausar</button>}
            {job.status === "paused" && <button className="secondary-action" disabled={busy === job.id} onClick={() => act(job.id, "resume")}><Play size={14}/> Reanudar</button>}
            {(job.status === "queued" || job.status === "running" || job.status === "paused") && <button className="danger-action" disabled={busy === job.id} onClick={() => act(job.id, "cancel")}><Square size={13}/> Cancelar</button>}
            {job.status === "completed" && <Link className="open-trained-model" to={`/models/${job.model_id}`}>Abrir modelo</Link>}
            {["completed", "failed", "cancelled"].includes(job.status) && <button className="danger-action" disabled={busy === job.id} onClick={() => setConfirmAction({ type: "delete", id: job.id })}><Trash2 size={13}/> Borrar log</button>}
          </div></div>
        </article>)}</div>}
    </div>
    <div className="manager-capabilities-grid">
      <article className="route-panel"><Cpu/><h3>Advanced Training</h3><p>La cola ya separa el control de trabajos del tipo de entrenador. El siguiente módulo añadirá batches, validación, schedulers y arquitecturas más grandes.</p><span className="engine-pill">Siguiente fase</span></article>
      <article className="route-panel"><Database/><h3>Local Engine · Offline</h3><p>La aplicación instalable de Windows ejecutará PyTorch localmente, guardará checkpoints en disco y sincronizará resultados cuando vuelva Internet.</p><span className="engine-pill">Preparación de arquitectura</span></article>
    </div>
    <p className="training-footnote"><RefreshCw size={13}/> Cola actualizada cada 2,5 s · ETA recalculada cada 10 s · Checkpoint guardado al finalizar cada época · Entrenamientos MLP y Transformers de texto · Checkpoints por época.</p>
    {confirmAction && <div className="nf-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setConfirmAction(null); }}>
      <section className="nf-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="nf-confirm-title">
        <div className="nf-confirm-icon"><Trash2 size={20}/></div>
        <h2 id="nf-confirm-title">{confirmAction.type === "clear" ? "¿Borrar el historial?" : "¿Borrar este registro?"}</h2>
        <p>{confirmAction.type === "clear" ? "Se eliminarán los registros completados, fallidos y cancelados. Los entrenamientos activos y los modelos guardados se conservarán." : "Se eliminará este registro del Training Manager. El modelo entrenado y sus pesos guardados no se eliminarán."}</p>
        <div className="nf-confirm-actions"><button className="nf-modal-secondary" onClick={() => setConfirmAction(null)}>Cancelar</button><button className="nf-modal-danger" onClick={() => { const action=confirmAction; setConfirmAction(null); if(action.type==="clear") void clearHistory(); else void deleteLog(action.id); }}>Sí, borrar</button></div>
      </section>
    </div>}
  </section>;
}
