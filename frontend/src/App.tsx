import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { TrainingProvider } from "./training/TrainingContext";
import { BrowserRouter, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { Activity, Boxes, BrainCircuit, BookOpen, Bot, Code2, Cpu, Database, FlaskConical, Gauge, Home, Settings2, Workflow, Terminal, CheckCircle2, X, Cloud, Users } from "lucide-react";
import { apiFetch } from "./lib/api";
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
const CloudFiles = lazy(() => import("./pages/CloudFilesPage"));
const Community = lazy(() => import("./pages/CommunityPage"));
const Engine = lazy(() => import("./pages/EnginePage"));
const Chat = lazy(() => import("./pages/ChatPage"));
const ApiKeys = lazy(() => import("./pages/ApiKeysPage"));
const navGroups = [
 { label: "GENERAL", links: [["/","Inicio",Home]] },
 { label: "MI ESPACIO", links: [["/projects","Mi espacio de trabajo",Boxes],["/cloud","Mis archivos",Cloud],["/datasets","Dataset Studio",Database],["/models","Model Hub",BrainCircuit]] },
 { label: "INTELIGENCIA ARTIFICIAL", links: [["/engine","AI Engine",Cpu],["/chat","NeuralForge Chat",Bot]] },
 { label: "CREAR", links: [["/editor","Editor",Code2],["/nodes","Nodos",Workflow],["/experiments","Experimentos",FlaskConical]] },
 { label: "ENTRENAMIENTO", links: [["/training","Entrenamiento",Activity],["/training-manager","Training Manager",Cpu],["/console","Consola",Terminal],["/text-lab","Text Lab",BookOpen]] },
 { label: "DESARROLLADORES", links: [["/api-keys","NeuralForge API",Code2]] },
 { label: "COMUNIDAD", links: [["/community","NeuralForge Community",Users]] },
 { label: "PREFERENCIAS", links: [["/settings","Configuración",Settings2]] }
] as const;
type TrainingToast = { id: string; title: string; modelId?: string };
function Shell(){
 const {user}=useAuth();
 const [toasts,setToasts]=useState<TrainingToast[]>([]);
 const previousJobs=useRef<Map<string,string>|null>(null);
 useEffect(()=>{
   let active=true;
   const check=async()=>{
     try{
       const response=await apiFetch("https://neuralforge-api-qtzm.onrender.com/api/training/jobs");
       if(!response.ok)return;
       const jobs=await response.json() as Array<{id:string;name:string;status:string;model_id?:string}>;
       if(!active)return;
       const current=new Map(jobs.map(job=>[job.id,job.status]));
       if(previousJobs.current){
         for(const job of jobs){
           const previous=previousJobs.current.get(job.id);
           if(job.status==="completed" && (previous==="running" || previous==="queued" || previous==="paused")){
             setToasts(items=>[{id:job.id,title:job.name,modelId:job.model_id},...items.filter(item=>item.id!==job.id)].slice(0,3));
           }
         }
       }
       previousJobs.current=current;
     }catch{/* La siguiente consulta reintentará automáticamente. */}
   };
   void check();
   const timer=window.setInterval(check,2500);
   return()=>{active=false;window.clearInterval(timer);};
 },[]);
 useEffect(()=>{
   if(!toasts.length)return;
   const timers=toasts.map(toast=>window.setTimeout(()=>setToasts(items=>items.filter(item=>item.id!==toast.id)),8000));
   return()=>timers.forEach(window.clearTimeout);
 },[toasts]);
 return <div className="nf-shell"><header className="nf-topbar"><div className="nf-brand"><span><BrainCircuit size={20}/></span><b>NeuralForge</b><small>AI WORKSPACE</small></div><div className="nf-top-status"><i/> Sistema listo <Link className="nf-account-link" to="/account">{user ? (user.email ?? "Mi cuenta") : "Iniciar sesión"} <span className="nf-avatar">{user?.email?.slice(0,1).toUpperCase() ?? "?"}</span></Link></div></header><div className="nf-body"><aside className="nf-sidebar">{navGroups.map(group=><div className="nf-side-group" key={group.label}><div className="nf-side-label">{group.label}</div>{group.links.map(([to,label,Icon])=><NavLink key={to} to={to} end={to==="/"} title={label} className={({isActive})=>isActive?"nf-link active":"nf-link"}><Icon size={17}/><span>{label}</span></NavLink>)}</div>)}<div className="nf-sidebar-foot"><Gauge size={16}/> NeuralForge v0.4.0</div></aside><main className="nf-main"><Suspense fallback={<div className="nf-loading"><span className="nf-spinner"/> Cargando módulo...</div>}><Routes><Route path="/" element={<Dashboard/>}/><Route path="/projects" element={<Projects/>}/><Route path="/editor" element={<Editor/>}/><Route path="/nodes" element={<Nodes/>}/><Route path="/training" element={<Training/>}/><Route path="/training-manager" element={<TrainingManager/>}/><Route path="/console" element={<Console/>}/><Route path="/text-lab" element={<TextLab/>}/><Route path="/experiments" element={<Experiments/>}/><Route path="/models" element={<Models/>}/><Route path="/models/:modelId" element={<ModelPlayground/>}/><Route path="/datasets" element={<Datasets/>}/><Route path="/cloud" element={<CloudFiles/>}/><Route path="/community" element={<Community/>}/><Route path="/engine" element={<Engine/>}/><Route path="/chat" element={<Chat/>}/><Route path="/api-keys" element={<ApiKeys/>}/><Route path="/settings" element={<Settings/>}/><Route path="/account" element={<Account/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></Suspense></main></div><footer className="nf-status"><span><i/> Conectado</span><span>Rutas independientes · Carga diferida</span><span>Listo para crear</span></footer>
<div className="nf-toast-stack" aria-live="polite" aria-relevant="additions">
{toasts.map(toast=><article className="nf-toast" key={toast.id}><span className="nf-toast-icon"><CheckCircle2 size={19}/></span><div className="nf-toast-copy"><b>¡Entrenamiento completado!</b><span>{toast.title} ya está listo.</span>{toast.modelId&&<Link to={"/models/"+toast.modelId} onClick={()=>setToasts(items=>items.filter(item=>item.id!==toast.id))}>Abrir modelo</Link>}</div><button className="nf-toast-close" onClick={()=>setToasts(items=>items.filter(item=>item.id!==toast.id))} aria-label="Cerrar notificación"><X size={15}/></button></article>)}
</div></div>}
export default function App(){return <AuthProvider><TrainingProvider><BrowserRouter><Shell/></BrowserRouter></TrainingProvider></AuthProvider>}
