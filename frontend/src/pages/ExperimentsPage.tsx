import { useEffect, useState } from "react";
import { Activity, FlaskConical, Play, Plus, RefreshCw, Trash2, Trophy } from "lucide-react";
import { Link } from "react-router-dom";

const API = "https://neuralforge-api-qtzm.onrender.com";
type Experiment = {
  id: string; name: string; dataset: string; hidden_layers: number[]; activation: string;
  optimizer: string; epochs: number; learning_rate: number; job_id?: string; model_id?: string;
  status: "draft" | "queued" | "running" | "completed" | "failed";
  progress: number; epoch: number; loss?: number | null; accuracy?: number | null;
  rmse?: number | null; error?: string; created_at: string;
};
const STORAGE_KEY = "neuralforge.experiments.v1";
function readExperiments(): Experiment[] {
  try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function persist(items: Experiment[]) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); } catch { /* Storage is optional. */ } }

export default function ExperimentsPage() {
  const [items, setItems] = useState<Experiment[]>(readExperiments);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Prepara una configuración y ejecuta tu primer experimento.");
  const [name, setName] = useState("Experimento");
  const [dataset, setDataset] = useState("spiral");
  const [layers, setLayers] = useState("64, 64, 32");
  const [activation, setActivation] = useState("relu");
  const [optimizer, setOptimizer] = useState("adam");
  const [epochs, setEpochs] = useState(120);
  const [learningRate, setLearningRate] = useState("0.001");

  function update(id: string, patch: Partial<Experiment>) {
    setItems(current => { const next = current.map(item => item.id === id ? { ...item, ...patch } : item); persist(next); return next; });
  }

  useEffect(() => {
    const active = items.filter(item => item.job_id && (item.status === "queued" || item.status === "running"));
    if (!active.length) return;
    let cancelled = false;
    const poll = async () => {
      for (const item of active) {
        try {
          const response = await fetch(`${API}/api/training/custom-runs/${item.job_id}`);
          if (!response.ok) continue;
          const job = await response.json();
          if (!cancelled) update(item.id, {
            status: job.status, progress: job.progress ?? 0, epoch: job.epoch ?? 0,
            loss: job.loss, accuracy: job.accuracy, rmse: job.rmse,
            model_id: job.model_id, error: job.error,
          });
        } catch { /* Retry on the next poll. */ }
      }
    };
    void poll();
    const timer = window.setInterval(poll, 1200);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [items.filter(item => item.job_id && (item.status === "queued" || item.status === "running")).map(item => item.job_id).join(",")]);

  async function createExperiment(event: React.FormEvent) {
    event.preventDefault();
    const hidden = layers.split(",").map(value => Number(value.trim()));
    const rate = Number(learningRate);
    if (!name.trim()) { setMessage("Escribe un nombre para el experimento."); return; }
    if (hidden.length < 1 || hidden.length > 4 || hidden.some(value => !Number.isInteger(value) || value < 2 || value > 64)) {
      setMessage("Usa entre 1 y 4 capas, con 2–64 neuronas cada una."); return;
    }
    if (!Number.isFinite(rate) || rate < 0.0001 || rate > 0.1) { setMessage("La tasa debe estar entre 0.0001 y 0.1."); return; }
    setBusy(true); setMessage("Enviando experimento al motor PyTorch…");
    const experiment: Experiment = {
      id: crypto.randomUUID(), name: name.trim(), dataset, hidden_layers: hidden, activation,
      optimizer, epochs, learning_rate: rate, status: "queued", progress: 0, epoch: 0,
      created_at: new Date().toISOString(),
    };
    setItems(current => { const next = [experiment, ...current]; persist(next); return next; });
    try {
      const response = await fetch(`${API}/api/training/custom-runs`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: experiment.name, dataset, hidden_layers: hidden, activation, optimizer, epochs, learning_rate: rate, input_features: 2, output_features: 2 }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo iniciar el experimento.");
      update(experiment.id, { job_id: data.id, model_id: data.model_id, status: data.status, progress: data.progress ?? 0 });
      setMessage("Experimento iniciado. Sus métricas se actualizarán automáticamente.");
      setShowForm(false);
    } catch (error) {
      update(experiment.id, { status: "failed", error: error instanceof Error ? error.message : "Error de conexión" });
      setMessage(error instanceof Error ? error.message : "Error de conexión");
    } finally { setBusy(false); }
  }

  function remove(id: string) {
    setItems(current => { const next = current.filter(item => item.id !== id); persist(next); return next; });
  }
  const completed = items.filter(item => item.status === "completed");
  const best = completed.reduce<Experiment | null>((winner, item) => {
    const score = item.accuracy ?? (item.rmse != null ? -item.rmse : null);
    const winnerScore = winner ? winner.accuracy ?? (winner.rmse != null ? -winner.rmse : null) : null;
    return score != null && (winnerScore == null || score > winnerScore) ? item : winner;
  }, null);

  return <section className="route-page">
    <div className="page-kicker">NEURALFORGE / RESEARCH</div>
    <h1>Experimentos</h1>
    <p className="page-lead">Crea distintas configuraciones, entrena modelos con PyTorch y compara sus resultados.</p>
    <div className="metric-grid">
      <article className="metric-card"><FlaskConical/><span>Experimentos</span><strong>{items.length}</strong><small>Guardados en este navegador</small></article>
      <article className="metric-card"><Activity/><span>En ejecución</span><strong>{items.filter(item => item.status === "queued" || item.status === "running").length}</strong><small>Entrenamientos activos</small></article>
      <article className="metric-card"><Trophy/><span>Completados</span><strong>{completed.length}</strong><small>Con resultados disponibles</small></article>
      <article className="metric-card"><Trophy/><span>Mejor resultado</span><strong>{best ? best.accuracy != null ? best.accuracy + "%" : "RMSE " + best.rmse : "—"}</strong><small>{best?.name ?? "Aún no hay ganador"}</small></article>
    </div>
    <div className="route-panel">
      <div className="training-panel-heading"><div><h2>Laboratorio de experimentos</h2><p>Prueba arquitecturas y parámetros diferentes sobre datasets comparables.</p></div><button className="primary-action" onClick={() => setShowForm(value => !value)}><Plus size={15}/>{showForm ? "Cerrar" : "Nuevo experimento"}</button></div>
      {showForm && <form className="custom-builder" onSubmit={createExperiment}>
        <label htmlFor="experiment-name">Nombre</label><input id="experiment-name" value={name} onChange={event => setName(event.target.value)} maxLength={80}/>
        <div className="builder-two-columns">
          <div><label htmlFor="experiment-dataset">Dataset</label><select id="experiment-dataset" value={dataset} onChange={event => setDataset(event.target.value)}><option value="spiral">Espirales</option><option value="circles">Círculos</option><option value="xor">XOR</option><option value="regression">Regresión</option></select></div>
          <div><label htmlFor="experiment-layers">Capas ocultas</label><input id="experiment-layers" value={layers} onChange={event => setLayers(event.target.value)}/></div>
          <div><label htmlFor="experiment-activation">Activación</label><select id="experiment-activation" value={activation} onChange={event => setActivation(event.target.value)}><option value="relu">ReLU</option><option value="tanh">Tanh</option><option value="sigmoid">Sigmoid</option><option value="leaky_relu">Leaky ReLU</option></select></div>
          <div><label htmlFor="experiment-optimizer">Optimizador</label><select id="experiment-optimizer" value={optimizer} onChange={event => setOptimizer(event.target.value)}><option value="adam">Adam</option><option value="sgd">SGD</option></select></div>
          <div><label htmlFor="experiment-epochs">Épocas: {epochs}</label><input id="experiment-epochs" type="range" min="1" max="200" value={epochs} onChange={event => setEpochs(Number(event.target.value))}/></div>
          <div><label htmlFor="experiment-rate">Learning rate</label><input id="experiment-rate" type="number" min="0.0001" max="0.1" step="0.0001" value={learningRate} onChange={event => setLearningRate(event.target.value)}/></div>
        </div>
        <button className="primary-action" type="submit" disabled={busy}><Play size={15}/>{busy ? "Iniciando…" : "Lanzar experimento"}</button>
      </form>}
      <p className="training-message" role="status">{message}</p>
    </div>
    <div className="route-panel">
      <div className="training-panel-heading"><div><h2>Historial y comparación</h2><p>Los resultados se conservan en este navegador.</p></div><button className="secondary-action" onClick={() => setItems(readExperiments())}><RefreshCw size={14}/> Actualizar</button></div>
      {items.length === 0 ? <div className="empty-state"><FlaskConical/><h2>Aún no hay experimentos</h2><p>Crea el primero para ver su progreso, loss y accuracy.</p></div> :
        <div className="experiment-list">{items.map(item => <article className="experiment-card" key={item.id}>
          <div className="training-panel-heading"><div><h3>{item.name}</h3><p>{item.dataset} · [{item.hidden_layers.join(", ")}] · {item.optimizer.toUpperCase()} · {item.epochs} épocas</p></div><span className={`job-status ${item.status}`}>{item.status === "completed" ? "Completado" : item.status === "failed" ? "Error" : item.status === "running" ? "Entrenando" : item.status === "queued" ? "En cola" : "Borrador"}</span></div>
          {(item.status === "queued" || item.status === "running") && <><div className="training-progress-track"><div style={{width: item.progress + "%"}}/></div><div className="training-progress-label"><span>{item.progress}%</span><span>{item.epoch}/{item.epochs} épocas</span></div></>}
          <div className="training-result-grid"><div><small>Loss</small><strong>{item.loss ?? "—"}</strong></div><div><small>{item.rmse != null ? "RMSE" : "Accuracy"}</small><strong>{item.rmse ?? (item.accuracy != null ? item.accuracy + "%" : "—")}</strong></div><div><small>Learning rate</small><strong>{item.learning_rate}</strong></div></div>
          {item.error && <p className="training-error">{item.error}</p>}
          <div className="experiment-actions">{item.model_id && <Link className="open-trained-model" to={`/models/${item.model_id}`}>Abrir modelo entrenado</Link>}<button className="secondary-action" onClick={() => remove(item.id)}><Trash2 size={14}/> Eliminar del historial</button></div>
        </article>)}</div>}
    </div>
    <div className="training-footnote">PyTorch · Entrenamientos reales · Comparación de loss, accuracy y RMSE · Historial local del navegador.</div>
  </section>;
}
