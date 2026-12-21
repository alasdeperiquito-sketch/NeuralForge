import { useCallback, useMemo, useState } from "react";
import ReactFlow, {
  addEdge, Background, Controls, MiniMap, Handle, Position,
  useEdgesState, useNodesState, type Connection, type Edge, type Node, type NodeProps
} from "reactflow";
import "reactflow/dist/style.css";
import { Activity, BrainCircuit, Database, Layers3, Play, Plus, Trash2 } from "lucide-react";

type PipelineData = { label: string; detail: string; kind: string };
function PipelineNode({ data, selected }: NodeProps<PipelineData>) {
  const Icon = data.kind === "dataset" ? Database : data.kind === "transform" ? Layers3 : data.kind === "model" ? BrainCircuit : data.kind === "train" ? Play : Activity;
  return (
    <div className={`pipeline-node pipeline-${data.kind} ${selected ? "is-selected" : ""}`}>
      <Handle type="target" position={Position.Top} />
      <div className="pipeline-node-icon"><Icon size={17}/></div>
      <div className="pipeline-node-copy"><b>{data.label}</b><small>{data.detail}</small></div>
      <span className="pipeline-node-dot"/>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const initialNodes: Node<PipelineData>[] = [
  { id: "dataset", type: "pipeline", position: { x: 90, y: 35 }, data: { label: "Dataset", detail: "MNIST · 70 MB", kind: "dataset" } },
  { id: "transform", type: "pipeline", position: { x: 90, y: 175 }, data: { label: "Transform", detail: "Normalize · Resize", kind: "transform" } },
  { id: "model", type: "pipeline", position: { x: 90, y: 315 }, data: { label: "Modelo CNN", detail: "784 → 256 → 10", kind: "model" } },
  { id: "train", type: "pipeline", position: { x: 90, y: 455 }, data: { label: "Entrenamiento", detail: "20 épocas · LR 0.001", kind: "train" } },
  { id: "metrics", type: "pipeline", position: { x: 90, y: 595 }, data: { label: "Métricas", detail: "Loss · Accuracy", kind: "metrics" } }
];
const initialEdges: Edge[] = [
  { id: "e1", source: "dataset", target: "transform", animated: true },
  { id: "e2", source: "transform", target: "model", animated: true },
  { id: "e3", source: "model", target: "train", animated: true },
  { id: "e4", source: "train", target: "metrics", animated: true }
];

export default function NodesPage() {
  const [nodes, setNodes, onNodesChange] = useNodesState<PipelineData>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [nextId, setNextId] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const nodeTypes = useMemo(() => ({ pipeline: PipelineNode }), []);
  const onConnect = useCallback((connection: Connection) => setEdges(current => addEdge({ ...connection, animated: true }, current)), [setEdges]);

  const addNode = (kind: string) => {
    const labels: Record<string, [string, string]> = {
      dataset: ["Dataset", "Nuevo conjunto de datos"],
      transform: ["Transform", "Preprocesamiento"],
      model: ["Modelo", "Red neuronal"],
      train: ["Entrenamiento", "Configurar épocas y LR"],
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

  const reset = () => { setNodes(initialNodes); setEdges(initialEdges); setSelectedId(null); setNextId(1); };

  return (
    <section className="route-page nodes-route">
      <div className="page-kicker">NEURALFORGE / VISUAL BUILDER</div>
      <h1>Editor de nodos</h1>
      <p className="page-lead">Construye pipelines arrastrando bloques y conectando sus puertos.</p>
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
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, node) => setSelectedId(node.id)}
            onPaneClick={() => setSelectedId(null)}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.25}
            maxZoom={1.6}
            deleteKeyCode={["Backspace", "Delete"]}
          >
            <Background color="#343247" gap={20} size={1}/>
            <Controls/>
            <MiniMap nodeColor={node => node.data.kind === "dataset" ? "#5798d7" : node.data.kind === "model" ? "#9c76df" : "#6b6b9b"} maskColor="rgba(8,8,15,.72)"/>
          </ReactFlow>
        </div>
        <div className="node-workspace-footer"><span>Arrastra los nodos · Conecta desde el punto inferior al superior</span><span>{selectedId ? "Nodo seleccionado" : "Selecciona un nodo para eliminarlo"}</span></div>
      </div>
      <div className="route-panel"><h2>Acerca del pipeline</h2><p>El editor visual ya permite mover, añadir, seleccionar y conectar bloques. La ejecución del flujo y el entrenamiento se conectarán al motor Python en una siguiente fase.</p></div>
    </section>
  );
}
