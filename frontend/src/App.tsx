import { lazy, Suspense } from "react";
import { BrowserRouter, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { Activity, Boxes, BrainCircuit, Code2, Database, FlaskConical, Gauge, Home, Settings2, Workflow } from "lucide-react";
const Dashboard = lazy(() => import("./pages/DashboardPage"));
const Editor = lazy(() => import("./pages/EditorPage"));
const Nodes = lazy(() => import("./pages/NodesPage"));
const Training = lazy(() => import("./pages/TrainingPage"));
const Experiments = lazy(() => import("./pages/ExperimentsPage"));
const Models = lazy(() => import("./pages/ModelsPage"));
const ModelPlayground = lazy(() => import("./pages/ModelPlaygroundPage"));
const Datasets = lazy(() => import("./pages/DatasetsPage"));
const Settings = lazy(() => import("./pages/SettingsPage"));
const links = [
 ["/","Inicio",Home],["/editor","Editor",Code2],["/nodes","Nodos",Workflow],["/training","Entrenamiento",Activity],["/experiments","Experimentos",FlaskConical],["/models","Modelos",Boxes],["/datasets","Dataset Studio",Database],["/settings","Configuración",Settings2]
] as const;
function Shell(){return <div className="nf-shell"><header className="nf-topbar"><div className="nf-brand"><span><BrainCircuit size={20}/></span><b>NeuralForge</b><small>AI WORKSPACE</small></div><div className="nf-top-status"><i/> Sistema listo <span className="nf-avatar">K</span></div></header><div className="nf-body"><aside className="nf-sidebar"><div className="nf-side-label">WORKSPACE</div>{links.map(([to,label,Icon])=><NavLink key={to} to={to} end={to==="/"} className={({isActive})=>isActive?"nf-link active":"nf-link"}><Icon size={17}/>{label}</NavLink>)}<div className="nf-sidebar-foot"><Gauge size={16}/> NeuralForge v0.3.0</div></aside><main className="nf-main"><Suspense fallback={<div className="nf-loading"><span className="nf-spinner"/> Cargando módulo...</div>}><Routes><Route path="/" element={<Dashboard/>}/><Route path="/editor" element={<Editor/>}/><Route path="/nodes" element={<Nodes/>}/><Route path="/training" element={<Training/>}/><Route path="/experiments" element={<Experiments/>}/><Route path="/models" element={<Models/>}/><Route path="/models/:modelId" element={<ModelPlayground/>}/><Route path="/datasets" element={<Datasets/>}/><Route path="/settings" element={<Settings/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></Suspense></main></div><footer className="nf-status"><span><i/> Conectado</span><span>Rutas independientes · Carga diferida</span><span>Listo para crear</span></footer></div>}
export default function App(){return <BrowserRouter><Shell/></BrowserRouter>}
