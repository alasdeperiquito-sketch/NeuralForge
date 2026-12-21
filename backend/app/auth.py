import json
import os
import urllib.error
import urllib.request

from fastapi import Header, HTTPException


def require_user(authorization: str | None = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Inicia sesión para acceder a tus datos.")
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
        return user_id
    except (urllib.error.HTTPError, urllib.error.URLError, ValueError, TimeoutError):
        raise HTTPException(status_code=401, detail="La sesión no es válida o ha caducado.")
