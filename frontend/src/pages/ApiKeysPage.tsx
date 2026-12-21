import { useEffect, useState } from "react";
import { KeyRound, Plus, Copy, Trash2, CheckCircle2, Code2 } from "lucide-react";
import { apiFetch } from "../lib/api";

const API="https://neuralforge-api-qtzm.onrender.com";
type ApiKey={id:string;name:string;prefix:string;created_at:string;last_used_at:string|null;revoked:boolean};
export default function ApiKeysPage(){
 const [keys,setKeys]=useState<ApiKey[]>([]);
 const [name,setName]=useState("Mi aplicación");
 const [newKey,setNewKey]=useState("");
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 async function load(){setLoading(true);try{const r=await apiFetch(API+"/api/keys");const d=await r.json();if(!r.ok)throw new Error(d.detail||"No se pudieron cargar las claves.");setKeys(d.keys||[]);}catch(e){setError(e instanceof Error?e.message:"Error de conexión.");}finally{setLoading(false);}}
 useEffect(()=>{void load();},[]);
 async function create(){setBusy(true);setError("");setNotice("");try{const r=await apiFetch(API+"/api/keys",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name})});const d=await r.json();if(!r.ok)throw new Error(d.detail||"No se pudo crear la clave.");setNewKey(d.key);setNotice("Clave creada. Cópiala ahora: solo se muestra una vez.");await load();}catch(e){setError(e instanceof Error?e.message:"Error al crear clave.");}finally{setBusy(false);}}
 async function revoke(id:string){if(!window.confirm("¿Revocar esta clave? Las aplicaciones que la utilicen dejarán de funcionar."))return;try{const r=await apiFetch(API+"/api/keys/"+id,{method:"DELETE"});const d=await r.json();if(!r.ok)throw new Error(d.detail||"No se pudo revocar.");setNotice("Clave revocada.");await load();}catch(e){setError(e instanceof Error?e.message:"Error al revocar.");}}
 async function copy(value:string){await navigator.clipboard.writeText(value);setNotice("Copiado al portapapeles.");}
 return <section className="route-page">
  <div className="page-kicker">NEURALFORGE / DEVELOPER API</div>
  <h1>NeuralForge API</h1><p className="page-lead">Crea claves privadas para conectar tus aplicaciones con tus propios modelos.</p>
  {error&&<div className="manager-alert">{error}</div>}{notice&&<div className="community-notice"><CheckCircle2 size={14}/> {notice}</div>}
  {newKey&&<div className="route-panel" style={{marginTop:16,borderColor:"#5b4b78"}}><b style={{color:"#e8defc"}}>Tu nueva clave</b><p style={{fontSize:11,color:"#aaa3b8"}}>Guárdala en un gestor seguro. NeuralForge no volverá a mostrarla.</p><div className="nf-api-secret"><code>{newKey}</code><button onClick={()=>copy(newKey)}><Copy size={14}/> Copiar</button></div><button className="secondary-action" style={{marginTop:10}} onClick={()=>setNewKey("")}>Ocultar clave</button></div>}
  <div className="settings-layout" style={{marginTop:16}}>
   <div className="route-panel"><div className="settings-section-title"><KeyRound/><div><h2>Crear clave API</h2><p>La clave solo se muestra una vez.</p></div></div>
    <label style={{display:"grid",gap:7,color:"#c9c5d6",fontSize:11}}>Nombre<input value={name} onChange={e=>setName(e.target.value)} maxLength={60} style={{background:"#0b0b13",border:"1px solid #343247",borderRadius:7,padding:10,color:"#eee"}}/></label>
    <button className="primary-action" onClick={create} disabled={busy||!name.trim()} style={{marginTop:12}}><Plus size={14}/>{busy?"Creando…":"Crear clave"}</button>
   </div>
   <div className="route-panel"><div className="settings-section-title"><Code2/><div><h2>Endpoint compatible</h2><p>Formato de chat completions estilo OpenAI.</p></div></div>
    <code className="nf-api-endpoint">POST https://neuralforge-api-qtzm.onrender.com/v1/chat/completions</code>
    <p style={{fontSize:11,color:"#9693a8",lineHeight:1.6}}>Usa Authorization: Bearer TU_CLAVE y el ID de un modelo de texto de tu biblioteca.</p>
    <a className="workspace-cloud-link" href="https://neuralforge-api-qtzm.onrender.com/docs" target="_blank" rel="noreferrer">Ver documentación interactiva →</a>
   </div>
  </div>
  <div className="route-panel manager-queue-panel"><div className="list-heading"><h2>Tus claves</h2><span>{keys.filter(k=>!k.revoked).length} activas</span></div>
   {loading?"Cargando claves…":!keys.length?<div className="manager-empty"><KeyRound size={28}/><b>Aún no tienes claves API</b><span>Crea una para conectar tus aplicaciones.</span></div>:<div className="manager-job-list">{keys.map(k=><div className="manager-job" key={k.id}><div className="manager-job-top"><div><b>{k.name}</b><small><code>{k.prefix}••••••••</code> · Creada {new Date(k.created_at).toLocaleDateString()}</small></div><div className="manager-actions"><span className={k.revoked?"nf-key-revoked":"nf-key-active"}>{k.revoked?"Revocada":"Activa"}</span>{!k.revoked&&<button className="danger-action" onClick={()=>revoke(k.id)}><Trash2 size={13}/> Revocar</button>}</div></div><small style={{color:"#89859d"}}>Último uso: {k.last_used_at?new Date(k.last_used_at).toLocaleString():"Todavía no utilizada"}</small></div>)}</div>}
  </div>
 </section>;
}
