import { useCallback, useEffect, useState } from "react";
import { Activity, ArrowUpRight, BrainCircuit, CheckCircle2, Cloud, Database, FolderKanban, FolderPlus, HardDrive, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, UserRound, Workflow } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthContext";

type Project = { id: string; name: string; description: string; created_at: string; updated_at: string };
type SavedDataset = { id: string; name: string; format: string; size_bytes: number; row_count: number; created_at: string };

const dateLabel = (value: string) => new Date(value).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
const sizeLabel = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export default function ProjectsPage() {
  const { user, loading: authLoading } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [datasets, setDatasets] = useState<SavedDataset[]>([]);
  const [profileDisplayName, setProfileDisplayName] = useState("");
  const [profileAvatarUrl, setProfileAvatarUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmProject, setConfirmProject] = useState<Project | null>(null);

  const refreshWorkspace = useCallback(async () => {
    if (!supabase || !user) { setProjects([]); setDatasets([]); setProfileDisplayName(""); setProfileAvatarUrl(""); setLoading(false); return; }
    setLoading(true); setError("");
    const [projectResult, datasetResult, profileResult] = await Promise.all([
      supabase.from("neuralforge_projects").select("id,name,description,created_at,updated_at").order("updated_at", { ascending: false }),
      supabase.from("neuralforge_datasets").select("id,name,format,size_bytes,row_count,created_at").order("created_at", { ascending: false }).limit(6),
      supabase.from("neuralforge_profiles").select("display_name,avatar_url").eq("user_id", user.id).maybeSingle()
    ]);
    if (projectResult.error) setError("Proyectos: " + projectResult.error.message);
    else setProjects((projectResult.data ?? []) as Project[]);
    if (datasetResult.error) setError(current => [current, "Datasets: " + datasetResult.error.message].filter(Boolean).join(" · "));
    else setDatasets((datasetResult.data ?? []) as SavedDataset[]);
    if (profileResult.error) setError(current => [current, "Perfil: " + profileResult.error.message].filter(Boolean).join(" · "));
    else {
      setProfileDisplayName(profileResult.data?.display_name ?? "");
      if (profileResult.data?.avatar_url) {
        const { data: signed } = await supabase.storage.from("neuralforge-avatars").createSignedUrl(profileResult.data.avatar_url, 3600);
        setProfileAvatarUrl(signed?.signedUrl ?? "");
      } else setProfileAvatarUrl("");
    }
    setLoading(false);
  }, [user?.id]);

  useEffect(() => { void refreshWorkspace(); }, [refreshWorkspace]);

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
    else { setMessage(editing ? "Proyecto actualizado." : "Proyecto creado en tu espacio privado."); resetForm(); await refreshWorkspace(); }
    setBusy(false);
  }

  async function removeProject(project: Project) {
    if (!supabase) return;
    setBusy(true); setError(""); setMessage("");
    const { error } = await supabase.from("neuralforge_projects").delete().eq("id", project.id);
    if (error) setError(error.message);
    else { setMessage("Proyecto eliminado."); setConfirmProject(null); if (editing === project.id) resetForm(); await refreshWorkspace(); }
    setBusy(false);
  }

  function beginEdit(project: Project) {
    setEditing(project.id); setName(project.name); setDescription(project.description);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (authLoading) return <section className="route-page"><p>Cargando cuenta…</p></section>;
  if (!user) return <section className="route-page"><div className="page-kicker">NEURALFORGE / WORKSPACE</div><h1>Mi espacio de trabajo</h1><p className="page-lead">Inicia sesión para acceder a tus proyectos y archivos sincronizados.</p><Link to="/account" className="primary-action">Iniciar sesión <ArrowUpRight size={14}/></Link></section>;

  const provider = String(user.app_metadata?.provider ?? "email");
  const providerLabel = provider === "google" ? "Google" : provider === "discord" ? "Discord" : provider === "github" ? "GitHub" : "Correo electrónico";

  return <section className="route-page">
    <div className="page-kicker">NEURALFORGE / PERSONAL WORKSPACE</div>
    <div className="models-page-heading">
      <div><h1>Mi espacio de trabajo</h1><p className="page-lead">Tu centro de control: proyectos, datasets y accesos a tus herramientas de IA.</p></div>
      <button className="models-refresh" onClick={() => void refreshWorkspace()} disabled={loading}><RefreshCw size={14}/> {loading ? "Actualizando…" : "Actualizar"}</button>
    </div>

    <div className="route-panel" style={{padding:18,marginBottom:18,display:"flex",alignItems:"center",gap:14,flexWrap:"wrap"}}>
      <span className="nf-avatar" style={{width:48,height:48,fontSize:18,display:"grid",placeItems:"center",overflow:"hidden"}}>{profileAvatarUrl ? <img src={profileAvatarUrl} alt="Foto de perfil" style={{width:"100%",height:"100%",objectFit:"cover"}}/> : <UserRound size={22}/>}</span>
      <div style={{flex:1,minWidth:190}}>
        <b style={{color:"#eee",fontSize:13}}>{profileDisplayName || user.email || "Cuenta NeuralForge"}</b>
        <div style={{fontSize:10,color:"#9291a6",marginTop:5}}>{user.email ?? "Cuenta privada"}</div>
        <div style={{fontSize:10,color:"#9291a6",marginTop:5}}>Sesión iniciada con {providerLabel} · Miembro desde {user.created_at ? dateLabel(user.created_at) : "—"}</div>
      </div>
      <span style={{display:"inline-flex",alignItems:"center",gap:6,fontSize:10,color:"#75ddb6",background:"#142b27",padding:"7px 10px",borderRadius:20}}><ShieldCheck size={13}/> Cuenta conectada</span>
    </div>

    <div className="metric-grid">
      <article className="metric-card"><FolderKanban/><span>Mis proyectos</span><strong>{loading ? "—" : projects.length}</strong><small>Privados y asociados a tu cuenta</small></article>
      <article className="metric-card"><Database/><span>Datasets en la nube</span><strong>{loading ? "—" : datasets.length}</strong><small>{datasets.length === 6 ? "Mostrando los 6 más recientes" : "Archivos guardados en Supabase"}</small></article>
      <article className="metric-card"><Cloud/><span>Sincronización</span><strong style={{fontSize:18}}>Supabase</strong><small>Proyectos y datasets protegidos por RLS</small></article>
    </div>

    <div className="quick-links">
      <Link to="/cloud"><Cloud size={15}/> Mis archivos en la nube <ArrowUpRight size={13}/></Link>
      <Link to="/datasets"><Database size={15}/> Dataset Studio <ArrowUpRight size={13}/></Link>
      <Link to="/models"><BrainCircuit size={15}/> Biblioteca de modelos <ArrowUpRight size={13}/></Link>
      <Link to="/training-manager"><Activity size={15}/> Training Manager <ArrowUpRight size={13}/></Link>
      <Link to="/nodes"><Workflow size={15}/> Editor de nodos <ArrowUpRight size={13}/></Link>
    </div>

    {error && <p role="alert" style={{color:"#ff9eae",fontSize:12}}>{error}</p>}
    {message && <p role="status" style={{color:"#9de5c7",fontSize:12}}>{message}</p>}

    <div className="route-panel" style={{padding:20,marginBottom:18}}>
      <div className="training-panel-heading"><div><h2>{editing ? "Editar proyecto" : "Crear proyecto"}</h2><p>Organiza datasets y experimentos en espacios de trabajo independientes.</p></div></div>
      <form onSubmit={saveProject} style={{display:"grid",gap:12,maxWidth:650}}>
        <label>Nombre del proyecto<input value={name} onChange={e=>setName(e.target.value)} maxLength={80} required placeholder="Ej. Clasificador de imágenes" style={{display:"block",width:"100%",marginTop:6,padding:11,borderRadius:7,border:"1px solid #343247",background:"#0b0b13",color:"#eee"}}/></label>
        <label>Descripción<textarea value={description} onChange={e=>setDescription(e.target.value)} maxLength={500} rows={3} placeholder="¿Qué quieres construir?" style={{display:"block",width:"100%",marginTop:6,padding:11,borderRadius:7,border:"1px solid #343247",background:"#0b0b13",color:"#eee",resize:"vertical"}}/></label>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="primary-action" disabled={busy}>{busy ? "Guardando…" : editing ? "Guardar cambios" : <><Plus size={15}/> Crear proyecto</>}</button>{editing && <button type="button" className="models-refresh" onClick={resetForm}>Cancelar</button>}</div>
      </form>
    </div>

    <div className="route-panel">
      <div className="list-heading"><h2>Proyectos recientes</h2><span>{projects.length} en total</span></div>
      {loading ? <div className="models-empty">Cargando tus proyectos…</div> : projects.length === 0 ? <div className="models-empty"><FolderKanban size={34}/><h3>Tu espacio empieza aquí</h3><p>Crea tu primer proyecto para organizar datasets, modelos y experimentos.</p></div> : projects.map(project=><div className="resource-row" key={project.id} style={{gap:12}}>
        <FolderKanban size={20}/><div style={{flex:1,minWidth:0}}><b>{project.name}</b><small>{project.description || "Sin descripción"} · Actualizado {dateLabel(project.updated_at)}</small></div>
        <button className="models-refresh" onClick={()=>beginEdit(project)} disabled={busy} title="Editar"><Pencil size={14}/></button>
        <button className="models-refresh" onClick={()=>setConfirmProject(project)} disabled={busy} title="Eliminar"><Trash2 size={14}/></button>
      </div>)}
    </div>

    <div className="route-panel">
      <div className="list-heading"><h2>Datasets recientes</h2><Link to="/datasets">Abrir Dataset Studio <ArrowUpRight size={13}/></Link></div>
      {loading ? <div className="models-empty">Cargando datasets…</div> : datasets.length === 0 ? <div className="models-empty"><HardDrive size={30}/><h3>Aún no hay datasets en la nube</h3><p>Importa un CSV o JSON desde Dataset Studio para guardarlo en tu cuenta.</p><Link to="/datasets">Importar dataset <ArrowUpRight size={13}/></Link></div> : datasets.map(item=><div className="resource-row" key={item.id}>
        <Database size={18}/><div><b>{item.name}</b><small>{item.format} · {item.row_count.toLocaleString()} filas · {sizeLabel(item.size_bytes)} · {dateLabel(item.created_at)}</small></div><CheckCircle2 size={15} color="#6edbb4"/>
      </div>)}
    </div>

    <div className="route-panel workspace-cloud-card" style={{borderColor:"#3a3150"}}>
      <div style={{display:"flex",alignItems:"center",gap:9,color:"#c4b5fd"}}><Cloud size={18}/><b style={{fontSize:12}}>Tu espacio personal y tu nube</b></div>
      <p>Mi espacio de trabajo es tu panel de control: aquí organizas proyectos, datasets y accesos. Mis archivos es tu biblioteca de almacenamiento: desde allí puedes subir, descargar y gestionar archivos generales. Los datasets se siguen administrando desde Dataset Studio para mantener sincronizados sus registros y archivos.</p>
      <Link to="/cloud" className="workspace-cloud-link">Abrir Mis archivos <ArrowUpRight size={14}/></Link>
    </div>
    {confirmProject && <div className="nf-modal-backdrop" role="presentation" onMouseDown={event => { if(event.target===event.currentTarget) setConfirmProject(null); }}>
      <section className="nf-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="nf-project-confirm-title">
        <div className="nf-confirm-icon"><Trash2 size={20}/></div>
        <h2 id="nf-project-confirm-title">¿Eliminar este proyecto?</h2>
        <p>Se eliminará «{confirmProject.name}». Los datasets asociados conservarán sus archivos y no se eliminarán.</p>
        <div className="nf-confirm-actions"><button className="nf-modal-secondary" onClick={()=>setConfirmProject(null)}>Cancelar</button><button className="nf-modal-danger" disabled={busy} onClick={()=>void removeProject(confirmProject)}>{busy ? "Eliminando…" : "Sí, eliminar proyecto"}</button></div>
      </section>
    </div>}
  </section>;
}
