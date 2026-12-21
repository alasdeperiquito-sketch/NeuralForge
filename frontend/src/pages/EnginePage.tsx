import { useEffect, useState } from "react";
import { Activity, Cpu, Database, RefreshCw, Zap, CheckCircle2, AlertCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { apiFetch } from "../lib/api";

const API="https://neuralforge-api-qtzm.onrender.com";
type Model={id:string;name:string;model_type:string};
type Engine={ready:boolean;framework:string;torch_version:string;device:string;persistence:boolean;available_models:string[];limits?:Record<string,unknown>};

export default function EnginePage(){
 const [engine,setEngine]=useState<Engine|null>(null);
 const [models,setModels]=useState<Model[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [warming,setWarming]=useState("");
 const [notice,setNotice]=useState("");
 async function load(){
  setLoading(true);setError("");
  try{
   const [e,m]=await Promise.all([apiFetch(API+"/api/engine"),apiFetch(API+"/api/models")]);
   const ed=await e.json();const md=await m.json();
   if(!e.ok)throw new Error(ed.detail||"No se pudo consultar el motor.");
   if(!m.ok)throw new Error(md.detail||"No se pudo cargar la biblioteca.");
   setEngine(ed);setModels(md.models||[]);
  }catch(err){setError(err instanceof Error?err.message:"Error de conexión.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 async function warm(id:string){
  setWarming(id);setNotice("");setError("");
  try{const r=await apiFetch(API+"/api/engine/models/"+id+"/warmup",{method:"POST"});const d=await r.json();if(!r.ok)throw new Error(d.detail||"No se pudo cargar el modelo.");setNotice("Modelo cargado y probado en "+d.load_ms+" ms · "+d.device);}
  catch(err){setError(err instanceof Error?err.message:"Error al cargar modelo.");}
  finally{setWarming("");}
 }
 const textCount=models.filter(m=>m.model_type==="text-transformer").length;
 return <section className="route-page">
  <div className="page-kicker">NEURALFORGE / RUNTIME</div>
  <div className="manager-title-row"><div><h1>AI Engine</h1><p className="page-lead">Motor de ejecución PyTorch para tus modelos guardados.</p></div><button className="secondary-action" onClick={load} disabled={loading}><RefreshCw size={14}/> Actualizar</button></div>
  {error&&<div className="manager-alert">{error}</div>}{notice&&<div className="community-notice"><CheckCircle2 size={15}/> {notice}</div>}
  <div className="settings-layout" style={{marginTop:18}}>
   <div className="route-panel"><div className="settings-section-title"><Cpu/><div><h2>Runtime</h2><p>Estado del motor y entorno de inferencia.</p></div></div>
    <div className="settings-engine-row"><div className="settings-engine-status"><i className={loading?"checking":engine?.ready?"online":"offline"}/><div><b>{loading?"Comprobando…":engine?.ready?"Motor disponible":"Motor no disponible"}</b><small>{engine?.framework||"PyTorch"} · {engine?.device||"CPU"}</small></div></div><span className="settings-local-badge"><Activity size={14}/> {engine?.torch_version||"—"}</span></div>
    <div className="settings-control-row"><div><b>Persistencia</b><small>Pesos y metadatos guardados en PostgreSQL.</small></div><span>{engine?.persistence?"Activa":"No configurada"}</span></div>
    <div className="settings-control-row"><div><b>Inferencia</b><small>Los modelos se cargan bajo demanda para cada ejecución.</small></div><span>CPU</span></div>
   </div>
   <div className="route-panel"><div className="settings-section-title"><Database/><div><h2>Biblioteca conectada</h2><p>Modelos disponibles para ejecutar.</p></div></div>
    <div className="settings-grid"><div><small>Modelos totales</small><h2>{models.length}</h2></div><div><small>Modelos de texto</small><h2>{textCount}</h2></div></div>
    <p style={{fontSize:11,color:"#9693a8",lineHeight:1.6}}>El motor actual usa CPU en Render. Para modelos grandes o inferencia de alto rendimiento necesitaremos un worker con GPU.</p>
    <Link to="/models" className="workspace-cloud-link">Abrir Model Hub →</Link>
   </div>
  </div>
  <div className="route-panel manager-queue-panel"><div className="list-heading"><h2>Probar modelos en el motor</h2><span>{models.length} disponibles</span></div>
   {loading?<div className="manager-empty">Cargando modelos…</div>:models.length===0?<div className="manager-empty"><Zap size={28}/><b>Aún no hay modelos</b><span>Entrena uno en Text Lab o en Entrenamiento.</span></div>:<div className="manager-job-list">{models.map(m=><div className="manager-job" key={m.id}><div className="manager-job-top"><div><b>{m.name}</b><small>{m.model_type}</small></div><div className="manager-actions"><Link to={"/models/"+m.id} className="workspace-cloud-link">Abrir modelo</Link><button className="secondary-action" disabled={warming===m.id} onClick={()=>warm(m.id)}><Zap size={13}/>{warming===m.id?"Cargando…":"Cargar y probar"}</button></div></div></div>)}</div>}
  </div>
 </section>;
}
