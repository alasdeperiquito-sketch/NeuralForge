import { useEffect, useState } from "react";
import { FolderKanban, Plus, Pencil, Trash2, RefreshCw, Database, BrainCircuit } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthContext";

type Project = { id: string; name: string; description: string; created_at: string; updated_at: string };

export default function ProjectsPage() {
  const { user, loading: authLoading } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [editing, setEditing] = useState<string | null>(null);

  async function loadProjects() {
    if (!supabase || !user) { setProjects([]); setLoading(false); return; }
    setLoading(true); setError("");
    const { data, error } = await supabase.from("neuralforge_projects")
      .select("id,name,description,created_at,updated_at").order("updated_at", { ascending: false });
    if (error) setError(error.message);
    else setProjects((data ?? []) as Project[]);
    setLoading(false);
  }

  useEffect(() => { void loadProjects(); }, [user?.id]);

  function resetForm() { setName(""); setDescription(""); setEditing(null); }

  async function saveProject(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !user) return;
    const cleanName = name.trim();
    if (!cleanName) { setError("Escribe un nombre para el proyecto."); return; }
    setBusy(true); setError(""); setMessage("");
    const result = editing
      ? await supabase.from("neuralforge_projects").update({ name: cleanName, description: description.trim(), updated_at: new Date().toISOString() }).eq("id", editing)
      : await supabase.from("neuralforge_projects").insert({ user_id: user.id, name: cleanName, description: description.trim() });
    if (result.error) setError(result.error.message);
    else { setMessage(editing ? "Proyecto actualizado." : "Proyecto creado en tu espacio privado."); resetForm(); await loadProjects(); }
    setBusy(false);
  }

  async function removeProject(project: Project) {
    if (!supabase) return;
    if (!window.confirm("¿Eliminar el proyecto «" + project.name + "»? Los datasets asociados conservarán sus archivos.")) return;
    setBusy(true); setError(""); setMessage("");
    const { error } = await supabase.from("neuralforge_projects").delete().eq("id", project.id);
    if (error) setError(error.message);
    else { setMessage("Proyecto eliminado."); if (editing === project.id) resetForm(); await loadProjects(); }
    setBusy(false);
  }

  function beginEdit(project: Project) {
    setEditing(project.id); setName(project.name); setDescription(project.description);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (authLoading) return <section className="route-page"><p>Cargando cuenta…</p></section>;
  if (!user) return <section className="route-page"><div className="page-kicker">NEURALFORGE / PROJECTS</div><h1>Mis proyectos</h1><p className="page-lead">Inicia sesión para crear un espacio privado.</p><Link to="/account" className="primary-action">Iniciar sesión</Link></section>;

  return <section className="route-page">
    <div className="page-kicker">NEURALFORGE / WORKSPACE / PROJECTS</div>
    <div className="models-page-heading"><div><h1>Mis proyectos</h1><p className="page-lead">Organiza tus trabajos de IA en espacios privados asociados a tu cuenta.</p></div><button className="models-refresh" onClick={loadProjects} disabled={loading}><RefreshCw size={14}/> Actualizar</button></div>
    <div className="metric-grid">
      <article className="metric-card"><FolderKanban/><span>Proyectos</span><strong>{projects.length}</strong><small>En tu espacio privado</small></article>
      <article className="metric-card"><Database/><span>Dataset Studio</span><strong>Conectado</strong><small>Los datasets se organizarán por proyecto en el siguiente paso</small></article>
      <article className="metric-card"><BrainCircuit/><span>Model Registry</span><strong>Próxima integración</strong><small>Vinculación segura de modelos por usuario</small></article>
    </div>
    <div className="route-panel" style={{padding:20,marginBottom:18}}>
      <div className="training-panel-heading"><div><h2>{editing ? "Editar proyecto" : "Crear proyecto"}</h2><p>Nombre y descripción para identificar tu trabajo.</p></div></div>
      <form onSubmit={saveProject} style={{display:"grid",gap:12,maxWidth:650}}>
        <label>Nombre del proyecto<input value={name} onChange={e=>setName(e.target.value)} maxLength={80} required placeholder="Ej. Clasificador de imágenes" style={{display:"block",width:"100%",marginTop:6,padding:11,borderRadius:7,border:"1px solid #343247",background:"#0b0b13",color:"#eee"}}/></label>
        <label>Descripción<textarea value={description} onChange={e=>setDescription(e.target.value)} maxLength={500} rows={3} placeholder="¿Qué quieres construir?" style={{display:"block",width:"100%",marginTop:6,padding:11,borderRadius:7,border:"1px solid #343247",background:"#0b0b13",color:"#eee",resize:"vertical"}}/></label>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="primary-action" disabled={busy}>{busy ? "Guardando…" : editing ? "Guardar cambios" : <><Plus size={15}/> Crear proyecto</>}</button>{editing && <button type="button" className="models-refresh" onClick={resetForm}>Cancelar</button>}</div>
      </form>
    </div>
    {error && <p role="alert" style={{color:"#ff9eae"}}>{error}</p>}
    {message && <p role="status" style={{color:"#9de5c7"}}>{message}</p>}
    <div className="route-panel">
      <div className="list-heading"><h2>Tu espacio de trabajo</h2><span>{projects.length} proyectos</span></div>
      {loading ? <div className="models-empty">Cargando proyectos…</div> : projects.length === 0 ? <div className="models-empty"><FolderKanban size={34}/><h3>Tu espacio empieza aquí</h3><p>Crea tu primer proyecto para organizar datasets, modelos y experimentos.</p></div> : projects.map(project=><div className="resource-row" key={project.id} style={{gap:12}}>
        <FolderKanban size={20}/><div style={{flex:1,minWidth:0}}><b>{project.name}</b><small>{project.description || "Sin descripción"} · Creado {new Date(project.created_at).toLocaleDateString()}</small></div>
        <button className="models-refresh" onClick={()=>beginEdit(project)} disabled={busy} title="Editar"><Pencil size={14}/></button>
        <button className="models-refresh" onClick={()=>void removeProject(project)} disabled={busy} title="Eliminar"><Trash2 size={14}/></button>
      </div>)}
    </div>
  </section>;
}
