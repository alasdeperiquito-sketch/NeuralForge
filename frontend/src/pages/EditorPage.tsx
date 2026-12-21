import { useEffect, useMemo, useState } from "react";
import { Clipboard, Code2, Play, RotateCcw } from "lucide-react";
import { getPreferences } from "../lib/preferences";

const starterCode = `import torch
import torch.nn as nn
import torch.optim as optim

class NeuralNetwork(nn.Module):
    def __init__(self):
        super().__init__()
        self.layers = nn.Sequential(
            nn.Linear(784, 256),
            nn.ReLU(),
            nn.Linear(256, 10)
        )

    def forward(self, x):
        return self.layers(x)

model = NeuralNetwork()
# Tu próximo modelo empieza aquí.
`;

export default function EditorPage() {
  const [source, setSource] = useState(() => {
    try { return localStorage.getItem("neuralforge-python-draft") ?? starterCode; }
    catch { return starterCode; }
  });
  const preferences = getPreferences();
  const [saved, setSaved] = useState(true);
  const [notice, setNotice] = useState("Borrador cargado");
  const lineCount = useMemo(() => source.split("\n").length, [source]);

  useEffect(() => {
    if (!preferences.autosave) return;
    try {
      localStorage.setItem("neuralforge-python-draft", source);
      setSaved(true);
    } catch {
      setNotice("No se pudo guardar en este navegador");
    }
  }, [source, preferences.autosave]);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(source);
      setNotice("Código copiado al portapapeles");
    } catch {
      setNotice("No se pudo acceder al portapapeles");
    }
  }

  function restoreCode() {
    setSource(starterCode);
    setNotice("Plantilla restaurada");
  }

  return (
    <section className="route-page editor-route">
      <div className="page-kicker">NEURALFORGE / IDE</div>
      <h1>Editor de modelos</h1>
      <p className="page-lead">Escribe y prepara tu arquitectura de red neuronal en Python.</p>
      <div className="editor-toolbar">
        <div className="editor-file"><Code2 size={15}/> train.py <span className="editor-dirty">{saved ? "Guardado local" : "Cambios pendientes"}</span></div>
        <div className="editor-actions">
          <button onClick={copyCode}><Clipboard size={14}/> Copiar</button>
          <button onClick={restoreCode}><RotateCcw size={14}/> Restaurar</button>
          <button className="editor-run-disabled" disabled title="La ejecución se habilitará al conectar el backend"><Play size={14}/> Ejecutar</button>
        </div>
      </div>
      <div className="code-editor-shell">
        <div className="code-gutter" aria-hidden="true">{Array.from({length: lineCount}, (_, i) => <span key={i}>{i + 1}</span>)}</div>
        <textarea
          className="python-editor"
          style={{ fontSize: preferences.editorFontSize, whiteSpace: preferences.editorWordWrap ? "pre-wrap" : "pre", overflowWrap: preferences.editorWordWrap ? "anywhere" : "normal" }}
          aria-label="Código Python"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={source}
          onChange={event => { setSource(event.target.value); setSaved(preferences.autosave); setNotice(preferences.autosave ? "Borrador actualizado" : "Cambios sin guardar"); }}
        />
      </div>
      <div className="editor-meta"><span>Python 3 · UTF-8</span><span>{source.length} caracteres · {lineCount} líneas</span></div>
      <div className="route-panel editor-console">
        <h2>Consola</h2>
        <p><span className="console-prompt">›</span> {notice}</p>
        <small>El código se guarda como borrador en este navegador. La ejecución real estará disponible al conectar el backend aislado de Python.</small>
      </div>
    </section>
  );
}
