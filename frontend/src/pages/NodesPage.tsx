import { useCallback, useMemo, useState } from "react";
import ReactFlow, { addEdge, Background, Controls, MiniMap, Handle, Position, useEdgesState, useNodesState, type Connection, type Edge, type Node, type NodeProps } from "reactflow";
import "reactflow/dist/style.css";
import { Activity, BrainCircuit, Database, Layers3, Play, Plus, Trash2, CheckCircle2, AlertCircle } from "lucide-react";
import { useTraining } from "../training/TrainingContext";

const API = "https://neuralforge-api-qtzm.onrender.com";
type PipelineData = { label: string; detail: string; kind: string };
const stages = ["dataset", "transform", "model", "train", "metrics"] as const;

function PipelineNode({ data, selected }: NodeProps<PipelineData>) {
  const Icon = data.kind === "dataset" ? Database : data.kind === "transform" ? Layers3 : data.kind === "model" ? BrainCircuit : data.kind === "train" ? Play : Activity;
  return <div className={`pipeline-node pipeline-${data.kind} ${selected ? "is-selected" : ""}`}>
    <Handle type="target" position={Position.Top}/>
    <div className="pipeline-node-icon"><Icon size={17}/></div>
    <div className="pipeline-node-copy"><b>{data.label}</b><small>{data.detail}</small></div>
    <span className="pipeline-node-dot"/><Handle type="source" position={Position.Bottom}/>
  </div>;
}
const initialNodes: Node<PipelineData>[] = [
  { id: "dataset", type: "pipeline", position: { x: 90, y: 35 }, data: { label: "Dataset", detail: "Sintético · 1.200 muestras", kind: "dataset" } },
  { id: "transform", type: "pipeline", position: { x: 90, y: 175 }, data: { label: "Transform", detail: "Preparación de datos", kind: "transform" } },
  { id: "model", type: "pipeline", position: { x: 90, y: 315 }, data: { label: "Modelo MLP", detail: "2 → 16 → 16 → 2", kind: "model" } },
  { id: "train", type: "pipeline", position: { x: 90, y: 455 }, data: { label: "Entrenamiento", detail: "40 épocas · Adam", kind: "train" } },
  { id: "metrics", type: "pipeline", position: { x: 90, y: 595 }, data: { label: "Métricas", detail: "Loss · Accuracy", kind: "metrics" } }
];
const initialEdges: Edge[] = [
  { id: "e1", source: "dataset", target: "transform", animated: true },
  { id: "e2", source: "transform", target: "model", animated: true },
  { id: "e3", source: "model", target: "train", animated: true },
  { id: "e4", source: "train", target: "metrics", animated: true }
];
function hasPath(from: string, to: string, edges: Edge[]) {
  const visited = new Set<string>();
  const queue = [from];
  while (queue.length) {
    const current = queue.shift()!;
    if (current === to) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    edges.filter(edge => edge.source === current).forEach(edge => queue.push(edge.target));
  }
  return false;
}

