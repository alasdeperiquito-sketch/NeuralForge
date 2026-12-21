import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Github, LogOut, Save, ShieldCheck, UserRound } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthContext";

type Profile = {
  display_name: string;
  bio: string;
  avatar_url: string;
  website: string;
};

const emptyProfile: Profile = { display_name: "", bio: "", avatar_url: "", website: "" };

export default function AccountPage() {
  const { user, loading } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [savedProfile, setSavedProfile] = useState<Profile>(emptyProfile);

  const provider = useMemo(() => {
    const value = user?.app_metadata?.provider;
    return typeof value === "string" ? value : "email";
  }, [user]);
  const initials = (profile.display_name.trim() || user?.email || "NF").slice(0, 2).toUpperCase();

  useEffect(() => {
    if (!user || !supabase) return;
    let active = true;
    async function loadProfile() {
      setProfileLoading(true);
      setError("");
      const { data, error: readError } = await supabase!
        .from("neuralforge_profiles")
        .select("display_name,bio,avatar_url,website")
        .eq("user_id", user!.id)
        .maybeSingle();
      if (!active) return;
      if (readError) {
        setError("No se pudo cargar tu perfil: " + readError.message);
      } else {
        const metadataName = user!.user_metadata?.full_name || user!.user_metadata?.name || user!.email?.split("@")[0] || "";
        const next: Profile = data
          ? { display_name: data.display_name ?? "", bio: data.bio ?? "", avatar_url: data.avatar_url ?? "", website: data.website ?? "" }
          : { ...emptyProfile, display_name: String(metadataName).slice(0, 48) };
        setProfile(next);
        setSavedProfile(next);
      }
      setProfileLoading(false);
    }
    void loadProfile();
    return () => { active = false; };
  }, [user?.id]);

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

  async function signInWithProvider(providerName: "google" | "discord" | "github") {
    if (!supabase) { setError("Falta configurar la conexión de Supabase en el despliegue."); return; }
    setBusy(true); setError(""); setMessage("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: providerName,
      options: { redirectTo: `${window.location.origin}/account` }
    });
    if (error) { setError(error.message); setBusy(false); }
  }

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !user) return;
    setBusy(true); setError(""); setMessage("");
    const clean = {
      user_id: user.id,
      display_name: profile.display_name.trim(),
      bio: profile.bio.trim(),
      avatar_url: profile.avatar_url.trim(),
      website: profile.website.trim(),
      updated_at: new Date().toISOString()
    };
    const { error: saveError } = await supabase.from("neuralforge_profiles").upsert(clean, { onConflict: "user_id" });
    if (saveError) setError("No se pudo guardar el perfil: " + saveError.message);
    else { setSavedProfile(profile); setMessage("Perfil guardado correctamente."); }
    setBusy(false);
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
    <p className="page-lead">Gestiona tu perfil y accede a tu espacio privado.</p>
    <div className="route-panel" style={{maxWidth:650,padding:24}}>
      {loading ? <p>Cargando cuenta…</p> : user ? <>
        <div style={{display:"flex",alignItems:"center",gap:14,marginBottom:22}}>
          {profile.avatar_url ? <img src={profile.avatar_url} alt="Avatar del perfil" style={{width:58,height:58,borderRadius:18,objectFit:"cover",border:"1px solid #49405f"}} onError={e=>{e.currentTarget.style.display="none";}}/> : <span className="nf-avatar" style={{width:58,height:58,fontSize:18,display:"grid",placeItems:"center"}}>{initials}</span>}
          <div style={{minWidth:0}}><b style={{color:"#eee",display:"block",overflowWrap:"anywhere"}}>{profile.display_name || user.email}</b><p style={{margin:"5px 0 0",fontSize:11,color:"#9693a8"}}>Cuenta conectada · {provider}</p><small style={{color:"#77768b"}}>{user.email}</small></div>
        </div>
        <form onSubmit={saveProfile} style={{display:"grid",gap:15}}>
          <div style={{borderTop:"1px solid #302b40",paddingTop:18}}>
            <h2 style={{fontSize:15,margin:"0 0 5px",color:"#e8defc"}}>Tu perfil</h2>
            <p style={{fontSize:11,color:"#9693a8",margin:"0 0 16px"}}>Estos datos son privados. Más adelante podrás elegir qué mostrar en Community.</p>
          </div>
          <label style={{color:"#c9c5d6",fontSize:12}}>Nombre para mostrar<input maxLength={48} required value={profile.display_name} onChange={e=>setProfile(p=>({...p,display_name:e.target.value}))} placeholder="¿Cómo te llamamos?" style={fieldStyle}/></label>
          <label style={{color:"#c9c5d6",fontSize:12}}>Biografía<textarea maxLength={240} rows={3} value={profile.bio} onChange={e=>setProfile(p=>({...p,bio:e.target.value}))} placeholder="Cuéntanos algo sobre ti (máx. 240 caracteres)" style={{...fieldStyle,resize:"vertical"}}/></label>
          <label style={{color:"#c9c5d6",fontSize:12}}>URL del avatar<input type="url" maxLength={500} value={profile.avatar_url} onChange={e=>setProfile(p=>({...p,avatar_url:e.target.value}))} placeholder="https://..." style={fieldStyle}/><small style={{display:"block",color:"#77768b",marginTop:5}}>Por ahora admite una imagen mediante URL. La subida directa llegará con Cloud Storage (fase C).</small></label>
          <label style={{color:"#c9c5d6",fontSize:12}}>Sitio web<input type="url" maxLength={200} value={profile.website} onChange={e=>setProfile(p=>({...p,website:e.target.value}))} placeholder="https://tusitio.com" style={fieldStyle}/></label>
          <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
            <button className="primary-action" type="submit" disabled={busy || profileLoading || !profile.display_name.trim()} style={{display:"inline-flex",alignItems:"center",gap:8}}><Save size={15}/>{busy?"Guardando…":"Guardar perfil"}</button>
            <button type="button" onClick={()=>setProfile(savedProfile)} disabled={busy || profileLoading} style={{padding:"10px 13px",border:"1px solid #383348",borderRadius:7,color:"#aaa3bd"}}>Descartar cambios</button>
          </div>
        </form>
        <div className="resource-row" style={{marginTop:24}}><ShieldCheck/><div><b>Almacenamiento privado</b><small>Tus modelos y datasets siguen asociados a tu cuenta.</small></div><CheckCircle2 color="#6edbb4"/></div>
        <button className="primary-action" onClick={signOut} style={{marginTop:18,display:"inline-flex",alignItems:"center",gap:8}}><LogOut size={15}/> Cerrar sesión</button>
        <p style={{fontSize:11,color:"#9693a8",marginTop:16}}>Correo de la cuenta: {user.email}</p>
        <Link to="/projects" style={{color:"#c4b5fd",display:"inline-block",marginTop:8}}>Abrir Mi espacio de trabajo →</Link>
      </> : <>
        <div style={{display:"flex",gap:8,marginBottom:20}}>
          <button onClick={()=>{setMode("signin");setMessage("");setError("");}} style={{padding:"9px 14px",borderRadius:7,background:mode==="signin"?"#33254d":"#151520",color:"#e8defc"}}>Iniciar sesión</button>
          <button onClick={()=>{setMode("signup");setMessage("");setError("");}} style={{padding:"9px 14px",borderRadius:7,background:mode==="signup"?"#33254d":"#151520",color:"#e8defc"}}>Crear cuenta</button>
        </div>
        <div style={{display:"grid",gap:10,marginBottom:18}}>
          <button type="button" onClick={()=>signInWithProvider("google")} disabled={busy} aria-label="Continuar con Google" style={providerButtonStyle("#fff","#3c4043","#dadce0")}>
            <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.74 7.18l7.73 6C44.43 38.05 46.98 31.9 46.98 24.55Z"/><path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.2A23.9 23.9 0 0 0 0 24c0 3.87.93 7.52 2.56 10.78l7.97-6.19Z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.14 1.44-4.88 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/></svg>
            {busy ? "Conectando…" : "Continuar con Google"}
          </button>
          <button type="button" onClick={()=>signInWithProvider("discord")} disabled={busy} aria-label="Continuar con Discord" style={providerButtonStyle("#5865f2","#fff","#5865f2")}>Discord · {busy?"Conectando…":"Continuar con Discord"}</button>
          <button type="button" onClick={()=>signInWithProvider("github")} disabled={busy} aria-label="Continuar con GitHub" style={providerButtonStyle("#17171d","#fff","#34343d")}><Github size={20}/>{busy ? "Conectando…" : "Continuar con GitHub"}</button>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:12,color:"#77768b",fontSize:11,marginBottom:14}}><span style={{height:1,background:"#343247",flex:1}}/> O con correo electrónico <span style={{height:1,background:"#343247",flex:1}}/></div>
        <form onSubmit={submit} style={{display:"grid",gap:14}}>
          <label style={{color:"#c9c5d6",fontSize:12}}>Correo electrónico<input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="tu@correo.com" style={fieldStyle}/></label>
          <label style={{color:"#c9c5d6",fontSize:12}}>Contraseña<input required minLength={8} type="password" autoComplete={mode==="signup"?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Mínimo 8 caracteres" style={fieldStyle}/></label>
          <button className="primary-action" disabled={busy}>{busy ? "Procesando…" : mode==="signup" ? "Crear cuenta" : "Entrar"}</button>
        </form>
      </>}
      {error && <p role="alert" style={{color:"#ff9eae",fontSize:12,marginTop:14,overflowWrap:"anywhere"}}>{error}</p>}
      {message && <p role="status" style={{color:"#9de5c7",fontSize:12,marginTop:14}}>{message}</p>}
      {!user && <p style={{fontSize:10,color:"#77768b",lineHeight:1.6,marginTop:18}}>Usamos autenticación de Supabase. Tu contraseña no se almacena en NeuralForge y nunca debes compartirla con nadie.</p>}
    </div>
  </section>;
}

const fieldStyle: React.CSSProperties = {display:"block",width:"100%",marginTop:7,padding:12,borderRadius:7,border:"1px solid #343247",background:"#0b0b13",color:"#eee"};
function providerButtonStyle(background:string,color:string,border:string): React.CSSProperties {
  return {width:"100%",minHeight:46,padding:"11px 16px",borderRadius:8,border:`1px solid ${border}`,background,color,fontWeight:600,fontSize:13,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:12};
}
