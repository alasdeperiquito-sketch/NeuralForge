import { Activity, BrainCircuit, Boxes, ChevronDown, CircleHelp, Code2, Database, Folder, GitBranch, Layers3, Play, Plus, Search, Settings2, Sparkles, Workflow } from "lucide-react";

const projects = ["MiProyecto-IA", "VisionPro", "NLP-Forge", "GenerativeAI"];
const datasets = ["MNIST", "CIFAR-10", "ImageNet (subset)"];
const models = ["CNN-MNIST", "ResNet-50", "GPT-2 (small)"];

function EditorPage() {
  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark"><BrainCircuit size={19} /></span><strong>NeuralForge</strong><span className="version">PREVIEW</span></div>
        <nav className="top-nav"><button className="nav-active"><Code2 size={15}/> Editor</button><button><Activity size={15}/> Experimentos</button><button><Boxes size={15}/> Modelos</button><button><Database size={15}/> Datasets</button><button><Settings2 size={15}/> Herramientas</button></nav>
        <div className="top-actions"><span className="connection"><i/> Sistema listo</span><button className="icon-button"><CircleHelp size={17}/></button><div className="avatar">K</div></div>
      </header>
      <div className="workspace">
        <aside className="activity-rail"><div className="rail-active"><Folder/></div><div><Search/></div><div><GitBranch/></div><div><Workflow/></div><div className="rail-bottom"><Settings2/></div></aside>
        <aside className="explorer">
          <div className="explorer-heading">EXPLORADOR <ChevronDown size={13}/></div>
          <div className="section-title">PROYECTOS <Plus size={14}/></div>
          {projects.map((p, i) => <div className={i === 0 ? "tree-item selected" : "tree-item"} key={p}><Folder size={14}/>{p}</div>)}
          <div className="section-title spaced">DATASETS <Plus size={14}/></div>
          {datasets.map(d => <div className="tree-item" key={d}><Database size={14}/>{d}</div>)}
          <div className="section-title spaced">MODELOS <Plus size={14}/></div>
          {models.map(m => <div className="tree-item" key={m}><Boxes size={14}/>{m}</div>)}
          <div className="upgrade-card"><Sparkles size={16}/><strong>NeuralForge Pro</strong><span>Más potencia para tus ideas.</span><button>Explorar planes <span>→</span></button></div>
        </aside>
        <section className="editor-area">
          <div className="tabbar"><div className="file-tab"><Code2 size={14}/> train.py <span>×</span></div><div className="tab-spacer"/><button className="run-button"><Play size={13} fill="currentColor"/> Ejecutar</button></div>
          <div className="editor-content">
            <div className="breadcrumbs">MiProyecto-IA <span>/</span> src <span>/</span> <b>train.py</b></div>
            <div className="code-block"><div className="line"><em>1</em><span className="purple">import</span> torch</div><div className="line"><em>2</em><span className="purple">import</span> torch.nn <span className="purple">as</span> nn</div><div className="line"><em>3</em><span className="purple">import</span> torch.optim <span className="purple">as</span> optim</div><div className="line"><em>4</em></div><div className="line"><em>5</em><span className="blue">class</span> <span className="yellow">NeuralNetwork</span>(nn.Module):</div><div className="line"><em>6</em>    <span className="purple">def</span> <span className="yellow">__init__</span>(self):</div><div className="line"><em>7</em>        super().__init__()</div><div className="line"><em>8</em>        self.layers = nn.Sequential(</div><div className="line"><em>9</em>            nn.Linear(<span className="orange">784</span>, <span className="orange">256</span>),</div><div className="line"><em>10</em>            nn.ReLU(),</div><div className="line"><em>11</em>            nn.Linear(<span className="orange">256</span>, <span className="orange">10</span>)</div><div className="line"><em>12</em>        )</div><div className="line"><em>13</em></div><div className="line"><em>14</em>    <span className="purple">def</span> <span className="yellow">forward</span>(self, x):</div><div className="line"><em>15</em>        <span className="purple">return</span> self.layers(x)</div><div className="line"><em>16</em></div><div className="line"><em>17</em><span className="comment"># Tu próximo modelo empieza aquí.</span></div></div>
            <div className="editor-footer"><span>Python 3.11</span><span>UTF-8</span><span>Ln 17, Col 1</span></div>
          </div>
          <section className="bottom-panel"><div className="panel-tabs"><b>MONITOR DE ENTRENAMIENTO</b><span>CONSOLA</span><span>REGISTROS</span><span className="panel-spacer"/><span className="muted">Panel de vista previa</span></div><div className="empty-monitor"><Activity size={22}/><strong>Tu entrenamiento aparecerá aquí</strong><span>Ejecuta un flujo para visualizar las métricas en tiempo real.</span></div></section>
        </section>
        <aside className="node-panel"><div className="node-heading"><div><Workflow size={16}/> EDITOR DE NODOS</div><button><Plus size={14}/> Añadir nodo</button></div><div className="node-toolbar"><span>Flujo de trabajo</span><span>−　100%　+</span></div><div className="flow-canvas"><div className="flow-node dataset"><div className="node-icon"><Database size={15}/></div><div><b>Dataset</b><small>MNIST · 70 MB</small></div><i/></div><div className="connector"/><div className="flow-node"><div className="node-icon"><Layers3 size={15}/></div><div><b>Transform</b><small>Normalize · Resize</small></div><i/></div><div className="connector"/><div className="flow-node model"><div className="node-icon"><BrainCircuit size={15}/></div><div><b>Modelo CNN</b><small>784 → 256 → 10</small></div><i/></div><div className="connector"/><div className="flow-node train"><div className="node-icon"><Play size={15}/></div><div><b>Entrenamiento</b><small>Epochs: 20 · LR: 0.001</small></div><i/></div><div className="connector"/><div className="flow-node metrics"><div className="node-icon"><Activity size={15}/></div><div><b>Métricas</b><small>Loss · Accuracy</small></div><i/></div></div><div className="node-footer"><span><i/> 5 nodos en el flujo</span><button>Guardar flujo</button></div></aside>
      </div>
      <footer className="statusbar"><span><i/> Conectado</span><span>NeuralForge v0.1.0</span><span className="status-right">Listo para crear <Sparkles size={12}/></span></footer>
    </main>
  );
}

export default EditorPage;