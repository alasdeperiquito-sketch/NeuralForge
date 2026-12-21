import { apiFetch } from "../lib/api";
import { useEffect, useState } from "react";
import { Activity, FlaskConical, Play, Plus, RefreshCw, Trash2, Trophy, Layers3 } from "lucide-react";
import { Link } from "react-router-dom";

const API = "https://neuralforge-api-qtzm.onrender.com";
type RunStatus = "pending" | "queued" | "running" | "completed" | "failed";
type Trial = {
  id: string; hidden_layers: number[]; activation: string; learning_rate: number;
  status: RunStatus; job_id?: string; model_id?: string; progress: number; epoch: number;
  loss?: number | null; accuracy?: number | null; rmse?: number | null; error?: string;
};
type Experiment = {
  id: string; name: string; dataset: string; epochs: number; optimizer: string;
  created_at: string; status: "running" | "completed"; runs: Trial[];
};
const STORAGE_KEY = "neuralforge.experiments.v2";
function readExperiments(): Experiment[] {
  try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function persist(items: Experiment[]) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); } catch { /* Optional local history. */ } }
const labelStatus = (status: RunStatus) => ({ pending: "Pendiente", queued: "En cola", running: "Entrenando", completed: "Completado", failed: "Error" }[status]);

export default function ExperimentsPage() {
  const [experiments, setExperiments] = useState<Experiment[]>(readExperiments);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Crea un estudio y NeuralForge probará sus configuraciones una por una.");
  const [name, setName] = useState("Búsqueda de la mejor red para Spiral");
  const [dataset, setDataset] = useState("spiral");
  const [architectures, setArchitectures] = useState("32, 32; 64, 64; 64, 64, 32");
  const [activations, setActivations] = useState("relu");
  const [rates, setRates] = useState("0.01, 0.001");
  const [optimizer, setOptimizer] = useState("adam");
  const [epochs, setEpochs] = useState(100);

  function save(next: Experiment[]) { setExperiments(next); persist(next); }
  function patchTrial(groupId: string, trialId: string, patch: Partial<Trial>) {
    setExperiments(current => {
      const next = current.map(group => {
        if (group.id !== groupId) return group;
        const runs = group.runs.map(run => run.id === trialId ? { ...run, ...patch } : run);
        const finished = runs.every(run => run.status === "completed" || run.status === "failed");
        return { ...group, runs, status: finished ? "completed" as const : "running" as const };
      });
      persist(next); return next;
    });
  }

  // The backend permits one training job at a time. This queue runs every trial sequentially.
  // It also resumes polling after navigating away and returning to this page.
  useEffect(() => {
    const group = experiments.find(item => item.status === "running");
    if (!group) return;
    const trial = group.runs.find(run => run.status === "pending" || run.status === "queued" || run.status === "running");
    if (!trial) {
      save(experiments.map(item => item.id === group.id ? { ...item, status: "completed" } : item));
      return;
    }
    let cancelled = false;
    const updateFromJob = (job: any) => {
      if (cancelled) return;
      patchTrial(group.id, trial.id, {
        status: job.status, progress: job.progress ?? 0, epoch: job.epoch ?? 0,
        loss: job.loss, accuracy: job.accuracy, rmse: job.rmse,
        model_id: job.model_id, error: job.error,
      });
    };
    const run = async () => {
      try {
        if (!trial.job_id) {
          const response = await apiFetch(`${API}/api/training/custom-runs`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: `${group.name} · ${group.runs.indexOf(trial) + 1}`,
              dataset: group.dataset, hidden_layers: trial.hidden_layers,
              activation: trial.activation, optimizer: group.optimizer, epochs: group.epochs,
              learning_rate: trial.learning_rate, input_features: 2, output_features: 2,
            }),
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.detail || "No se pudo iniciar esta prueba.");
          updateFromJob(data);
          patchTrial(group.id, trial.id, { job_id: data.id, status: data.status });
          return;
        }
        const response = await apiFetch(`${API}/api/training/custom-runs/${trial.job_id}`);
        if (!response.ok) throw new Error("No se pudo recuperar el estado de la prueba.");
        updateFromJob(await response.json());
      } catch (error) {
        if (!cancelled) patchTrial(group.id, trial.id, {
          status: "failed", error: error instanceof Error ? error.message : "Error de conexión",
        });
      }
    };
    const timer = window.setTimeout(run, trial.status === "pending" ? 150 : 1100);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [experiments]);

  function createExperiment(event: React.FormEvent) {
    event.preventDefault();
    const layerSets = architectures.split(/[;\\n]+/).map(value => value.split(",").map(part => Number(part.trim())));
    const activationList = activations.split(",").map(value => value.trim()).filter(Boolean);
    const rateList = rates.split(",").map(value => Number(value.trim()));
    if (!name.trim()) { setMessage("Escribe un nombre para el estudio."); return; }
    if (!layerSets.length || layerSets.some(layers => layers.length < 1 || layers.length > 4 || layers.some(width => !Number.isInteger(width) || width < 2 || width > 64))) {
      setMessage("Cada arquitectura debe tener entre 1 y 4 capas, con 2–64 neuronas. Separa arquitecturas con punto y coma."); return;
    }
    if (!activationList.length || activationList.some(value => !["relu", "tanh", "sigmoid", "leaky_relu"].includes(value))) {
      setMessage("Activaciones permitidas: relu, tanh, sigmoid, leaky_relu."); return;
    }
    if (!rateList.length || rateList.some(value => !Number.isFinite(value) || value < 0.0001 || value > 0.1)) {
      setMessage("Cada learning rate debe estar entre 0.0001 y 0.1."); return;
    }
    const combinations = layerSets.flatMap(hidden_layers => activationList.flatMap(activation =>
      rateList.map(learning_rate => ({ hidden_layers, activation, learning_rate }))));
    if (combinations.length > 12) { setMessage(`Has creado ${combinations.length} combinaciones. El límite por estudio es 12 para proteger el motor gratuito.`); return; }
    const group: Experiment = {
      id: crypto.randomUUID(), name: name.trim(), dataset, epochs, optimizer,
      created_at: new Date().toISOString(), status: "running",
      runs: combinations.map(config => ({
        ...config, id: crypto.randomUUID(), status: "pending", progress: 0, epoch: 0,
      })),
    };
    save([group, ...experiments]);
    setShowForm(false);
    setMessage(`Estudio iniciado: ${combinations.length} pruebas se ejecutarán secuencialmente.`);
  }

  function removeGroup(id: string) { save(experiments.filter(item => item.id !== id)); }
  const totalRuns = experiments.reduce((sum, group) => sum + group.runs.length, 0);
  const finishedRuns = experiments.reduce((sum, group) => sum + group.runs.filter(run => run.status === "completed" || run.status === "failed").length, 0);
  const allCompleted = experiments.flatMap(group => group.runs).filter(run => run.status === "completed");
  const best = allCompleted.reduce<{ run: Trial; group: Experiment } | null>((winner, run) => {
    const group = experiments.find(item => item.runs.some(entry => entry.id === run.id))!;
    const score = run.accuracy ?? (run.rmse != null ? -run.rmse : null);
    const winnerScore = winner ? winner.run.accuracy ?? (winner.run.rmse != null ? -winner.run.rmse : null) : null;
    return score != null && (winnerScore == null || score > winnerScore) ? { run, group } : winner;
  }, null);

  return <section className="route-page">
    <div className="page-kicker">NEURALFORGE / RESEARCH LAB</div>
    <h1>Experimentos</h1>
    <p className="page-lead">Diseña estudios comparativos: NeuralForge probará varias arquitecturas y parámetros, y te ayudará a encontrar la configuración más prometedora.</p>
    <div className="metric-grid">
      <article className="metric-card"><FlaskConical/><span>Estudios</span><strong>{experiments.length}</strong><small>Conjuntos de pruebas</small></article>
      <article className="metric-card"><Activity/><span>Pruebas realizadas</span><strong>{finishedRuns}/{totalRuns}</strong><small>Completadas o fallidas</small></article>
      <article className="metric-card"><Layers3/><span>En ejecución</span><strong>{experiments.filter(item => item.status === "running").length}</strong><small>Cola secuencial de PyTorch</small></article>
      <article className="metric-card"><Trophy/><span>Mejor resultado</span><strong>{best ? best.run.accuracy != null ? best.run.accuracy + "%" : "RMSE " + best.run.rmse : "—"}</strong><small>{best ? best.group.name : "Aún no hay ganador"}</small></article>
    </div>

    <div className="route-panel">
      <div className="training-panel-heading"><div><h2>Diseñador de estudios</h2><p>Compara combinaciones de capas, activaciones y learning rate en el mismo dataset.</p></div><button className="primary-action" onClick={() => setShowForm(value => !value)} disabled={experiments.some(item => item.status === "running")}><Plus size={15}/>{showForm ? "Cerrar" : "Nuevo estudio"}</button></div>
      {showForm && <form className="custom-builder" onSubmit={createExperiment}>
        <label htmlFor="study-name">Nombre del estudio</label><input id="study-name" value={name} onChange={event => setName(event.target.value)} maxLength={80}/>
        <div className="builder-two-columns">
          <div><label htmlFor="study-dataset">Dataset común</label><select id="study-dataset" value={dataset} onChange={event => setDataset(event.target.value)}><option value="spiral">Espirales</option><option value="circles">Círculos</option><option value="xor">XOR</option></select></div>
          <div><label htmlFor="study-optimizer">Optimizador común</label><select id="study-optimizer" value={optimizer} onChange={event => setOptimizer(event.target.value)}><option value="adam">Adam</option><option value="sgd">SGD</option></select></div>
        </div>
        <label htmlFor="study-architectures">Arquitecturas a comparar</label><textarea id="study-architectures" rows={3} value={architectures} onChange={event => setArchitectures(event.target.value)}/>
        <small className="builder-hint">Una por línea o separadas por punto y coma. Ejemplo: 32, 32; 64, 64; 64, 64, 32.</small>
        <label htmlFor="study-activations">Activaciones (separadas por comas)</label><input id="study-activations" value={activations} onChange={event => setActivations(event.target.value)}/>
        <small className="builder-hint">relu, tanh, sigmoid o leaky_relu.</small>
        <label htmlFor="study-rates">Learning rates (separados por comas)</label><input id="study-rates" value={rates} onChange={event => setRates(event.target.value)}/>
        <small className="builder-hint">Ejemplo: 0.01, 0.001. Se combinan automáticamente con cada arquitectura y activación.</small>
        <label htmlFor="study-epochs">Épocas por prueba: {epochs}</label><input id="study-epochs" type="range" min="1" max="200" value={epochs} onChange={event => setEpochs(Number(event.target.value))}/>
        <button className="primary-action" type="submit"><Play size={15}/> Crear y ejecutar estudio</button>
      </form>}
      <p className="training-message" role="status">{message}</p>
      <div className="training-footnote">Cada estudio admite hasta 12 combinaciones. Las pruebas se ejecutan una a una porque el motor actual admite un entrenamiento simultáneo.</div>
    </div>

    {experiments.length === 0 ? <div className="route-panel empty-state"><FlaskConical/><h2>Aún no hay estudios</h2><p>Crea uno para comparar diferentes redes sobre el mismo conjunto de datos.</p></div> :
      experiments.map(group => {
        const done = group.runs.filter(run => run.status === "completed" || run.status === "failed").length;
        const winners = group.runs.filter(run => run.status === "completed").sort((a, b) => (b.accuracy ?? -(b.rmse ?? Infinity)) - (a.accuracy ?? -(a.rmse ?? Infinity)));
        const winnerId = winners[0]?.id;
        return <div className="route-panel experiment-study" key={group.id}>
          <div className="training-panel-heading"><div><h2>{group.name}</h2><p>{group.dataset} · {group.optimizer.toUpperCase()} · {group.epochs} épocas por prueba · {new Date(group.created_at).toLocaleString()}</p></div><div className="experiment-actions"><span className={`job-status ${group.status === "completed" ? "completed" : "running"}`}>{group.status === "completed" ? "Finalizado" : "En ejecución"}</span><button className="secondary-action" onClick={() => removeGroup(group.id)}><Trash2 size={14}/> Eliminar</button></div></div>
          <div className="training-progress-track"><div style={{width: (done / group.runs.length * 100) + "%"}}/></div>
          <div className="training-progress-label"><span>{done} de {group.runs.length} pruebas terminadas</span><span>{Math.round(done / group.runs.length * 100)}%</span></div>
          <div className="experiment-table-wrap"><table className="experiment-comparison"><thead><tr><th>Prueba</th><th>Arquitectura</th><th>Activación</th><th>LR</th><th>Estado</th><th>Loss</th><th>Accuracy / RMSE</th><th>Modelo</th></tr></thead><tbody>
            {group.runs.map((run, index) => <tr key={run.id} className={run.id === winnerId && group.status === "completed" ? "experiment-winner" : ""}>
              <td>{run.id === winnerId && group.status === "completed" ? <Trophy size={13}/> : null} #{index + 1}</td>
              <td>[{run.hidden_layers.join(", ")}]</td><td>{run.activation}</td><td>{run.learning_rate}</td>
              <td><span className={`job-status ${run.status}`}>{labelStatus(run.status)}</span>{(run.status === "running" || run.status === "queued") && <small className="experiment-progress-text">{run.progress}% · época {run.epoch}/{group.epochs}</small>}{run.error && <small className="training-error">{run.error}</small>}</td>
              <td>{run.loss ?? "—"}</td><td>{run.accuracy != null ? run.accuracy + "%" : run.rmse != null ? "RMSE " + run.rmse : "—"}</td>
              <td>{run.model_id ? <Link to={`/models/${run.model_id}`}>Abrir modelo</Link> : "—"}</td>
            </tr>)}
          </tbody></table></div>
          {group.status === "completed" && winners[0] && <div className="experiment-best"><Trophy size={16}/><div><b>Mejor configuración</b><span>[{winners[0].hidden_layers.join(", ")}] · {winners[0].activation} · LR {winners[0].learning_rate} · {winners[0].accuracy != null ? winners[0].accuracy + "% accuracy" : "RMSE " + winners[0].rmse}</span></div>{winners[0].model_id && <Link className="open-trained-model" to={`/models/${winners[0].model_id}`}>Abrir ganadora</Link>}</div>}
        </div>;
      })}
    <div className="training-footnote"><RefreshCw size={13}/> Las ejecuciones usan PyTorch real. El historial y la cola se conservan localmente; los pesos de cada modelo completado se guardan en la biblioteca de NeuralForge.</div>
  </section>;
}
