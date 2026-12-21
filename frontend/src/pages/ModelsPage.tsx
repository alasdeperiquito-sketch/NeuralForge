import { apiFetch } from "../lib/api";
import { useEffect, useState } from "react";
import { BrainCircuit, Database, ExternalLink, RefreshCw, Trash2, X, AlertTriangle } from "lucide-react";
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
        <button className="models-refresh" onClick={loadModels} disabled={loading}><RefreshCw size={14}/> Actualizar</button>
      </div>
      <div className="models-summary">
        <div><Database size={17}/><span>Almacenamiento</span><b>Supabase · PostgreSQL</b></div>
        <div><BrainCircuit size={17}/><span>Modelos guardados</span><b>{models.length}</b></div>
      </div>
      <div className="route-panel">
        <div className="list-heading"><h2>Mis modelos</h2><span>{models.length} guardados</span></div>
        {loading ? <div className="models-empty">Cargando biblioteca…</div> : error ? (
          <div className="models-error"><b>No se pudo abrir la biblioteca</b><p>{error}</p><button onClick={loadModels}>Reintentar</button></div>
        ) : models.length === 0 ? (
          <div className="models-empty"><BrainCircuit size={32}/><h3>Aún no hay modelos guardados</h3><p>Entrena tu primera red neuronal. Al terminar, aparecerá aquí para que puedas probarla.</p><Link to="/training">Ir a entrenamiento <ExternalLink size={13}/></Link></div>
        ) : models.map(model => (
          <div className="resource-row saved-model-row" key={model.id}>
            <BrainCircuit size={19}/>
            <div><b>{model.name}</b><small>{model.model_type === "text-transformer" ? "Transformer de texto · Tokenizador por caracteres" : "MLP personalizado · " + (model.architecture?.dataset ?? "Dataset")} · {new Date(model.created_at).toLocaleString()}</small></div>
            <span>{model.metrics.accuracy != null ? `${model.metrics.accuracy}% accuracy` : model.metrics.rmse != null ? `RMSE ${model.metrics.rmse}` : "Entrenado"}</span>
            <Link to={`/models/${model.id}`}>Abrir <ExternalLink size={13}/></Link>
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
