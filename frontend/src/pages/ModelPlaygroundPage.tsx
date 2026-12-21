import { useEffect, useState } from "react";
import { ArrowLeft, BrainCircuit, FlaskConical, Play } from "lucide-react";
import { Link, useParams } from "react-router-dom";

const API = "https://neuralforge-api-qtzm.onrender.com";

type ModelInfo = {
  id: string;
  name: string;
  model_type: string;
  architecture: { layers?: Array<{type:string;in_features?:number;out_features?:number}> };
  metrics: { epochs?: number; loss?: number; accuracy?: number };
  created_at: string;
};
type Prediction = {
  predicted_class: string;
  probabilities: Array<{label:string;probability:number}>;
  input: {x:number;y:number};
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

  return (
    <section className="route-page playground-page">
      <Link className="models-back" to="/models"><ArrowLeft size={14}/> Biblioteca de modelos</Link>
      <div className="page-kicker">NEURALFORGE / MODEL PLAYGROUND</div>
      <div className="playground-title"><div><h1>{model.name}</h1><p className="page-lead">Laboratorio de inferencia · PyTorch</p></div><span className="playground-ready">Modelo cargado</span></div>
      <div className="metric-grid">
        <article className="metric-card"><BrainCircuit/><span>Arquitectura</span><strong>MLP</strong><small>2 → 32 → 32 → 2</small></article>
        <article className="metric-card"><FlaskConical/><span>Precisión de entrenamiento</span><strong>{model.metrics.accuracy ?? "—"}%</strong><small>{model.metrics.epochs ?? "—"} épocas</small></article>
        <article className="metric-card"><span>Loss final</span><strong>{model.metrics.loss ?? "—"}</strong><small>Dataset sintético de círculos</small></article>
      </div>
      <div className="playground-grid">
        <form className="route-panel playground-form" onSubmit={runPrediction}>
          <h2>Probar el modelo</h2>
          <p>Introduce un punto 2D. El modelo clasificará si está dentro o fuera del círculo.</p>
          <label htmlFor="point-x">Coordenada X</label>
          <input id="point-x" type="number" min="-1" max="1" step="0.01" value={x} onChange={event=>setX(event.target.value)} required/>
          <label htmlFor="point-y">Coordenada Y</label>
          <input id="point-y" type="number" min="-1" max="1" step="0.01" value={y} onChange={event=>setY(event.target.value)} required/>
          <small className="playground-hint">Rango permitido: −1 a 1</small>
          <button className="primary-action" type="submit" disabled={busy}><Play size={14}/>{busy ? "Calculando…" : "Ejecutar predicción"}</button>
          {error && <p className="training-error" role="alert">{error}</p>}
        </form>
        <div className="route-panel prediction-panel">
          <h2>Resultado de inferencia</h2>
          {!prediction ? <div className="prediction-empty"><FlaskConical size={30}/><p>Introduce las coordenadas y ejecuta una predicción.</p></div> : <>
            <span className="prediction-caption">CLASE PREDICHA</span>
            <strong className={prediction.predicted_class==="Dentro"?"prediction-inside":"prediction-outside"}>{prediction.predicted_class}</strong>
            <p className="prediction-coordinates">Punto ({prediction.input.x}, {prediction.input.y})</p>
            <div className="probability-list">{prediction.probabilities.map(item=><div key={item.label}><div><span>{item.label}</span><b>{item.probability}%</b></div><div className="probability-track"><i style={{width:`${item.probability}%`}}/></div></div>)}</div>
          </>}
        </div>
      </div>
      <p className="models-note">La predicción utiliza los pesos guardados del modelo; no es una simulación ni una respuesta fija.</p>
    </section>
  );
}
