import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, CloudUpload, Database, Download, FileJson, FileSpreadsheet, FolderOpen, SlidersHorizontal, Trash2, Upload, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthContext";

type DatasetRow = Record<string, string>;
type Dataset = { name: string; format: "CSV" | "JSON"; columns: string[]; rows: DatasetRow[]; bytes: number; file: File };
type SavedDataset = { id: string; name: string; format: "CSV" | "JSON"; storage_path: string; size_bytes: number; row_count: number; columns: string[]; created_at: string };
type MissingMode = "drop" | "fill";
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 50000;
const cellStyle: React.CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #29283a", textAlign: "left", whiteSpace: "nowrap", maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis" };
const fieldStyle: React.CSSProperties = { display: "block", width: "100%", padding: 10, background: "#0b0b13", border: "1px solid #343247", color: "#eee", borderRadius: 6, fontSize: 11 };

function parseCsv(source: string): DatasetRow[] {
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const semicolonCount = (firstLine.match(/;/g) ?? []).length;
  const delimiter = semicolonCount > commaCount ? ";" : ",";
  const records: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '"') {
      if (quoted && source[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) { row.push(field); field = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && source[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some(value => value.trim() !== "")) records.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some(value => value.trim() !== "")) records.push(row);
  if (records.length < 2) throw new Error("El CSV debe incluir una cabecera y al menos una fila de datos.");
  if (records.length - 1 > MAX_ROWS) throw new Error("El archivo supera el límite de 50.000 filas.");
  const headers = records[0].map((value, index) => value.trim() || `columna_${index + 1}`);
  return records.slice(1).map(values => Object.fromEntries(headers.map((header, index) => [header, values[index]?.trim() ?? ""])));
}

function parseJson(source: string): DatasetRow[] {
  const parsed: unknown = JSON.parse(source);
  const candidate = Array.isArray(parsed) ? parsed :
    parsed && typeof parsed === "object" && Array.isArray((parsed as { data?: unknown }).data) ? (parsed as { data: unknown[] }).data :
    parsed && typeof parsed === "object" && Array.isArray((parsed as { records?: unknown }).records) ? (parsed as { records: unknown[] }).records : null;
  if (!candidate || candidate.length === 0) throw new Error("El JSON debe ser una lista de objetos o contener una lista en «data» o «records».");
  if (candidate.length > MAX_ROWS) throw new Error("El archivo supera el límite de 50.000 filas.");
  if (!candidate.every(item => item && typeof item === "object" && !Array.isArray(item))) throw new Error("Cada elemento del JSON debe ser un objeto con columnas.");
  const headers = [...new Set(candidate.flatMap(item => Object.keys(item as Record<string, unknown>)))];
  if (!headers.length) throw new Error("No se encontraron columnas en el JSON.");
  return candidate.map(item => Object.fromEntries(headers.map(key => {
    const value = (item as Record<string, unknown>)[key];
    return [key, value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value)];
  })));
}

