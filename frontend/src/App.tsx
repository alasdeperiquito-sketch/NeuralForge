import { lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { TrainingProvider } from "./training/TrainingContext";
import { BrowserRouter, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { Activity, Boxes, BrainCircuit, BookOpen, Code2, Cpu, Database, FlaskConical, Gauge, Home, Settings2, Workflow, Terminal } from "lucide-react";
const Dashboard = lazy(() => import("./pages/DashboardPage"));
const Editor = lazy(() => import("./pages/EditorPage"));
const Nodes = lazy(() => import("./pages/NodesPage"));
const Training = lazy(() => import("./pages/TrainingPage"));
const TrainingManager = lazy(() => import("./pages/TrainingManagerPage"));
const Console = lazy(() => import("./pages/ConsolePage"));
const TextLab = lazy(() => import("./pages/TextLabPage"));
const Experiments = lazy(() => import("./pages/ExperimentsPage"));
const Models = lazy(() => import("./pages/ModelsPage"));
const ModelPlayground = lazy(() => import("./pages/ModelPlaygroundPage"));
const Datasets = lazy(() => import("./pages/DatasetsPage"));
const Projects = lazy(() => import("./pages/ProjectsPage"));
const Settings = lazy(() => import("./pages/SettingsPage"));
const Account = lazy(() => import("./pages/AccountPage"));
const links = [
 ["/","Inicio",Home],["/projects","Mi espacio de trabajo",Boxes],["/editor","Editor",Code2],["/nodes","Nodos",Workflow],["/training","Entrenamiento",Activity],["/training-manager","Training Manager",Cpu],["/console","Consola",Terminal],["/text-lab","Text Lab",BookOpen],["/experiments","Experimentos",FlaskConical],["/models","Modelos",Boxes],["/datasets","Dataset Studio",Database],["/settings","Configuración",Settings2]
] as const;
function Shell(){const {user}=useAuth(); return <div className="nf-shell"><header className="nf-topbar"><div className="nf-brand"><span><BrainCircuit size={20}/></span><b>NeuralForge</b><small>AI WORKSPACE</small></div><div className="nf-top-status"><i/> Sistema listo <Link className="nf-account-link" to="/account">{user ? (user.email ?? "Mi cuenta") : "Iniciar sesión"} <span className="nf-avatar">{user?.email?.slice(0,1).toUpperCase() ?? "?"}</span></Link></div></header><div className="nf-body"><aside className="nf-sidebar"><div className="nf-side-label">WORKSPACE</div>{links.map(([to,label,Icon])=><NavLink key={to} to={to} end={to==="/"} className={({isActive})=>isActive?"nf-link active":"nf-link"}><Icon size={17}/>{label}</NavLink>)}<div className="nf-sidebar-foot"><Gauge size={16}/> NeuralForge v0.3.0</div></aside><main className="nf-main"><Suspense fallback={<div className="nf-loading"><span className="nf-spinner"/> Cargando módulo...</div>}><Routes><Route path="/" element={<Dashboard/>}/><Route path="/projects" element={<Projects/>}/><Route path="/editor" element={<Editor/>}/><Route path="/nodes" element={<Nodes/>}/><Route path="/training" element={<Training/>}/><Route path="/training-manager" element={<TrainingManager/>}/><Route path="/console" element={<Console/>}/><Route path="/text-lab" element={<TextLab/>}/><Route path="/experiments" element={<Experiments/>}/><Route path="/models" element={<Models/>}/><Route path="/models/:modelId" element={<ModelPlayground/>}/><Route path="/datasets" element={<Datasets/>}/><Route path="/settings" element={<Settings/>}/><Route path="/account" element={<Account/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></Suspense></main></div><footer className="nf-status"><span><i/> Conectado</span><span>Rutas independientes · Carga diferida</span><span>Listo para crear</span></footer></div>}
export default function App(){return <AuthProvider><TrainingProvider><BrowserRouter><Shell/></BrowserRouter></TrainingProvider></AuthProvider>}
