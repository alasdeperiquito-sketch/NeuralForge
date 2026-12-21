import { apiFetch } from "../lib/api";
import { useEffect, useRef, useState } from "react";
import { BrainCircuit, Database, ExternalLink, RefreshCw, Trash2, X, AlertTriangle, Download, Upload, Search } from "lucide-react";
import { Link } from "react-router-dom";

const API = "https://neuralforge-api-qtzm.onrender.com";

type SavedModel = {
  id: string;
  name: string;
  model_type: string;
  metrics: { epochs?: number; loss?: number; accuracy?: number | null; rmse?: number | null };
  architecture?: { dataset?: string; task?: string };
  created_at: string;
};

export default function ModelsPage() {
  const [models, setModels] = useState<SavedModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [search, setSearch] = useState("");
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const visibleModels = models.filter(model => (model.name + " " + model.model_type).toLowerCase().includes(search.toLowerCase()));

  async function loadModels() {
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch(`${API}/api/models`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo cargar la biblioteca.");
      setModels(data.models);
    } catch (err) {
      setModels([]);
      setError(err instanceof Error ? err.message : "Error de conexión con el motor.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadModels(); }, []);

  async function exportModel(model: SavedModel) {
    try {
      const response = await apiFetch(`${API}/api/models/${model.id}/export`);
      if (!response.ok) { const data = await response.json(); throw new Error(data.detail || "No se pudo exportar."); }
      const blob = await response.blob(); const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = model.name.replace(/[^a-z0-9 _-]/gi, "").slice(0,48) + ".nfmodel"; link.click(); URL.revokeObjectURL(url);
    } catch (err) { setError(err instanceof Error ? err.message : "Error al exportar."); }
  }

  async function importModel(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    if (!file.name.endsWith(".nfmodel") || file.size > 20 * 1024 * 1024) { setError("Selecciona un archivo .nfmodel de máximo 20 MB."); return; }
    setImporting(true); setError(""); setImportMessage("");
    try {
      const buffer = await file.arrayBuffer(); const bytes = new Uint8Array(buffer); let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const response = await apiFetch(`${API}/api/models/import`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filename: file.name, archive_base64: btoa(binary) }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.detail || "No se pudo importar el modelo.");
      setImportMessage("Modelo importado correctamente."); await loadModels();
    } catch (err) { setError(err instanceof Error ? err.message : "Error al importar."); }
    finally { setImporting(false); }
  }

  async function deleteModel(model: SavedModel) {
    setDeletingId(model.id);
    setDeleteError("");
    try {
      const response = await apiFetch(`${API}/api/models/${model.id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo eliminar el modelo.");
      setModels(current => current.filter(item => item.id !== model.id));
      setConfirmingId(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Error al eliminar el modelo.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="route-page">
      <div className="page-kicker">NEURALFORGE / MODEL REGISTRY</div>
      <div className="models-page-heading">
        <div><h1>Modelos</h1><p className="page-lead">Biblioteca persistente de tus redes neuronales entrenadas.</p></div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><input ref={fileInputRef} type="file" accept=".nfmodel" onChange={importModel} style={{display:"none"}}/><button className="models-refresh" onClick={()=>fileInputRef.current?.click()} disabled={importing}><Upload size={14}/> {importing?"Importando…":"Importar"}</button><button className="models-refresh" onClick={loadModels} disabled={loading}><RefreshCw size={14}/> Actualizar</button></div>
      </div>
      <div className="models-summary">
        <div><Database size={17}/><span>Almacenamiento</span><b>Supabase · PostgreSQL</b></div>
        <div><BrainCircuit size={17}/><span>Modelos guardados</span><b>{models.length}</b></div>
      </div>
      <div className="route-panel">
        <div className="list-heading"><h2>Model Hub · Mis modelos</h2><span>{models.length} guardados</span></div>\n        {importMessage && <p className="community-notice">{importMessage}</p>}\n        <div className="model-hub-search"><Search size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar modelos por nombre o tipo…"/></div>
        {loading ? <div className="models-empty">Cargando biblioteca…</div> : error ? (
          <div className="models-error"><b>No se pudo abrir la biblioteca</b><p>{error}</p><button onClick={loadModels}>Reintentar</button></div>
        ) : models.length === 0 ? (
          <div className="models-empty"><BrainCircuit size={32}/><h3>Aún no hay modelos guardados</h3><p>Entrena tu primera red neuronal. Al terminar, aparecerá aquí para que puedas probarla.</p><Link to="/training">Ir a entrenamiento <ExternalLink size={13}/></Link></div>
        ) : visibleModels.length === 0 ? <div className="models-empty">No hay modelos que coincidan con la búsqueda.</div> : visibleModels.map(model => (
          <div className="resource-row saved-model-row" key={model.id}>
            <BrainCircuit size={19}/>
            <div><b>{model.name}</b><small>{model.model_type === "text-transformer" ? "Transformer de texto · Tokenizador por caracteres" : "MLP personalizado · " + (model.architecture?.dataset ?? "Dataset")} · {new Date(model.created_at).toLocaleString()}</small></div>
            <span>{model.metrics.accuracy != null ? `${model.metrics.accuracy}% accuracy` : model.metrics.rmse != null ? `RMSE ${model.metrics.rmse}` : "Entrenado"}</span>
            <Link to={`/models/${model.id}`}>Abrir <ExternalLink size={13}/></Link>\n            <button className="models-refresh" onClick={()=>exportModel(model)} title="Exportar archivo .nfmodel"><Download size={14}/></button>
            <button className="model-delete-trigger" onClick={() => { setConfirmingId(model.id); setDeleteError(""); }} aria-label={"Eliminar " + model.name} title="Eliminar modelo"><Trash2 size={15}/></button>
            {confirmingId === model.id && (
              <div className="model-delete-confirm" role="dialog" aria-label="Confirmar eliminación">
                <div className="model-delete-confirm-title"><AlertTriangle size={15}/> ¿Eliminar este modelo?</div>
                <p>Se borrarán sus pesos y métricas guardadas. Esta acción no se puede deshacer.</p>
                {deleteError && <small className="model-delete-error">{deleteError}</small>}
                <div className="model-delete-actions">
                  <button onClick={() => setConfirmingId(null)} disabled={deletingId === model.id}><X size={13}/> Cancelar</button>
                  <button className="danger" onClick={() => deleteModel(model)} disabled={deletingId === model.id}>{deletingId === model.id ? "Eliminando…" : "Sí, eliminar"}</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <p className="models-note">Los pesos se guardan en PostgreSQL y se cargan en el motor PyTorch para hacer predicciones. La biblioteca solo muestra modelos guardados correctamente.</p>
    </section>
  );
}
