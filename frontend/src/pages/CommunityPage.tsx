import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Heart, Plus, RefreshCw, Send, ShieldCheck, Sparkles, Trash2, Users, X } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthContext";

type Category = "showcase" | "tip" | "question";
type CommunityPost = {
  id: string;
  user_id: string;
  author_name: string;
  category: Category;
  title: string;
  body: string;
  created_at: string;
  neuralforge_community_likes?: { user_id: string }[];
};
type ReportReason = "spam" | "inappropriate" | "personal_info" | "harassment" | "other";

const categoryLabels: Record<Category, string> = {
  showcase: "Proyecto",
  tip: "Consejo",
  question: "Pregunta"
};
const categoryDescriptions: Record<Category, string> = {
  showcase: "Comparte algo que has creado en NeuralForge.",
  tip: "Explica un truco o aprendizaje útil.",
  question: "Pregunta a la comunidad sobre IA o programación."
};
const reportLabels: Record<ReportReason, string> = {
  spam: "Spam",
  inappropriate: "Contenido inapropiado",
  personal_info: "Datos personales",
  harassment: "Acoso o insultos",
  other: "Otro motivo"
};
const dateLabel = (value: string) => new Date(value).toLocaleString(undefined, {
  day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
});

export default function CommunityPage() {
  const { user, loading: authLoading } = useAuth();
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<"all" | Category>("all");
  const [composerOpen, setComposerOpen] = useState(false);
  const [category, setCategory] = useState<Category>("showcase");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [reportPost, setReportPost] = useState<CommunityPost | null>(null);
  const [reportReason, setReportReason] = useState<ReportReason>("inappropriate");
  const [reportDetails, setReportDetails] = useState("");
  const [deletePost, setDeletePost] = useState<CommunityPost | null>(null);

  const refresh = useCallback(async () => {
    if (!supabase || !user) { setPosts([]); setLoading(false); return; }
    setLoading(true);
    setError("");
    const { data, error: queryError } = await supabase
      .from("neuralforge_community_posts")
      .select("id,user_id,author_name,category,title,body,created_at,neuralforge_community_likes(user_id)")
      .order("created_at", { ascending: false })
      .limit(60);
    if (queryError) setError("No se pudo cargar la comunidad: " + queryError.message);
    else setPosts((data ?? []) as CommunityPost[]);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);

  const visiblePosts = useMemo(
    () => filter === "all" ? posts : posts.filter(post => post.category === filter),
    [posts, filter]
  );

  async function publishPost(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !user) return;
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (cleanTitle.length < 4 || cleanTitle.length > 80) { setError("El título debe tener entre 4 y 80 caracteres."); return; }
    if (cleanBody.length < 20 || cleanBody.length > 600) { setError("El texto debe tener entre 20 y 600 caracteres."); return; }
    if (/(https?:\/\/|www\.)/i.test(cleanTitle + " " + cleanBody)) { setError("Por seguridad, las publicaciones no admiten enlaces externos."); return; }
    setBusy(true); setError(""); setNotice("");
    const { error: insertError } = await supabase.from("neuralforge_community_posts").insert({
      user_id: user.id, category, title: cleanTitle, body: cleanBody
    });
    if (insertError) setError("No se pudo publicar: " + insertError.message);
    else {
      setNotice("¡Publicación compartida con la comunidad!");
      setTitle(""); setBody(""); setCategory("showcase"); setComposerOpen(false);
      await refresh();
    }
    setBusy(false);
  }

  async function toggleLike(post: CommunityPost) {
    if (!supabase || !user || post.user_id === user.id) return;
    const liked = (post.neuralforge_community_likes ?? []).some(item => item.user_id === user.id);
    setError(""); setNotice("");
    if (liked) {
      const { error: likeError } = await supabase.from("neuralforge_community_likes").delete().eq("post_id", post.id).eq("user_id", user.id);
      if (likeError) setError("No se pudo quitar el me gusta: " + likeError.message);
    } else {
      const { error: likeError } = await supabase.from("neuralforge_community_likes").insert({ post_id: post.id, user_id: user.id });
      if (likeError) setError("No se pudo añadir el me gusta: " + likeError.message);
    }
    await refresh();
  }

  async function submitReport(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !user || !reportPost) return;
    setBusy(true); setError(""); setNotice("");
    const { error: reportError } = await supabase.from("neuralforge_community_reports").insert({
      post_id: reportPost.id,
      reporter_id: user.id,
      reason: reportReason,
      details: reportDetails.trim()
    });
    if (reportError) setError(reportError.code === "23505" ? "Ya has enviado un aviso sobre esta publicación." : "No se pudo enviar el aviso: " + reportError.message);
    else { setNotice("Aviso enviado. Gracias por ayudar a cuidar la comunidad."); setReportPost(null); setReportDetails(""); }
    setBusy(false);
  }

  async function removePost() {
    if (!supabase || !user || !deletePost) return;
    setBusy(true); setError(""); setNotice("");
    const { error: deleteError } = await supabase.from("neuralforge_community_posts").delete().eq("id", deletePost.id).eq("user_id", user.id);
    if (deleteError) setError("No se pudo eliminar la publicación: " + deleteError.message);
    else { setDeletePost(null); setNotice("Publicación eliminada."); await refresh(); }
    setBusy(false);
  }

  if (authLoading) return <section className="route-page"><p>Cargando cuenta…</p></section>;
  if (!user) return <section className="route-page"><div className="page-kicker">NEURALFORGE / COMMUNITY</div><h1>NeuralForge Community</h1><p className="page-lead">Inicia sesión para descubrir proyectos y compartir tus ideas con otros creadores.</p><Link to="/account" className="primary-action">Iniciar sesión</Link></section>;

  return <section className="route-page community-page">
    <div className="page-kicker">NEURALFORGE / COMMUNITY</div>
    <div className="community-hero">
      <div className="community-hero-icon"><Users size={24}/></div>
      <div className="community-hero-copy"><div className="community-eyebrow"><Sparkles size={12}/> ESPACIO DE CREADORES · BETA</div><h1>NeuralForge Community</h1><p>Descubre proyectos, comparte lo que aprendes y ayuda a otros a crear.</p></div>
      <button className="primary-action community-compose-trigger" onClick={() => setComposerOpen(value => !value)}><Plus size={15}/> Crear publicación</button>
    </div>

    <div className="community-safety-note"><ShieldCheck size={17}/><span>Comunidad para usuarios con sesión iniciada. No publiques datos personales ni información privada. No se permiten enlaces externos; puedes denunciar contenido que incumpla las normas.</span></div>

    {error && <p role="alert" className="manager-alert">{error}</p>}
    {notice && <p role="status" className="community-notice">{notice}</p>}

    {composerOpen && <form className="route-panel community-composer" onSubmit={publishPost}>
      <div className="community-panel-heading"><div><h2>Comparte con la comunidad</h2><p>{categoryDescriptions[category]}</p></div><button type="button" className="models-refresh" onClick={() => setComposerOpen(false)} aria-label="Cerrar"><X size={15}/></button></div>
      <label>Tipo de publicación<select value={category} onChange={event => setCategory(event.target.value as Category)}><option value="showcase">Proyecto</option><option value="tip">Consejo</option><option value="question">Pregunta</option></select></label>
      <label>Título<input value={title} onChange={event => setTitle(event.target.value)} minLength={4} maxLength={80} required placeholder="Ej. Mi primer clasificador de imágenes"/></label>
      <label>Descripción<textarea value={body} onChange={event => setBody(event.target.value)} minLength={20} maxLength={600} required rows={4} placeholder="Explica qué has creado, qué has aprendido o qué necesitas resolver…"/></label>
      <div className="community-compose-footer"><small>{body.length}/600 · Sin enlaces externos ni datos personales</small><button className="primary-action" disabled={busy}><Send size={14}/>{busy ? "Publicando…" : "Publicar"}</button></div>
    </form>}

    <div className="community-toolbar">
      <div><h2>Explorar publicaciones</h2><p>{posts.length} publicaciones recientes</p></div>
      <button className="models-refresh" onClick={() => void refresh()} disabled={loading}><RefreshCw size={14}/>{loading ? "Actualizando…" : "Actualizar"}</button>
    </div>
    <div className="community-filters" role="group" aria-label="Filtrar publicaciones">
      {([{value:"all",label:"Todo"},{value:"showcase",label:"Proyectos"},{value:"tip",label:"Consejos"},{value:"question",label:"Preguntas"}] as const).map(item=><button key={item.value} className={filter===item.value?"active":""} onClick={() => setFilter(item.value)}>{item.label}</button>)}
    </div>

    {loading ? <div className="route-panel models-empty">Cargando comunidad…</div> : visiblePosts.length === 0 ? <div className="route-panel community-empty"><Users size={36}/><h3>{posts.length === 0 ? "La comunidad empieza contigo" : "No hay publicaciones en esta categoría"}</h3><p>{posts.length === 0 ? "Comparte tu primer proyecto, consejo o pregunta para abrir la conversación." : "Prueba otra categoría o vuelve a explorar todas las publicaciones."}</p>{posts.length===0&&<button className="primary-action" onClick={() => setComposerOpen(true)}><Plus size={14}/> Crear primera publicación</button>}</div> : <div className="community-feed">
      {visiblePosts.map(post => {
        const likes = post.neuralforge_community_likes ?? [];
        const liked = likes.some(item => item.user_id === user.id);
        const own = post.user_id === user.id;
        return <article className="route-panel community-post" key={post.id}>
          <div className="community-post-top"><div className="community-author-avatar">{post.author_name.slice(0,1).toUpperCase()}</div><div className="community-author"><b>{post.author_name}</b><small>{dateLabel(post.created_at)}</small></div><span className={"community-category "+post.category}>{categoryLabels[post.category]}</span></div>
          <h3>{post.title}</h3><p className="community-post-body">{post.body}</p>
          <div className="community-post-actions">
            <span className="community-like-count"><Heart size={14}/>{likes.length} me gusta</span>
            <div className="community-post-action-buttons">
              {!own && <><button className={liked?"liked":""} onClick={() => void toggleLike(post)} aria-label={liked?"Quitar me gusta":"Me gusta"}><Heart size={14}/>{liked?"Te gusta":"Me gusta"}</button><button onClick={() => {setReportPost(post);setReportReason("inappropriate");setReportDetails("");}}><AlertTriangle size={13}/> Denunciar</button></>}
              {own && <button onClick={() => setDeletePost(post)}><Trash2 size={13}/> Eliminar</button>}
            </div>
          </div>
        </article>;
      })}
    </div>}

    <div className="community-footer-note"><ShieldCheck size={15}/><span>Sin mensajes privados ni comentarios por ahora. Las publicaciones se pueden denunciar y cada autor puede eliminar las suyas. Los avisos quedan registrados; el panel de moderación se añadirá en una próxima versión.</span></div>

    {reportPost && <div className="nf-modal-backdrop" role="presentation" onMouseDown={event => {if(event.target===event.currentTarget&&!busy)setReportPost(null);}}>
      <section className="nf-confirm-modal community-dialog" role="dialog" aria-modal="true" aria-labelledby="community-report-title">
        <div className="nf-confirm-icon"><AlertTriangle size={19}/></div><h2 id="community-report-title">Denunciar publicación</h2><p>Elige el motivo. El aviso quedará registrado.</p>
        <form onSubmit={submitReport}><label>Motivo<select value={reportReason} onChange={event=>setReportReason(event.target.value as ReportReason)}>{Object.entries(reportLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>Detalles (opcional)<textarea rows={3} maxLength={240} value={reportDetails} onChange={event=>setReportDetails(event.target.value)} placeholder="Añade contexto si hace falta…"/></label><div className="nf-confirm-actions"><button type="button" className="nf-modal-secondary" onClick={()=>setReportPost(null)} disabled={busy}>Cancelar</button><button className="nf-modal-danger" disabled={busy}>{busy?"Enviando…":"Enviar aviso"}</button></div></form>
      </section>
    </div>}

    {deletePost && <div className="nf-modal-backdrop" role="presentation" onMouseDown={event => {if(event.target===event.currentTarget&&!busy)setDeletePost(null);}}>
      <section className="nf-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="community-delete-title"><div className="nf-confirm-icon"><Trash2 size={19}/></div><h2 id="community-delete-title">¿Eliminar publicación?</h2><p>«{deletePost.title}» dejará de aparecer en la comunidad.</p><div className="nf-confirm-actions"><button className="nf-modal-secondary" onClick={()=>setDeletePost(null)} disabled={busy}>Cancelar</button><button className="nf-modal-danger" onClick={()=>void removePost()} disabled={busy}>{busy?"Eliminando…":"Eliminar"}</button></div></section>
    </div>}
  </section>;
}