function inferType(values: string[]): string {
  const present = values.filter(value => value.trim() !== "");
  if (!present.length) return "Vacío";
  if (present.every(value => value === "true" || value === "false")) return "Booleano";
  if (present.every(value => Number.isFinite(Number(value)))) return "Numérico";
  return "Texto";
}
function csvCell(value: string | number) {
  const text = String(value);
  return /[",\n;]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export default function DatasetsPage() {
  const { user } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [features, setFeatures] = useState<string[]>([]);
  const [target, setTarget] = useState("");
  const [missingMode, setMissingMode] = useState<MissingMode>("drop");
  const [normalize, setNormalize] = useState(true);
  const [trainPercent, setTrainPercent] = useState(70);
  const [training, setTraining] = useState(false);
  const [trainingMessage, setTrainingMessage] = useState("");
  const [trainedModelId, setTrainedModelId] = useState("");
  const [savedDatasets, setSavedDatasets] = useState<SavedDataset[]>([]);
  const [savedDatasetId, setSavedDatasetId] = useState("");
  const [cloudMessage, setCloudMessage] = useState("");
  const [savingCloud, setSavingCloud] = useState(false);
  const [loadingSaved, setLoadingSaved] = useState(false);

  const columns = useMemo(() => dataset?.columns.map(name => ({
    name, type: inferType((dataset?.rows ?? []).map(row => row[name] ?? "")),
    filled: (dataset?.rows ?? []).filter(row => (row[name] ?? "").trim() !== "").length
  })) ?? [], [dataset]);
  const numericColumns = columns.filter(column => column.type === "Numérico").map(column => column.name);

  async function refreshSavedDatasets() {
    if (!supabase || !user) { setSavedDatasets([]); return; }
    setLoadingSaved(true);
    const { data, error } = await supabase.from("neuralforge_datasets").select("id,name,format,storage_path,size_bytes,row_count,columns,created_at").order("created_at", { ascending: false });
    if (error) setCloudMessage("No se pudieron cargar tus datasets guardados: " + error.message);
    else setSavedDatasets((data ?? []) as SavedDataset[]);
    setLoadingSaved(false);
  }

  useEffect(() => { void refreshSavedDatasets(); }, [user?.id]);

  async function saveDatasetToCloud(imported: Dataset) {
    if (!user || !supabase) {
      setCloudMessage("Dataset importado en esta sesión. Inicia sesión para guardarlo permanentemente en tu cuenta.");
      return;
    }
    setSavingCloud(true); setCloudMessage("Subiendo el archivo a tu espacio privado…");
    const safeName = imported.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${user.id}/${crypto.randomUUID()}-${safeName}`;
    const contentType = imported.format === "CSV" ? "text/csv" : "application/json";
    const { error: uploadError } = await supabase.storage.from("user-datasets").upload(storagePath, imported.file, { contentType, upsert: false });
    if (uploadError) {
      setCloudMessage("No se pudo subir el archivo: " + uploadError.message);
      setSavingCloud(false); return;
    }
    const { data, error: insertError } = await supabase.from("neuralforge_datasets").insert({
      user_id: user.id, name: imported.name, format: imported.format, storage_path: storagePath,
      size_bytes: imported.bytes, row_count: imported.rows.length, columns: imported.columns
    }).select("id").single();
    if (insertError) {
      await supabase.storage.from("user-datasets").remove([storagePath]);
      setCloudMessage("El archivo se subió, pero no se pudo registrar: " + insertError.message);
    } else {
      setSavedDatasetId(data.id);
      setCloudMessage("✓ Dataset guardado en tu cuenta y en Supabase Storage.");
      await refreshSavedDatasets();
    }
    setSavingCloud(false);
  }

  async function openSavedDataset(item: SavedDataset) {
    if (!supabase) return;
    setCloudMessage("Descargando dataset guardado…");
    const { data, error } = await supabase.storage.from("user-datasets").download(item.storage_path);
    if (error || !data) { setCloudMessage("No se pudo descargar el dataset: " + (error?.message ?? "archivo vacío")); return; }
    const file = new File([data], item.name, { type: item.format === "CSV" ? "text/csv" : "application/json" });
    setSavedDatasetId(item.id);
    await importFile(file, false);
    setCloudMessage("✓ Dataset recuperado desde tu cuenta.");
  }

  async function deleteSavedDataset(item: SavedDataset) {
    if (!supabase) return;
    const { error: rowError } = await supabase.from("neuralforge_datasets").delete().eq("id", item.id);
    if (rowError) { setCloudMessage("No se pudo eliminar: " + rowError.message); return; }
    const { error: fileError } = await supabase.storage.from("user-datasets").remove([item.storage_path]);
    if (fileError) setCloudMessage("Registro eliminado; el archivo requiere limpieza: " + fileError.message);
    else setCloudMessage("Dataset eliminado de tu cuenta.");
    if (savedDatasetId === item.id) setSavedDatasetId("");
    await refreshSavedDatasets();
  }

  async function importFile(file?: File, saveToCloud = true) {
    if (!file) return;
    setError(""); setDataset(null); setFeatures([]); setTarget("");
    if (!/\.(csv|json)$/i.test(file.name)) { setError("Formato no compatible. Selecciona un archivo .csv o .json."); return; }
    if (file.size > MAX_FILE_BYTES) { setError("El archivo supera el límite de 10 MB."); return; }
    setBusy(true);
    try {
      const source = await file.text();
      const isCsv = file.name.toLowerCase().endsWith(".csv");
      const rows = isCsv ? parseCsv(source) : parseJson(source);
      if (!rows.length) throw new Error("No se encontraron filas de datos.");
      const headers = [...new Set(rows.flatMap(row => Object.keys(row)))];
      const imported: Dataset = { name: file.name, format: isCsv ? "CSV" : "JSON", columns: headers, rows, bytes: file.size, file };
      setDataset(imported);
      setSavedDatasetId("");
      if (saveToCloud) await saveDatasetToCloud(imported);
      const types = headers.map(name => ({ name, type: inferType(rows.map(row => row[name] ?? "")) }));
      const numeric = types.filter(column => column.type === "Numérico").map(column => column.name);
      setFeatures(numeric);
      setTarget(types.find(column => !numeric.includes(column.name))?.name ?? headers.find(name => !numeric.includes(name)) ?? "");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo leer el archivo.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const prepared = useMemo(() => {
    if (!dataset || !features.length || !target || features.includes(target)) return null;
    const source = dataset.rows.filter(row => {
      const needed = [...features, target];
      return (row[target] ?? "").trim() !== "" && (missingMode === "fill" || features.every(name => (row[name] ?? "").trim() !== ""));
    });
    if (!source.length) return null;
    const means: Record<string, number> = {};
    const mins: Record<string, number> = {};
    const maxs: Record<string, number> = {};
    for (const name of features) {
      const values = source.map(row => Number(row[name])).filter(Number.isFinite);
      means[name] = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
      mins[name] = values.length ? Math.min(...values) : 0;
      maxs[name] = values.length ? Math.max(...values) : 0;
    }
    const targetValues = [...new Set(source.map(row => row[target]).filter(value => value.trim() !== ""))].sort();
    const targetNumeric = inferType(source.map(row => row[target])) === "Numérico";
    const labelMap = new Map(targetValues.map((value, index) => [value, index]));
    const rows = source.map((row, index) => {
      const values: Record<string, number | string> = {};
      for (const name of features) {
        const raw = row[name]?.trim() ?? "";
        const number = raw === "" ? means[name] : Number(raw);
        const range = maxs[name] - mins[name];
        values[name] = normalize && range > 0 ? (number - mins[name]) / range : number;
      }
      const rawTarget = row[target]?.trim() ?? "";
      values[target] = rawTarget === "" ? (targetNumeric ? 0 : -1) : targetNumeric ? Number(rawTarget) : (labelMap.get(rawTarget) ?? -1);
      return { values, originalIndex: index };
    });
    const shuffled = [...rows].sort((a, b) => ((a.originalIndex * 9301 + 49297) % 233280) - ((b.originalIndex * 9301 + 49297) % 233280));
    const trainCount = Math.max(1, Math.floor(shuffled.length * trainPercent / 100));
    const remaining = shuffled.length - trainCount;
    const validationCount = remaining > 1 ? Math.max(1, Math.floor(remaining / 2)) : remaining;
    const labeled = shuffled.map((row, index) => ({ ...row, split: index < trainCount ? "Entrenamiento" : index < trainCount + validationCount ? "Validación" : "Prueba" }));
    return { rows: labeled, targetValues, targetNumeric, removed: dataset.rows.length - source.length, trainCount, validationCount, testCount: shuffled.length - trainCount - validationCount };
  }, [dataset, features, target, missingMode, normalize, trainPercent]);

  async function sendToTraining() {
    if (!prepared || !dataset) return;
    if (features.length > 16) { setTrainingMessage("El motor admite hasta 16 columnas de entrada."); return; }
    const trainingRows = prepared.rows.filter(row => row.split === "Entrenamiento");
    if (trainingRows.length < 2) { setTrainingMessage("Necesitas al menos dos filas de entrenamiento."); return; }
    const classification = !prepared.targetNumeric;
    if (classification && (prepared.targetValues.length < 2 || prepared.targetValues.length > 10)) { setTrainingMessage("La clasificación necesita entre 2 y 10 categorías distintas."); return; }
    const targets = trainingRows.map(row => Number(row.values[target]));
    if (targets.some(value => !Number.isFinite(value) || (classification && (!Number.isInteger(value) || value < 0)))) { setTrainingMessage("Hay etiquetas no válidas. Revisa la columna objetivo y los valores ausentes."); return; }
    setTraining(true); setTrainingMessage("Enviando las filas de entrenamiento a PyTorch…"); setTrainedModelId("");
    try {
      const response = await fetch("https://neuralforge-api-qtzm.onrender.com/api/training/uploaded-runs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: dataset.name.replace(/\.(csv|json)$/i, "") + " · NeuralForge",
          features: trainingRows.map(row => features.map(name => Number(row.values[name]))), targets,
          input_features: features.length, task: classification ? "classification" : "regression",
          class_labels: classification ? prepared.targetValues : [],
          hidden_layers: [32, 16], activation: "relu", optimizer: "adam", epochs: 60, learning_rate: 0.01
        })
      });
      const job = await response.json();
      if (!response.ok) throw new Error(job.detail || "No se pudo iniciar el entrenamiento.");
      setTrainingMessage("Entrenamiento iniciado. Preparando la red…");
      let current = job;
      for (let attempt = 0; attempt < 600 && (current.status === "queued" || current.status === "running"); attempt++) {
        await new Promise(resolve => window.setTimeout(resolve, 1000));
        const statusResponse = await fetch("https://neuralforge-api-qtzm.onrender.com/api/training/custom-runs/" + job.id);
        if (!statusResponse.ok) throw new Error("Se perdió la conexión con el entrenamiento.");
        current = await statusResponse.json();
        setTrainingMessage(current.status === "completed" ? "¡Modelo entrenado y guardado!" : current.status === "failed" ? current.error || "El entrenamiento ha fallado." : "Entrenando con tus datos… Época " + current.epoch + "/" + current.epochs + " · " + current.progress + "%");
      }
      if (current.status === "completed" && current.model_id) setTrainedModelId(current.model_id);
      else if (current.status !== "failed") setTrainingMessage("El entrenamiento sigue activo en el servidor. Consulta la biblioteca de modelos más tarde.");
    } catch (reason) { setTrainingMessage(reason instanceof Error ? reason.message : "Error al conectar con PyTorch."); }
    finally { setTraining(false); }
  }

  function downloadPrepared() {
    if (!prepared) return;
    const headers = [...features, target, "conjunto"];
    const lines = [headers.map(csvCell).join(","), ...prepared.rows.map(row => [...features.map(name => String(row.values[name])), String(row.values[target]), row.split].map(csvCell).join(","))];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "neuralforge_dataset_preparado.csv"; anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="route-page">
      <div className="page-kicker">NEURALFORGE / DATA WORKSPACE</div>
      <h1>Dataset Studio</h1>
      <p className="page-lead">Importa, inspecciona y prepara tus propios datos para entrenar redes neuronales.</p>
      <div className="metric-grid">
        <article className="metric-card"><Database/><span>Dataset cargado</span><strong>{dataset ? "1" : "0"}</strong><small>Sesión actual</small></article>
        <article className="metric-card"><FileSpreadsheet/><span>Filas</span><strong>{dataset ? dataset.rows.length.toLocaleString("es-ES") : "—"}</strong><small>Registros detectados</small></article>
        <article className="metric-card"><FileJson/><span>Columnas</span><strong>{dataset?.columns.length ?? "—"}</strong><small>Características detectadas</small></article>
        <article className="metric-card"><CheckCircle2/><span>Formato</span><strong>{dataset?.format ?? "—"}</strong><small>CSV o JSON</small></article>
      </div>
      {user && <div className="route-panel" style={{ marginBottom: 18 }}>
        <div className="list-heading"><h2><FolderOpen size={16}/> Mis datasets guardados</h2><span>{savedDatasets.length} en tu cuenta</span></div>
        {loadingSaved ? <p style={{padding:16,color:"#9693a8"}}>Cargando tus datasets…</p> : savedDatasets.length === 0 ? <p style={{padding:16,color:"#9693a8",fontSize:12}}>Todavía no has guardado datasets en tu cuenta.</p> : savedDatasets.map(item => <div className="resource-row" key={item.id}>
          <Database size={17}/><div><b>{item.name}</b><small>{item.row_count.toLocaleString("es-ES")} filas · {item.columns.length} columnas · {item.format} · {new Date(item.created_at).toLocaleDateString("es-ES")}</small></div>
          <button onClick={() => openSavedDataset(item)} style={{color:"#c4b5fd"}}>Abrir</button>
          <button onClick={() => deleteSavedDataset(item)} aria-label={"Eliminar "+item.name} style={{color:"#f59aa9"}}><Trash2 size={15}/></button>
        </div>)}
      </div>}
      {cloudMessage && <p role="status" style={{color:"#c4b5fd",fontSize:11,margin:"0 0 14px"}}>{cloudMessage}</p>}
      <div className="route-panel" style={{ marginBottom: 18 }}>
        <div className="list-heading"><h2><Upload size={16}/> Importar datos</h2><span>Máximo 10 MB · 50.000 filas</span></div>
        <input ref={inputRef} type="file" accept=".csv,.json,application/json,text/csv" style={{ display: "none" }} onChange={event => importFile(event.target.files?.[0])}/>
        <div role="button" tabIndex={0} onClick={() => inputRef.current?.click()} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") inputRef.current?.click(); }} onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); importFile(event.dataTransfer.files?.[0]); }}
          style={{ margin: 16, minHeight: 180, border: `1px dashed ${dragging ? "#a78bfa" : "#51436f"}`, borderRadius: 12, background: dragging ? "#211a32" : "#12121d", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", gap: 10, cursor: "pointer", padding: 22, textAlign: "center" }}>
          <span style={{ width: 48, height: 48, display: "grid", placeItems: "center", borderRadius: 14, color: "#c5a5ff", background: "#2b2042" }}><Upload size={23}/></span>
          <b style={{ color: "#e5dcf7" }}>{busy ? "Leyendo dataset…" : "Arrastra tu archivo aquí"}</b>
          <span style={{ color: "#9290a5", fontSize: 12 }}>o haz clic para buscarlo en tu dispositivo</span>
          <span style={{ color: "#a78bfa", fontSize: 11 }}>Formatos admitidos: .CSV · .JSON</span>
        </div>
        {error && <div style={{ margin: "0 16px 16px", padding: 12, borderRadius: 8, background: "#321b25", color: "#ffb5c1", display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}><AlertCircle size={16}/>{error}</div>}
      </div>
      {dataset && <>
        <div className="route-panel" style={{ marginBottom: 18 }}>
          <div className="list-heading"><h2><Database size={16}/> {dataset.name}</h2><div style={{display:"flex",gap:12,alignItems:"center"}}>
            {!savedDatasetId && user && <button onClick={() => saveDatasetToCloud(dataset)} disabled={savingCloud} style={{display:"flex",alignItems:"center",gap:6,color:"#c4b5fd"}}><CloudUpload size={14}/>{savingCloud ? "Guardando…" : "Guardar en mi cuenta"}</button>}
            <button onClick={() => { setDataset(null); setFeatures([]); setTarget(""); setSavedDatasetId(""); }} style={{ display: "flex", alignItems: "center", gap: 6 }}><X size={14}/> Quitar</button>
          </div></div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 18, padding: "0 16px 16px", color: "#a4a2b5", fontSize: 11 }}>
            <span>{dataset.rows.length.toLocaleString("es-ES")} filas</span><span>{dataset.columns.length} columnas</span><span>{(dataset.bytes / 1024).toFixed(1)} KB</span><span style={{ color: "#6edbb4" }}>✓ Importado correctamente</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
              <thead><tr style={{ background: "#171522", color: "#c9b5f5" }}>{columns.map(column => <th key={column.name} style={cellStyle}>{column.name}</th>)}</tr></thead>
              <tbody>{dataset.rows.slice(0, 8).map((row, index) => <tr key={index}>{dataset.columns.map(column => <td key={column} style={{ ...cellStyle, color: "#c3c0d0" }}>{row[column] || <span style={{ color: "#5f5d70" }}>—</span>}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <div style={{ padding: 12, color: "#858397", fontSize: 10 }}>Vista previa de {Math.min(8, dataset.rows.length)} de {dataset.rows.length.toLocaleString("es-ES")} filas.</div>
        </div>
        <div className="route-panel" style={{ marginBottom: 18 }}>
          <div className="list-heading"><h2>Esquema de columnas</h2><span>{columns.length} características</span></div>
          {columns.map(column => <div className="resource-row" key={column.name}><Database size={17}/><div><b>{column.name}</b><small>{column.type} · {column.filled.toLocaleString("es-ES")} valores · {dataset.rows.length - column.filled} vacíos</small></div><span>{column.type}</span></div>)}
        </div>
        <div className="route-panel" style={{ marginBottom: 18 }}>
          <div className="training-panel-heading"><div><h2><SlidersHorizontal size={16}/> Preparación de datos</h2><p>Configura las columnas y transforma el dataset antes de entrenar.</p></div><span className="engine-pill"><i/> LOCAL</span></div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 18 }}>
            <div>
              <label>Columna objetivo (lo que quieres predecir)</label>
              <select value={target} onChange={event => setTarget(event.target.value)} style={fieldStyle}>
                <option value="">Selecciona una columna</option>
                {dataset.columns.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
            <div>
              <label>Valores ausentes</label>
              <select value={missingMode} onChange={event => setMissingMode(event.target.value as MissingMode)} style={fieldStyle}>
                <option value="drop">Eliminar filas incompletas</option>
                <option value="fill">Rellenar valores numéricos con la media</option>
              </select>
            </div>
            <div>
              <label>Datos para entrenamiento: {trainPercent}%</label>
              <input type="range" min="60" max="90" step="5" value={trainPercent} onChange={event => setTrainPercent(Number(event.target.value))} style={{ width: "100%", accentColor: "#9c79e8" }}/>
              <small style={{ color: "#77768c", fontSize: 10 }}>El resto se divide entre validación y prueba.</small>
            </div>
          </div>
          <label style={{ marginTop: 18 }}>Columnas de entrada (características numéricas)</label>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 8 }}>
            {numericColumns.map(name => <label key={name} style={{ display: "flex", alignItems: "center", gap: 8, padding: 10, margin: 0, border: "1px solid #343247", borderRadius: 6, background: "#0d0d16", color: "#c7c2d5" }}><input type="checkbox" checked={features.includes(name)} disabled={name === target} onChange={event => setFeatures(current => event.target.checked ? [...current, name] : current.filter(item => item !== name))}/>{name}</label>)}
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 9, marginTop: 16 }}><input type="checkbox" checked={normalize} onChange={event => setNormalize(event.target.checked)}/> Normalizar entradas numéricas (escala 0–1)</label>
          <p style={{ color: "#858397", fontSize: 10, lineHeight: 1.6 }}>Las etiquetas de texto de la columna objetivo se convierten en números. Las columnas de entrada disponibles son las detectadas como numéricas.</p>
        </div>
        <div className="route-panel">
          <div className="list-heading"><h2>Dataset preparado</h2>{prepared && <button onClick={downloadPrepared} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><Download size={14}/> Exportar CSV</button>}</div>
          {!features.length || !target || features.includes(target) ? <p>Selecciona al menos una entrada numérica y una columna objetivo diferente para preparar los datos.</p> : !prepared ? <p>No hay filas válidas con esta configuración. Revisa las columnas seleccionadas.</p> : <>
            <div className="metric-grid">
              <article className="metric-card"><span>Filas preparadas</span><strong>{prepared.rows.length}</strong><small>{prepared.removed} filas eliminadas</small></article>
              <article className="metric-card"><span>Entrenamiento</span><strong>{prepared.trainCount}</strong><small>{trainPercent}% aproximado</small></article>
              <article className="metric-card"><span>Validación</span><strong>{prepared.validationCount}</strong><small>Para comprobar el aprendizaje</small></article>
              <article className="metric-card"><span>Prueba</span><strong>{prepared.testCount}</strong><small>Para evaluación final</small></article>
            </div>
            <p style={{ color: "#a7a3b8", fontSize: 10 }}>Objetivo: <b>{target}</b> · {prepared.targetNumeric ? "Regresión / valor numérico" : `Clasificación · ${prepared.targetValues.length} categorías codificadas`}</p>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                <thead><tr style={{ background: "#171522", color: "#c9b5f5" }}>{[...features, target, "conjunto"].map(name => <th key={name} style={cellStyle}>{name}</th>)}</tr></thead>
                <tbody>{prepared.rows.slice(0, 8).map((row, index) => <tr key={index}>{[...features, target].map(name => <td key={name} style={cellStyle}>{Number(row.values[name]).toFixed(3)}</td>)}<td style={cellStyle}>{row.split}</td></tr>)}</tbody>
              </table>
            </div>
            {!prepared.targetNumeric && <p style={{ color: "#858397", fontSize: 10 }}>Codificación de etiquetas: {prepared.targetValues.map((value, index) => `${value} = ${index}`).join(" · ")}</p>}
            <div style={{ marginTop: 18, padding: 16, border: "1px solid #49366e", borderRadius: 10, background: "#151020" }}>
              <h3 style={{ margin: "0 0 7px", color: "#e5dcf7" }}>Entrenar con este dataset</h3>
              <p style={{ color: "#a7a3b8", fontSize: 11, lineHeight: 1.6 }}>Se enviarán solo las filas de entrenamiento. NeuralForge creará una red MLP con capas 32 → 16, entrenará 60 épocas y guardará el modelo en tu biblioteca.</p>
              <button className="primary-action" onClick={sendToTraining} disabled={training || !prepared || features.length > 16 || (!prepared.targetNumeric && (prepared.targetValues.length < 2 || prepared.targetValues.length > 10))}>{training ? "Entrenando…" : "Enviar al entrenamiento"}</button>
              {trainingMessage && <p role="status" style={{ color: "#c4b5fd", fontSize: 11, marginTop: 10 }}>{trainingMessage}</p>}
              {trainedModelId && <a href={"/models/" + trainedModelId} style={{ display: "inline-block", marginTop: 8, color: "#c4b5fd" }}>Abrir y probar el modelo entrenado →</a>}
            </div>
          </>}
        </div>
      </>}
      <p style={{ color: "#77768b", fontSize: 11, marginTop: 16 }}>Los archivos originales se guardan en un espacio privado de Supabase Storage vinculado a tu cuenta. La preparación se realiza en el navegador; al entrenar, se envían las filas de entrenamiento al motor PyTorch.</p>
    </section>
  );
}
