import { useState } from "react";
import { Activity, Database, RefreshCw, Save, Settings2, ShieldCheck, SlidersHorizontal, Trash2 } from "lucide-react";
import { DEFAULT_PREFERENCES, getPreferences, PREFERENCES_KEY, type NeuralForgePreferences } from "../lib/preferences";
const API = "https://neuralforge-api-qtzm.onrender.com";
type EngineStatus = "checking" | "online" | "offline" | "unknown";
export default function SettingsPage() {
 const [prefs,setPrefs]=useState<NeuralForgePreferences>(getPreferences);
 const [saved,setSaved]=useState(true);
 const [engine,setEngine]=useState<EngineStatus>("unknown");
 const [engineMessage,setEngineMessage]=useState("Comprueba la conexión para conocer el estado del motor.");
 const [checking,setChecking]=useState(false);
 const [notice,setNotice]=useState("Los cambios se guardan en este navegador.");
 function update<K extends keyof NeuralForgePreferences>(key:K,value:NeuralForgePreferences[K]){setPrefs(current=>({...current,[key]:value}));setSaved(false);}
 function save(){try{localStorage.setItem(PREFERENCES_KEY,JSON.stringify(prefs));setSaved(true);setNotice("Preferencias guardadas correctamente.");}catch{setNotice("No se pudieron guardar las preferencias.");}}
 async function checkEngine(){setChecking(true);setEngine("checking");setEngineMessage("Contactando con el backend…");try{const response=await fetch(`${API}/api/engine`);if(!response.ok)throw new Error(`Respuesta HTTP ${response.status}`);const data=await response.json();setEngine("online");setEngineMessage(`Motor disponible · ${data.framework||data.engine||"API NeuralForge"}`);}catch(error){setEngine("offline");setEngineMessage(error instanceof Error?error.message:"No se pudo conectar.");}finally{setChecking(false);}}
 function reset(){setPrefs(DEFAULT_PREFERENCES);setSaved(false);setNotice("Valores iniciales cargados. Pulsa Guardar para aplicarlos.");}
 function clearPreferences(){try{localStorage.removeItem(PREFERENCES_KEY);}catch{}setPrefs(DEFAULT_PREFERENCES);setSaved(true);setNotice("Preferencias restablecidas.");}
 return <section className="route-page settings-route">
 <div className="page-kicker">NEURALFORGE / WORKSPACE PREFERENCES</div><h1>Configuración</h1>
 <p className="page-lead">Personaliza el espacio de trabajo, los valores iniciales de entrenamiento y la conexión con el motor de IA.</p>
 <div className="settings-layout">
  <section className="route-panel settings-panel"><div className="settings-section-title"><SlidersHorizontal/><div><h2>Valores predeterminados de entrenamiento</h2><p>Se aplicarán al abrir Entrenamiento si no tienes un formulario guardado.</p></div></div>
   <div className="settings-grid">
    <label>Dataset inicial<select value={prefs.defaultDataset} onChange={e=>update("defaultDataset",e.target.value as NeuralForgePreferences["defaultDataset"])}><option value="xor">XOR</option><option value="circles">Círculos</option><option value="spiral">Espirales</option><option value="regression">Regresión</option></select></label>
    <label>Activación<select value={prefs.defaultActivation} onChange={e=>update("defaultActivation",e.target.value as NeuralForgePreferences["defaultActivation"])}><option value="relu">ReLU</option><option value="tanh">Tanh</option><option value="sigmoid">Sigmoid</option><option value="leaky_relu">Leaky ReLU</option></select></label>
    <label>Optimizador<select value={prefs.defaultOptimizer} onChange={e=>update("defaultOptimizer",e.target.value as NeuralForgePreferences["defaultOptimizer"])}><option value="adam">Adam</option><option value="sgd">SGD</option></select></label>
    <label>Capas ocultas<input value={prefs.defaultHiddenLayers} onChange={e=>update("defaultHiddenLayers",e.target.value)} placeholder="16, 16"/></label>
    <label>Épocas iniciales · {prefs.defaultEpochs}<input type="range" min="1" max="200" value={prefs.defaultEpochs} onChange={e=>update("defaultEpochs",Number(e.target.value))}/></label>
    <label>Learning rate<input type="number" min="0.0001" max="0.1" step="0.0001" value={prefs.defaultLearningRate} onChange={e=>update("defaultLearningRate",e.target.value)}/></label>
   </div>
  </section>
  <section className="route-panel settings-panel"><div className="settings-section-title"><Settings2/><div><h2>Editor</h2><p>Preferencias para leer y guardar tu código.</p></div></div>
   <div className="settings-control-row"><div><b>Tamaño de fuente</b><small>{prefs.editorFontSize}px</small></div><input aria-label="Tamaño de fuente" type="range" min="10" max="20" value={prefs.editorFontSize} onChange={e=>update("editorFontSize",Number(e.target.value))}/></div>
   <div className="settings-control-row"><div><b>Ajuste de línea</b><small>Evita desplazarte horizontalmente en líneas largas.</small></div><input type="checkbox" checked={prefs.editorWordWrap} onChange={e=>update("editorWordWrap",e.target.checked)}/></div>
   <div className="settings-control-row"><div><b>Autoguardado</b><small>Conserva borradores en este navegador.</small></div><input type="checkbox" checked={prefs.autosave} onChange={e=>update("autosave",e.target.checked)}/></div>
  </section>
  <section className="route-panel settings-panel"><div className="settings-section-title"><Activity/><div><h2>Motor de IA y conexión</h2><p>Comprueba si la API de NeuralForge responde correctamente.</p></div></div>
   <div className="settings-engine-row"><div className="settings-engine-status"><i className={engine}/><div><b>{engine==="online"?"Motor conectado":engine==="offline"?"Sin conexión":engine==="checking"?"Comprobando…":"Estado sin comprobar"}</b><small>{engineMessage}</small></div></div><button className="secondary-action" onClick={checkEngine} disabled={checking}><RefreshCw size={14}/>{checking?"Comprobando":"Probar conexión"}</button></div>
  </section>
  <section className="route-panel settings-panel"><div className="settings-section-title"><ShieldCheck/><div><h2>Almacenamiento y privacidad</h2><p>Las preferencias se guardan localmente. Las claves y contraseñas no se almacenan aquí.</p></div></div>
   <div className="settings-control-row"><div><b>Ubicación de preferencias</b><small>La cuenta y los modelos se gestionan por separado.</small></div><span className="settings-local-badge"><Database size={13}/> Este navegador</span></div>
  </section>
 </div>
 <div className="settings-savebar"><span role="status">{notice}</span><div><button className="secondary-action" onClick={reset}>Valores iniciales</button><button className="secondary-action" onClick={clearPreferences}><Trash2 size={14}/> Restablecer</button><button className="primary-action" onClick={save} disabled={saved}><Save size={14}/>{saved?"Guardado":"Guardar cambios"}</button></div></div>
 </section>;
}