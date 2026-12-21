import { FormEvent, useEffect, useRef, useState } from "react";
import { Bot, Send, User, Trash2, RefreshCw, AlertCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { apiFetch } from "../lib/api";

const API="https://neuralforge-api-qtzm.onrender.com";
type Model={id:string;name:string;model_type:string};
type Message={role:"user"|"assistant";content:string};
export default function ChatPage(){
 const [models,setModels]=useState<Model[]>([]);
 const [modelId,setModelId]=useState("");
 const [messages,setMessages]=useState<Message[]>([]);
 const [input,setInput]=useState("");
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const endRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{let active=true;apiFetch(API+"/api/models").then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.detail||"No se pudieron cargar los modelos.");const list=(d.models||[]).filter((m:Model)=>m.model_type==="text-transformer");if(active){setModels(list);setModelId(list[0]?.id||"");}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Error de conexión.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
 useEffect(()=>{endRef.current?.scrollIntoView({behavior:"smooth"});},[messages,busy]);
 async function send(e:FormEvent){e.preventDefault();const text=input.trim();if(!text||!modelId||busy)return;const next=[...messages,{role:"user" as const,content:text}];setMessages(next);setInput("");setBusy(true);setError("");try{const r=await apiFetch(API+"/api/chat/"+modelId,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({model:modelId,messages:next.slice(-8),max_tokens:140,temperature:0.8})});const d=await r.json();if(!r.ok)throw new Error(d.detail||"No se pudo generar una respuesta.");setMessages(current=>[...current,{role:"assistant",content:d.text}]);}catch(err){setError(err instanceof Error?err.message:"Error al generar.");}finally{setBusy(false);}}
 return <section className="route-page">
  <div className="page-kicker">NEURALFORGE / CHAT</div>
  <div className="manager-title-row"><div><h1>NeuralForge Chat</h1><p className="page-lead">Conversa con los modelos de texto que has entrenado.</p></div><button className="secondary-action" onClick={()=>setMessages([])} disabled={!messages.length||busy}><Trash2 size={14}/> Limpiar chat</button></div>
  <div className="route-panel" style={{marginTop:18,padding:14}}>
   <label style={{display:"grid",gap:7,color:"#c9c5d6",fontSize:11}}>Modelo activo
    <select value={modelId} onChange={e=>{setModelId(e.target.value);setMessages([]);}} disabled={busy||!models.length} style={{background:"#0b0b13",color:"#eee",border:"1px solid #343247",borderRadius:7,padding:10}}>{models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>
   </label>
  </div>
  <div className="route-panel nf-chat-panel" style={{marginTop:14}}>
   {loading?<div className="manager-empty">Cargando modelos…</div>:!models.length?<div className="manager-empty"><Bot size={34}/><b>Necesitas un modelo de texto</b><span>Entrena uno con tu propio dataset para empezar a conversar.</span><Link to="/text-lab" className="workspace-cloud-link">Abrir Text Lab →</Link></div>:<>
    <div className="nf-chat-messages">
     {!messages.length&&<div className="manager-empty"><Bot size={34}/><b>Tu modelo está listo</b><span>Escribe un mensaje para probar lo que ha aprendido. Su vocabulario depende del dataset de entrenamiento.</span></div>}
     {messages.map((m,i)=><div className={"nf-chat-message "+m.role} key={i}><span className="nf-chat-avatar">{m.role==="user"?<User size={16}/>:<Bot size={16}/>}</span><div><small>{m.role==="user"?"Tú":"Modelo"}</small><p>{m.content}</p></div></div>)}
     {busy&&<div className="nf-chat-message assistant"><span className="nf-chat-avatar"><Bot size={16}/></span><div><small>Modelo</small><p className="nf-chat-typing">Generando con PyTorch…</p></div></div>}
     <div ref={endRef}/>
    </div>
    {error&&<div className="manager-alert"><AlertCircle size={14}/> {error}</div>}
    <form className="nf-chat-form" onSubmit={send}><textarea value={input} onChange={e=>setInput(e.target.value)} rows={2} maxLength={1000} placeholder="Escribe un mensaje…" disabled={busy}/><button className="primary-action" type="submit" disabled={busy||!input.trim()}><Send size={15}/>{busy?"Generando…":"Enviar"}</button></form>
    <p className="nf-chat-disclaimer">Nota: son modelos pequeños de generación carácter a carácter, no asistentes conversacionales preentrenados. Pueden repetir texto o responder de forma incoherente; entrenar con más datos de calidad mejora los resultados.</p>
   </>}
  </div>
 </section>;
}
