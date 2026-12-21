import { apiFetch } from "../lib/api";
import { useEffect, useState } from "react";
import { ArrowLeft, BrainCircuit, FlaskConical, Play, Activity } from "lucide-react";
import { Link, useParams } from "react-router-dom";

const API = "https://neuralforge-api-qtzm.onrender.com";
type NetworkData = { layer_sizes:number[]; activations:number[][]; connections:Array<Array<{from:number;to:number;weight:number}>> };
type ModelInfo = {
 id:string; name:string; model_type:string;
 architecture:{layers?:number|number[]|Array<{type:string;in_features?:number;out_features?:number}>;input_features?:number;output_features?:number;hidden_layers?:number[];activation?:string;dataset?:string;task?:string;class_labels?:string[];embedding_size?:number;vocab_size?:number;block_size?:number;attention_heads?:number};
 metrics:{epochs?:number;loss?:number;validation_loss?:number;accuracy?:number|null;rmse?:number|null}; created_at:string;
};
type Prediction = {task?:string;predicted_class?:string;predicted_value?:number;predicted_values?:number[];probabilities?:Array<{label:string;probability:number}>;input:{values:number[]};network?:NetworkData};
const datasetNames:Record<string,string>={xor:"XOR · Patrones lógicos",circles:"Círculos · Clasificación espacial",spiral:"Espirales · Patrones complejos",regression:"Regresión · Predicción de valores","synthetic-circles":"Círculos · Demo"};

function NeuralNetworkView({network,architecture}:{network?:NetworkData;architecture:ModelInfo["architecture"]}) {
 const raw=Array.isArray(architecture.layers)&&architecture.layers.length&&typeof architecture.layers[0]==="number"?architecture.layers as number[]:[architecture.input_features??2,...(architecture.hidden_layers??[16,16]),architecture.output_features??(architecture.task==="regression"?1:2)];
 const sizes=(network?.layer_sizes??raw).map(n=>Math.min(n,16));
 const W=900,H=320,L=55,R=55,T=38,B=40;
 const px=(i:number)=>L+(sizes.length<=1?0:i*(W-L-R)/(sizes.length-1));
 const py=(i:number,n:number)=>T+(H-T-B)/(Math.max(n-1,1))*i;
 const weights=network?.connections.flat().map(e=>Math.abs(e.weight))??[1];
 const maxW=Math.max(.001,...weights);
 const names=["Entrada",...sizes.slice(1,-1).map((_,i)=>"Oculta "+(i+1)),"Salida"];
 return <div className="neural-live-wrap">
  <div className="neural-live-heading"><div><Activity size={16}/><span>Visualización neuronal</span></div><small>{network?"Activaciones reales de esta predicción":"Arquitectura del modelo"}</small></div>
  <div className="neural-live-scroll"><svg className="neural-live-svg" viewBox={"0 0 "+W+" "+H} role="img" aria-label="Red neuronal con capas, neuronas y conexiones">
   {sizes.slice(0,-1).map((n,li)=>Array.from({length:n},(_,a)=>Array.from({length:sizes[li+1]},(_,b)=>{
    const edge=network?.connections?.[li]?.find(e=>e.from===a&&e.to===b);const weight=edge?.weight??0;
    return <line key={li+"-"+a+"-"+b} x1={px(li)+12} y1={py(a,n)} x2={px(li+1)-12} y2={py(b,sizes[li+1])} stroke={edge?(weight>=0?"#a78bfa":"#38bdf8"):"#64748b"} strokeWidth={edge?0.6+Math.min(Math.abs(weight)/maxW,1)*1.5:.7} opacity={edge?0.18+Math.min(Math.abs(weight)/maxW,1)*.7:.12}/>;
   })))}
   {sizes.map((n,li)=>Array.from({length:n},(_,a)=>{const v=network?.activations?.[li]?.[a];const lit=v!=null;const strength=lit?Math.min(Math.abs(v),1):0;const color=lit?(v>=0?"#a78bfa":"#38bdf8"):"#64748b";return <g key={li+"-"+a} className={lit?"neuron-lit":"neuron-idle"}><circle cx={px(li)} cy={py(a,n)} r={lit?17:13} fill={color} fillOpacity={lit?.22:.08} stroke="none"/><circle cx={px(li)} cy={py(a,n)} r="11" fill={lit?(v>=0?"#8b5cf6":"#0ea5e9"):"#273047"} fillOpacity={lit?.72+strength*.28:.35} stroke={lit?(v>=0?"#ddd6fe":"#bae6fd"):"#64748b"} strokeWidth={lit?2.2:1.2}/>{lit&&<title>{"Activación: "+v.toFixed(4)}</title>}</g>}))}
   {sizes.map((n,i)=><text key={i} x={px(i)} y={H-9} textAnchor="middle" fill="#aab4c8" fontSize="13">{names[i]??("Capa "+i)}</text>)}
  </svg></div>
  <div className="neural-live-legend"><span><i className="neural-legend-positive"/> Peso positivo</span><span><i className="neural-legend-negative"/> Peso negativo</span><span>{network?"Pesos y activaciones calculados por PyTorch":"Ejecuta una predicción para cargar los pesos reales"}</span></div>
 </div>;
}

