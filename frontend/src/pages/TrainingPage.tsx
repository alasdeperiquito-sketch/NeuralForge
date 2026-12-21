import { useEffect, useMemo, useState } from "react";
import { Activity, BrainCircuit, Cpu, Gauge, Play, RefreshCw, Layers3, Zap } from "lucide-react";
import { Link } from "react-router-dom";

const API = "https://neuralforge-api-qtzm.onrender.com";

type NetworkSnapshot = {
  layer_sizes: number[];
  activations: number[][];
  connections: Array<Array<{ from: number; to: number; weight: number }>>;
};
type Job = {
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

function NetworkVisualizer({ network, epoch }: { network: NetworkSnapshot | null; epoch: number }) {
  const layout = useMemo(() => {
    if (!network) return null;
    const width = 780;
    const height = 330;
    const left = 62;
    const right = 62;
    const top = 42;
    const bottom = 38;
    const positions = network.layer_sizes.map((count, layer) => {
      const x = network.layer_sizes.length === 1
        ? width / 2
        : left + (width - left - right) * layer / (network.layer_sizes.length - 1);
      return Array.from({ length: count }, (_, index) => ({
        x,
        y: top + (height - top - bottom) * (index + 0.5) / count,
      }));
    });
    const allWeights = network.connections.flatMap(layer => layer.map(edge => Math.abs(edge.weight)));
    const maxWeight = Math.max(0.001, ...allWeights);
    return { width, height, positions, maxWeight };
  }, [network]);

  if (!network || !layout) {
    return <div className="network-empty"><BrainCircuit size={34}/><b>La red aparecerá al comenzar el entrenamiento</b><span>Las conexiones y activaciones se actualizarán en cada época.</span></div>;
  }

  return (
    <div className="network-visual-wrap">
      <div className="network-visual-meta"><span><i className="network-dot purple"/> Peso positivo</span><span><i className="network-dot blue"/> Peso negativo</span><span>Época {epoch}</span></div>
      <svg className="network-svg" viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label="Visualización de las neuronas y conexiones de la red">
        {network.connections.map((edges, layerIndex) => edges.map((edge, index) => {
          const from = layout.positions[layerIndex]?.[edge.from];
          const to = layout.positions[layerIndex + 1]?.[edge.to];
          if (!from || !to) return null;
          const strength = Math.abs(edge.weight) / layout.maxWeight;
          return <line key={`${layerIndex}-${index}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y}
            stroke={edge.weight >= 0 ? "#a78bfa" : "#60a5fa"}
            strokeWidth={0.5 + strength * 1.7} opacity={0.12 + strength * 0.62}>
            <title>{`Peso: ${edge.weight}`}</title>
          </line>;
        }))}
        {layout.positions.map((nodes, layerIndex) => nodes.map((point, nodeIndex) => {
          const activation = network.activations[layerIndex]?.[nodeIndex] ?? 0;
          const intensity = Math.min(1, Math.abs(activation));
          return <g key={`${layerIndex}-${nodeIndex}`}>
            <circle cx={point.x} cy={point.y} r="9" fill={layerIndex === 0 ? "#2563eb" : layerIndex === nodes.length - 1 ? "#0f9f83" : "#7c3aed"} opacity={0.25 + intensity * 0.7}/>
            <circle cx={point.x} cy={point.y} r="4" fill="#e9ddff"/>
            <title>{`Capa ${layerIndex + 1}, neurona ${nodeIndex + 1}, activación ${activation.toFixed(4)}`}</title>
          </g>;
        }))}
        {layout.positions.map((nodes, index) => <text key={index} x={nodes[0]?.x ?? 0} y="22" textAnchor="middle" fill="#aaa3bd" fontSize="11">
          {index === 0 ? "ENTRADA" : index === layout.positions.length - 1 ? "SALIDA" : `CAPA ${index}`}
        </text>)}
      </svg>
      <div className="network-layer-labels">{network.layer_sizes.map((size, index) => <span key={index}>{size} neuronas</span>)}</div>
    </div>
  );
}

export default function TrainingPage() {
  const [name, setName] = useState("Mi primera red");
  const [dataset, setDataset] = useState("xor");
  const [hiddenLayers, setHiddenLayers] = useState("16, 16");
  const [activation, setActivation] = useState("relu");
  const [optimizer, setOptimizer] = useState("adam");
  const [epochs, setEpochs] = useState(40);
  const [learningRate, setLearningRate] = useState("0.01");
  const [inputFeatures, setInputFeatures] = useState(2);
  const [outputFeatures, setOutputFeatures] = useState(2);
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
      setMessage("No se pudo conectar con el motor. Inténtalo de nuevo en unos segundos.");
    }
  }
  useEffect(() => { checkEngine(); }, []);

  useEffect(() => {
    if (!job || !["queued", "running"].includes(job.status)) return;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(`${API}/api/training/custom-runs/${job.id}`);
        if (!response.ok) throw new Error("No se pudo consultar la ejecución");
        const updated: Job = await response.json();
        setJob(updated);
        if (updated.status === "completed") setMessage("¡Entrenamiento completado y modelo guardado!");
        if (updated.status === "failed") setMessage(updated.error || "El entrenamiento ha fallado.");
      } catch {
        setMessage("Se perdió la conexión al consultar el progreso.");
      }
    }, 850);
    return () => window.clearInterval(timer);
  }, [job?.id, job?.status]);

  async function startTraining() {
    const layers = hiddenLayers.split(",").map(value => Number(value.trim()));
    if (layers.length < 1 || layers.length > 4 || layers.some(value => !Number.isInteger(value) || value < 2 || value > 64)) {
      setMessage("Indica entre 1 y 4 capas, con 2–64 neuronas cada una. Ejemplo: 32, 16.");
      return;
    }
    const rate = Number(learningRate);
    if (!Number.isFinite(rate) || rate < 0.0001 || rate > 0.1) {
      setMessage("La tasa de aprendizaje debe estar entre 0.0001 y 0.1.");
      return;
    }
    setBusy(true);
    setJob(null);
    setMessage("Preparando tu red neuronal…");
    try {
      const response = await fetch(`${API}/api/training/custom-runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, dataset, hidden_layers: layers, activation, optimizer, epochs, learning_rate: rate, input_features: inputFeatures, output_features: outputFeatures }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo iniciar el entrenamiento");
      setJob(data);
      setMessage("Red creada. Enviando los primeros datos al motor PyTorch…");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Error de conexión");
    } finally {
      setBusy(false);
    }
  }

  const active = job?.status === "queued" || job?.status === "running";
  const statusLabel = job?.status === "completed" ? "Completado" : job?.status === "failed" ? "Error" : job?.status === "running" ? "Entrenando" : job?.status === "queued" ? "En cola" : "En espera";
  const layerCount = hiddenLayers.split(",").filter(value => value.trim()).length;

  return (
    <section className="route-page training-route">
      <div className="page-kicker">NEURALFORGE / CUSTOM NEURAL NETWORKS</div>
      <h1>Constructor de redes neuronales</h1>
      <p className="page-lead">Configura entradas, capas ocultas y salidas; entrena con PyTorch y observa cómo aprende neurona a neurona.</p>

      <div className="metric-grid">
        <article className="metric-card"><Activity/><span>Estado</span><strong>{statusLabel}</strong><small>{job ? `Época ${job.epoch} de ${job.epochs}` : "Sin ejecuciones"}</small></article>
        <article className="metric-card"><Cpu/><span>Framework</span><strong>{apiState === "online" ? "PyTorch" : apiState === "checking" ? "Conectando…" : "Desconectado"}</strong><small>Procesamiento en CPU</small></article>
        <article className="metric-card"><Layers3/><span>Capas ocultas</span><strong>{layerCount}</strong><small>Configurables · 2–64 neuronas</small></article>
        <article className="metric-card"><Gauge/><span>Loss actual</span><strong>{job?.loss ?? "—"}</strong><small>{job?.accuracy != null ? `Accuracy ${job.accuracy}%` : job?.rmse != null ? `RMSE ${job.rmse}` : "Esperando datos"}</small></article>
      </div>

      <div className="custom-builder-grid">
        <div className="route-panel custom-builder">
          <div className="training-panel-heading"><div><h2><BrainCircuit size={16}/> Diseña tu arquitectura</h2><p>Personaliza las capas y el proceso de aprendizaje.</p></div><span className={`engine-pill ${apiState}`}><i/> {apiState === "online" ? "API conectada" : apiState === "checking" ? "Conectando" : "API desconectada"}</span></div>
          <label htmlFor="model-name">Nombre del modelo</label>
          <input id="model-name" value={name} onChange={event => setName(event.target.value)} maxLength={80}/>
          <label htmlFor="training-dataset">Dataset de entrenamiento</label>
          <select id="training-dataset" value={dataset} onChange={event => { const next = event.target.value; setDataset(next); if (next !== "regression" && outputFeatures < 2) setOutputFeatures(2); }}>
            <option value="xor">XOR · Patrones lógicos</option>
            <option value="circles">Círculos · Clasificación espacial</option>
            <option value="spiral">Espirales · Patrones complejos</option>
            <option value="regression">Regresión · Predicción de valores</option>
          </select>
          <div className="builder-two-columns">
            <div><label htmlFor="input-features">Neuronas de entrada</label><input id="input-features" type="number" min="1" max="16" value={inputFeatures} onChange={event => setInputFeatures(Math.max(1, Math.min(16, Number(event.target.value))))} disabled={!!active}/><small className="builder-hint">1–16 características</small></div>
            <div><label htmlFor="output-features">{dataset === "regression" ? "Neuronas de salida" : "Clases de salida"}</label><input id="output-features" type="number" min={dataset === "regression" ? 1 : 2} max="10" value={outputFeatures} onChange={event => setOutputFeatures(Math.max(dataset === "regression" ? 1 : 2, Math.min(10, Number(event.target.value))))} disabled={!!active}/><small className="builder-hint">{dataset === "regression" ? "1–10 valores" : "2–10 clases"}</small></div>
          </div>
          <label htmlFor="hidden-layers">Capas ocultas (neuronas por capa)</label>
          <input id="hidden-layers" value={hiddenLayers} onChange={event => setHiddenLayers(event.target.value)} placeholder="32, 16, 8"/>
          <small className="builder-hint">Ejemplo: 32, 16, 8 crea tres capas ocultas con esas cantidades de neuronas.</small>
          <div className="builder-two-columns">
            <div><label htmlFor="activation">Activación</label><select id="activation" value={activation} onChange={event => setActivation(event.target.value)}><option value="relu">ReLU</option><option value="tanh">Tanh</option><option value="sigmoid">Sigmoid</option><option value="leaky_relu">Leaky ReLU</option></select></div>
            <div><label htmlFor="optimizer">Optimizador</label><select id="optimizer" value={optimizer} onChange={event => setOptimizer(event.target.value)}><option value="adam">Adam</option><option value="sgd">SGD</option></select></div>
          </div>
          <label htmlFor="epochs">Épocas: {epochs}</label>
          <input id="epochs" type="range" min="1" max="200" value={epochs} onChange={event => setEpochs(Number(event.target.value))} disabled={!!active}/>
          <div className="training-range-labels"><span>1</span><span>200</span></div>
          <label htmlFor="learning-rate">Tasa de aprendizaje</label>
          <input id="learning-rate" type="number" min="0.0001" max="0.1" step="0.0001" value={learningRate} onChange={event => setLearningRate(event.target.value)} disabled={!!active}/>
          <button className="primary-action" onClick={startTraining} disabled={busy || !!active || apiState !== "online" || !name.trim()}><Play size={15}/>{busy ? "Creando…" : active ? "Entrenamiento en curso" : "Crear y entrenar red"}</button>
          <p className="training-message" role="status">{message}</p>
        </div>

        <div className="route-panel network-panel">
          <div className="training-panel-heading"><div><h2><Zap size={16}/> Visualización neuronal en directo</h2><p>Pesos y activaciones reales de tu red.</p></div><span className="live-indicator"><i/> LIVE</span></div>
          <NetworkVisualizer network={job?.network ?? null} epoch={job?.epoch ?? 0}/>
          <div className="network-legend"><span>Las líneas cambian según los pesos aprendidos.</span><span>Los nodos muestran la activación.</span></div>
        </div>
      </div>

      {job && <div className="route-panel training-results">
        <div className="training-panel-heading"><div><h2>Monitor de entrenamiento</h2><p className="training-job-id">ID: {job.id.slice(0, 8)} · {job.dataset}</p></div><span className={`job-status ${job.status}`}>{statusLabel}</span></div>
        <div className="training-progress-track"><div style={{ width: `${job.progress}%` }}/></div>
        <div className="training-progress-label"><span>{job.progress}% completado</span><span>{job.epoch}/{job.epochs} épocas</span></div>
        <div className="training-result-grid"><div><small>Loss</small><strong>{job.loss ?? "—"}</strong></div><div><small>{job.accuracy != null ? "Accuracy" : "RMSE"}</small><strong>{job.accuracy != null ? `${job.accuracy}%` : job.rmse ?? "—"}</strong></div><div><small>Dispositivo</small><strong>CPU</strong></div></div>
        {job.status === "failed" && <p className="training-error">{job.error}</p>}
        {job.status === "completed" && job.model_id && <Link className="open-trained-model" to={`/models/${job.model_id}`}><BrainCircuit size={15}/> Abrir y probar modelo</Link>}
      </div>}
      <div className="training-footnote"><RefreshCw size={13}/> PyTorch · Redes MLP configurables · Dataset sintético controlado · Sin ejecución de código arbitrario.</div>
    </section>
  );
}
