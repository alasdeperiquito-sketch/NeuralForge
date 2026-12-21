import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, LogOut, ShieldCheck, UserRound } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthContext";

export default function AccountPage() {
  const { user, loading } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase) { setError("Falta configurar la conexión de Supabase en el despliegue."); return; }
    setBusy(true); setError(""); setMessage("");
    const result = mode === "signup"
      ? await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${window.location.origin}/account` } })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (result.error) setError(result.error.message);
    else if (mode === "signup" && !result.data.session) setMessage("Cuenta creada. Revisa tu correo para confirmar la dirección antes de iniciar sesión.");
    else setMessage(mode === "signup" ? "¡Cuenta creada y sesión iniciada!" : "Sesión iniciada correctamente.");
    setBusy(false);
  }

  async function signInWithGoogle() {
    if (!supabase) { setError("Falta configurar la conexión de Supabase en el despliegue."); return; }
    setBusy(true); setError(""); setMessage("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/account` }
    });
    if (error) { setError(error.message); setBusy(false); }
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) setError(error.message);
    else setMessage("Has cerrado sesión.");
  }

  return <section className="route-page">
    <div className="page-kicker">NEURALFORGE / ACCOUNT</div>
    <h1>Tu cuenta</h1>
    <p className="page-lead">Accede a tu espacio privado y conserva tus datasets entre sesiones.</p>
    <div className="route-panel" style={{maxWidth:560,padding:24}}>
      {loading ? <p>Cargando cuenta…</p> : user ? <>
        <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:20}}>
          <span className="nf-avatar" style={{width:42,height:42,fontSize:17}}><UserRound size={20}/></span>
          <div><b style={{color:"#eee"}}>{user.email}</b><p style={{margin:"5px 0 0",fontSize:11,color:"#9693a8"}}>Cuenta conectada · Supabase Auth</p></div>
        </div>
        <div className="resource-row"><ShieldCheck/><div><b>Almacenamiento privado</b><small>Tus archivos se guardan en una carpeta asociada a tu usuario.</small></div><CheckCircle2 color="#6edbb4"/></div>
        <button className="primary-action" onClick={signOut} style={{marginTop:18,display:"inline-flex",alignItems:"center",gap:8}}><LogOut size={15}/> Cerrar sesión</button>
        <p style={{fontSize:11,color:"#9693a8",marginTop:16}}>Tus datasets guardados seguirán en tu cuenta cuando vuelvas a entrar.</p>
        <Link to="/datasets" style={{color:"#c4b5fd",display:"inline-block",marginTop:8}}>Ir a Dataset Studio →</Link>
      </> : <>
        <div style={{display:"flex",gap:8,marginBottom:20}}>
          <button onClick={()=>{setMode("signin");setMessage("");setError("");}} style={{padding:"9px 14px",borderRadius:7,background:mode==="signin"?"#33254d":"#151520",color:"#e8defc"}}>Iniciar sesión</button>
          <button onClick={()=>{setMode("signup");setMessage("");setError("");}} style={{padding:"9px 14px",borderRadius:7,background:mode==="signup"?"#33254d":"#151520",color:"#e8defc"}}>Crear cuenta</button>
        </div>
        <button type="button" onClick={signInWithGoogle} disabled={busy} style={{width:"100%",padding:12,borderRadius:7,border:"1px solid #454258",background:"#fff",color:"#222",fontWeight:600,cursor:"pointer",marginBottom:14}}>
          {busy ? "Conectando…" : "Continuar con Google"}
        </button>
        <div style={{display:"flex",alignItems:"center",gap:12,color:"#77768b",fontSize:11,marginBottom:14}}><span style={{height:1,background:"#343247",flex:1}}/> O con correo electrónico <span style={{height:1,background:"#343247",flex:1}}/></div>
        <form onSubmit={submit} style={{display:"grid",gap:14}}>
          <label style={{color:"#c9c5d6",fontSize:12}}>Correo electrónico<input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="tu@correo.com" style={{display:"block",width:"100%",marginTop:7,padding:12,borderRadius:7,border:"1px solid #343247",background:"#0b0b13",color:"#eee"}}/></label>
          <label style={{color:"#c9c5d6",fontSize:12}}>Contraseña<input required minLength={8} type="password" autoComplete={mode==="signup"?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Mínimo 8 caracteres" style={{display:"block",width:"100%",marginTop:7,padding:12,borderRadius:7,border:"1px solid #343247",background:"#0b0b13",color:"#eee"}}/></label>
          <button className="primary-action" disabled={busy}>{busy ? "Procesando…" : mode==="signup" ? "Crear cuenta" : "Entrar"}</button>
        </form>
        {error && <p role="alert" style={{color:"#ff9eae",fontSize:12,marginTop:14}}>{error}</p>}
        {message && <p role="status" style={{color:"#9de5c7",fontSize:12,marginTop:14}}>{message}</p>}
        <p style={{fontSize:10,color:"#77768b",lineHeight:1.6,marginTop:18}}>Usamos autenticación de Supabase. Tu contraseña no se almacena en NeuralForge y nunca debes compartirla con nadie.</p>
      </>}
    </div>
  </section>;
}
