import { useCallback, useEffect, useState } from "react";
import { Terminal, RefreshCw, Send, Activity } from "lucide-react";
import { apiFetch } from "../lib/api";

const API = "https://neuralforge-api-qtzm.onrender.com";
type Job = { id: string; name: string; status: string; epoch: number; epochs: number; progress: number };
type Log = { time: string; level: string; message: string };

export default function ConsolePage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selected, setSelected] = useState("");
  const [logs, setLogs] = useState<Log[]>([]);
  const [command, setCommand] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const refreshJobs = useCallback(async () => {
    try {
      const response = await apiFetch(`${API}/api/training/jobs`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudieron cargar los entrenamientos.");
      setJobs(data);
      setSelected(current => current || data[0]?.id || "");
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Error de conexión."); }
  }, []);

  const refreshLogs = useCallback(async () => {
    if (!selected) { setLogs([]); return; }
    try {
      const response = await apiFetch(`${API}/api/training/jobs/${selected}/logs`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudieron cargar los registros.");
      setLogs(data.logs || []);
    } catch (e) { setError(e instanceof Error ? e.message : "Error al leer la consola."); }
  }, [selected]);

  useEffect(() => { refreshJobs(); const timer = window.setInterval(refreshJobs, 5000); return () => window.clearInterval(timer); }, [refreshJobs]);
  useEffect(() => { refreshLogs(); const timer = window.setInterval(refreshLogs, 2000); return () => window.clearInterval(timer); }, [refreshLogs]);

  async function runCommand(event: React.FormEvent) {
    event.preventDefault();
    const value = command.trim();
    if (!value || !selected || sending) return;
    setSending(true);
    try {
      const response = await apiFetch(`${API}/api/training/jobs/${selected}/console`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ command: value })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo ejecutar el comando.");
      setCommand("");
      await refreshLogs();
      await refreshJobs();
    } catch (e) { setError(e instanceof Error ? e.message : "Error al ejecutar el comando."); }
    finally { setSending(false); }
  }

  const activeJob = jobs.find(job => job.id === selected);
  return <section className="route-page">
    <div className="page-kicker">NEURALFORGE / ENGINE TERMINAL</div>
    <div className="manager-title-row"><div><h1><Terminal size={27}/> Consola</h1><p className="page-lead">Observa los procesos del motor durante el entrenamiento y ejecuta comandos de control seguros.</p></div><button className="secondary-action" onClick={() => { refreshJobs(); refreshLogs(); }}><RefreshCw size={15}/> Actualizar</button></div>
    {error && <div className="manager-alert" role="alert">{error}</div>}
    <div className="route-panel">
      <div className="training-panel-heading"><div><h2><Activity size={17}/> Sesión de entrenamiento</h2><p>Los registros se guardan en la base de datos y se actualizan automáticamente.</p></div>
        <select value={selected} onChange={e => setSelected(e.target.value)} aria-label="Seleccionar entrenamiento">
          <option value="">Selecciona un entrenamiento</option>
          {jobs.map(job => <option key={job.id} value={job.id}>{job.name} · {job.status}</option>)}
        </select>
      </div>
      {activeJob && <div className="manager-job-meta"><span>{activeJob.status.toUpperCase()}</span><span>{activeJob.progress}% · Época {activeJob.epoch}/{activeJob.epochs}</span></div>}
      <div style={{ background: "#080b12", border: "1px solid #252b3a", borderRadius: 12, padding: 16, minHeight: 340, maxHeight: 520, overflowY: "auto", fontFamily: "monospace", fontSize: 13 }}>
        <div style={{ color: "#8b91a5", marginBottom: 12 }}>NeuralForge Engine Console · salida del proceso</div>
        {!selected ? <div style={{ color: "#8b91a5" }}>No hay entrenamientos disponibles. Inicia uno desde Entrenamiento.</div> : logs.length === 0 ? <div style={{ color: "#8b91a5" }}>Esperando eventos del motor…</div> : logs.map((log, index) => <div key={index} style={{ display: "flex", gap: 10, padding: "5px 0", borderBottom: "1px solid #171d29", color: log.level === "error" ? "#ff7777" : log.level === "success" ? "#72ddb0" : log.level === "command" ? "#c4a4ff" : "#c5cada" }}>
          <span style={{ color: "#737b91", whiteSpace: "nowrap" }}>{new Date(log.time).toLocaleTimeString()}</span><span style={{ minWidth: 62, color: "#8995b5" }}>[{log.level}]</span><span>{log.message}</span>
        </div>)}
      </div>
      <form onSubmit={runCommand} style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <input value={command} onChange={e => setCommand(e.target.value)} placeholder={selected ? "Escribe help, status, metrics, pause, resume o cancel…" : "Selecciona un entrenamiento primero"} disabled={!selected || sending} />
        <button className="primary-action" type="submit" disabled={!selected || sending || !command.trim()}><Send size={15}/> Ejecutar</button>
      </form>
      <p className="training-footnote">Por seguridad, esta consola no ejecuta comandos del sistema ni código arbitrario. Solo admite comandos internos de NeuralForge.</p>
    </div>
  </section>;
}
