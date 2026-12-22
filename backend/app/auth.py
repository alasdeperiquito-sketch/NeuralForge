import json
import os
import urllib.error
import urllib.request
import uuid

from fastapi import Cookie, Header, HTTPException


def verify_access_token(authorization: str | None) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Inicia sesión para acceder a tu cuenta.")
    token = authorization[7:].strip()
    url = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_ANON_KEY", "")
    if not url or not key or not token:
        raise HTTPException(status_code=503, detail="La autenticación de Supabase no está configurada.")
    request = urllib.request.Request(
        url + "/auth/v1/user",
        headers={"apikey": key, "Authorization": "Bearer " + token},
        method="GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=8) as response:
            user = json.loads(response.read().decode("utf-8"))
        user_id = user.get("id")
        if not user_id:
            raise ValueError("Missing user id")
        return str(uuid.UUID(user_id))
    except (urllib.error.HTTPError, urllib.error.URLError, ValueError, TimeoutError):
        raise HTTPException(status_code=401, detail="La sesión no es válida o ha caducado.")


def require_user(
    authorization: str | None = Header(default=None),
    nf_guest: str | None = Cookie(default=None),
    x_neuralforge_guest: str | None = Header(default=None),
) -> str:
    if authorization:
        return verify_access_token(authorization)
    # Cross-site browsers may block the HttpOnly guest cookie. Accept the
    # server-issued UUID in a dedicated header as a fallback for guest sessions.
    try:
        return str(uuid.UUID(x_neuralforge_guest or nf_guest or ""))
    except ValueError:
        raise HTTPException(status_code=401, detail="No se encontró la sesión de invitado. Recarga la página.")
