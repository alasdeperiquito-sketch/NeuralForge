import { useEffect, useState } from "react";
import { ArrowLeft, BrainCircuit, FlaskConical, Play } from "lucide-react";
import { Link, useParams } from "react-router-dom";

const API = "https://neuralforge-api-qtzm.onrender.com";

type ModelInfo = {
  id: string;
  name: string;
  model_type: string;
  architecture: {
    layers?: number[] | Array<{type:string;in_features?:number;out_features?:number}>;
    hidden_layers?: number[];
    activation?: string;
    dataset?: string;
    task?: string;
    class_labels?: string[];
  };
  metrics: { epochs?: number; loss?: number; accuracy?: number | null; rmse?: number | null };
  created_at: string;
};
type Prediction = {
  task?: string;
  predicted_class?: string;
  predicted_value?: number;
  probabilities?: Array<{label:string;probability:number}>;
  input: {x:number;y:number};
};

const datasetNames: Record<string,string> = {
  xor:"XOR · Patrones lógicos",
  circles:"Círculos · Clasificación espacial",
  spiral:"Espirales · Patrones complejos",
  regression:"Regresión · Predicción de valores",
  "synthetic-circles":"Círculos · Demo",
};

export default function ModelPlaygroundPage() {
  const { modelId = "" } = useParams();
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [x, setX] = useState("0.2");
  const [y, setY] = useState("0.2");
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`${API}/api/models/${modelId}`)
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || "No se encontró el modelo.");
        if (!cancelled) setModel(data);
      })
      .catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : "Error de conexión."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [modelId]);

  async function runPrediction(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setPrediction(null);
    try {
      const response = await fetch(`${API}/api/models/${modelId}/predict`, {
        method: "POST",
        headers: {"Content-Type":"application/json"},
        body: JSON.stringify({x:Number(x),y:Number(y)}),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo realizar la predicción.");
      setPrediction(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error de conexión.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <section className="route-page"><p className="page-lead">Cargando modelo…</p></section>;
  if (!model) return <section className="route-page"><Link className="models-back" to="/models"><ArrowLeft size={14}/> Volver a modelos</Link><div className="models-error"><b>No se pudo abrir el modelo</b><p>{error}</p></div></section>;

  const layerSizes = Array.isArray(model.architecture.layers) && model.architecture.layers.length && typeof model.architecture.layers[0] === "number"
    ? model.architecture.layers as number[]
    : [2, ...(model.architecture.hidden_layers ?? [32,32]), 2];
  const task = model.architecture.task ?? "classification";
  const dataset = datasetNames[model.architecture.dataset ?? "synthetic-circles"] ?? model.architecture.dataset ?? "Dataset";
  const isRegression = task === "regression";

  return (
    <section className="route-page playground-page">
      <Link className="models-back" to="/models"><ArrowLeft size={14}/> Biblioteca de modelos</Link>
      <div className="page-kicker">NEURALFORGE / MODEL PLAYGROUND</div>
      <div className="playground-title"><div><h1>{model.name}</h1><p className="page-lead">Laboratorio de inferencia · PyTorch</p></div><span className="playground-ready">Modelo cargado</span></div>
      <div className="metric-grid">
        <article className="metric-card"><BrainCircuit/><span>Arquitectura</span><strong>MLP</strong><small>{layerSizes.join(" → ")}</small></article>
        <article className="metric-card"><FlaskConical/><span>{isRegression ? "RMSE" : "Precisión"}</span><strong>{isRegression ? model.metrics.rmse ?? "—" : model.metrics.accuracy != null ? `${model.metrics.accuracy}%` : "—"}</strong><small>{model.metrics.epochs ?? "—"} épocas</small></article>
        <article className="metric-card"><span>Loss final</span><strong>{model.metrics.loss ?? "—"}</strong><small>{dataset}</small></article>
      </div>
      <div className="playground-grid">
        <form className="route-panel playground-form" onSubmit={runPrediction}>
          <h2>Probar el modelo</h2>
          <p>Introduce dos valores de entrada. El modelo calculará su predicción usando los pesos aprendidos.</p>
          <label htmlFor="point-x">Entrada X</label>
          <input id="point-x" type="number" min="-1" max="1" step="0.01" value={x} onChange={event=>setX(event.target.value)} required/>
          <label htmlFor="point-y">Entrada Y</label>
          <input id="point-y" type="number" min="-1" max="1" step="0.01" value={y} onChange={event=>setY(event.target.value)} required/>
          <small className="playground-hint">Rango permitido: −1 a 1</small>
          <button className="primary-action" type="submit" disabled={busy}><Play size={14}/>{busy ? "Calculando…" : "Ejecutar predicción"}</button>
          {error && <p className="training-error" role="alert">{error}</p>}
        </form>
        <div className="route-panel prediction-panel">
          <h2>Resultado de inferencia</h2>
          {!prediction ? <div className="prediction-empty"><FlaskConical size={30}/><p>Introduce los valores y ejecuta una predicción.</p></div> : isRegression ? <>
            <span className="prediction-caption">VALOR PREDICHO</span>
            <strong className="prediction-inside">{prediction.predicted_value ?? "—"}</strong>
            <p className="prediction-coordinates">Entrada ({prediction.input.x}, {prediction.input.y})</p>
          </> : <>
            <span className="prediction-caption">CLASE PREDICHA</span>
            <strong className="prediction-inside">{prediction.predicted_class}</strong>
            <p className="prediction-coordinates">Entrada ({prediction.input.x}, {prediction.input.y})</p>
            <div className="probability-list">{(prediction.probabilities ?? []).map(item=><div key={item.label}><div><span>{item.label}</span><b>{item.probability}%</b></div><div className="probability-track"><i style={{width:`${item.probability}%`}}/></div></div>)}</div>
          </>}
        </div>
      </div>
      <p className="models-note">La predicción utiliza los pesos guardados del modelo; no es una simulación ni una respuesta fija.</p>
    </section>
  );
}
