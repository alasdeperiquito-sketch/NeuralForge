import { useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Database, FileJson, FileSpreadsheet, Upload, X } from "lucide-react";

type DatasetRow = Record<string, string>;
type Dataset = { name: string; format: "CSV" | "JSON"; columns: string[]; rows: DatasetRow[]; bytes: number };
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 50000;
const cellStyle: React.CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #29283a", textAlign: "left", whiteSpace: "nowrap", maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis" };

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

export default function DatasetsPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const columns = useMemo(() => dataset?.columns.map(name => ({
    name, type: inferType((dataset?.rows ?? []).slice(0, 1000).map(row => row[name] ?? "")),
    filled: (dataset?.rows ?? []).filter(row => (row[name] ?? "").trim() !== "").length
  })) ?? [], [dataset]);

  async function importFile(file?: File) {
    if (!file) return;
    setError(""); setDataset(null);
    if (!/\.(csv|json)$/i.test(file.name)) { setError("Formato no compatible. Selecciona un archivo .csv o .json."); return; }
    if (file.size > MAX_FILE_BYTES) { setError("El archivo supera el límite de 10 MB."); return; }
    setBusy(true);
    try {
      const source = await file.text();
      const isCsv = file.name.toLowerCase().endsWith(".csv");
      const rows = isCsv ? parseCsv(source) : parseJson(source);
      if (!rows.length) throw new Error("No se encontraron filas de datos.");
      const headers = [...new Set(rows.flatMap(row => Object.keys(row)))];
      setDataset({ name: file.name, format: isCsv ? "CSV" : "JSON", columns: headers, rows, bytes: file.size });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo leer el archivo.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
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
          <div className="list-heading"><h2><Database size={16}/> {dataset.name}</h2><button onClick={() => setDataset(null)} style={{ display: "flex", alignItems: "center", gap: 6 }}><X size={14}/> Quitar</button></div>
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
        <div className="route-panel">
          <div className="list-heading"><h2>Esquema de columnas</h2><span>{columns.length} características</span></div>
          {columns.map(column => <div className="resource-row" key={column.name}><Database size={17}/><div><b>{column.name}</b><small>{column.type} · {column.filled.toLocaleString("es-ES")} valores · {dataset.rows.length - column.filled} vacíos</small></div><span>{column.type}</span></div>)}
        </div>
      </>}
      <p style={{ color: "#77768b", fontSize: 11, marginTop: 16 }}>En esta primera versión, el dataset se procesa localmente en tu navegador y no se sube a ningún servidor. La conexión con el entrenador y el guardado en tu biblioteca serán la siguiente fase.</p>
    </section>
  );
}