export default function NodesPage() {
  const [nodes, setNodes, onNodesChange] = useNodesState<PipelineData>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [nextId, setNextId] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dataset, setDataset] = useState("xor");
  const [epochs, setEpochs] = useState(40);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { job, setJob } = useTraining();
  const nodeTypes = useMemo(() => ({ pipeline: PipelineNode }), []);
  const onConnect = useCallback((connection: Connection) => setEdges(current => addEdge({ ...connection, animated: true }, current)), [setEdges]);

  const addNode = (kind: string) => {
    const labels: Record<string, [string, string]> = {
      dataset: ["Dataset", "Conjunto de datos"], transform: ["Transform", "Preprocesamiento"],
      model: ["Modelo MLP", "Red neuronal"], train: ["Entrenamiento", "Configurar entrenamiento"],
      metrics: ["Métricas", "Evaluación del modelo"]
    };
    const [label, detail] = labels[kind];
    const id = `node-${nextId}`;
    setNodes(current => [...current, { id, type: "pipeline", position: { x: 360 + (nextId % 3) * 35, y: 50 + Math.floor(nextId / 3) * 125 }, data: { label, detail, kind } }]);
    setNextId(value => value + 1);
    setSelectedId(id);
  };
  const removeSelected = () => {
    if (!selectedId) return;
    setNodes(current => current.filter(node => node.id !== selectedId));
    setEdges(current => current.filter(edge => edge.source !== selectedId && edge.target !== selectedId));
    setSelectedId(null);
  };
  const reset = () => { setNodes(initialNodes); setEdges(initialEdges); setSelectedId(null); setNextId(1); setMessage(""); };

  async function runPipeline() {
    const stageNodes = stages.map(kind => nodes.find(node => node.data.kind === kind));
    if (stageNodes.some(node => !node)) {
      setMessage("Falta al menos un nodo de cada tipo: Dataset, Transform, Modelo, Entrenamiento y Métricas.");
      return;
    }
    const ids = stageNodes.map(node => node!.id);
    if (!ids.slice(0, -1).every((id, index) => hasPath(id, ids[index + 1], edges))) {
      setMessage("El flujo no está conectado en orden. Conecta Dataset → Transform → Modelo → Entrenamiento → Métricas.");
      return;
    }
    if (job && ["queued", "running"].includes(job.status)) {
      setMessage("Ya hay un entrenamiento en curso. Espera a que termine antes de ejecutar otro pipeline.");
      return;
    }
    setBusy(true);
    setMessage("Enviando el pipeline al motor PyTorch…");
    try {
      const response = await fetch(`${API}/api/training/custom-runs`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Pipeline visual NeuralForge", dataset, hidden_layers: [16, 16], activation: "relu", optimizer: "adam", epochs, learning_rate: 0.01, input_features: 2, output_features: 2 })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo ejecutar el pipeline.");
      setJob(data);
      setMessage("Pipeline enviado. El motor PyTorch está entrenando el modelo.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Error de conexión con el motor.");
    } finally { setBusy(false); }
  }
  const active = job?.status === "queued" || job?.status === "running";
  const statusText = job?.status === "completed" ? "Completado" : job?.status === "failed" ? "Error" : active ? "Ejecutando" : "En espera";

  return <section className="route-page nodes-route">
    <div className="page-kicker">NEURALFORGE / VISUAL BUILDER</div>
    <h1>Editor de nodos</h1>
    <p className="page-lead">Construye pipelines conectando bloques y ejecútalos con el motor PyTorch.</p>
    <div className="node-workspace real-node-workspace">
      <div className="node-toolbar">
        <span>Pipeline · {nodes.length} nodos · {edges.length} conexiones</span>
        <div className="node-toolbar-actions">
          <select aria-label="Tipo de nodo" id="new-node-kind" defaultValue="dataset">
            <option value="dataset">Dataset</option><option value="transform">Transform</option><option value="model">Modelo</option><option value="train">Entrenamiento</option><option value="metrics">Métricas</option>
          </select>
          <button onClick={() => { const select = document.getElementById("new-node-kind") as HTMLSelectElement | null; addNode(select?.value ?? "dataset"); }}><Plus size={13}/> Añadir nodo</button>
          <button className="node-reset" onClick={reset}>Restablecer</button>
          <button className="node-delete" onClick={removeSelected} disabled={!selectedId}><Trash2 size={13}/> Eliminar</button>
        </div>
      </div>
      <div className="react-flow-canvas">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
          onConnect={onConnect} onNodeClick={(_, node) => setSelectedId(node.id)} onPaneClick={() => setSelectedId(null)}
          fitView fitViewOptions={{ padding: 0.2 }} minZoom={0.25} maxZoom={1.6} deleteKeyCode={["Backspace", "Delete"]}>
          <Background color="#343247" gap={20} size={1}/><Controls/>
          <MiniMap nodeColor={node => node.data.kind === "dataset" ? "#5798d7" : node.data.kind === "model" ? "#9c76df" : "#6b6b9b"} maskColor="rgba(8,8,15,.72)"/>
        </ReactFlow>
      </div>
      <div className="node-workspace-footer"><span>Arrastra los nodos · Conecta desde el punto inferior al superior</span><span>{selectedId ? "Nodo seleccionado" : "Selecciona un nodo para eliminarlo"}</span></div>
    </div>

    <div className="route-panel pipeline-run-panel">
      <div className="training-panel-heading"><div><h2><Play size={16}/> Ejecutar pipeline</h2><p>El flujo validado inicia un entrenamiento real en PyTorch y guarda el modelo en la biblioteca.</p></div><span className={`job-status ${job?.status ?? "queued"}`}>{statusText}</span></div>
      <div className="builder-two-columns">
        <div><label htmlFor="pipeline-dataset">Dataset de prueba</label><select id="pipeline-dataset" value={dataset} onChange={event => setDataset(event.target.value)} disabled={active}><option value="xor">XOR</option><option value="circles">Círculos</option><option value="spiral">Espirales</option></select></div>
        <div><label htmlFor="pipeline-epochs">Épocas: {epochs}</label><input id="pipeline-epochs" type="range" min="1" max="200" value={epochs} onChange={event => setEpochs(Number(event.target.value))} disabled={active}/></div>
      </div>
      <button className="primary-action" onClick={runPipeline} disabled={busy || active}><Play size={15}/>{busy ? "Iniciando…" : active ? "Entrenamiento en curso" : "Validar y ejecutar"}</button>
      {job && <div className="training-progress-track"><div style={{ width: `${job.progress}%` }}/></div>}
      {job && <p className="builder-hint">Época {job.epoch}/{job.epochs} · Loss {job.loss ?? "—"} · {job.accuracy != null ? `Accuracy ${job.accuracy}%` : "Calculando métricas"}</p>}
      {message && <p className="training-message" role="status">{message}</p>}
      {job?.status === "completed" && job.model_id && <p className="training-message"><CheckCircle2 size={15}/> Modelo guardado. Ya puedes abrirlo en <a href={`/models/${job.model_id}`}>Model Playground</a>.</p>}
      {job?.status === "failed" && <p className="training-message"><AlertCircle size={15}/> {job.error ?? "El entrenamiento ha fallado."}</p>}
    </div>
    <div className="route-panel"><h2>Qué ejecuta esta primera versión</h2><p>Comprueba que existe una ruta conectada entre los cinco tipos de nodo y lanza un MLP real con el dataset sintético elegido. La transformación visual se valida como etapa del flujo; las operaciones configurables de cada nodo y el uso de datasets propios se incorporarán después.</p></div>
  </section>;
}
