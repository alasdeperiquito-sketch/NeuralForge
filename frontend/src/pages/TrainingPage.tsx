import { useEffect, useState } from "react";
import { Activity, Cpu, Gauge, Play, RefreshCw, BrainCircuit } from "lucide-react";
import { Link } from "react-router-dom";

const API = "https://neuralforge-api-qtzm.onrender.com";

type Job = {
  id: string;
  model_id?: string;
  status: "queued" | "running" | "completed" | "failed";
  model: string;
  epochs: number;
  epoch: number;
  progress: number;
  loss: number | null;
  accuracy: number | null;
  error?: string;
};

export default function TrainingPage() {
  const [epochs, setEpochs] = useState(20);
  const [job, setJob] = useState<Job | null>(null);
  const [apiState, setApiState] = useState<"checking" | "online" | "offline">("checking");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Conectando con el motor PyTorch…");

  async function checkEngine() {
    try {
      const response = await fetch(`${API}/api/engine`);
      if (!response.ok) throw new Error("API no disponible");
      setApiState("online");
      setMessage("Motor PyTorch conectado · CPU");
    } catch {
      setApiState("offline");
      setMessage("No se pudo conectar con el motor. Puede estar iniciándose; inténtalo de nuevo.");
    }
  }

  useEffect(() => { checkEngine(); }, []);

  useEffect(() => {
    if (!job || !["queued", "running"].includes(job.status)) return;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(`${API}/api/training/runs/${job.id}`);
        if (!response.ok) throw new Error("No se pudo consultar la ejecución");
        const updated: Job = await response.json();
        setJob(updated);
        if (updated.status === "completed") setMessage("Entrenamiento completado correctamente.");
        if (updated.status === "failed") setMessage(updated.error || "El entrenamiento ha fallado.");
      } catch {
        setMessage("Se perdió la conexión al consultar el progreso.");
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [job?.id, job?.status]);

  async function startTraining() {
    setBusy(true);
    setMessage("Preparando entrenamiento…");
    try {
      const response = await fetch(`${API}/api/training/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "mlp-circles", epochs }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo iniciar el entrenamiento");
      setJob(data);
      setMessage("Ejecución enviada al motor PyTorch.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Error de conexión");
      if (apiState !== "online") setApiState("offline");
    } finally {
      setBusy(false);
    }
  }

  const active = job?.status === "queued" || job?.status === "running";
  const statusLabel = job?.status === "completed" ? "Completado" : job?.status === "failed" ? "Error" : job?.status === "running" ? "Entrenando" : job?.status === "queued" ? "En cola" : "En espera";

  return (
    <section className="route-page training-route">
      <div className="page-kicker">NEURALFORGE / TRAINING ENGINE</div>
      <h1>Entrenamiento</h1>
      <p className="page-lead">Entrena una red neuronal real con PyTorch y supervisa sus métricas en directo.</p>

      <div className="metric-grid">
        <article className="metric-card"><Activity/><span>Estado</span><strong>{statusLabel}</strong><small>{job ? `Época ${job.epoch} de ${job.epochs}` : "Sin ejecuciones"}</small></article>
        <article className="metric-card"><Cpu/><span>Framework</span><strong>{apiState === "online" ? "PyTorch" : apiState === "checking" ? "Conectando…" : "Desconectado"}</strong><small>Procesamiento en CPU</small></article>
        <article className="metric-card"><Gauge/><span>Precisión</span><strong>{job?.accuracy != null ? `${job.accuracy}%` : "—"}</strong><small>Exactitud del modelo</small></article>
      </div>

      <div className="route-panel training-config">
        <div className="training-panel-heading"><div><h2>Nueva ejecución</h2><p>Experimento de clasificación con datos sintéticos.</p></div><span className={`engine-pill ${apiState}`}><i/> {apiState === "online" ? "API conectada" : apiState === "checking" ? "Conectando" : "API desconectada"}</span></div>
        <label>Arquitectura</label>
        <select value="mlp-circles" disabled><option value="mlp-circles">MLP · Clasificación de círculos (demo)</option></select>
        <label>Épocas: {epochs}</label>
        <input type="range" min="1" max="50" value={epochs} onChange={event => setEpochs(Number(event.target.value))} disabled={!!active}/>
        <div className="training-range-labels"><span>1 época</span><span>50 épocas</span></div>
        <button className="primary-action" onClick={startTraining} disabled={busy || !!active || apiState !== "online"}><Play size={15}/>{busy ? "Iniciando…" : active ? "Entrenamiento en curso" : "Iniciar entrenamiento"}</button>
        <p className="training-message" role="status">{message}</p>
      </div>

      {job && <div className="route-panel training-results">
        <div className="training-panel-heading"><div><h2>Monitor de ejecución</h2><p className="training-job-id">ID: {job.id.slice(0, 8)}</p></div><span className={`job-status ${job.status}`}>{statusLabel}</span></div>
        <div className="training-progress-track"><div style={{ width: `${job.progress}%` }}/></div>
        <div className="training-progress-label"><span>{job.progress}% completado</span><span>{job.epoch}/{job.epochs} épocas</span></div>
        <div className="training-result-grid"><div><small>Loss</small><strong>{job.loss ?? "—"}</strong></div><div><small>Accuracy</small><strong>{job.accuracy != null ? `${job.accuracy}%` : "—"}</strong></div><div><small>Dispositivo</small><strong>CPU</strong></div></div>
        {job.status === "failed" && <p className="training-error">{job.error}</p>}
        {job.status === "completed" && job.model_id && <Link className="open-trained-model" to={`/models/${job.model_id}`}><BrainCircuit size={15}/> Abrir y probar modelo</Link>}
      </div>}
      <div className="training-footnote"><RefreshCw size={13}/> Demo controlada con PyTorch · Dataset sintético · Sin ejecución de código arbitrario.</div>
    </section>
  );
}
