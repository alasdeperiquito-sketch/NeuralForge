import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Github, KeyRound, LogOut, Save, ShieldCheck, UserRound, MonitorSmartphone, Upload, Trash2 } from "lucide-react";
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
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState("");
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [savedProfile, setSavedProfile] = useState<Profile>(emptyProfile);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [showGlobalSignOut, setShowGlobalSignOut] = useState(false);

  const provider = useMemo(() => {
    const value = user?.app_metadata?.provider;
    return typeof value === "string" ? value : "email";
  }, [user]);
  const initials = (profile.display_name.trim() || user?.email || "NF").slice(0, 2).toUpperCase();

  useEffect(() => {
    if (!supabase) return;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setRecoveryMode(true);
    });
    return () => subscription.unsubscribe();
  }, []);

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
        if (next.avatar_url) {
          const { data: signed } = await supabase!.storage.from("neuralforge-avatars").createSignedUrl(next.avatar_url, 3600);
          if (active && signed?.signedUrl) setAvatarPreviewUrl(signed.signedUrl);
        } else if (active) setAvatarPreviewUrl("");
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

  async function uploadAvatar(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !supabase || !user) return;
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowed.includes(file.type)) { setError("Formato no válido. Usa JPG, PNG, WEBP o GIF."); return; }
    if (file.size > 3 * 1024 * 1024) { setError("La imagen no puede superar los 3 MB."); return; }
    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    const path = user.id + "/avatar-" + Date.now() + "." + extension;
    setBusy(true); setError(""); setMessage("");
    const { error: uploadError } = await supabase.storage.from("neuralforge-avatars").upload(path, file, {
      cacheControl: "3600", contentType: file.type, upsert: false
    });
    if (uploadError) {
      setError("No se pudo subir la imagen: " + uploadError.message);
      setBusy(false); return;
    }
    const updatedProfile = { ...profile, avatar_url: path };
    const { error: saveError } = await supabase.from("neuralforge_profiles").upsert({
      user_id: user.id,
      display_name: updatedProfile.display_name.trim(),
      bio: updatedProfile.bio.trim(),
      avatar_url: path,
      website: updatedProfile.website.trim(),
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (saveError) {
      await supabase.storage.from("neuralforge-avatars").remove([path]);
      setError("La imagen se subió, pero no se pudo guardar en el perfil: " + saveError.message);
      setBusy(false); return;
    }
    const { data: signed } = await supabase.storage.from("neuralforge-avatars").createSignedUrl(path, 3600);
    setProfile(updatedProfile);
    setSavedProfile(updatedProfile);
    setAvatarPreviewUrl(signed?.signedUrl ?? "");
    if (savedProfile.avatar_url && savedProfile.avatar_url !== path) {
      await supabase.storage.from("neuralforge-avatars").remove([savedProfile.avatar_url]);
    }
    setMessage("¡Foto de perfil actualizada!");
    setBusy(false);
  }

  async function removeAvatar() {
    if (!supabase || !user || !profile.avatar_url) return;
    setBusy(true); setError(""); setMessage("");
    const oldPath = profile.avatar_url;
    const updatedProfile = { ...profile, avatar_url: "" };
    const { error: saveError } = await supabase.from("neuralforge_profiles").upsert({
      user_id: user.id,
      display_name: updatedProfile.display_name.trim(),
      bio: updatedProfile.bio.trim(),
      avatar_url: "",
      website: updatedProfile.website.trim(),
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (saveError) {
      setError("No se pudo quitar la foto: " + saveError.message);
      setBusy(false); return;
    }
    await supabase.storage.from("neuralforge-avatars").remove([oldPath]);
    setProfile(updatedProfile);
    setSavedProfile(updatedProfile);
    setAvatarPreviewUrl("");
    setMessage("Foto de perfil eliminada.");
    setBusy(false);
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
    setBusy(true); setError(""); setMessage("");
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) setError(error.message);
    else setMessage("Has cerrado esta sesión.");
    setBusy(false);
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !user?.email) return;
    setError(""); setMessage("");
    if (newPassword.length < 10) { setError("La nueva contraseña debe tener al menos 10 caracteres."); return; }
    if (newPassword !== confirmPassword) { setError("Las contraseñas nuevas no coinciden."); return; }
    setBusy(true);
    const verification = await supabase.auth.signInWithPassword({ email: user.email, password: currentPassword });
    if (verification.error) {
      setError("La contraseña actual no es correcta. Si accedes con un proveedor externo, usa la recuperación por correo.");
      setBusy(false); return;
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) setError(error.message);
    else { setMessage("Contraseña actualizada correctamente."); setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); }
    setBusy(false);
  }

  async function sendPasswordReset() {
    if (!supabase || !user?.email) return;
    setBusy(true); setError(""); setMessage("");
    const { error } = await supabase.auth.resetPasswordForEmail(user.email, { redirectTo: window.location.origin + "/account" });
    if (error) setError(error.message);
    else setMessage("Si el correo está habilitado para recuperación, recibirás un enlace.");
    setBusy(false);
  }

  async function finishPasswordRecovery(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setError(""); setMessage("");
    if (newPassword.length < 10) { setError("La contraseña debe tener al menos 10 caracteres."); return; }
    if (newPassword !== confirmPassword) { setError("Las contraseñas no coinciden."); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) setError(error.message);
    else { setRecoveryMode(false); setNewPassword(""); setConfirmPassword(""); setMessage("Contraseña restablecida correctamente."); }
    setBusy(false);
  }

  async function signOutEverywhere() {
    if (!supabase) return;
    setBusy(true); setError(""); setMessage("");
    const { error } = await supabase.auth.signOut({ scope: "global" });
    if (error) setError(error.message);
    else setMessage("Se han cerrado todas las sesiones. Vuelve a iniciar sesión para continuar.");
    setShowGlobalSignOut(false); setBusy(false);
  }

  return <section className="route-page">
    <div className="page-kicker">NEURALFORGE / ACCOUNT</div>
    <h1>Tu cuenta</h1>
    <p className="page-lead">Gestiona tu perfil y accede a tu espacio privado.</p>
    <div className="route-panel" style={{maxWidth:650,padding:24}}>
      {loading ? <p>Cargando cuenta…</p> : recoveryMode ? <>
        <h2 style={{fontSize:17,color:"#eee"}}>Restablecer contraseña</h2>
        <form onSubmit={finishPasswordRecovery} style={{display:"grid",gap:14}}>
          <label style={{color:"#c9c5d6",fontSize:12}}>Nueva contraseña<input required minLength={10} type="password" autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} style={fieldStyle}/></label>
          <label style={{color:"#c9c5d6",fontSize:12}}>Repetir contraseña<input required minLength={10} type="password" autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} style={fieldStyle}/></label>
          <button className="primary-action" disabled={busy}>{busy?"Actualizando…":"Guardar contraseña nueva"}</button>
        </form>
      </> : user ? <>
        <div style={{display:"flex",alignItems:"center",gap:14,marginBottom:22}}>
          {avatarPreviewUrl ? <img src={avatarPreviewUrl} alt="Avatar del perfil" style={{width:58,height:58,borderRadius:18,objectFit:"cover",border:"1px solid #49405f"}}/> : <span className="nf-avatar" style={{width:58,height:58,fontSize:18,display:"grid",placeItems:"center"}}>{initials}</span>}
          <div style={{minWidth:0}}><b style={{color:"#eee",display:"block",overflowWrap:"anywhere"}}>{profile.display_name || user.email}</b><p style={{margin:"5px 0 0",fontSize:11,color:"#9693a8"}}>Cuenta conectada · {provider}</p><small style={{color:"#77768b"}}>{user.email}</small></div>
        </div>
        <form onSubmit={saveProfile} style={{display:"grid",gap:15}}>
          <div style={{borderTop:"1px solid #302b40",paddingTop:18}}>
            <h2 style={{fontSize:15,margin:"0 0 5px",color:"#e8defc"}}>Tu perfil</h2>
            <p style={{fontSize:11,color:"#9693a8",margin:"0 0 16px"}}>Estos datos son privados. Más adelante podrás elegir qué mostrar en Community.</p>
          </div>
          <label style={{color:"#c9c5d6",fontSize:12}}>Nombre para mostrar<input maxLength={48} required value={profile.display_name} onChange={e=>setProfile(p=>({...p,display_name:e.target.value}))} placeholder="¿Cómo te llamamos?" style={fieldStyle}/></label>
          <label style={{color:"#c9c5d6",fontSize:12}}>Biografía<textarea maxLength={240} rows={3} value={profile.bio} onChange={e=>setProfile(p=>({...p,bio:e.target.value}))} placeholder="Cuéntanos algo sobre ti (máx. 240 caracteres)" style={{...fieldStyle,resize:"vertical"}}/></label>
          <div style={{display:"grid",gap:9}}>
            <span style={{color:"#c9c5d6",fontSize:12}}>Foto de perfil</span>
            <input ref={avatarInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={uploadAvatar} style={{display:"none"}}/>
            <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
              <button type="button" className="primary-action" disabled={busy || profileLoading} onClick={()=>avatarInputRef.current?.click()} style={{display:"inline-flex",alignItems:"center",gap:8}}><Upload size={15}/> {busy?"Subiendo…":"Subir imagen"}</button>
              {profile.avatar_url && <button type="button" disabled={busy} onClick={removeAvatar} style={{padding:"10px 12px",border:"1px solid #70404b",borderRadius:7,color:"#ffb3c0",display:"inline-flex",alignItems:"center",gap:7}}><Trash2 size={14}/> Quitar foto</button>}
            </div>
            <small style={{display:"block",color:"#77768b"}}>JPG, PNG, WEBP o GIF · máximo 3 MB. La imagen se guarda en tu almacenamiento privado.</small>
          </div>
          <label style={{color:"#c9c5d6",fontSize:12}}>Sitio web<input type="url" maxLength={200} value={profile.website} onChange={e=>setProfile(p=>({...p,website:e.target.value}))} placeholder="https://tusitio.com" style={fieldStyle}/></label>
          <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
            <button className="primary-action" type="submit" disabled={busy || profileLoading || !profile.display_name.trim()} style={{display:"inline-flex",alignItems:"center",gap:8}}><Save size={15}/>{busy?"Guardando…":"Guardar perfil"}</button>
            <button type="button" onClick={()=>setProfile(savedProfile)} disabled={busy || profileLoading} style={{padding:"10px 13px",border:"1px solid #383348",borderRadius:7,color:"#aaa3bd"}}>Descartar cambios</button>
          </div>
        </form>
        <div className="resource-row" style={{marginTop:24}}><ShieldCheck/><div><b>Almacenamiento privado</b><small>Tus modelos y datasets siguen asociados a tu cuenta.</small></div><CheckCircle2 color="#6edbb4"/></div>
        <div style={{borderTop:"1px solid #302b40",marginTop:22,paddingTop:20}}>
          <div style={{display:"flex",alignItems:"center",gap:9,marginBottom:8}}><KeyRound size={17} color="#c4b5fd"/><h2 style={{fontSize:15,margin:0,color:"#e8defc"}}>Seguridad de la cuenta</h2></div>
          <p style={{fontSize:11,color:"#9693a8",margin:"0 0 16px"}}>Controla tu contraseña y las sesiones abiertas.</p>
          {provider === "email" ? <form onSubmit={changePassword} style={{display:"grid",gap:12}}>
            <label style={{color:"#c9c5d6",fontSize:12}}>Contraseña actual<input required type="password" autoComplete="current-password" value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)} style={fieldStyle}/></label>
            <label style={{color:"#c9c5d6",fontSize:12}}>Nueva contraseña<input required minLength={10} type="password" autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} placeholder="Al menos 10 caracteres" style={fieldStyle}/></label>
            <label style={{color:"#c9c5d6",fontSize:12}}>Repetir nueva contraseña<input required minLength={10} type="password" autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} style={fieldStyle}/></label>
            <button className="primary-action" type="submit" disabled={busy || !currentPassword || !newPassword || !confirmPassword}><KeyRound size={15}/> {busy?"Actualizando…":"Cambiar contraseña"}</button>
          </form> : <div style={{padding:14,border:"1px solid #343247",borderRadius:8,background:"#11101a"}}>
            <p style={{fontSize:12,color:"#d7d1e6",margin:"0 0 8px"}}>Has iniciado sesión con {provider}. Puedes establecer o recuperar una contraseña mediante un enlace enviado a tu correo.</p>
            <button type="button" onClick={sendPasswordReset} disabled={busy} style={{color:"#c4b5fd",fontSize:12,textDecoration:"underline"}}>{busy?"Enviando…":"Enviar enlace de recuperación"}</button>
          </div>}
          <div style={{display:"flex",alignItems:"center",gap:9,marginTop:20,marginBottom:10}}><MonitorSmartphone size={17} color="#c4b5fd"/><b style={{fontSize:13,color:"#e8defc"}}>Sesiones</b></div>
          <p style={{fontSize:11,color:"#9693a8",lineHeight:1.6}}>Puedes cerrar esta sesión o cerrar todas las sesiones abiertas en otros dispositivos. Al cerrar todas, también se cerrará esta sesión.</p>
          <div style={{display:"flex",gap:9,flexWrap:"wrap"}}>
            <button type="button" onClick={signOut} disabled={busy} style={{padding:"9px 12px",border:"1px solid #383348",borderRadius:7,color:"#c9c5d6",fontSize:12}}>Cerrar esta sesión</button>
            <button type="button" onClick={()=>setShowGlobalSignOut(true)} disabled={busy} style={{padding:"9px 12px",border:"1px solid #70404b",borderRadius:7,color:"#ffb3c0",fontSize:12}}>Cerrar todas las sesiones</button>
          </div>
        </div>
        {showGlobalSignOut && <div role="dialog" aria-modal="true" aria-labelledby="global-signout-title" style={{marginTop:16,padding:16,border:"1px solid #70404b",borderRadius:9,background:"#21131b"}}>
          <h3 id="global-signout-title" style={{fontSize:14,color:"#ffe1e6",margin:"0 0 8px"}}>¿Cerrar todas las sesiones?</h3>
          <p style={{fontSize:12,color:"#c9aeb5",lineHeight:1.6}}>Se cerrará esta sesión y las demás sesiones activas de tu cuenta. Tendrás que volver a iniciar sesión.</p>
          <div style={{display:"flex",gap:9}}><button type="button" onClick={()=>setShowGlobalSignOut(false)} style={{padding:"9px 12px",borderRadius:7,border:"1px solid #50404a",color:"#ddd"}}>Cancelar</button><button type="button" onClick={signOutEverywhere} disabled={busy} style={{padding:"9px 12px",borderRadius:7,background:"#9f344b",color:"white"}}>{busy?"Cerrando…":"Sí, cerrar todas"}</button></div>
        </div>}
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
          <button type="button" onClick={()=>signInWithProvider("discord")} disabled={busy} aria-label="Continuar con Discord" style={providerButtonStyle("#5865f2","#fff","#5865f2")}><svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.73 5.2a18.3 18.3 0 0 0-4.52-1.4l-.55 1.12a16.8 16.8 0 0 0-5.3 0L8.8 3.8a18.3 18.3 0 0 0-4.53 1.4C1.4 9.43.63 13.57 1.02 17.65a18.4 18.4 0 0 0 5.55 2.8l1.2-1.96a11.8 11.8 0 0 1-1.9-.92l.47-.36a13.1 13.1 0 0 0 11.32 0l.48.36a11.8 11.8 0 0 1-1.91.92l1.2 1.96a18.4 18.4 0 0 0 5.55-2.8c.47-4.73-.8-8.83-3.25-12.45ZM8.55 14.8c-1.1 0-2-.99-2-2.2s.88-2.2 2-2.2 2.02.99 2 2.2c0 1.21-.88 2.2-2 2.2Zm6.9 0c-1.1 0-2-.99-2-2.2s.88-2.2 2-2.2 2.02.99 2 2.2c0 1.21-.87 2.2-2 2.2Z"/></svg>{busy?"Conectando…":"Continuar con Discord"}</button>
          <button type="button" onClick={()=>signInWithProvider("github")} disabled={busy} aria-label="Continuar con GitHub" style={providerButtonStyle("#17171d","#fff","#34343d")}><Github size={20}/>{busy ? "Conectando…" : "Continuar con GitHub"}</button>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:12,color:"#77768b",fontSize:11,marginBottom:14}}><span style={{height:1,background:"#343247",flex:1}}/> O con correo electrónico <span style={{height:1,background:"#343247",flex:1}}/></div>
        <form onSubmit={submit} style={{display:"grid",gap:14}}>
          <label style={{color:"#c9c5d6",fontSize:12}}>Correo electrónico<input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="tu@correo.com" style={fieldStyle}/></label>
          <label style={{color:"#c9c5d6",fontSize:12}}>Contraseña<input required minLength={8} type="password" autoComplete={mode==="signup"?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Mínimo 8 caracteres" style={fieldStyle}/></label>
          <button className="primary-action" disabled={busy}>{busy ? "Procesando…" : mode==="signup" ? "Crear cuenta" : "Entrar"}</button>
          {mode==="signin" && <button type="button" onClick={async()=>{if(!supabase || !email.trim()){setError("Escribe tu correo primero.");return;}setBusy(true);setError("");const {error}=await supabase.auth.resetPasswordForEmail(email.trim(),{redirectTo:window.location.origin+"/account"});if(error)setError(error.message);else setMessage("Si la cuenta existe, recibirás un enlace de recuperación.");setBusy(false);}} disabled={busy} style={{justifySelf:"start",color:"#c4b5fd",fontSize:12,textDecoration:"underline"}}>¿Has olvidado tu contraseña?</button>}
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
