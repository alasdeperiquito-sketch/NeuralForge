import { apiFetch } from "../lib/api";
import { useEffect, useState } from "react";
import { BookOpen, BrainCircuit, FileText, Play, Sparkles, WandSparkles } from "lucide-react";

const API = "https://neuralforge-api-qtzm.onrender.com";
type Job = { id: string; model_id?: string; name: string; status: string; epoch: number; epochs: number; progress: number; loss: number | null; validation_loss: number | null; vocab_size?: number; error?: string; started_at?: string | null };
const field: React.CSSProperties = { width: "100%", background: "#0b0b13", color: "#eee", border: "1px solid #343247", borderRadius: 7, padding: "10px 12px", fontSize: 12 };
const label: React.CSSProperties = { display: "block", color: "#bcb8ce", fontSize: 11, marginBottom: 7 };
function formatEta(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "Calculando…";
  const total = Math.ceil(seconds);
  if (total < 60) return `~${total} s`;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes < 60) return `~${minutes} min ${rest} s`;
  return `~${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
const panel: React.CSSProperties = { background: "#11111c", border: "1px solid #28283a", borderRadius: 10, padding: 18 };

export default function TextLabPage() {
  const [name, setName] = useState("NeuralForge Mini Text");
  const [text, setText] = useState("La inteligencia artificial permite crear sistemas capaces de aprender patrones a partir de ejemplos. Un modelo de lenguaje aprende a predecir qué carácter o palabra puede aparecer después de una secuencia. Para ello necesita datos, una arquitectura y un proceso de entrenamiento. NeuralForge permite experimentar con redes neuronales y estudiar cómo cambia la pérdida durante el aprendizaje. Los modelos pequeños son útiles para comprender los fundamentos de los transformers y la generación de texto.\n\n");
  const [epochs, setEpochs] = useState(30);
  const [blockSize, setBlockSize] = useState(64);
  const [embeddingSize, setEmbeddingSize] = useState(64);
  const [heads, setHeads] = useState(4);
  const [layers, setLayers] = useState(2);
  const [learningRate, setLearningRate] = useState(0.0005);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Añade un texto de entrenamiento o utiliza el ejemplo.");
  const [prompt, setPrompt] = useState("La inteligencia artificial");
  const [generated, setGenerated] = useState("");
  const [generating, setGenerating] = useState(false);
  const [etaClock, setEtaClock] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setEtaClock(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const etaSeconds = (() => {
    if (!job || !job.started_at || job.progress <= 0 || job.progress >= 100 || !["queued", "running"].includes(job.status)) return null;
    const elapsed = Math.max(0, (etaClock - new Date(job.started_at).getTime()) / 1000);
    return elapsed > 0 ? elapsed * (100 - job.progress) / job.progress : null;
  })();

  useEffect(() => {
    let cancelled = false;
    apiFetch(`${API}/api/text/jobs`).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudieron recuperar los entrenamientos.");
      if (!cancelled) {
        const jobs = data as Job[];
        const visibleJob = jobs.find(item => ["queued", "running"].includes(item.status)) ?? jobs[0];
        if (visibleJob) setJob(visibleJob);
      }
    }).catch(error => { if (!cancelled) setMessage(error instanceof Error ? error.message : "Error recuperando trabajos."); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!job || !["queued", "running"].includes(job.status)) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await apiFetch(`${API}/api/text/jobs/${job.id}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || "No se pudo consultar el entrenamiento.");
        if (!cancelled) setJob(data);
      } catch (error) {
        if (!cancelled) setMessage(error instanceof Error ? error.message : "Error consultando el entrenamiento.");
      }
    };
    const timer = window.setInterval(poll, 1200);
    poll();
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [job?.id, job?.status]);

  async function start() {
    if (text.trim().length < blockSize * 5 + 10) { setMessage(`Para un contexto de ${blockSize}, añade al menos ${blockSize * 5 + 10} caracteres para separar entrenamiento y validación.`); return; }
    setBusy(true); setGenerated(""); setMessage("Preparando el Transformer desde cero…");
    try {
      const response = await apiFetch(`${API}/api/text/train`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, text, epochs, block_size: blockSize, embedding_size: embeddingSize, attention_heads: heads, layers, learning_rate: learningRate }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo iniciar el entrenamiento.");
      setJob(data); setMessage("Entrenamiento iniciado en el motor PyTorch.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Error de conexión."); }
    finally { setBusy(false); }
  }

  async function generate() {
    if (!job || job.status !== "completed") return;
    setGenerating(true); setGenerated("");
    try {
      const response = await apiFetch(`${API}/api/text/jobs/${job.id}/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt, max_new_tokens: 160 }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo generar texto.");
      setGenerated(data.text);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Error generando texto."); }
    finally { setGenerating(false); }
  }

  const running = job?.status === "queued" || job?.status === "running";
  return <section className="route-page">
    <div className="page-kicker">NEURALFORGE / LANGUAGE MODELS</div>
    <h1><BookOpen size={25} style={{ verticalAlign: "middle", marginRight: 9, color: "#b99aff" }}/>Text Lab</h1>
    <p className="page-lead">Crea un pequeño modelo de lenguaje desde cero con un Transformer decoder-only, entrena con tu propio texto y prueba la generación.</p>
    <div className="metric-grid">
      <article className="metric-card"><BrainCircuit/><span>Arquitectura</span><strong>Transformer</strong><small>Decoder-only causal</small></article>
      <article className="metric-card"><FileText/><span>Tokenizador</span><strong>Por caracteres</strong><small>Vocabulario creado desde el dataset</small></article>
      <article className="metric-card"><Sparkles/><span>Estado</span><strong>{job?.status === "completed" ? "Completado" : job?.status === "failed" ? "Error" : running ? "Entrenando" : "Preparado"}</strong><small>{job ? `Época ${job.epoch}/${job.epochs}` : "Entrenamiento desde cero"}</small></article>
      <article className="metric-card"><BookOpen/><span>Loss validación</span><strong>{job?.validation_loss ?? "—"}</strong><small>{job?.vocab_size ? `${job.vocab_size} caracteres únicos` : "Se calcula durante el entrenamiento"}</small></article>
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.35fr) minmax(280px,.65fr)", gap: 16, alignItems: "start" }}>
      <div style={panel}>
        <h2 style={{ fontSize: 14, margin: "0 0 7px" }}>1. Dataset de texto</h2>
        <p style={{ color: "#9291a6", fontSize: 11, margin: "0 0 14px" }}>Pega un corpus de texto. Para esta primera versión se entrena un tokenizador de caracteres directamente desde el contenido.</p>
        <label style={label}>Nombre del modelo</label><input style={field} value={name} onChange={e => setName(e.target.value)} maxLength={80}/>
        <label style={{ ...label, marginTop: 13 }}>Texto de entrenamiento ({text.length.toLocaleString("es-ES")} caracteres)</label>
        <textarea style={{ ...field, minHeight: 230, resize: "vertical", lineHeight: 1.55 }} value={text} onChange={e => setText(e.target.value)} disabled={!!running}/>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 8, color: "#77768c", fontSize: 10 }}><span>Mínimo 200 · Máximo 500.000 caracteres</span><span>{new Set(text).size} tokens únicos</span></div>
      </div>
      <div style={{ ...panel, display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 14, margin: 0 }}>2. Transformer Builder</h2>
        <div><label style={label}>Épocas: {epochs}</label><input type="range" min="1" max="200" value={epochs} onChange={e => setEpochs(Number(e.target.value))} style={{ width: "100%" }}/></div>
        <div><label style={label}>Contexto (block size)</label><select style={field} value={blockSize} onChange={e => setBlockSize(Number(e.target.value))}><option value={32}>32 tokens</option><option value={64}>64 tokens</option><option value={96}>96 tokens</option><option value={128}>128 tokens</option></select></div>
        <div><label style={label}>Dimensión de embeddings</label><select style={field} value={embeddingSize} onChange={e => setEmbeddingSize(Number(e.target.value))}><option value={32}>32</option><option value={64}>64</option><option value={96}>96</option><option value={128}>128</option></select></div>
        <div><label style={label}>Cabezas de atención</label><select style={field} value={heads} onChange={e => setHeads(Number(e.target.value))}><option value={1}>1</option><option value={2}>2</option><option value={4}>4</option><option value={8}>8</option></select></div>
        <div><label style={label}>Capas Transformer: {layers}</label><input type="range" min="1" max="4" value={layers} onChange={e => setLayers(Number(e.target.value))} style={{ width: "100%" }}/></div>
        <div><label style={label}>Learning rate</label><input style={field} type="number" min="0.00001" max="0.01" step="0.0001" value={learningRate} onChange={e => setLearningRate(Number(e.target.value))}/></div>
        <button className="primary-button" disabled={busy || !!running} onClick={start} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, border: 0, borderRadius: 7, padding: 12, background: "#6543a3", color: "white", cursor: "pointer", opacity: busy || running ? .55 : 1 }}><Play size={14}/>{busy ? "Iniciando…" : running ? "Entrenando…" : "Entrenar desde cero"}</button>
        <p style={{ color: "#858399", fontSize: 10, lineHeight: 1.5, margin: 0 }}>{message}</p>
      </div>
    </div>
    {job && <div style={{ ...panel, marginTop: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}><h2 style={{ fontSize: 14, margin: 0 }}>3. Monitor de entrenamiento</h2><b style={{ color: "#c5a9ff", fontSize: 12 }}>{job.progress}%</b></div>
      <div style={{ height: 8, background: "#29283a", borderRadius: 20, overflow: "hidden", margin: "12px 0" }}><div style={{ width: `${job.progress}%`, height: "100%", background: "linear-gradient(90deg,#6543a3,#38bdf8)", transition: "width .3s" }}/></div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 22, color: "#a6a2b8", fontSize: 11 }}><span>Época: {job.epoch}/{job.epochs}</span><span>Training loss: {job.loss ?? "—"}</span><span>Validation loss: {job.validation_loss ?? "—"}</span><span>Vocabulario: {job.vocab_size ?? "—"}</span>{etaSeconds !== null && <span>Tiempo restante estimado: {formatEta(etaSeconds)} · se actualiza cada 10 s</span>}</div>
      {job.error && <p style={{ color: "#fb7185", fontSize: 12 }}>{job.error}</p>}
      {job.status === "completed" && job.model_id && <a href={`/models/${job.model_id}`} style={{ display: "inline-block", marginTop: 12, color: "#c5a9ff" }}>Abrir modelo guardado en la biblioteca →</a>}
    </div>}
    <div style={{ ...panel, marginTop: 16 }}>
      <h2 style={{ fontSize: 14, margin: "0 0 7px" }}><WandSparkles size={15} style={{ verticalAlign: "middle", marginRight: 7 }}/>4. Text Playground</h2>
      <p style={{ color: "#9291a6", fontSize: 11 }}>Cuando termine el entrenamiento, introduce un inicio que contenga caracteres del dataset y genera una continuación.</p>
      <label style={label}>Prompt</label><input style={field} value={prompt} onChange={e => setPrompt(e.target.value)} disabled={job?.status !== "completed"}/>
      <button onClick={generate} disabled={job?.status !== "completed" || generating} style={{ marginTop: 10, border: "1px solid #49366e", borderRadius: 7, padding: "9px 13px", color: "#d5c2ff", background: "#28203b", cursor: "pointer", opacity: job?.status !== "completed" || generating ? .5 : 1 }}>{generating ? "Generando…" : "Generar continuación"}</button>
      {generated && <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", background: "#0b0b13", border: "1px solid #343247", borderRadius: 7, padding: 13, color: "#d8d4e5", fontSize: 12, lineHeight: 1.6 }}>{generated}</pre>}
    </div>
    <p style={{ color: "#77768c", fontSize: 10, marginTop: 16 }}>Primera versión experimental: modelo pequeño de caracteres, CPU y jobs en memoria. Los trabajos se pierden si el backend se reinicia; todavía no se guardan en la biblioteca de modelos. No equivale a un LLM moderno ni está pensado para datos sensibles.</p>
  </section>;
}
