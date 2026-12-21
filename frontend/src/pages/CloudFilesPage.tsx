import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownToLine, Cloud, Database, File, FileImage, FileText, FileUp, FolderOpen, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthContext";

type CloudFile = {
  name: string;
  bucket: "neuralforge-files" | "user-datasets";
  id: string | null;
  created_at?: string;
  updated_at?: string;
  metadata?: { size?: number; mimetype?: string; [key: string]: unknown } | null;
};

const BUCKET = "neuralforge-files";
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const formatSize = (bytes: number) => bytes < 1024
  ? bytes + " B"
  : bytes < 1024 * 1024
    ? (bytes / 1024).toFixed(1) + " KB"
    : (bytes / (1024 * 1024)).toFixed(1) + " MB";
const formatDate = (value?: string) => value
  ? new Date(value).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
  : "Fecha no disponible";
const displayName = (file: CloudFile) => file.bucket === "user-datasets" && file.name.length > 37 ? file.name.slice(37) : file.name.replace(/^[0-9]+-[0-9]+-/, "");
const safeFileName = (name: string) => name.normalize("NFKC").split("/").join("_").split(String.fromCharCode(92)).join("_").split(String.fromCharCode(0)).join("").trim().slice(0, 150) || "archivo";

export default function CloudFilesPage() {
  const { user, loading: authLoading } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<CloudFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<CloudFile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [dragging, setDragging] = useState(false);

  const refresh = useCallback(async () => {
    if (!supabase || !user) { setFiles([]); setLoading(false); return; }
    setLoading(true);
    setError("");
    const [generalResult, datasetResult] = await Promise.all([
      supabase.storage.from(BUCKET).list(user.id, { limit: 100, sortBy: { column: "created_at", order: "desc" } }),
      supabase.storage.from("user-datasets").list(user.id, { limit: 100, sortBy: { column: "created_at", order: "desc" } })
    ]);
    if (generalResult.error || datasetResult.error) setError("No se pudieron cargar todos los archivos: " + (generalResult.error?.message ?? datasetResult.error?.message));
    const generalFiles = (generalResult.data ?? []).filter(item => item.id !== null).map(item => ({ ...item, bucket: BUCKET }));
    const datasetFiles = (datasetResult.data ?? []).filter(item => item.id !== null).map(item => ({ ...item, bucket: "user-datasets" as const }));
    setFiles([...generalFiles, ...datasetFiles].sort((a,b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()) as CloudFile[]);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function uploadFiles(selected: FileList | File[]) {
    if (!supabase || !user || selected.length === 0) return;
    const batch = Array.from(selected);
    const tooLarge = batch.find(file => file.size > MAX_FILE_SIZE);
    if (tooLarge) { setError("«" + tooLarge.name + "» supera el límite de 50 MB."); return; }
    setUploading(true); setError(""); setMessage("");
    let uploaded = 0;
    for (const file of batch) {
      const fileName = safeFileName(file.name);
      const path = user.id + "/" + Date.now() + "-" + uploaded + "-" + fileName;
      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, {
        cacheControl: "3600",
        contentType: file.type || "application/octet-stream",
        upsert: false
      });
      if (uploadError) {
        setError("No se pudo subir «" + file.name + "»: " + uploadError.message);
        break;
      }
      uploaded += 1;
    }
    if (uploaded > 0) setMessage(uploaded === 1 ? "1 archivo subido correctamente." : uploaded + " archivos subidos correctamente.");
    await refresh();
    setUploading(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function downloadFile(file: CloudFile) {
    if (!supabase || !user) return;
    setError(""); setMessage("");
    const path = user.id + "/" + file.name;
    const { data, error: downloadError } = await supabase.storage.from(file.bucket).createSignedUrl(path, 60, { download: displayName(file) });
    if (downloadError || !data?.signedUrl) {
      setError("No se pudo preparar la descarga: " + (downloadError?.message ?? "URL no disponible."));
      return;
    }
    window.location.assign(data.signedUrl);
  }

  async function deleteFile() {
    if (!supabase || !user || !confirmDelete) return;
    setDeleting(true); setError(""); setMessage("");
    const { error: removeError } = await supabase.storage.from(confirmDelete.bucket).remove([user.id + "/" + confirmDelete.name]);
    if (removeError) setError("No se pudo eliminar el archivo: " + removeError.message);
    else {
      setMessage("Archivo eliminado de tu nube.");
      setConfirmDelete(null);
      await refresh();
    }
    setDeleting(false);
  }

  const totalBytes = files.reduce((sum, file) => sum + Number(file.metadata?.size ?? 0), 0);

  if (authLoading) return <section className="route-page"><p>Cargando cuenta…</p></section>;
  if (!user) return <section className="route-page"><div className="page-kicker">NEURALFORGE / CLOUD STORAGE</div><h1>Mis archivos en la nube</h1><p className="page-lead">Inicia sesión para guardar y gestionar tus archivos privados.</p><Link to="/account" className="primary-action">Iniciar sesión</Link></section>;

  return <section className="route-page">
    <div className="page-kicker">NEURALFORGE / CLOUD STORAGE</div>
    <div className="models-page-heading">
      <div><h1>Mis archivos</h1><p className="page-lead">Tu almacenamiento privado para datasets, imágenes, documentos y otros recursos.</p></div>
      <button className="models-refresh" onClick={() => void refresh()} disabled={loading || uploading}><RefreshCw size={14}/> {loading ? "Actualizando…" : "Actualizar"}</button>
    </div>

    <div className="metric-grid">
      <article className="metric-card"><FolderOpen/><span>Archivos guardados</span><strong>{loading ? "—" : files.length}</strong><small>Hasta 100 por categoría</small></article>
      <article className="metric-card"><Cloud/><span>Espacio utilizado</span><strong>{loading ? "—" : formatSize(totalBytes)}</strong><small>Almacenamiento de tu cuenta</small></article>
      <article className="metric-card"><FileUp/><span>Límite por archivo</span><strong>50 MB</strong><small>Bucket privado con acceso por usuario</small></article>
    </div>

    {error && <p role="alert" className="manager-alert">{error}</p>}
    {message && <p role="status" style={{color:"#9de5c7",fontSize:12}}>{message}</p>}

    <div
      className="route-panel"
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={event => { if (event.currentTarget === event.target) setDragging(false); }}
      onDrop={event => { event.preventDefault(); setDragging(false); void uploadFiles(event.dataTransfer.files); }}
      style={{padding:24,border:"1px dashed "+(dragging ? "#a78bfa" : "#51436c"),background:dragging ? "rgba(139,92,246,.09)" : undefined,textAlign:"center"}}
    >
      <div style={{width:48,height:48,margin:"0 auto 12px",display:"grid",placeItems:"center",borderRadius:14,background:"#211b31",color:"#c4a8ff"}}><Upload size={23}/></div>
      <h2 style={{margin:"0 0 7px",fontSize:16}}>Sube archivos a tu nube</h2>
      <p style={{margin:"0 auto 16px",maxWidth:500,color:"#9993aa",fontSize:11,lineHeight:1.6}}>Arrastra archivos aquí o selecciónalos desde tu dispositivo. Cada archivo puede ocupar hasta 50 MB.</p>
      <input ref={inputRef} type="file" multiple onChange={event => { if (event.target.files) void uploadFiles(event.target.files); }} style={{display:"none"}}/>
      <button className="primary-action" disabled={uploading} onClick={() => inputRef.current?.click()}><FileUp size={15}/> {uploading ? "Subiendo archivos…" : "Seleccionar archivos"}</button>
      <small style={{display:"block",marginTop:10,color:"#77758b"}}>Los archivos son privados: solo tu cuenta puede listarlos, descargarlos o eliminarlos.</small>
    </div>

    <div className="route-panel" style={{marginTop:18}}>
      <div className="list-heading"><h2>Archivos guardados</h2><span>{files.length} archivos</span></div>
      {loading ? <div className="models-empty">Cargando almacenamiento…</div> : files.length === 0 ? <div className="models-empty"><Cloud size={34}/><h3>Tu nube está vacía</h3><p>Sube tu primer archivo para tenerlo disponible en tu cuenta desde cualquier dispositivo.</p></div> : <div style={{display:"grid"}}>
        {files.map(file => {
          const mime = String(file.metadata?.mimetype ?? "");
          const Icon = mime.startsWith("image/") ? FileImage : mime.startsWith("text/") || mime.includes("json") || mime.includes("csv") ? FileText : File;
          return <div className="resource-row" key={file.name} style={{gap:12,flexWrap:"wrap"}}>
            <Icon size={20} color="#bca5f4"/>
            <div style={{flex:1,minWidth:160,overflow:"hidden"}}><b style={{display:"block",overflowWrap:"anywhere"}}>{displayName(file)}</b><small>{file.bucket === "user-datasets" ? "Dataset · " : "Archivo · "}{formatSize(Number(file.metadata?.size ?? 0))} · {mime || "Tipo desconocido"} · {formatDate(file.created_at)}</small></div>
            <button className="models-refresh" title="Descargar" aria-label={"Descargar "+file.name} onClick={() => void downloadFile(file)}><ArrowDownToLine size={14}/></button>
            {file.bucket === "user-datasets" ? <Link className="models-refresh" to="/datasets" title="Gestionar dataset" aria-label="Gestionar dataset"><Database size={14}/></Link> : <button className="models-refresh" title="Eliminar" aria-label={"Eliminar "+file.name} onClick={() => setConfirmDelete(file)}><Trash2 size={14}/></button>}
          </div>;
        })}
      </div>}
    </div>

    <div className="route-panel" style={{marginTop:18,borderColor:"#3a3150"}}>
      <div style={{display:"flex",alignItems:"center",gap:9,color:"#c4b5fd"}}><Cloud size={17}/><b style={{fontSize:12}}>Almacenamiento privado</b></div>
      <p style={{marginBottom:0,color:"#a8a2b8",fontSize:11,lineHeight:1.7}}>Los archivos se almacenan en Supabase Storage con políticas de seguridad por cuenta. Las descargas usan enlaces temporales que caducan automáticamente. Los datasets se muestran aquí como referencia, pero se gestionan desde Dataset Studio para mantener sincronizados sus registros y archivos. Los modelos siguen en Biblioteca de modelos.</p>
    </div>

    {confirmDelete && <div className="nf-modal-backdrop" role="presentation" onMouseDown={event => { if(event.target===event.currentTarget && !deleting) setConfirmDelete(null); }}>
      <section className="nf-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="nf-cloud-delete-title">
        <div className="nf-confirm-icon"><Trash2 size={20}/></div>
        <h2 id="nf-cloud-delete-title">¿Eliminar este archivo?</h2>
        <p>Se eliminará «{displayName(confirmDelete)}» de tu almacenamiento privado. Esta acción no se puede deshacer.</p>
        <div className="nf-confirm-actions"><button className="nf-modal-secondary" disabled={deleting} onClick={() => setConfirmDelete(null)}><X size={14}/> Cancelar</button><button className="nf-modal-danger" disabled={deleting} onClick={() => void deleteFile()}>{deleting ? "Eliminando…" : "Sí, eliminar"}</button></div>
      </section>
    </div>}
  </section>;
}
