import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Github, LogOut, ShieldCheck, UserRound } from "lucide-react";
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

  async function signInWithProvider(provider: "google" | "discord" | "github") {
    if (!supabase) { setError("Falta configurar la conexión de Supabase en el despliegue."); return; }
    setBusy(true); setError(""); setMessage("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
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
        <Link to="/projects" style={{color:"#c4b5fd",display:"inline-block",marginTop:8}}>Abrir Mi espacio de trabajo →</Link>
      </> : <>
        <div style={{display:"flex",gap:8,marginBottom:20}}>
          <button onClick={()=>{setMode("signin");setMessage("");setError("");}} style={{padding:"9px 14px",borderRadius:7,background:mode==="signin"?"#33254d":"#151520",color:"#e8defc"}}>Iniciar sesión</button>
          <button onClick={()=>{setMode("signup");setMessage("");setError("");}} style={{padding:"9px 14px",borderRadius:7,background:mode==="signup"?"#33254d":"#151520",color:"#e8defc"}}>Crear cuenta</button>
        </div>
        <div style={{display:"grid",gap:10,marginBottom:18}}>
          <button type="button" onClick={()=>signInWithProvider("google")} disabled={busy} aria-label="Continuar con Google" style={{width:"100%",minHeight:46,padding:"11px 16px",borderRadius:8,border:"1px solid #dadce0",background:"#fff",color:"#3c4043",fontWeight:600,fontSize:13,cursor:busy?"wait":"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:12,opacity:busy?0.7:1}}>
            <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.74 7.18l7.73 6C44.43 38.05 46.98 31.9 46.98 24.55Z"/>
              <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.2A23.9 23.9 0 0 0 0 24c0 3.87.93 7.52 2.56 10.78l7.97-6.19Z"/>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.14 1.44-4.88 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/>
            </svg>
            {busy ? "Conectando…" : "Continuar con Google"}
          </button>
          <button type="button" onClick={()=>signInWithProvider("discord")} disabled={busy} aria-label="Continuar con Discord" style={{width:"100%",minHeight:46,padding:"11px 16px",borderRadius:8,border:"1px solid #5865f2",background:"#5865f2",color:"#fff",fontWeight:600,fontSize:13,cursor:busy?"wait":"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:12,opacity:busy?0.7:1}}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M19.73 5.33A18.2 18.2 0 0 0 15.25 4c-.2.36-.43.85-.59 1.23a16.9 16.9 0 0 0-5.32 0A12.7 12.7 0 0 0 8.75 4a18.1 18.1 0 0 0-4.49 1.34C1.42 9.53.65 13.63 1.03 17.67a18 18 0 0 0 5.5 2.78c.44-.6.83-1.24 1.17-1.91-.64-.24-1.25-.54-1.83-.9.15-.11.3-.23.44-.35 3.53 1.65 7.36 1.65 10.85 0 .14.12.29.24.44.35-.58.36-1.2.66-1.84.9.34.67.73 1.31 1.17 1.91a18 18 0 0 0 5.5-2.78c.45-4.68-.77-8.74-3.7-12.34ZM8.1 15.25c-1.06 0-1.93-.97-1.93-2.16s.85-2.16 1.93-2.16 1.95.98 1.93 2.16c0 1.19-.85 2.16-1.93 2.16Zm7.8 0c-1.06 0-1.93-.97-1.93-2.16s.85-2.16 1.93-2.16 1.95.98 1.93 2.16c0 1.19-.85 2.16-1.93 2.16Z"/>
            </svg>
            {busy ? "Conectando…" : "Continuar con Discord"}
          </button>
          <button type="button" onClick={()=>signInWithProvider("github")} disabled={busy} aria-label="Continuar con GitHub" style={{width:"100%",minHeight:46,padding:"11px 16px",borderRadius:8,border:"1px solid #34343d",background:"#17171d",color:"#fff",fontWeight:600,fontSize:13,cursor:busy?"wait":"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:12,opacity:busy?0.7:1}}><Github size={20}/>{busy ? "Conectando…" : "Continuar con GitHub"}</button>
        </div>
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