export default function ModelPlaygroundPage() {
 const {modelId=""}=useParams();
 const [model,setModel]=useState<ModelInfo|null>(null);
 const [inputValues,setInputValues]=useState<string[]>(["0.2","0.2"]);
 const [prediction,setPrediction]=useState<Prediction|null>(null);
 const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 const [textPrompt,setTextPrompt]=useState("La inteligencia artificial");
 const [textOutput,setTextOutput]=useState("");
 const [textBusy,setTextBusy]=useState(false);
 useEffect(()=>{let cancelled=false;apiFetch(API+"/api/models/"+modelId).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.detail||"No se encontró el modelo.");if(!cancelled)setModel(d);}).catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:"Error de conexión.");}).finally(()=>{if(!cancelled)setLoading(false);});return()=>{cancelled=true;};},[modelId]);
 async function generateSavedTextModel(){setTextBusy(true);setError("");setTextOutput("");try{const r=await apiFetch(API+"/api/text/models/"+modelId+"/generate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:textPrompt,max_new_tokens:200})});const d=await r.json();if(!r.ok)throw new Error(d.detail||"No se pudo generar texto.");setTextOutput(d.text);}catch(e){setError(e instanceof Error?e.message:"Error de generación.");}finally{setTextBusy(false);}}
 async function runPrediction(event?:React.FormEvent){event?.preventDefault();setBusy(true);setError("");try{const r=await apiFetch(API+"/api/models/"+modelId+"/predict",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({inputs:inputValues.map(Number)})});const d=await r.json();if(!r.ok)throw new Error(d.detail||"No se pudo realizar la predicción.");setPrediction(d);}catch(e){setError(e instanceof Error?e.message:"Error de conexión.");}finally{setBusy(false);}}
 useEffect(()=>{if(model){setInputValues(Array.from({length:model.architecture.input_features??2},(_,i)=>i<2?"0.2":"0"));}},[model?.id]);
 useEffect(()=>{if(model && model.model_type!=="text-transformer" && inputValues.length===(model.architecture.input_features??2))void runPrediction();/* primera inferencia */},[model?.id,inputValues.length]);
 if(loading)return <section className="route-page"><p className="page-lead">Cargando modelo…</p></section>;
 if(!model)return <section className="route-page"><Link className="models-back" to="/models"><ArrowLeft size={14}/> Volver a modelos</Link><div className="models-error"><b>No se pudo abrir el modelo</b><p>{error}</p></div></section>;
 if(model.model_type==="text-transformer") return <section className="route-page playground-page"><Link className="models-back" to="/models"><ArrowLeft size={14}/> Biblioteca de modelos</Link><div className="page-kicker">NEURALFORGE / TEXT MODEL PLAYGROUND</div><h1>{model.name}</h1><p className="page-lead">Transformer decoder-only guardado en la biblioteca de modelos.</p><div className="metric-grid"><article className="metric-card"><BrainCircuit/><span>Arquitectura</span><strong>Transformer</strong><small>{String(model.architecture.layers ?? 0)} capas · {model.architecture.embedding_size ?? "—"} embeddings</small></article><article className="metric-card"><Activity/><span>Loss validación</span><strong>{model.metrics.validation_loss??"—"}</strong><small>{model.metrics.epochs??"—"} épocas</small></article><article className="metric-card"><FlaskConical/><span>Vocabulario</span><strong>{model.architecture.vocab_size??"—"}</strong><small>Caracteres únicos</small></article></div><div className="route-panel playground-form"><h2>Generar texto</h2><p>El modelo utiliza los pesos guardados en PostgreSQL. Escribe un comienzo formado por caracteres de su dataset.</p><label htmlFor="saved-text-prompt">Prompt</label><textarea id="saved-text-prompt" value={textPrompt} onChange={e=>setTextPrompt(e.target.value)} rows={4}/><button className="primary-action" type="button" onClick={generateSavedTextModel} disabled={textBusy}>{textBusy?"Generando…":"Generar continuación"}</button>{error&&<p className="training-error">{error}</p>}{textOutput&&<pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{textOutput}</pre>}</div></section>;
 const layerSizes=Array.isArray(model.architecture.layers)&&model.architecture.layers.length&&typeof model.architecture.layers[0]==="number"?model.architecture.layers as number[]:[model.architecture.input_features??2,...(model.architecture.hidden_layers??[32,32]),model.architecture.output_features??(model.architecture.task==="regression"?1:2)];
 const isRegression=(model.architecture.task??"classification")==="regression";
 const dataset=datasetNames[model.architecture.dataset??"synthetic-circles"]??model.architecture.dataset??"Dataset";
 return <section className="route-page playground-page">
  <Link className="models-back" to="/models"><ArrowLeft size={14}/> Biblioteca de modelos</Link>
  <div className="page-kicker">NEURALFORGE / MODEL PLAYGROUND</div>
  <div className="playground-title"><div><h1>{model.name}</h1><p className="page-lead">Laboratorio de inferencia · PyTorch</p></div><span className="playground-ready">Modelo cargado</span></div>
  <div className="metric-grid">
   <article className="metric-card"><BrainCircuit/><span>Arquitectura</span><strong>MLP</strong><small>{layerSizes.join(" → ")}</small></article>
   <article className="metric-card"><FlaskConical/><span>{isRegression?"RMSE":"Precisión"}</span><strong>{isRegression?model.metrics.rmse??"—":model.metrics.accuracy!=null?model.metrics.accuracy+"%":"—"}</strong><small>{model.metrics.epochs??"—"} épocas</small></article>
   <article className="metric-card"><span>Loss final</span><strong>{model.metrics.loss??"—"}</strong><small>{dataset}</small></article>
  </div>
  <div className="route-panel neural-playground-panel"><NeuralNetworkView network={prediction?.network} architecture={model.architecture}/></div>
  <div className="playground-grid">
   <form className="route-panel playground-form" onSubmit={runPrediction}><h2>Probar el modelo</h2><p>Introduce los valores de entrada. La red actualizará sus activaciones con cada predicción.</p>
    {inputValues.map((value,index)=><div key={index}><label htmlFor={"model-input-"+index}>Entrada {index+1}</label><input id={"model-input-"+index} type="number" min="-1" max="1" step="0.01" value={value} onChange={e=>setInputValues(current=>current.map((item,i)=>i===index?e.target.value:item))} required/></div>)}
    <small className="playground-hint">Rango permitido: −1 a 1 · {inputValues.length} entradas</small><button className="primary-action" type="submit" disabled={busy}><Play size={14}/>{busy?"Calculando…":"Ejecutar predicción"}</button>
    {error&&<p className="training-error" role="alert">{error}</p>}
   </form>
   <div className="route-panel prediction-panel"><h2>Resultado de inferencia</h2>
    {!prediction?<div className="prediction-empty"><FlaskConical size={30}/><p>Preparando la primera inferencia…</p></div>:isRegression?<><span className="prediction-caption">VALOR PREDICHO</span><div className="prediction-values">{(prediction.predicted_values??[prediction.predicted_value??0]).map((value,index)=><div key={index}><span>Salida {index+1}</span><strong>{value}</strong></div>)}</div><p className="prediction-coordinates">Entradas: {(prediction.input.values??[]).join(", ")}</p></>:<>
     <span className="prediction-caption">CLASE PREDICHA</span><strong className="prediction-inside">{prediction.predicted_class}</strong><p className="prediction-coordinates">Entradas: {(prediction.input.values??[]).join(", ")}</p>
     <div className="probability-list">{(prediction.probabilities??[]).map(item=><div key={item.label}><div><span>{item.label}</span><b>{item.probability}%</b></div><div className="probability-track"><i style={{width:item.probability+"%"}}/></div></div>)}</div>
    </>}
   </div>
  </div>
  <p className="models-note">La predicción utiliza los pesos guardados del modelo; las conexiones y activaciones se calculan con la entrada actual.</p>
 </section>;
}
