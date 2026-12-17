import asyncio
import csv
import io
import json
import math
import os
import secrets
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlencode

import requests
from fastapi import Depends, FastAPI, Header, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ai_predictor import run_predictive_maintenance
from database import (
    FaultEventRecord,
    GroundStationRecord,
    MotorEventRecord,
    ObservationRecord,
    OperatorUserRecord,
    PassBookingRecord,
    SdrTelemetryRecord,
    SessionLocal,
    SatelliteRecord,
    StationConfigRecord,
    SystemEventRecord,
    WeatherEventRecord,
    get_db,
    hash_password,
    init_db,
    utc_now_iso,
    verify_password,
)
from diagnosis import diagnose_link
from models import (
    AntennaMoveRequest,
    AntennaMoveResponse,
    AntennaStatusResponse,
    DiagnosisResponse,
    DiagnosisRunRequest,
    GroundStationCreate,
    GroundStationOut,
    MarketplaceBookingCreate,
    MarketplaceListingUpdate,
    PassesResponse,
    SatellitePositionResponse,
    SsoExchangeRequest,
    StationConfigUpdate,
    UserCreateRequest,
    UserLoginRequest,
    UserOut,
    UserSignUpRequest,
    UserUpdateRequest,
    WeatherAnalyzeRequest,
    WeatherAnalyzeResponse,
)
from satellite import (
    DEFAULT_SATELLITES,
    calculate_constellation_snapshot,
    calculate_ground_track,
    calculate_next_pass_timeline,
    calculate_position,
    calculate_upcoming_passes,
)
from weather import (
    calculate_weather_risk,
    fetch_hourly_open_meteo_forecast,
    fetch_live_open_meteo_rain,
    fetch_rainviewer_latest_frame,
)


# Runtime state (no fabricated sensor values)
_runtime_state = {
    "tracking_active": False,
    "active_norad_id": 25544,
    "last_commanded_az": None,
    "last_commanded_el": None,
    "last_esp32_telemetry": None,
    "last_imu_telemetry": None,
    "last_sdr_telemetry": None,
    "daemon_running": False,
    "daemon_last_tick": None,
    "daemon_tick_count": 0,
    "daemon_last_error": None,
}


def _get_esp32_timeout(default: float = 2.5) -> float:
    raw = os.getenv("ESP32_TIMEOUT_SEC", "").strip()
    if not raw:
        return default
    try:
        return max(0.3, min(15.0, float(raw)))
    except ValueError:
        return default


def _match_forecast_hour(
    hourly: list[dict], hourly_map: dict[str, dict], peak_utc: str
) -> Optional[dict]:
    """Match the forecast entry for peak_utc's hour, or nearest within 2 hours."""
    if not hourly:
        return None
    peak_key = peak_utc[:13]
    if peak_key in hourly_map:
        return hourly_map[peak_key]
    peak_dt = _parse_iso_dt(peak_utc)
    if peak_dt is None:
        return None
    best_pt = None
    best_diff = float("inf")
    for pt in hourly:
        pt_dt = _parse_iso_dt(pt.get("time_utc"))
        if pt_dt is None:
            continue
        diff_sec = abs((pt_dt - peak_dt).total_seconds())
        if diff_sec < best_diff and diff_sec <= 7200:
            best_diff = diff_sec
            best_pt = pt
    return best_pt


def _get_fresh_sensor(key: str, max_age_sec: float = 60.0) -> Optional[dict]:
    """Return cached runtime sensor dict if its UTC timestamp is within max_age_sec."""
    reading = _runtime_state.get(key)
    if not isinstance(reading, dict):
        return None
    ts = _parse_iso_dt(reading.get("timestamp"))
    if ts is None:
        return None
    age_sec = (datetime.now(timezone.utc) - ts).total_seconds()
    if age_sec > max_age_sec:
        return None
    return reading


def _derive_sdr_link_quality(sdr: Optional[dict]) -> Optional[str]:
    """Map RTL-SDR SNR (dB) to deterministic link_quality band."""
    if not isinstance(sdr, dict) or sdr.get("snr_db") is None:
        return None
    snr = float(sdr["snr_db"])
    if snr < 6.0:
        return "LOW"
    if snr < 12.0:
        return "MEDIUM"
    return "HIGH"


def _execute_antenna_move(
    db: Session,
    cfg: StationConfigRecord,
    az: float,
    el: float,
    log_system_event: bool = True,
    actor: Optional["AuthActor"] = None,
) -> dict:
    """Shared helper to map sky angles, command ESP32 if reachable, and log MotorEventRecord."""
    prev_az = _runtime_state.get("last_commanded_az")
    backlash = float(getattr(cfg, "backlash_deg", 0.0) or 0.0)
    servo_az, servo_el = sky_to_servo(
        az, el, cfg.az_offset_deg, cfg.el_offset_deg, backlash_deg=backlash, prev_az=prev_az
    )
    _runtime_state["last_commanded_az"] = round(az, 2)
    _runtime_state["last_commanded_el"] = round(el, 2)
    now_iso = utc_now_iso()

    esp_ip = (cfg.esp32_ip or "").strip()
    connected = False
    status = "DISCONNECTED"
    message = "ESP32 IP not configured. Waiting for prototype hardware connection."
    data_source = "NO_HARDWARE"

    if esp_ip:
        try:
            resp = requests.get(
                f"http://{esp_ip}/move",
                params={"az": servo_az, "el": servo_el},
                timeout=_get_esp32_timeout(2.5),
            )
            resp.raise_for_status()
            connected = True
            status = "OK"
            message = f"Commanded ESP32 ({esp_ip}) to Servo Az={servo_az}°, El={servo_el}°."
            data_source = "ESP32_HARDWARE"
        except Exception as exc:
            connected = False
            status = "DISCONNECTED"
            message = f"ESP32 unreachable at {esp_ip}: {exc}"
            data_source = "ESP32_TIMEOUT"

    fresh_imu = _get_fresh_sensor("last_imu_telemetry", max_age_sec=30.0)
    measured_az = round(float(fresh_imu["az_deg"]), 2) if fresh_imu and fresh_imu.get("az_deg") is not None else None
    measured_el = round(float(fresh_imu["el_deg"]), 2) if fresh_imu and fresh_imu.get("el_deg") is not None else None

    motor_rec = MotorEventRecord(
        timestamp=now_iso,
        commanded_az=round(az, 2),
        commanded_el=round(el, 2),
        measured_az=measured_az,
        measured_el=measured_el,
        servo_az=servo_az,
        servo_el=servo_el,
        limit1=False,
        limit2=False,
        connected=connected,
        status=status,
        data_source=data_source,
        is_simulated=False,
    )
    db.add(motor_rec)
    db.commit()

    if log_system_event:
        _log_system_event(
            db,
            event_type="MOTOR_MOVE",
            description=message,
            data_source=data_source,
            severity="INFO" if connected else "WARNING",
            input_values={"sky_az": az, "sky_el": el},
            output_values={"servo_az": servo_az, "servo_el": servo_el, "connected": connected},
            actor_username=actor.username if actor else "system",
            actor_role=actor.role.upper() if actor else "SYSTEM",
        )

    return {
        "commanded_az": round(az, 2),
        "commanded_el": round(el, 2),
        "servo_az": servo_az,
        "servo_el": servo_el,
        "connected": connected,
        "status": status,
        "message": message,
        "timestamp": now_iso,
        "data_source": data_source,
    }


def run_tracking_daemon_tick() -> None:
    """Single synchronous closed-loop tracking step executed by the background daemon."""
    if not _runtime_state["tracking_active"]:
        return

    db = SessionLocal()
    try:
        cfg = _get_config(db)
        if not cfg.auto_tracking_enabled:
            _runtime_state["tracking_active"] = False
            _log_system_event(
                db,
                event_type="TRACKING",
                severity="WARNING",
                description="Backend tracking daemon paused: auto-tracking safety interlock is disabled.",
                data_source="TRACKING_DAEMON",
            )
            return

        norad_id = _runtime_state["active_norad_id"]
        pos = calculate_position(
            db,
            norad_id=norad_id,
            latitude=cfg.latitude,
            longitude=cfg.longitude,
            elevation_m=cfg.elevation_m,
        )

        obs = ObservationRecord(
            norad_id=pos["norad_id"],
            satellite_name=pos["satellite"],
            timestamp=pos["timestamp"],
            azimuth=pos["azimuth"],
            elevation=pos["elevation"],
            distance_km=pos["distance_km"],
            subpoint_lat=pos["subpoint_lat"],
            subpoint_lon=pos["subpoint_lon"],
            altitude_km=pos["altitude_km"],
            visible=pos["visible"],
            data_source=pos["data_source"],
            is_simulated=False,
        )
        db.add(obs)
        db.commit()

        if not pos["visible"]:
            _runtime_state["tracking_active"] = False
            _log_system_event(
                db,
                event_type="SAT_PASS",
                severity="INFO",
                description=(
                    f"Loss of Signal (LOS): {pos['satellite']} dropped below horizon "
                    f"(El {pos['elevation']}°). Backend tracking daemon stopped."
                ),
                data_source="TRACKING_DAEMON",
                output_values={"azimuth": pos["azimuth"], "elevation": pos["elevation"]},
            )
            return

        _execute_antenna_move(
            db,
            cfg,
            az=pos["azimuth"],
            el=pos["elevation"],
            log_system_event=False,
        )
        _runtime_state["daemon_last_tick"] = utc_now_iso()
        _runtime_state["daemon_tick_count"] = int(_runtime_state["daemon_tick_count"]) + 1
        _runtime_state["daemon_last_error"] = None
    except Exception as exc:
        _runtime_state["daemon_last_error"] = str(exc)
    finally:
        db.close()


async def _tracking_daemon_loop() -> None:
    """Autonomous background loop running every 3s regardless of active browser tab."""
    _runtime_state["daemon_running"] = True
    try:
        while True:
            if _runtime_state["tracking_active"]:
                await asyncio.to_thread(run_tracking_daemon_tick)
            await asyncio.sleep(3.0)
    except asyncio.CancelledError:
        _runtime_state["daemon_running"] = False
        raise


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    task = asyncio.create_task(_tracking_daemon_loop())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title="SkyLink Sentinel API",
    description="Satellite Ground Station Reliability, Orbit Tracking, ITU-R P.618 Weather Intelligence & Fault Diagnosis API",
    version="2.0.0",
    lifespan=lifespan,
)

_cors_raw = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").strip()
_cors_origins = [origin.strip() for origin in _cors_raw.split(",") if origin.strip()] or [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials="*" not in _cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_config(db: Session) -> StationConfigRecord:
    cfg = db.query(StationConfigRecord).filter(StationConfigRecord.id == 1).first()
    if not cfg:
        init_db()
        cfg = db.query(StationConfigRecord).filter(StationConfigRecord.id == 1).first()
    return cfg


class AuthActor:
    def __init__(self, username: str, role: str) -> None:
        self.username = username
        self.role = role.lower()


def _resolve_auth_actor(
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
    x_operator_name: Optional[str] = Header(None, alias="X-Operator-Name"),
    db: Session = Depends(get_db),
) -> AuthActor:
    """Resolve authenticated operator identity and role ('viewer', 'operator', 'admin')."""
    admin_key = os.getenv("CONTROL_API_KEY", "").strip()
    operator_key = os.getenv("OPERATOR_API_KEY", "").strip()

    provided = (x_api_key or "").strip()
    if not provided and authorization and authorization.lower().startswith("bearer "):
        provided = authorization[7:].strip()

    header_actor = (x_operator_name or "").strip()[:64]

    if provided:
        user = (
            db.query(OperatorUserRecord)
            .filter(OperatorUserRecord.api_token == provided, OperatorUserRecord.is_active.is_(True))
            .first()
        )
        if user is not None:
            return AuthActor(user.username, user.role.lower())
        if admin_key and secrets.compare_digest(provided, admin_key):
            return AuthActor(header_actor or "admin", "admin")
        if operator_key and secrets.compare_digest(provided, operator_key):
            return AuthActor(header_actor or "operator", "operator")

    if admin_key:
        raise HTTPException(
            status_code=401,
            detail="Unauthorized: valid operator token or X-API-Key required.",
        )
    return AuthActor(header_actor or "local-operator", "admin")


def require_any_auth(actor: AuthActor = Depends(_resolve_auth_actor)) -> AuthActor:
    return actor


def require_control_auth(actor: AuthActor = Depends(_resolve_auth_actor)) -> AuthActor:
    if actor.role == "viewer":
        raise HTTPException(
            status_code=403,
            detail="Forbidden: VIEWER accounts have read-only access and cannot control hardware.",
        )
    return actor


def require_admin_auth(actor: AuthActor = Depends(_resolve_auth_actor)) -> AuthActor:
    if actor.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Forbidden: administrator role or CONTROL_API_KEY required for this operation.",
        )
    return actor


def _log_system_event(
    db: Session,
    event_type: str,
    description: str,
    data_source: str,
    severity: str = "INFO",
    diagnosis: Optional[str] = None,
    input_values: Optional[dict] = None,
    output_values: Optional[dict] = None,
    is_simulated: bool = False,
    actor_username: str = "system",
    actor_role: str = "SYSTEM",
) -> str:
    event_id = f"EVT-{uuid.uuid4().hex[:10].upper()}"
    rec = SystemEventRecord(
        event_id=event_id,
        timestamp=utc_now_iso(),
        event_type=event_type,
        actor_username=actor_username,
        actor_role=actor_role,
        input_values=json.dumps(input_values) if input_values is not None else None,
        output_values=json.dumps(output_values) if output_values is not None else None,
        diagnosis=diagnosis,
        severity=severity,
        description=description,
        data_source=data_source,
        is_simulated=is_simulated,
    )
    db.add(rec)
    db.commit()
    return event_id


def sky_to_servo(
    azimuth_deg: float,
    elevation_deg: float,
    az_offset: float = 0.0,
    el_offset: float = 0.0,
    backlash_deg: float = 0.0,
    prev_az: Optional[float] = None,
) -> tuple[int, int]:
    """Map sky azimuth (0-360) and elevation (0-90) to safe mechanical servo angles with optional backlash compensation."""
    az_norm = azimuth_deg % 360.0
    comp = 0.0
    if backlash_deg > 0.0 and prev_az is not None:
        delta = az_norm - (prev_az % 360.0)
        if delta < -0.5:
            comp = -backlash_deg
        elif delta > 0.5:
            comp = backlash_deg
    servo_az = 10.0 + az_norm * (160.0 / 360.0) + az_offset + comp
    servo_el = 15.0 + max(0.0, min(90.0, elevation_deg)) * (85.0 / 90.0) + el_offset
    servo_az_clamped = int(round(max(10.0, min(170.0, servo_az))))
    servo_el_clamped = int(round(max(15.0, min(100.0, servo_el))))
    return servo_az_clamped, servo_el_clamped


@app.get("/")
def home(db: Session = Depends(get_db)):
    cfg = _get_config(db)
    return {
        "service": "SkyLink Sentinel",
        "status": "ONLINE",
        "station_name": cfg.station_name,
        "station_lat": cfg.latitude,
        "station_lon": cfg.longitude,
        "esp32_configured": bool(cfg.esp32_ip),
        "control_auth_enforced": bool(os.getenv("CONTROL_API_KEY", "").strip()),
        "timestamp": utc_now_iso(),
    }


@app.get("/api/auth/status")
def get_auth_status(db: Session = Depends(get_db)):
    return {
        "control_auth_enforced": bool(os.getenv("CONTROL_API_KEY", "").strip()),
        "rbac_enabled": True,
        "users_count": db.query(OperatorUserRecord).count(),
    }


@app.post("/api/auth/verify")
def verify_auth(actor: AuthActor = Depends(require_any_auth)):
    return {
        "authenticated": True,
        "username": actor.username,
        "role": actor.role,
        "control_auth_enforced": bool(os.getenv("CONTROL_API_KEY", "").strip()),
        "timestamp": utc_now_iso(),
    }


@app.post("/api/auth/login")
def login_operator(req: UserLoginRequest, db: Session = Depends(get_db)):
    uname = req.username.strip().lower()
    user = db.query(OperatorUserRecord).filter(OperatorUserRecord.username == uname).first()
    if not user or not user.is_active or not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid username or password.")
    user.last_login_at = utc_now_iso()
    db.commit()
    _log_system_event(
        db,
        event_type="AUTH_LOGIN",
        description=f"Operator '{user.username}' ({user.role}) signed in.",
        data_source="OPERATOR_AUTH",
        actor_username=user.username,
        actor_role=user.role.upper(),
    )
    return {
        "authenticated": True,
        "token": user.api_token,
        "username": user.username,
        "display_name": user.display_name,
        "role": user.role.lower(),
        "timestamp": utc_now_iso(),
    }


def _user_to_dict(u: OperatorUserRecord) -> dict:
    return {
        "id": u.id,
        "username": u.username,
        "email": getattr(u, "email", None),
        "display_name": u.display_name,
        "role": u.role,
        "organization": getattr(u, "organization", None),
        "auth_provider": getattr(u, "auth_provider", "LOCAL") or "LOCAL",
        "sso_subject": getattr(u, "sso_subject", None),
        "is_active": bool(u.is_active),
        "created_at": u.created_at,
        "last_login_at": u.last_login_at,
    }


_sso_states: dict[str, dict] = {}


def _ssojet_settings() -> dict:
    issuer = os.getenv("SSOJET_ISSUER", "").strip().rstrip("/")
    client_id = os.getenv("SSOJET_CLIENT_ID", "").strip()
    client_secret = os.getenv("SSOJET_CLIENT_SECRET", "").strip()
    redirect_uri = os.getenv("SSOJET_REDIRECT_URI", "http://localhost:3000/auth/callback").strip()
    api_url = os.getenv("SSOJET_API_URL", "https://api.ssojet.com/api").strip().rstrip("/")
    configured = bool(issuer and client_id)
    return {
        "configured": configured,
        "issuer": issuer,
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": redirect_uri,
        "api_url": api_url,
    }


@app.get("/api/auth/me")
def get_current_identity(
    actor: AuthActor = Depends(require_any_auth),
    db: Session = Depends(get_db),
):
    user = db.query(OperatorUserRecord).filter(OperatorUserRecord.username == actor.username).first()
    if user:
        return {"authenticated": True, **_user_to_dict(user)}
    return {
        "authenticated": True,
        "id": 0,
        "username": actor.username,
        "email": None,
        "display_name": actor.username,
        "role": actor.role.upper(),
        "organization": "SkyLink Ground Station",
        "auth_provider": "API_KEY",
        "sso_subject": None,
        "is_active": True,
        "created_at": utc_now_iso(),
        "last_login_at": utc_now_iso(),
    }


@app.post("/api/auth/signup")
def signup_operator(req: UserSignUpRequest, db: Session = Depends(get_db)):
    uname = req.username.strip().lower()
    email_norm = req.email.strip().lower()
    if "@" not in email_norm or "." not in email_norm.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please provide a valid email address.")
    if db.query(OperatorUserRecord).filter(OperatorUserRecord.username == uname).first():
        raise HTTPException(status_code=409, detail=f"Username '{uname}' is already registered.")
    if db.query(OperatorUserRecord).filter(OperatorUserRecord.email == email_norm).first():
        raise HTTPException(status_code=409, detail=f"Email '{email_norm}' is already registered.")

    # Self-signup is restricted to VIEWER or OPERATOR (least-privilege; ADMIN requires admin promotion)
    req_role = req.requested_role.strip().upper()
    role_norm = "OPERATOR" if req_role == "OPERATOR" else "VIEWER"

    user = OperatorUserRecord(
        username=uname,
        email=email_norm,
        display_name=req.display_name.strip(),
        role=role_norm,
        organization=req.organization.strip() or "SkyLink Ground Lab",
        auth_provider="LOCAL",
        password_hash=hash_password(req.password),
        api_token=f"skl_{secrets.token_hex(20)}",
        is_active=True,
        created_at=utc_now_iso(),
        last_login_at=utc_now_iso(),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    _log_system_event(
        db,
        event_type="AUTH_SIGNUP",
        description=f"New {role_norm} account '{uname}' ({email_norm}) registered via Sign-Up.",
        data_source="OPERATOR_AUTH",
        actor_username=user.username,
        actor_role=user.role.upper(),
        output_values=_user_to_dict(user),
    )
    return {
        "authenticated": True,
        "token": user.api_token,
        "username": user.username,
        "email": user.email,
        "display_name": user.display_name,
        "organization": user.organization,
        "auth_provider": user.auth_provider,
        "role": user.role.lower(),
        "timestamp": utc_now_iso(),
    }


@app.get("/api/auth/ssojet/config")
def get_ssojet_config():
    cfg = _ssojet_settings()
    return {
        "configured": cfg["configured"],
        "mode": "SSOJET_LIVE" if cfg["configured"] else "SSOJET_UNCONFIGURED",
        "issuer": cfg["issuer"] or None,
        "client_id": cfg["client_id"] or None,
        "redirect_uri": cfg["redirect_uri"],
        "api_url": cfg["api_url"],
        "supported_idps": [
            "Okta",
            "Microsoft Entra ID",
            "Google Workspace",
            "SAML 2.0",
            "OpenID Connect (OIDC)",
        ],
    }


@app.get("/api/auth/ssojet/authorize")
def get_ssojet_authorize_url(
    login_hint: Optional[str] = Query(None, description="Enterprise email or domain hint"),
    code_challenge: Optional[str] = Query(None, description="PKCE S256 code_challenge"),
    redirect_uri: Optional[str] = Query(None),
):
    cfg = _ssojet_settings()
    if not cfg["configured"]:
        raise HTTPException(
            status_code=503,
            detail="SSOJet OIDC is not configured on this server. Set SSOJET_ISSUER and SSOJET_CLIENT_ID in .env.",
        )

    state = secrets.token_urlsafe(24)
    target_redirect = (redirect_uri or cfg["redirect_uri"]).strip()
    _sso_states[state] = {
        "created_at": datetime.now(timezone.utc).timestamp(),
        "redirect_uri": target_redirect,
    }
    # Prune stale states older than 15 minutes
    cutoff = datetime.now(timezone.utc).timestamp() - 900
    for k in [k for k, v in _sso_states.items() if v["created_at"] < cutoff]:
        _sso_states.pop(k, None)

    params = {
        "client_id": cfg["client_id"],
        "response_type": "code",
        "scope": "openid email profile",
        "redirect_uri": target_redirect,
        "state": state,
    }
    if code_challenge:
        params["code_challenge"] = code_challenge
        params["code_challenge_method"] = "S256"
    if login_hint and login_hint.strip():
        params["login_hint"] = login_hint.strip()

    authorize_url = f"{cfg['issuer']}/authorize?{urlencode(params)}"
    return {
        "authorize_url": authorize_url,
        "state": state,
        "redirect_uri": target_redirect,
        "issuer": cfg["issuer"],
    }


@app.post("/api/auth/ssojet/exchange")
def exchange_ssojet_code(req: SsoExchangeRequest, db: Session = Depends(get_db)):
    cfg = _ssojet_settings()
    if not cfg["configured"]:
        raise HTTPException(
            status_code=503,
            detail="SSOJet OIDC is not configured on this server. Set SSOJET_ISSUER and SSOJET_CLIENT_ID in .env.",
        )

    if req.state:
        st_entry = _sso_states.pop(req.state, None)
        if not st_entry:
            raise HTTPException(status_code=400, detail="Invalid or expired SSOJet OIDC state parameter.")
        redirect_uri = req.redirect_uri or st_entry["redirect_uri"]
    else:
        redirect_uri = req.redirect_uri or cfg["redirect_uri"]

    token_payload = {
        "grant_type": "authorization_code",
        "code": req.code,
        "redirect_uri": redirect_uri,
        "client_id": cfg["client_id"],
    }
    if cfg["client_secret"]:
        token_payload["client_secret"] = cfg["client_secret"]
    if req.code_verifier:
        token_payload["code_verifier"] = req.code_verifier

    token_url = f"{cfg['issuer']}/token"
    try:
        tok_resp = requests.post(token_url, data=token_payload, timeout=10)
        if tok_resp.status_code >= 400:
            raise HTTPException(
                status_code=401,
                detail=f"SSOJet token exchange failed ({tok_resp.status_code}).",
            )
        tokens = tok_resp.json()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Unable to reach SSOJet token endpoint: {exc}")

    access_token = tokens.get("access_token")
    if not access_token:
        raise HTTPException(status_code=401, detail="SSOJet token response missing access_token.")

    profile = None
    for userinfo_path in ("/oauth/userinfo", "/userinfo"):
        try:
            ui_resp = requests.get(
                f"{cfg['issuer']}{userinfo_path}",
                headers={"Authorization": f"Bearer {access_token}"},
                timeout=10,
            )
            if ui_resp.status_code == 200:
                profile = ui_resp.json()
                break
        except Exception:
            continue

    if not profile:
        raise HTTPException(status_code=401, detail="Unable to retrieve user profile from SSOJet userinfo.")

    sub = str(profile.get("sub") or profile.get("user_id") or "")
    email = (profile.get("email") or "").strip().lower() or None
    display_name = (
        profile.get("name")
        or profile.get("preferred_username")
        or (email.split("@")[0] if email else "sso-operator")
    ).strip()
    org = (
        profile.get("organization")
        or profile.get("org_name")
        or (email.split("@")[1] if email and "@" in email else "SSOJet Enterprise")
    )

    user = None
    if sub:
        user = db.query(OperatorUserRecord).filter(OperatorUserRecord.sso_subject == sub).first()
    if not user and email:
        user = db.query(OperatorUserRecord).filter(OperatorUserRecord.email == email).first()

    if user:
        if not user.is_active:
            raise HTTPException(status_code=403, detail="Account is suspended. Contact your administrator.")
        user.auth_provider = "SSOJET_OIDC"
        if sub:
            user.sso_subject = sub
        user.last_login_at = utc_now_iso()
        db.commit()
    else:
        base_uname = (
            (profile.get("preferred_username") or (email.split("@")[0] if email else "sso_user"))
            .strip()
            .lower()
            .replace(" ", "_")
        )[:48]
        uname = base_uname
        suffix = 1
        while db.query(OperatorUserRecord).filter(OperatorUserRecord.username == uname).first():
            uname = f"{base_uname}_{suffix}"
            suffix += 1
        user = OperatorUserRecord(
            username=uname,
            email=email,
            display_name=display_name,
            role="OPERATOR",
            organization=org,
            auth_provider="SSOJET_OIDC",
            sso_subject=sub or None,
            password_hash=hash_password(secrets.token_hex(24)),
            api_token=f"skl_{secrets.token_hex(20)}",
            is_active=True,
            created_at=utc_now_iso(),
            last_login_at=utc_now_iso(),
        )
        db.add(user)
        db.commit()
        db.refresh(user)

    _log_system_event(
        db,
        event_type="AUTH_SSO_LOGIN",
        description=f"SSOJet OIDC sign-in for '{user.username}' ({user.role}, org={user.organization}).",
        data_source="SSOJET_OIDC",
        actor_username=user.username,
        actor_role=user.role.upper(),
        output_values=_user_to_dict(user),
    )
    return {
        "authenticated": True,
        "token": user.api_token,
        "username": user.username,
        "email": user.email,
        "display_name": user.display_name,
        "organization": user.organization,
        "auth_provider": user.auth_provider,
        "role": user.role.lower(),
        "timestamp": utc_now_iso(),
    }


@app.get("/api/users")
def list_operator_users(
    db: Session = Depends(get_db),
    _: AuthActor = Depends(require_admin_auth),
):
    rows = db.query(OperatorUserRecord).order_by(OperatorUserRecord.id.asc()).all()
    return {"users": [_user_to_dict(u) for u in rows], "count": len(rows)}


@app.post("/api/users", response_model=UserOut)
def create_operator_user(
    req: UserCreateRequest,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_admin_auth),
):
    uname = req.username.strip().lower()
    if db.query(OperatorUserRecord).filter(OperatorUserRecord.username == uname).first():
        raise HTTPException(status_code=409, detail=f"Username '{uname}' already exists.")
    role_norm = req.role.strip().upper()
    if role_norm not in {"VIEWER", "OPERATOR", "ADMIN"}:
        raise HTTPException(status_code=400, detail="Role must be VIEWER, OPERATOR, or ADMIN.")

    user = OperatorUserRecord(
        username=uname,
        email=req.email.strip().lower() if req.email else None,
        display_name=req.display_name.strip(),
        role=role_norm,
        organization=req.organization.strip() if req.organization else "SkyLink Ground Station",
        auth_provider="LOCAL",
        password_hash=hash_password(req.password),
        api_token=f"skl_{secrets.token_hex(20)}",
        is_active=True,
        created_at=utc_now_iso(),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    _log_system_event(
        db,
        event_type="USER_MANAGEMENT",
        description=f"Admin '{actor.username}' created {role_norm} account '{uname}'.",
        data_source="OPERATOR_AUTH",
        actor_username=actor.username,
        actor_role=actor.role.upper(),
        output_values=_user_to_dict(user),
    )
    return _user_to_dict(user)


@app.patch("/api/users/{user_id}", response_model=UserOut)
def update_operator_user(
    user_id: int,
    req: UserUpdateRequest,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_admin_auth),
):
    user = db.query(OperatorUserRecord).filter(OperatorUserRecord.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if req.role is not None:
        role_norm = req.role.strip().upper()
        if role_norm not in {"VIEWER", "OPERATOR", "ADMIN"}:
            raise HTTPException(status_code=400, detail="Role must be VIEWER, OPERATOR, or ADMIN.")
        if user.username == "admin" and role_norm != "ADMIN":
            raise HTTPException(status_code=400, detail="Cannot demote primary admin account.")
        user.role = role_norm
    if req.is_active is not None:
        if user.username == "admin" and not req.is_active:
            raise HTTPException(status_code=400, detail="Cannot deactivate primary admin account.")
        user.is_active = bool(req.is_active)
    if req.display_name is not None:
        user.display_name = req.display_name.strip()
    if req.email is not None:
        user.email = req.email.strip().lower() or None
    if req.organization is not None:
        user.organization = req.organization.strip() or None

    db.commit()
    db.refresh(user)
    _log_system_event(
        db,
        event_type="USER_MANAGEMENT",
        description=f"Admin '{actor.username}' updated identity '{user.username}' (role={user.role}, active={user.is_active}).",
        data_source="OPERATOR_AUTH",
        actor_username=actor.username,
        actor_role=actor.role.upper(),
        output_values=_user_to_dict(user),
    )
    return _user_to_dict(user)


@app.delete("/api/users/{user_id}")
def delete_operator_user(
    user_id: int,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_admin_auth),
):
    user = db.query(OperatorUserRecord).filter(OperatorUserRecord.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if user.username == actor.username:
        raise HTTPException(status_code=400, detail="Cannot delete your own active account.")
    if user.role == "ADMIN":
        admin_count = (
            db.query(OperatorUserRecord)
            .filter(OperatorUserRecord.role == "ADMIN", OperatorUserRecord.is_active.is_(True))
            .count()
        )
        if admin_count <= 1:
            raise HTTPException(status_code=400, detail="Cannot delete the last active ADMIN account.")
    uname = user.username
    db.delete(user)
    db.commit()
    _log_system_event(
        db,
        event_type="USER_MANAGEMENT",
        description=f"Admin '{actor.username}' deleted account '{uname}'.",
        data_source="OPERATOR_AUTH",
        actor_username=actor.username,
        actor_role=actor.role.upper(),
    )
    return {"status": "DELETED", "id": user_id}


@app.get("/api/plans")
def get_saas_plans(db: Session = Depends(get_db)):
    cfg = _get_config(db)
    current_tier = getattr(cfg, "subscription_tier", "COMMUNITY") or "COMMUNITY"
    plans = [
        {
            "id": "COMMUNITY",
            "name": "Community & STEM",
            "price_label": "Free (Open Source)",
            "target_segment": "University space clubs, ham radio & classroom demos",
            "features": [
                "Single ground station tracking (SGP4 + CelesTrak)",
                "24h pass prediction & Exhibition Demo Mode",
                "ITU-R P.618 rain fade & deterministic fault diagnosis",
                "ESP32 two-axis pan-tilt retrofit support",
            ],
        },
        {
            "id": "PRO",
            "name": "Lab / SmallSat Pro",
            "price_label": "$99 / year per station",
            "target_segment": "CubeSat teams & research labs protecting live downlinks",
            "features": [
                "72h weather-scored Pass Planner (S/X/Ku/Ka bands)",
                "Outbound Slack/Discord/HTTP Pre-AOS Mission Alerts",
                "IsolationForest predictive maintenance & drift alerts",
                "Printable Station Readiness & SLA Certificates + ROI tracking",
            ],
        },
        {
            "id": "FLEET",
            "name": "Federated Fleet B2B",
            "price_label": "Custom B2B + 12% Marketplace Fee",
            "target_segment": "Multi-site operators & commercial SmallSat networks",
            "features": [
                "Multi-station site diversity & automated rain-fade failover",
                "Idle-Dish Sharing Marketplace (lease & monetize idle passes)",
                "Operator / Admin RBAC & multi-station SLA governance",
                "Priority SDR/IMU integration & custom webhook SLAs",
            ],
        },
    ]
    return {"current_tier": current_tier, "plans": plans, "generated_at": utc_now_iso()}


@app.get("/api/satellites")
def list_satellites(db: Session = Depends(get_db)):
    cached = {s.norad_id: s for s in db.query(SatelliteRecord).all()}
    result = []
    seen = set()
    for item in DEFAULT_SATELLITES:
        nid = item["norad_id"]
        seen.add(nid)
        rec = cached.get(nid)
        result.append(
            {
                "norad_id": nid,
                "name": rec.name if rec else item["name"],
                "orbital_regime": item["orbital_regime"],
                "tle_epoch": rec.tle_epoch if rec else None,
                "cached": rec is not None,
            }
        )
    for nid, rec in cached.items():
        if nid not in seen:
            result.append(
                {
                    "norad_id": nid,
                    "name": rec.name,
                    "orbital_regime": rec.orbital_regime,
                    "tle_epoch": rec.tle_epoch,
                    "cached": True,
                }
            )
    return {"satellites": result}


@app.get("/api/satellite/{norad_id}", response_model=SatellitePositionResponse)
def get_satellite_position(
    norad_id: int,
    record: bool = Query(False, description="Record observation into SQLite"),
    force_refresh: bool = Query(False, description="Force TLE refresh from CelesTrak"),
    db: Session = Depends(get_db),
):
    cfg = _get_config(db)
    try:
        pos = calculate_position(
            db,
            norad_id=norad_id,
            latitude=cfg.latitude,
            longitude=cfg.longitude,
            elevation_m=cfg.elevation_m,
            frequency_ghz=cfg.default_frequency_ghz,
            force_refresh=force_refresh,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to compute satellite position: {exc}")

    if record:
        obs = ObservationRecord(
            norad_id=pos["norad_id"],
            satellite_name=pos["satellite"],
            timestamp=pos["timestamp"],
            azimuth=pos["azimuth"],
            elevation=pos["elevation"],
            distance_km=pos["distance_km"],
            subpoint_lat=pos["subpoint_lat"],
            subpoint_lon=pos["subpoint_lon"],
            altitude_km=pos["altitude_km"],
            visible=pos["visible"],
            data_source=pos["data_source"],
            is_simulated=False,
        )
        db.add(obs)
        db.commit()

    return pos


@app.get("/api/passes/{norad_id}", response_model=PassesResponse)
def get_satellite_passes(
    norad_id: int,
    hours: int = Query(24, ge=1, le=72),
    min_el: float = Query(5.0, ge=0.0, le=60.0),
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
):
    cfg = _get_config(db)
    try:
        return calculate_upcoming_passes(
            db,
            norad_id=norad_id,
            latitude=cfg.latitude,
            longitude=cfg.longitude,
            elevation_m=cfg.elevation_m,
            hours_ahead=hours,
            min_elevation_deg=min_el,
            force_refresh=force_refresh,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to compute passes: {exc}")


@app.get("/api/satellite/{norad_id}/track")
def get_satellite_ground_track(
    norad_id: int,
    minutes_back: int = Query(15, ge=0, le=90),
    minutes_ahead: int = Query(75, ge=10, le=180),
    db: Session = Depends(get_db),
):
    cfg = _get_config(db)
    try:
        return calculate_ground_track(
            db,
            norad_id=norad_id,
            latitude=cfg.latitude,
            longitude=cfg.longitude,
            minutes_back=minutes_back,
            minutes_ahead=minutes_ahead,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to compute ground track: {exc}")


@app.get("/api/passes/{norad_id}/next-timeline")
def get_next_pass_timeline(
    norad_id: int,
    step_seconds: int = Query(10, ge=5, le=60),
    db: Session = Depends(get_db),
):
    cfg = _get_config(db)
    try:
        return calculate_next_pass_timeline(
            db,
            norad_id=norad_id,
            latitude=cfg.latitude,
            longitude=cfg.longitude,
            elevation_m=cfg.elevation_m,
            frequency_ghz=cfg.default_frequency_ghz,
            step_seconds=step_seconds,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to compute pass timeline: {exc}")


@app.get("/api/constellation")
def get_constellation(db: Session = Depends(get_db)):
    cfg = _get_config(db)
    try:
        return calculate_constellation_snapshot(
            db,
            latitude=cfg.latitude,
            longitude=cfg.longitude,
            elevation_m=cfg.elevation_m,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to compute constellation snapshot: {exc}")


@app.get("/api/tracking/state")
def get_tracking_state(db: Session = Depends(get_db)):
    cfg = _get_config(db)
    return {
        "tracking_active": _runtime_state["tracking_active"],
        "active_norad_id": _runtime_state["active_norad_id"],
        "auto_tracking_enabled": cfg.auto_tracking_enabled,
        "last_commanded_az": _runtime_state["last_commanded_az"],
        "last_commanded_el": _runtime_state["last_commanded_el"],
        "daemon_running": _runtime_state["daemon_running"],
        "daemon_last_tick": _runtime_state["daemon_last_tick"],
        "daemon_tick_count": _runtime_state["daemon_tick_count"],
        "daemon_last_error": _runtime_state["daemon_last_error"],
    }


@app.post("/api/satellite/active")
def set_active_satellite(norad_id: int = Query(..., gt=0)):
    _runtime_state["active_norad_id"] = norad_id
    return {"active_norad_id": _runtime_state["active_norad_id"]}


@app.post("/api/tracking/start")
def start_tracking(
    norad_id: int = Query(...),
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    cfg = _get_config(db)
    if not cfg.auto_tracking_enabled:
        raise HTTPException(status_code=409, detail="Auto-tracking is disabled by safety interlock. Re-enable in Fault Intelligence or Settings.")

    pos = calculate_position(db, norad_id, cfg.latitude, cfg.longitude, cfg.elevation_m)
    if not pos["visible"]:
        raise HTTPException(status_code=400, detail=f"Satellite {pos['satellite']} is below local horizon (El {pos['elevation']}°). Cannot start tracking.")

    _runtime_state["tracking_active"] = True
    _runtime_state["active_norad_id"] = norad_id
    _runtime_state["daemon_tick_count"] = 0
    _runtime_state["daemon_last_error"] = None
    _log_system_event(
        db,
        event_type="SAT_PASS",
        description=f"[{actor.username}] Started autonomous backend tracking for {pos['satellite']} (NORAD {norad_id}) at Az {pos['azimuth']}°, El {pos['elevation']}°.",
        data_source="CELESTRAK_SKYFIELD",
        input_values={"norad_id": norad_id},
        output_values={"azimuth": pos["azimuth"], "elevation": pos["elevation"]},
        actor_username=actor.username,
        actor_role=actor.role.upper(),
    )
    return {"tracking_active": True, "active_norad_id": norad_id, "position": pos}


@app.post("/api/tracking/stop")
def stop_tracking(
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    nid = _runtime_state["active_norad_id"]
    _runtime_state["tracking_active"] = False
    _log_system_event(
        db,
        event_type="TRACKING",
        description=f"[{actor.username}] Stopped tracking NORAD {nid}.",
        data_source="SYSTEM",
        input_values={"norad_id": nid},
        actor_username=actor.username,
        actor_role=actor.role.upper(),
    )
    return {"tracking_active": False, "active_norad_id": nid}


@app.post("/api/antenna/move", response_model=AntennaMoveResponse)
def move_antenna(
    req: AntennaMoveRequest,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    cfg = _get_config(db)
    if not cfg.auto_tracking_enabled:
        raise HTTPException(status_code=409, detail="Hardware movement blocked: auto-tracking safety interlock is active.")
    if req.el <= 0 and not req.bypass_horizon_check:
        raise HTTPException(status_code=400, detail="Refusing to command antenna below horizon (El <= 0°).")

    return _execute_antenna_move(db, cfg, req.az, req.el, log_system_event=True, actor=actor)


@app.get("/api/antenna/status", response_model=AntennaStatusResponse)
def get_antenna_status(db: Session = Depends(get_db)):
    cfg = _get_config(db)
    now_iso = utc_now_iso()
    esp_ip = (cfg.esp32_ip or "").strip()

    if esp_ip:
        try:
            resp = requests.get(f"http://{esp_ip}/status", timeout=_get_esp32_timeout(2.0))
            resp.raise_for_status()
            hw = resp.json()
            measured_az = hw.get("currentAz")
            measured_el = hw.get("currentEl")
            limit1 = bool(hw.get("limit1", False))
            limit2 = bool(hw.get("limit2", False))
            fw = hw.get("firmware", "skylink-esp32-v1")
            az_status = "FAULT" if limit1 else "OK"
            el_status = "FAULT" if limit2 else "OK"
            return {
                "commanded_az": _runtime_state["last_commanded_az"],
                "commanded_el": _runtime_state["last_commanded_el"],
                "measured_az": measured_az,
                "measured_el": measured_el,
                "limit1": limit1,
                "limit2": limit2,
                "connected": True,
                "motor_az_status": az_status,
                "motor_el_status": el_status,
                "esp32_ip": esp_ip,
                "firmware_version": fw,
                "calibration_az_offset": cfg.az_offset_deg,
                "calibration_el_offset": cfg.el_offset_deg,
                "backlash_deg": float(getattr(cfg, "backlash_deg", 0.0) or 0.0),
                "limit_switches_verified": bool(getattr(cfg, "limit_switches_verified", False)),
                "last_calibrated_at": cfg.last_calibrated_at,
                "auto_tracking_enabled": cfg.auto_tracking_enabled,
                "timestamp": now_iso,
                "data_source": "ESP32_SENSOR",
                "is_simulated": False,
                "message": "Live telemetry from ESP32 hardware.",
            }
        except Exception as exc:
            msg = f"ESP32 unreachable at {esp_ip} ({exc}). Waiting for prototype sensors."
    else:
        msg = "ESP32 IP not configured. Waiting for prototype hardware sensors."

    return {
        "commanded_az": _runtime_state["last_commanded_az"],
        "commanded_el": _runtime_state["last_commanded_el"],
        "measured_az": None,
        "measured_el": None,
        "limit1": None,
        "limit2": None,
        "connected": False,
        "motor_az_status": "DISCONNECTED",
        "motor_el_status": "DISCONNECTED",
        "esp32_ip": esp_ip,
        "firmware_version": None,
        "calibration_az_offset": cfg.az_offset_deg,
        "calibration_el_offset": cfg.el_offset_deg,
        "backlash_deg": float(getattr(cfg, "backlash_deg", 0.0) or 0.0),
        "limit_switches_verified": bool(getattr(cfg, "limit_switches_verified", False)),
        "last_calibrated_at": cfg.last_calibrated_at,
        "auto_tracking_enabled": cfg.auto_tracking_enabled,
        "timestamp": now_iso,
        "data_source": "WAITING_FOR_SENSORS",
        "is_simulated": False,
        "message": msg,
    }


@app.get("/api/antenna/history")
def get_antenna_history(limit: int = Query(40, ge=1, le=200), db: Session = Depends(get_db)):
    rows = db.query(MotorEventRecord).order_by(MotorEventRecord.id.desc()).limit(limit).all()
    rows.reverse()
    history = []
    for r in rows:
        err = None
        if r.measured_az is not None:
            diff = abs((r.commanded_az - r.measured_az) % 360.0)
            err = round(min(diff, 360.0 - diff), 2)
        history.append(
            {
                "id": r.id,
                "timestamp": r.timestamp,
                "commanded_az": r.commanded_az,
                "commanded_el": r.commanded_el,
                "measured_az": r.measured_az,
                "measured_el": r.measured_el,
                "servo_az": r.servo_az,
                "servo_el": r.servo_el,
                "connected": r.connected,
                "status": r.status,
                "pointing_error_deg": err,
                "data_source": r.data_source,
            }
        )
    return {"history": history}


@app.post("/api/antenna/calibrate")
def calibrate_antenna(
    az_offset_deg: float = Query(0.0, ge=-45.0, le=45.0),
    el_offset_deg: float = Query(0.0, ge=-45.0, le=45.0),
    backlash_deg: float = Query(0.0, ge=0.0, le=15.0),
    limit_switches_verified: bool = Query(False),
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    cfg = _get_config(db)
    cfg.az_offset_deg = round(az_offset_deg, 2)
    cfg.el_offset_deg = round(el_offset_deg, 2)
    cfg.backlash_deg = round(backlash_deg, 2)
    cfg.limit_switches_verified = bool(limit_switches_verified)
    cfg.last_calibrated_at = utc_now_iso()
    cfg.updated_at = utc_now_iso()
    db.commit()
    _log_system_event(
        db,
        event_type="CALIBRATION",
        description=(
            f"[{actor.username}] Completed calibration wizard: Az={cfg.az_offset_deg}°, El={cfg.el_offset_deg}°, "
            f"Backlash={cfg.backlash_deg}°, LimitSwitchesVerified={cfg.limit_switches_verified}."
        ),
        data_source="USER_CONFIG",
        input_values={
            "az_offset_deg": cfg.az_offset_deg,
            "el_offset_deg": cfg.el_offset_deg,
            "backlash_deg": cfg.backlash_deg,
            "limit_switches_verified": cfg.limit_switches_verified,
        },
        actor_username=actor.username,
        actor_role=actor.role.upper(),
    )
    return {
        "az_offset_deg": cfg.az_offset_deg,
        "el_offset_deg": cfg.el_offset_deg,
        "backlash_deg": cfg.backlash_deg,
        "limit_switches_verified": cfg.limit_switches_verified,
        "last_calibrated_at": cfg.last_calibrated_at,
    }


@app.post("/api/antenna/emergency-stop")
def emergency_stop(
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    cfg = _get_config(db)
    cfg.auto_tracking_enabled = False
    cfg.updated_at = utc_now_iso()
    db.commit()
    _runtime_state["tracking_active"] = False
    _log_system_event(
        db,
        event_type="RECOVERY",
        severity="CRITICAL",
        description=f"[{actor.username}] Emergency Stop triggered: Auto-tracking disabled and hardware movement locked.",
        data_source="OPERATOR_ACTION",
        actor_username=actor.username,
        actor_role=actor.role.upper(),
    )
    return {"auto_tracking_enabled": False, "tracking_active": False, "triggered_by": actor.username, "timestamp": utc_now_iso()}


@app.post("/api/weather/analyze", response_model=WeatherAnalyzeResponse)
def analyze_weather(req: WeatherAnalyzeRequest, db: Session = Depends(get_db)):
    cfg = _get_config(db)
    res = calculate_weather_risk(
        rain_mm_h=req.rain_mm_h,
        frequency_ghz=req.frequency_ghz,
        elevation_deg=req.elevation_deg,
        station_lat=cfg.latitude,
        station_elevation_m=cfg.elevation_m,
        link_margin_db=req.link_margin_db,
        polarization=req.polarization,
        data_source=req.data_source,
    )

    wx_rec = WeatherEventRecord(
        timestamp=res["timestamp"],
        rainfall_mm_h=res["rainfall_mm_h"],
        frequency_ghz=res["frequency_ghz"],
        elevation_deg=res["elevation_deg"],
        link_margin_db=res["link_margin_db"],
        attenuation_db=res["attenuation_db"],
        remaining_margin_db=res["remaining_margin_db"],
        risk=res["risk"],
        model_name=res["model_name"],
        data_source=res["data_source"],
        is_simulated=False,
    )
    db.add(wx_rec)
    db.commit()

    _log_system_event(
        db,
        event_type="WEATHER_CALC",
        severity="HIGH" if res["risk"] == "HIGH" else ("WARNING" if res["risk"] == "MEDIUM" else "INFO"),
        description=res["explanation"],
        data_source=res["data_source"],
        input_values={"rain_mm_h": req.rain_mm_h, "frequency_ghz": req.frequency_ghz, "elevation_deg": req.elevation_deg},
        output_values={"attenuation_db": res["attenuation_db"], "risk": res["risk"]},
    )
    return res


@app.get("/api/weather/live")
def get_live_weather(db: Session = Depends(get_db)):
    cfg = _get_config(db)
    try:
        return fetch_live_open_meteo_rain(cfg.latitude, cfg.longitude)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch live Open-Meteo weather: {exc}")


@app.get("/api/weather/forecast")
def get_weather_forecast(
    frequency_ghz: Optional[float] = Query(None, gt=0.1, le=100.0),
    link_margin_db: Optional[float] = Query(None, ge=0.0, le=60.0),
    hours: int = Query(24, ge=6, le=48),
    db: Session = Depends(get_db),
):
    cfg = _get_config(db)
    freq = frequency_ghz if frequency_ghz is not None else cfg.default_frequency_ghz
    margin = link_margin_db if link_margin_db is not None else cfg.default_link_margin_db
    norad_id = _runtime_state["active_norad_id"]

    try:
        hourly = fetch_hourly_open_meteo_forecast(cfg.latitude, cfg.longitude, hours=hours)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch Open-Meteo forecast: {exc}")

    # Annotate each forecast hour with ITU-R P.618 attenuation at nominal 35° elevation
    hourly_map = {}
    for pt in hourly:
        wx = calculate_weather_risk(
            rain_mm_h=pt["rain_mm_h"],
            frequency_ghz=freq,
            elevation_deg=35.0,
            station_lat=cfg.latitude,
            station_elevation_m=cfg.elevation_m,
            link_margin_db=margin,
            data_source="OPEN_METEO_FORECAST",
        )
        pt["attenuation_db"] = wx["attenuation_db"]
        pt["risk"] = wx["risk"]
        hourly_map[pt["time_utc"][:13]] = pt

    # Correlate upcoming satellite passes with forecast hours
    pass_risks = []
    sat_name = f"NORAD {norad_id}"
    try:
        passes_res = calculate_upcoming_passes(
            db,
            norad_id=norad_id,
            latitude=cfg.latitude,
            longitude=cfg.longitude,
            elevation_m=cfg.elevation_m,
            hours_ahead=hours,
        )
        sat_name = passes_res["satellite"]
        for p in passes_res["passes"]:
            matched = _match_forecast_hour(hourly, hourly_map, p["peak_utc"])
            rain_val = matched["rain_mm_h"] if matched else 0.0
            prob_val = matched["precipitation_probability"] if matched else 0
            wx_pass = calculate_weather_risk(
                rain_mm_h=rain_val,
                frequency_ghz=freq,
                elevation_deg=p["max_elevation_deg"],
                station_lat=cfg.latitude,
                station_elevation_m=cfg.elevation_m,
                link_margin_db=margin,
                data_source="OPEN_METEO_FORECAST",
            )
            pass_risks.append(
                {
                    "pass_id": p["pass_id"],
                    "aos_utc": p["aos_utc"],
                    "peak_utc": p["peak_utc"],
                    "los_utc": p["los_utc"],
                    "max_elevation_deg": p["max_elevation_deg"],
                    "forecast_rain_mm_h": rain_val,
                    "precip_prob_pct": prob_val,
                    "attenuation_db": wx_pass["attenuation_db"],
                    "risk": wx_pass["risk"],
                }
            )
    except Exception:
        pass

    radar = fetch_rainviewer_latest_frame()

    return {
        "station": {"lat": cfg.latitude, "lon": cfg.longitude},
        "norad_id": norad_id,
        "satellite": sat_name,
        "frequency_ghz": freq,
        "link_margin_db": margin,
        "hourly": hourly,
        "pass_weather_risks": pass_risks,
        "radar": radar,
        "data_source": "OPEN_METEO_FORECAST",
    }


@app.get("/api/weather/latest")
def get_latest_weather_analysis(db: Session = Depends(get_db)):
    latest = db.query(WeatherEventRecord).order_by(WeatherEventRecord.id.desc()).first()
    if not latest:
        return {"available": False, "latest": None}
    return {
        "available": True,
        "latest": {
            "id": latest.id,
            "timestamp": latest.timestamp,
            "rainfall_mm_h": latest.rainfall_mm_h,
            "frequency_ghz": latest.frequency_ghz,
            "elevation_deg": latest.elevation_deg,
            "link_margin_db": latest.link_margin_db,
            "attenuation_db": latest.attenuation_db,
            "remaining_margin_db": latest.remaining_margin_db,
            "risk": latest.risk,
            "model_name": latest.model_name,
            "data_source": latest.data_source,
        },
    }


@app.post("/api/diagnosis/run", response_model=DiagnosisResponse)
def run_diagnosis(req: DiagnosisRunRequest, db: Session = Depends(get_db)):
    weather_risk = req.weather_risk
    attenuation_db = req.attenuation_db
    actual_az = req.actual_az
    actual_el = req.actual_el
    link_quality = req.link_quality

    # In live mode, automatically couple to SQLite WeatherEventRecord and fresh IMU/SDR telemetry
    if not req.is_test_injection:
        if weather_risk is None or attenuation_db is None:
            latest_wx = db.query(WeatherEventRecord).order_by(WeatherEventRecord.id.desc()).first()
            if latest_wx is not None:
                if weather_risk is None:
                    weather_risk = latest_wx.risk
                if attenuation_db is None:
                    attenuation_db = latest_wx.attenuation_db

        if actual_az is None or actual_el is None:
            fresh_imu = _get_fresh_sensor("last_imu_telemetry", max_age_sec=60.0)
            if fresh_imu is not None:
                if actual_az is None and fresh_imu.get("az_deg") is not None:
                    actual_az = float(fresh_imu["az_deg"])
                if actual_el is None and fresh_imu.get("el_deg") is not None:
                    actual_el = float(fresh_imu["el_deg"])

        if link_quality is None:
            fresh_sdr = _get_fresh_sensor("last_sdr_telemetry", max_age_sec=60.0)
            link_quality = _derive_sdr_link_quality(fresh_sdr)

    res = diagnose_link(
        target_az=req.target_az,
        actual_az=actual_az,
        target_el=req.target_el,
        actual_el=actual_el,
        weather_risk=weather_risk,
        attenuation_db=attenuation_db,
        actuator_status=req.actuator_status,
        link_quality=link_quality,
        is_test_injection=req.is_test_injection,
    )

    fault_rec = FaultEventRecord(
        timestamp=res["timestamp"],
        cause=res["cause"],
        severity=res["severity"],
        explanation=res["explanation"],
        recommendation=res["recommendation"],
        pointing_error_deg=res["evaluated_inputs"].get("pointing_error_deg"),
        weather_risk=res["evaluated_inputs"].get("weather_risk"),
        actuator_status=res["evaluated_inputs"].get("actuator_status"),
        link_quality=res["evaluated_inputs"].get("link_quality"),
        acknowledged=False,
        data_source=res["data_source"],
        is_simulated=res["is_simulated"],
    )
    db.add(fault_rec)
    db.commit()
    db.refresh(fault_rec)
    res["id"] = fault_rec.id

    _log_system_event(
        db,
        event_type="FAULT_DIAGNOSIS",
        severity=res["severity"],
        diagnosis=res["cause"],
        description=res["explanation"],
        data_source=res["data_source"],
        input_values=res["evaluated_inputs"],
        output_values={"cause": res["cause"], "severity": res["severity"]},
        is_simulated=res["is_simulated"],
    )
    return res


@app.post("/api/diagnosis/{fault_id}/acknowledge")
def acknowledge_fault(
    fault_id: int,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    rec = db.query(FaultEventRecord).filter(FaultEventRecord.id == fault_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Fault record not found")
    rec.acknowledged = True
    rec.acknowledged_by = actor.username
    rec.acknowledged_at = utc_now_iso()
    db.commit()
    _log_system_event(
        db,
        event_type="RECOVERY",
        severity="INFO",
        diagnosis=rec.cause,
        description=f"[{actor.username}] Acknowledged fault #{fault_id} ({rec.cause}).",
        data_source="OPERATOR_ACTION",
        actor_username=actor.username,
        actor_role=actor.role.upper(),
    )
    return {
        "id": fault_id,
        "acknowledged": True,
        "acknowledged_by": actor.username,
        "acknowledged_at": rec.acknowledged_at,
    }


@app.get("/api/diagnosis/history")
def get_diagnosis_history(limit: int = Query(25, ge=1, le=200), db: Session = Depends(get_db)):
    rows = db.query(FaultEventRecord).order_by(FaultEventRecord.id.desc()).limit(limit).all()
    return {
        "faults": [
            {
                "id": r.id,
                "timestamp": r.timestamp,
                "cause": r.cause,
                "severity": r.severity,
                "explanation": r.explanation,
                "recommendation": r.recommendation,
                "pointing_error_deg": r.pointing_error_deg,
                "weather_risk": r.weather_risk,
                "actuator_status": r.actuator_status,
                "link_quality": r.link_quality,
                "acknowledged": r.acknowledged,
                "acknowledged_by": getattr(r, "acknowledged_by", None),
                "acknowledged_at": r.acknowledged_at,
                "data_source": r.data_source,
                "is_simulated": r.is_simulated,
            }
            for r in rows
        ]
    }


@app.get("/api/events")
def get_events(
    event_type: Optional[str] = Query(None),
    severity: Optional[str] = Query(None),
    actor: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    query = db.query(SystemEventRecord)
    if event_type and event_type != "ALL":
        query = query.filter(SystemEventRecord.event_type == event_type)
    if severity and severity != "ALL":
        query = query.filter(SystemEventRecord.severity == severity)
    if actor and actor != "ALL":
        query = query.filter(SystemEventRecord.actor_username == actor)
    rows = query.order_by(SystemEventRecord.id.desc()).limit(limit).all()
    return {
        "events": [
            {
                "id": r.id,
                "event_id": r.event_id,
                "timestamp": r.timestamp,
                "event_type": r.event_type,
                "actor_username": getattr(r, "actor_username", None) or "system",
                "actor_role": getattr(r, "actor_role", None) or "SYSTEM",
                "severity": r.severity,
                "diagnosis": r.diagnosis,
                "description": r.description,
                "input_values": json.loads(r.input_values) if r.input_values else None,
                "output_values": json.loads(r.output_values) if r.output_values else None,
                "data_source": r.data_source,
                "is_simulated": r.is_simulated,
            }
            for r in rows
        ]
    }


@app.get("/api/events/export")
def export_events_csv(
    event_type: Optional[str] = Query(None),
    severity: Optional[str] = Query(None),
    actor: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    query = db.query(SystemEventRecord)
    if event_type and event_type != "ALL":
        query = query.filter(SystemEventRecord.event_type == event_type)
    if severity and severity != "ALL":
        query = query.filter(SystemEventRecord.severity == severity)
    if actor and actor != "ALL":
        query = query.filter(SystemEventRecord.actor_username == actor)
    rows = query.order_by(SystemEventRecord.id.desc()).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "event_id",
            "timestamp_utc",
            "event_type",
            "actor_username",
            "actor_role",
            "severity",
            "diagnosis",
            "description",
            "data_source",
            "is_simulated",
            "input_values",
            "output_values",
        ]
    )
    for r in rows:
        writer.writerow(
            [
                r.event_id,
                r.timestamp,
                r.event_type,
                getattr(r, "actor_username", None) or "system",
                getattr(r, "actor_role", None) or "SYSTEM",
                r.severity,
                r.diagnosis or "",
                r.description,
                r.data_source,
                r.is_simulated,
                r.input_values or "",
                r.output_values or "",
            ]
        )

    buf.seek(0)
    filename = f"skylink_operations_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%SZ')}.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/reports/summary")
def get_reports_summary(db: Session = Depends(get_db)):
    obs = db.query(ObservationRecord).all()
    wx = db.query(WeatherEventRecord).all()
    faults = db.query(FaultEventRecord).all()
    motors = db.query(MotorEventRecord).all()
    events = db.query(SystemEventRecord).all()

    faults_by_cause: dict[str, int] = {}
    for f in faults:
        faults_by_cause[f.cause] = faults_by_cause.get(f.cause, 0) + 1

    events_by_type: dict[str, int] = {}
    for e in events:
        events_by_type[e.event_type] = events_by_type.get(e.event_type, 0) + 1

    attenuations = [w.attenuation_db for w in wx if w.attenuation_db is not None]
    avg_attn = round(sum(attenuations) / len(attenuations), 2) if attenuations else None
    max_attn = round(max(attenuations), 2) if attenuations else None

    return {
        "counts": {
            "observations": len(obs),
            "weather_analyses": len(wx),
            "fault_diagnoses": len(faults),
            "motor_commands": len(motors),
            "system_events": len(events),
        },
        "avg_attenuation_db": avg_attn,
        "max_attenuation_db": max_attn,
        "faults_by_cause": [{"cause": k, "count": v} for k, v in faults_by_cause.items()],
        "events_by_type": [{"type": k, "count": v} for k, v in events_by_type.items()],
        "generated_at": utc_now_iso(),
    }


def _parse_iso_dt(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    try:
        return datetime.fromisoformat(val.replace("Z", "+00:00"))
    except Exception:
        return None


def _categorize_root_cause(cause: str) -> str:
    c = (cause or "").upper()
    if "COMBINED" in c:
        return "Combined"
    if "ACTUATOR" in c or "MOTOR" in c:
        return "Actuator"
    if "POINTING" in c:
        return "Pointing"
    if "WEATHER" in c or "RAIN" in c:
        return "Rain Fade"
    return "Nominal"


def _compute_sla_scorecard(db: Session) -> dict:
    obs = db.query(ObservationRecord).all()
    wx = db.query(WeatherEventRecord).all()
    faults = db.query(FaultEventRecord).order_by(FaultEventRecord.id.asc()).all()

    degraded = [f for f in faults if (f.cause or "").upper() not in ("NORMAL", "NOMINAL", "WAITING_FOR_TELEMETRY")]
    total_samples = len(obs) + len(wx) + len(faults)

    # Honest Link Availability % derived from recorded telemetry & fault checks
    availability_pct: Optional[float] = None
    if total_samples > 0:
        availability_pct = round(max(0.0, 100.0 * (1.0 - len(degraded) / total_samples)), 2)

    # MTBF (minutes) across consecutive degraded fault timestamps
    mtbf_minutes: Optional[float] = None
    degraded_dts = [dt for dt in (_parse_iso_dt(f.timestamp) for f in degraded) if dt is not None]
    if len(degraded_dts) >= 2:
        degraded_dts.sort()
        span_min = (degraded_dts[-1] - degraded_dts[0]).total_seconds() / 60.0
        mtbf_minutes = round(span_min / (len(degraded_dts) - 1), 2)

    # MTTR (minutes) from fault timestamp -> acknowledged_at
    mttr_samples: list[float] = []
    post_mortems = []
    root_cause_counts = {"Pointing": 0, "Rain Fade": 0, "Actuator": 0, "Combined": 0}

    for f in reversed(degraded):
        cat = _categorize_root_cause(f.cause)
        if cat in root_cause_counts:
            root_cause_counts[cat] += 1
        t0 = _parse_iso_dt(f.timestamp)
        t1 = _parse_iso_dt(f.acknowledged_at) if f.acknowledged else None
        res_min = None
        if t0 and t1 and t1 >= t0:
            res_min = round((t1 - t0).total_seconds() / 60.0, 2)
            mttr_samples.append(res_min)

        if len(post_mortems) < 20:
            post_mortems.append(
                {
                    "incident_id": f"INC-{f.id:04d}",
                    "fault_id": f.id,
                    "timestamp": f.timestamp,
                    "cause": f.cause,
                    "root_cause_category": cat,
                    "severity": f.severity,
                    "summary": f.explanation,
                    "remediation": f.recommendation,
                    "pointing_error_deg": f.pointing_error_deg,
                    "weather_risk": f.weather_risk,
                    "actuator_status": f.actuator_status,
                    "acknowledged": bool(f.acknowledged),
                    "acknowledged_at": f.acknowledged_at,
                    "resolution_time_min": res_min,
                    "data_source": f.data_source,
                    "is_simulated": bool(f.is_simulated),
                }
            )

    mttr_minutes = round(sum(mttr_samples) / len(mttr_samples), 2) if mttr_samples else None
    acked_count = sum(1 for f in degraded if f.acknowledged)
    ack_rate_pct = round(100.0 * acked_count / len(degraded), 1) if degraded else None

    cfg = _get_config(db)
    avail_pts = round(35.0 * (availability_pct / 100.0), 1) if availability_pct is not None else 15.0
    ack_pts = round(20.0 * (ack_rate_pct / 100.0), 1) if ack_rate_pct is not None else 20.0
    cal_pts = (10.0 if cfg.last_calibrated_at else 0.0) + (
        10.0 if getattr(cfg, "limit_switches_verified", False) else 0.0
    )

    active_nid = _runtime_state.get("active_norad_id", 25544)
    sat_rec = db.query(SatelliteRecord).filter(SatelliteRecord.norad_id == active_nid).first()
    tle_pts = 0.0
    tle_detail = "No cached TLE for active satellite yet"
    if sat_rec and sat_rec.tle_epoch:
        ep_dt = _parse_iso_dt(sat_rec.tle_epoch)
        if ep_dt is not None:
            age_h = (datetime.now(timezone.utc) - ep_dt).total_seconds() / 3600.0
            if age_h <= 24.0:
                tle_pts = 15.0
                tle_detail = f"Fresh TLE ({age_h:.1f}h old)"
            elif age_h <= 72.0:
                tle_pts = 8.0
                tle_detail = f"Aging TLE ({age_h:.1f}h old)"
            else:
                tle_detail = f"Stale TLE ({age_h:.1f}h old)"

    interlock_pts = 10.0 if cfg.auto_tracking_enabled else 4.0
    readiness_score = round(min(100.0, avail_pts + ack_pts + cal_pts + tle_pts + interlock_pts), 1)
    if readiness_score >= 85.0:
        readiness_grade = "A"
    elif readiness_score >= 70.0:
        readiness_grade = "B"
    elif readiness_score >= 50.0:
        readiness_grade = "C"
    else:
        readiness_grade = "D"

    readiness_checks = [
        {
            "name": "Link Availability",
            "points": avail_pts,
            "max_points": 35.0,
            "status": "PASS" if avail_pts >= 28.0 else "WARN",
            "detail": f"{availability_pct:.1f}% nominal checks" if availability_pct is not None else "Awaiting telemetry samples",
        },
        {
            "name": "Incident Ack & Recovery",
            "points": ack_pts,
            "max_points": 20.0,
            "status": "PASS" if ack_pts >= 16.0 else "WARN",
            "detail": f"{acked_count}/{len(degraded)} incidents acknowledged" if degraded else "Zero open degraded faults",
        },
        {
            "name": "Calibration & Limit Switches",
            "points": cal_pts,
            "max_points": 20.0,
            "status": "PASS" if cal_pts == 20.0 else ("WARN" if cal_pts > 0 else "FAIL"),
            "detail": (
                "Calibrated & limit switches verified"
                if cal_pts == 20.0
                else ("Calibrated, limits unverified" if cfg.last_calibrated_at else "Pending calibration wizard")
            ),
        },
        {
            "name": "Orbital TLE Freshness",
            "points": tle_pts,
            "max_points": 15.0,
            "status": "PASS" if tle_pts == 15.0 else ("WARN" if tle_pts > 0 else "FAIL"),
            "detail": tle_detail,
        },
        {
            "name": "Tracking Safety Interlock",
            "points": interlock_pts,
            "max_points": 10.0,
            "status": "PASS" if cfg.auto_tracking_enabled else "WARN",
            "detail": "Auto-tracking armed" if cfg.auto_tracking_enabled else "Safety interlock locked",
        },
    ]

    return {
        "station_name": cfg.station_name,
        "station_coordinates": {"lat": cfg.latitude, "lon": cfg.longitude, "elevation_m": cfg.elevation_m},
        "link_availability_pct": availability_pct,
        "mtbf_minutes": mtbf_minutes,
        "mttr_minutes": mttr_minutes,
        "ack_rate_pct": ack_rate_pct,
        "total_incidents": len(degraded),
        "acknowledged_incidents": acked_count,
        "total_telemetry_samples": total_samples,
        "readiness_score": readiness_score,
        "readiness_grade": readiness_grade,
        "readiness_checks": readiness_checks,
        "root_cause_breakdown": [
            {"category": k, "count": v} for k, v in root_cause_counts.items()
        ],
        "post_mortems": post_mortems,
        "generated_at": utc_now_iso(),
    }


@app.get("/api/reports/sla-scorecard")
def get_sla_scorecard(db: Session = Depends(get_db)):
    return _compute_sla_scorecard(db)


@app.get("/api/reports/roi")
def get_reports_roi(
    commercial_pass_cost_usd: float = Query(75.0, ge=1.0, le=5000.0),
    data_loss_cost_usd: float = Query(250.0, ge=0.0, le=50000.0),
    kit_capex_usd: float = Query(60.0, ge=1.0, le=10000.0),
    projected_passes_per_month: int = Query(30, ge=1, le=500),
    db: Session = Depends(get_db),
):
    handoffs_executed = (
        db.query(SystemEventRecord)
        .filter(SystemEventRecord.event_type.in_(["STATION_HANDOFF", "AUTO_FAILOVER"]))
        .count()
    )
    faults_resolved = (
        db.query(FaultEventRecord)
        .filter(
            FaultEventRecord.acknowledged.is_(True),
            ~FaultEventRecord.cause.in_(["NORMAL", "NOMINAL", "WAITING_FOR_TELEMETRY"]),
        )
        .count()
    )
    high_risk_weather_alerts = (
        db.query(WeatherEventRecord).filter(WeatherEventRecord.risk == "HIGH").count()
    )
    observations_logged = db.query(ObservationRecord).count()

    saved_passes_recorded = handoffs_executed + faults_resolved
    gsaas_savings_usd = round(saved_passes_recorded * commercial_pass_cost_usd, 2)
    data_value_protected_usd = round(
        (handoffs_executed + faults_resolved + high_risk_weather_alerts) * data_loss_cost_usd,
        2,
    )
    total_realized_value_usd = round(gsaas_savings_usd + data_value_protected_usd, 2)
    annual_projected_gsaas_savings_usd = round(
        projected_passes_per_month * 12 * commercial_pass_cost_usd, 2
    )
    value_per_saved_pass = max(1.0, commercial_pass_cost_usd + data_loss_cost_usd * 0.25)
    payback_passes_needed = round(kit_capex_usd / value_per_saved_pass, 2)
    roi_pct = round(((total_realized_value_usd - kit_capex_usd) / kit_capex_usd) * 100.0, 1)
    projected_annual_roi_pct = round(
        ((annual_projected_gsaas_savings_usd - kit_capex_usd) / kit_capex_usd) * 100.0, 1
    )

    return {
        "inputs": {
            "commercial_pass_cost_usd": commercial_pass_cost_usd,
            "data_loss_cost_usd": data_loss_cost_usd,
            "kit_capex_usd": kit_capex_usd,
            "projected_passes_per_month": projected_passes_per_month,
        },
        "recorded_counts": {
            "handoffs_executed": handoffs_executed,
            "faults_resolved": faults_resolved,
            "high_risk_weather_alerts": high_risk_weather_alerts,
            "observations_logged": observations_logged,
            "saved_passes_recorded": saved_passes_recorded,
        },
        "gsaas_savings_usd": gsaas_savings_usd,
        "data_value_protected_usd": data_value_protected_usd,
        "total_realized_value_usd": total_realized_value_usd,
        "annual_projected_gsaas_savings_usd": annual_projected_gsaas_savings_usd,
        "payback_passes_needed": payback_passes_needed,
        "roi_pct": roi_pct,
        "projected_annual_roi_pct": projected_annual_roi_pct,
        "methodology": (
            "Combines persisted SQLite handoffs, resolved faults, and high-risk rain-fade alerts "
            "with configurable commercial GSaaS pass rates and kit CapEx."
        ),
        "generated_at": utc_now_iso(),
    }


@app.get("/api/reports/export/{table_name}")
def export_table_csv(table_name: str, db: Session = Depends(get_db)):
    buf = io.StringIO()
    writer = csv.writer(buf)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%SZ")

    if table_name == "observations":
        rows = db.query(ObservationRecord).order_by(ObservationRecord.id.desc()).all()
        writer.writerow(
            [
                "id",
                "timestamp_utc",
                "norad_id",
                "satellite_name",
                "azimuth_deg",
                "elevation_deg",
                "distance_km",
                "subpoint_lat",
                "subpoint_lon",
                "altitude_km",
                "visible",
                "data_source",
                "is_simulated",
            ]
        )
        for r in rows:
            writer.writerow(
                [
                    r.id,
                    r.timestamp,
                    r.norad_id,
                    r.satellite_name,
                    r.azimuth,
                    r.elevation,
                    r.distance_km,
                    r.subpoint_lat,
                    r.subpoint_lon,
                    r.altitude_km,
                    r.visible,
                    r.data_source,
                    r.is_simulated,
                ]
            )
    elif table_name == "weather":
        rows = db.query(WeatherEventRecord).order_by(WeatherEventRecord.id.desc()).all()
        writer.writerow(
            [
                "id",
                "timestamp_utc",
                "rainfall_mm_h",
                "frequency_ghz",
                "elevation_deg",
                "link_margin_db",
                "attenuation_db",
                "remaining_margin_db",
                "risk",
                "model_name",
                "data_source",
                "is_simulated",
            ]
        )
        for r in rows:
            writer.writerow(
                [
                    r.id,
                    r.timestamp,
                    r.rainfall_mm_h,
                    r.frequency_ghz,
                    r.elevation_deg,
                    r.link_margin_db,
                    r.attenuation_db,
                    r.remaining_margin_db,
                    r.risk,
                    r.model_name,
                    r.data_source,
                    r.is_simulated,
                ]
            )
    elif table_name == "faults":
        rows = db.query(FaultEventRecord).order_by(FaultEventRecord.id.desc()).all()
        writer.writerow(
            [
                "id",
                "timestamp_utc",
                "cause",
                "severity",
                "explanation",
                "recommendation",
                "pointing_error_deg",
                "weather_risk",
                "actuator_status",
                "link_quality",
                "acknowledged",
                "acknowledged_at",
                "data_source",
                "is_simulated",
            ]
        )
        for r in rows:
            writer.writerow(
                [
                    r.id,
                    r.timestamp,
                    r.cause,
                    r.severity,
                    r.explanation,
                    r.recommendation,
                    r.pointing_error_deg,
                    r.weather_risk,
                    r.actuator_status,
                    r.link_quality,
                    r.acknowledged,
                    r.acknowledged_at or "",
                    r.data_source,
                    r.is_simulated,
                ]
            )
    elif table_name == "sla-postmortem":
        sla = _compute_sla_scorecard(db)
        writer.writerow(
            [
                "incident_id",
                "timestamp_utc",
                "root_cause_category",
                "cause",
                "severity",
                "acknowledged",
                "acknowledged_at_utc",
                "resolution_time_min",
                "summary",
                "remediation",
                "is_simulated",
            ]
        )
        for inc in sla["post_mortems"]:
            writer.writerow(
                [
                    inc["incident_id"],
                    inc["timestamp"],
                    inc["root_cause_category"],
                    inc["cause"],
                    inc["severity"],
                    inc["acknowledged"],
                    inc["acknowledged_at"] or "",
                    inc["resolution_time_min"] if inc["resolution_time_min"] is not None else "",
                    inc["summary"],
                    inc["remediation"],
                    inc["is_simulated"],
                ]
            )
    else:
        raise HTTPException(
            status_code=400,
            detail="Invalid export table. Choose observations, weather, faults, or sla-postmortem.",
        )

    buf.seek(0)
    filename = f"skylink_{table_name}_{stamp}.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/config")
def get_config(db: Session = Depends(get_db)):
    cfg = _get_config(db)
    return {
        "station_name": cfg.station_name,
        "latitude": cfg.latitude,
        "longitude": cfg.longitude,
        "elevation_m": cfg.elevation_m,
        "esp32_ip": cfg.esp32_ip,
        "az_offset_deg": cfg.az_offset_deg,
        "el_offset_deg": cfg.el_offset_deg,
        "backlash_deg": float(getattr(cfg, "backlash_deg", 0.0) or 0.0),
        "limit_switches_verified": bool(getattr(cfg, "limit_switches_verified", False)),
        "last_calibrated_at": cfg.last_calibrated_at,
        "default_frequency_ghz": cfg.default_frequency_ghz,
        "default_link_margin_db": cfg.default_link_margin_db,
        "auto_tracking_enabled": cfg.auto_tracking_enabled,
        "auto_failover_enabled": bool(getattr(cfg, "auto_failover_enabled", False)),
        "failover_attenuation_threshold_db": float(
            getattr(cfg, "failover_attenuation_threshold_db", 8.0) or 8.0
        ),
        "alert_webhook_url": getattr(cfg, "alert_webhook_url", "") or "",
        "subscription_tier": getattr(cfg, "subscription_tier", "COMMUNITY") or "COMMUNITY",
        "updated_at": cfg.updated_at,
    }


@app.put("/api/config")
def update_config(
    req: StationConfigUpdate,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    cfg = _get_config(db)
    updates = req.model_dump(exclude_unset=True)
    if "subscription_tier" in updates and updates["subscription_tier"] is not None:
        tier_norm = updates["subscription_tier"].strip().upper()
        if tier_norm not in {"COMMUNITY", "PRO", "FLEET"}:
            raise HTTPException(
                status_code=400,
                detail="subscription_tier must be COMMUNITY, PRO, or FLEET.",
            )
        updates["subscription_tier"] = tier_norm
    if "alert_webhook_url" in updates:
        raw_hook = (updates["alert_webhook_url"] or "").strip()
        if raw_hook and not (raw_hook.startswith("http://") or raw_hook.startswith("https://")):
            raise HTTPException(
                status_code=400,
                detail="alert_webhook_url must start with http:// or https:// (or be blank).",
            )
        updates["alert_webhook_url"] = raw_hook
    for field, value in updates.items():
        setattr(cfg, field, value)
    cfg.updated_at = utc_now_iso()
    db.commit()
    _log_system_event(
        db,
        event_type="SYSTEM",
        description=f"[{actor.username}] Updated ground station configuration.",
        data_source="USER_CONFIG",
        output_values=updates,
        actor_username=actor.username,
        actor_role=actor.role.upper(),
    )
    return get_config(db)


def _dispatch_mission_alert(
    db: Session,
    cfg: StationConfigRecord,
    alert_type: str,
    severity: str,
    title: str,
    message: str,
    details: Optional[dict] = None,
    actor_username: Optional[str] = None,
    actor_role: Optional[str] = None,
) -> dict:
    """Persist a MISSION_ALERT audit event and optionally post JSON webhook to Slack/Discord/HTTP."""
    webhook_url = (getattr(cfg, "alert_webhook_url", "") or "").strip()
    webhook_configured = bool(webhook_url)
    webhook_delivered = False
    webhook_status_code = None
    webhook_error = None

    if webhook_configured:
        payload = {
            "text": f"[SkyLink Sentinel] {title}: {message}",
            "event": alert_type,
            "severity": severity,
            "station": cfg.station_name,
            "details": details or {},
            "timestamp": utc_now_iso(),
        }
        try:
            resp = requests.post(webhook_url, json=payload, timeout=3.0)
            webhook_status_code = resp.status_code
            webhook_delivered = 200 <= resp.status_code < 300
            if not webhook_delivered:
                webhook_error = f"HTTP {resp.status_code}"
        except Exception as exc:
            webhook_error = str(exc)

    event_id = _log_system_event(
        db,
        event_type="MISSION_ALERT",
        severity=severity,
        diagnosis=alert_type,
        description=f"{title}: {message}",
        data_source="WEBHOOK_DISPATCHER" if webhook_configured else "ALERT_ENGINE",
        output_values={
            **(details or {}),
            "webhook_configured": webhook_configured,
            "webhook_delivered": webhook_delivered,
            "webhook_status_code": webhook_status_code,
            "webhook_error": webhook_error,
        },
        actor_username=actor_username,
        actor_role=actor_role,
    )
    return {
        "event_id": event_id,
        "alert_type": alert_type,
        "severity": severity,
        "title": title,
        "message": message,
        "webhook_configured": webhook_configured,
        "webhook_delivered": webhook_delivered,
        "webhook_status_code": webhook_status_code,
        "webhook_error": webhook_error,
    }


@app.post("/api/alerts/test")
def send_test_alert(
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    cfg = _get_config(db)
    return _dispatch_mission_alert(
        db,
        cfg,
        alert_type="TEST_ALERT",
        severity="INFO",
        title="Test Mission Alert",
        message=f"Webhook connectivity check from {cfg.station_name}.",
        details={"station_lat": cfg.latitude, "station_lon": cfg.longitude},
        actor_username=actor.username,
        actor_role=actor.role,
    )


@app.post("/api/alerts/evaluate-pre-aos")
def evaluate_pre_aos_alerts(
    norad_id: Optional[int] = Query(None),
    hours_ahead: int = Query(24, ge=6, le=72),
    frequency_ghz: Optional[float] = Query(None, gt=0.1, le=100.0),
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    cfg = _get_config(db)
    target_norad = norad_id or _runtime_state["active_norad_id"]
    freq = frequency_ghz if frequency_ghz is not None else cfg.default_frequency_ghz
    sched = get_weather_aware_pass_schedule(
        norad_id=target_norad,
        hours_ahead=hours_ahead,
        min_elevation_deg=5.0,
        frequency_ghz=freq,
        link_margin_db=cfg.default_link_margin_db,
        db=db,
    )

    dispatched = []
    for al in sched.get("alerts", []):
        if al.get("score_band") == "RED":
            dispatched.append(
                _dispatch_mission_alert(
                    db,
                    cfg,
                    alert_type="PRE_AOS_RAIN_FADE",
                    severity="HIGH",
                    title=f"RED Pass Alert ({sched['satellite']})",
                    message=al["advice"],
                    details={"pass_id": al["pass_id"], "attenuation_db": al["attenuation_db"]},
                    actor_username=actor.username,
                    actor_role=actor.role,
                )
            )

    ai = run_predictive_maintenance(db)
    if ai.get("status") == "TRAINED" and ai.get("latest_is_anomaly"):
        dispatched.append(
            _dispatch_mission_alert(
                db,
                cfg,
                alert_type="PREDICTIVE_DRIFT_ANOMALY",
                severity="WARNING",
                title="Predictive Maintenance Anomaly",
                message=ai["maintenance_recommendation"],
                details={"anomaly_score": ai.get("latest_anomaly_score")},
                actor_username=actor.username,
                actor_role=actor.role,
            )
        )

    return {
        "norad_id": target_norad,
        "satellite": sched.get("satellite"),
        "alerts_dispatched": len(dispatched),
        "dispatched": dispatched,
        "timestamp": utc_now_iso(),
    }


@app.post("/api/system/reset-logs")
def reset_operation_logs(
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_admin_auth),
):
    """Clear recorded telemetry/event tables (keeps station config, users & cached TLEs) and log reset."""
    deleted = {
        "observations": db.query(ObservationRecord).delete(),
        "motor_events": db.query(MotorEventRecord).delete(),
        "weather_events": db.query(WeatherEventRecord).delete(),
        "fault_events": db.query(FaultEventRecord).delete(),
        "sdr_events": db.query(SdrTelemetryRecord).delete(),
        "system_events": db.query(SystemEventRecord).delete(),
    }
    db.commit()
    _log_system_event(
        db,
        event_type="RECOVERY",
        severity="WARNING",
        description=f"[{actor.username}] Cleared historical telemetry and operations logs from Settings.",
        data_source="OPERATOR_ACTION",
        output_values=deleted,
        actor_username=actor.username,
        actor_role=actor.role.upper(),
    )
    return {"status": "RESET_COMPLETE", "deleted": deleted, "timestamp": utc_now_iso()}


class ImuTelemetryPayload(BaseModel):
    az_deg: float
    el_deg: float
    pitch_deg: Optional[float] = None
    roll_deg: Optional[float] = None
    yaw_deg: Optional[float] = None
    temp_c: Optional[float] = None


class SdrTelemetryPayload(BaseModel):
    frequency_mhz: float = Field(..., gt=0.1, le=100000.0)
    snr_db: float = Field(..., ge=-40.0, le=80.0)
    rssi_dbm: float = Field(..., ge=-170.0, le=30.0)
    eb_n0_db: Optional[float] = Field(None, ge=-40.0, le=80.0)
    noise_floor_dbm: Optional[float] = Field(None, ge=-170.0, le=0.0)
    bandwidth_khz: Optional[float] = Field(None, gt=0.0, le=50000.0)
    bitrate_kbps: Optional[float] = Field(None, gt=0.0, le=100000.0)
    doppler_measured_khz: Optional[float] = None
    norad_id: Optional[int] = None
    spectrum_bins_dbm: Optional[list[float]] = None
    receiver_name: str = Field("RTL-SDR", min_length=1, max_length=64)


@app.post("/api/hardware/imu-telemetry")
def post_imu_telemetry(
    payload: ImuTelemetryPayload,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    data = payload.model_dump()
    data["timestamp"] = utc_now_iso()
    data["data_source"] = "MPU6050_IMU"
    _runtime_state["last_imu_telemetry"] = data
    _log_system_event(
        db,
        event_type="HARDWARE",
        description=f"[{actor.username}] MPU-6050 IMU orientation received: Az={payload.az_deg:.1f}°, El={payload.el_deg:.1f}°.",
        data_source="MPU6050_IMU",
        output_values=data,
        actor_username=actor.username,
        actor_role=actor.role.upper(),
    )
    return {"status": "RECORDED", "imu": data}


@app.post("/api/hardware/sdr-telemetry")
def post_sdr_telemetry(
    payload: SdrTelemetryPayload,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    cfg = _get_config(db)
    now_iso = utc_now_iso()
    target_nid = payload.norad_id or _runtime_state["active_norad_id"]

    eb_n0 = payload.eb_n0_db
    if eb_n0 is None and payload.bandwidth_khz and payload.bitrate_kbps:
        eb_n0 = round(payload.snr_db + 10.0 * math.log10(payload.bandwidth_khz / payload.bitrate_kbps), 2)
    elif eb_n0 is not None:
        eb_n0 = round(eb_n0, 2)

    noise_floor = (
        round(payload.noise_floor_dbm, 2)
        if payload.noise_floor_dbm is not None
        else round(payload.rssi_dbm - payload.snr_db, 2)
    )

    predicted_fspl_db = None
    cached_sat = db.query(SatelliteRecord).filter(SatelliteRecord.norad_id == target_nid).first()
    if cached_sat is not None:
        try:
            pos = calculate_position(
                db,
                norad_id=target_nid,
                latitude=cfg.latitude,
                longitude=cfg.longitude,
                elevation_m=cfg.elevation_m,
                frequency_ghz=max(0.1, payload.frequency_mhz / 1000.0),
            )
            predicted_fspl_db = pos.get("fspl_db")
        except Exception:
            predicted_fspl_db = None

    latest_wx = db.query(WeatherEventRecord).order_by(WeatherEventRecord.id.desc()).first()
    predicted_rain_fade_db = latest_wx.attenuation_db if latest_wx else None

    bins = payload.spectrum_bins_dbm[:128] if payload.spectrum_bins_dbm else None
    link_quality = _derive_sdr_link_quality({"snr_db": payload.snr_db}) or "UNKNOWN"

    rec = SdrTelemetryRecord(
        timestamp=now_iso,
        norad_id=target_nid,
        frequency_mhz=round(payload.frequency_mhz, 4),
        snr_db=round(payload.snr_db, 2),
        eb_n0_db=eb_n0,
        rssi_dbm=round(payload.rssi_dbm, 2),
        noise_floor_dbm=noise_floor,
        doppler_measured_khz=(
            round(payload.doppler_measured_khz, 3) if payload.doppler_measured_khz is not None else None
        ),
        predicted_fspl_db=predicted_fspl_db,
        predicted_rain_fade_db=predicted_rain_fade_db,
        link_quality=link_quality,
        spectrum_bins_json=json.dumps(bins) if bins is not None else None,
        receiver_name=payload.receiver_name,
        data_source="RTL_SDR",
        operator_username=actor.username,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)

    data = {
        "id": rec.id,
        "timestamp": now_iso,
        "norad_id": target_nid,
        "frequency_mhz": rec.frequency_mhz,
        "snr_db": rec.snr_db,
        "eb_n0_db": rec.eb_n0_db,
        "rssi_dbm": rec.rssi_dbm,
        "noise_floor_dbm": rec.noise_floor_dbm,
        "doppler_measured_khz": rec.doppler_measured_khz,
        "predicted_fspl_db": rec.predicted_fspl_db,
        "predicted_rain_fade_db": rec.predicted_rain_fade_db,
        "derived_link_quality": link_quality,
        "spectrum_bins_dbm": bins,
        "receiver_name": rec.receiver_name,
        "data_source": "RTL_SDR",
        "operator_username": actor.username,
    }
    _runtime_state["last_sdr_telemetry"] = data
    _log_system_event(
        db,
        event_type="HARDWARE",
        description=(
            f"[{actor.username}] {rec.receiver_name} RF telemetry: SNR={rec.snr_db:.1f} dB"
            + (f", Eb/N0={rec.eb_n0_db:.1f} dB" if rec.eb_n0_db is not None else "")
            + f", RSSI={rec.rssi_dbm:.1f} dBm @ {rec.frequency_mhz:.3f} MHz."
        ),
        data_source="RTL_SDR",
        output_values={k: v for k, v in data.items() if k != "spectrum_bins_dbm"},
        actor_username=actor.username,
        actor_role=actor.role.upper(),
    )
    return {"status": "RECORDED", "sdr": data}


@app.get("/api/hardware/sdr-history")
def get_sdr_history(limit: int = Query(40, ge=1, le=200), db: Session = Depends(get_db)):
    rows = db.query(SdrTelemetryRecord).order_by(SdrTelemetryRecord.id.desc()).limit(limit).all()
    rows.reverse()
    return {
        "history": [
            {
                "id": r.id,
                "timestamp": r.timestamp,
                "norad_id": r.norad_id,
                "frequency_mhz": r.frequency_mhz,
                "snr_db": r.snr_db,
                "eb_n0_db": r.eb_n0_db,
                "rssi_dbm": r.rssi_dbm,
                "noise_floor_dbm": r.noise_floor_dbm,
                "doppler_measured_khz": r.doppler_measured_khz,
                "predicted_fspl_db": r.predicted_fspl_db,
                "predicted_rain_fade_db": r.predicted_rain_fade_db,
                "link_quality": r.link_quality,
                "spectrum_bins_dbm": json.loads(r.spectrum_bins_json) if r.spectrum_bins_json else None,
                "receiver_name": r.receiver_name,
                "operator_username": r.operator_username,
                "data_source": r.data_source,
            }
            for r in rows
        ]
    }


@app.get("/api/hardware/sensors")
def get_hardware_sensors():
    imu_raw = _runtime_state["last_imu_telemetry"]
    sdr_raw = _runtime_state["last_sdr_telemetry"]
    fresh_imu = _get_fresh_sensor("last_imu_telemetry", max_age_sec=60.0)
    fresh_sdr = _get_fresh_sensor("last_sdr_telemetry", max_age_sec=60.0)

    imu_out = (
        {**imu_raw, "fresh": fresh_imu is not None}
        if imu_raw
        else {"status": "WAITING_FOR_SENSOR", "data_source": "MPU6050_IMU", "fresh": False}
    )
    sdr_out = (
        {
            **sdr_raw,
            "fresh": fresh_sdr is not None,
            "derived_link_quality": _derive_sdr_link_quality(sdr_raw),
        }
        if sdr_raw
        else {
            "status": "WAITING_FOR_SENSOR",
            "data_source": "RTL_SDR",
            "fresh": False,
            "derived_link_quality": None,
        }
    )
    return {
        "imu": imu_out,
        "sdr": sdr_out,
        "timestamp": utc_now_iso(),
    }


@app.get("/api/ai/predictive-maintenance")
def get_predictive_maintenance(db: Session = Depends(get_db)):
    return run_predictive_maintenance(db)


def _station_to_dict(st: GroundStationRecord) -> dict:
    return {
        "id": st.id,
        "code": st.code,
        "name": st.name,
        "role": st.role,
        "latitude": st.latitude,
        "longitude": st.longitude,
        "elevation_m": st.elevation_m,
        "frequency_ghz": st.frequency_ghz,
        "link_margin_db": st.link_margin_db,
        "esp32_ip": st.esp32_ip or "",
        "is_active": bool(st.is_active),
        "marketplace_listed": bool(getattr(st, "marketplace_listed", False)),
        "pass_rate_usd": float(getattr(st, "pass_rate_usd", 15.0) or 15.0),
        "supported_bands": getattr(st, "supported_bands", None) or "S-Band (2.2 GHz)",
        "created_at": st.created_at,
    }


@app.get("/api/fleet")
def list_fleet_stations(db: Session = Depends(get_db)):
    stations = (
        db.query(GroundStationRecord)
        .order_by(GroundStationRecord.is_active.desc(), GroundStationRecord.id.asc())
        .all()
    )
    return {"stations": [_station_to_dict(s) for s in stations], "count": len(stations)}


@app.put("/api/fleet/{station_id}/marketplace")
def update_station_marketplace_listing(
    station_id: int,
    req: MarketplaceListingUpdate,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    st = db.query(GroundStationRecord).filter(GroundStationRecord.id == station_id).first()
    if not st:
        raise HTTPException(status_code=404, detail="Ground station not found")
    st.marketplace_listed = bool(req.marketplace_listed)
    st.pass_rate_usd = round(float(req.pass_rate_usd), 2)
    st.supported_bands = req.supported_bands.strip()
    db.commit()
    db.refresh(st)
    _log_system_event(
        db,
        event_type="MARKETPLACE_LISTING",
        description=(
            f"{st.code} {'listed on' if st.marketplace_listed else 'removed from'} "
            f"Idle-Dish Marketplace (${st.pass_rate_usd}/pass, {st.supported_bands})."
        ),
        data_source="FLEET_MARKETPLACE",
        output_values=_station_to_dict(st),
        actor_username=actor.username,
        actor_role=actor.role,
    )
    return _station_to_dict(st)


@app.get("/api/marketplace/stations")
def list_marketplace_stations(db: Session = Depends(get_db)):
    listed = (
        db.query(GroundStationRecord)
        .filter(GroundStationRecord.marketplace_listed.is_(True))
        .order_by(GroundStationRecord.pass_rate_usd.asc(), GroundStationRecord.id.asc())
        .all()
    )
    return {"stations": [_station_to_dict(s) for s in listed], "count": len(listed)}


@app.get("/api/marketplace/bookings")
def list_marketplace_bookings(limit: int = Query(25, ge=1, le=200), db: Session = Depends(get_db)):
    rows = db.query(PassBookingRecord).order_by(PassBookingRecord.id.desc()).limit(limit).all()
    all_rows = db.query(PassBookingRecord).all()
    total_gmv = round(sum(float(b.pass_fee_usd) for b in all_rows), 2)
    platform_rev = round(sum(float(b.platform_fee_usd) for b in all_rows), 2)
    return {
        "bookings": [
            {
                "id": b.id,
                "booking_ref": b.booking_ref,
                "station_id": b.station_id,
                "station_code": b.station_code,
                "station_name": b.station_name,
                "norad_id": b.norad_id,
                "pass_id": b.pass_id,
                "aos_utc": b.aos_utc,
                "los_utc": b.los_utc,
                "pass_fee_usd": b.pass_fee_usd,
                "platform_fee_usd": b.platform_fee_usd,
                "status": b.status,
                "requester": b.requester,
                "created_at": b.created_at,
            }
            for b in rows
        ],
        "summary": {
            "total_bookings": len(all_rows),
            "total_gmv_usd": total_gmv,
            "platform_revenue_usd": platform_rev,
            "platform_take_rate_pct": 12.0,
        },
    }


@app.post("/api/marketplace/bookings")
def create_marketplace_booking(
    req: MarketplaceBookingCreate,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    st = db.query(GroundStationRecord).filter(GroundStationRecord.id == req.station_id).first()
    if not st:
        raise HTTPException(status_code=404, detail="Ground station not found")
    if not getattr(st, "marketplace_listed", False):
        raise HTTPException(
            status_code=400,
            detail=f"Station {st.code} is not listed on the Idle-Dish Marketplace.",
        )
    pass_fee = round(float(getattr(st, "pass_rate_usd", 15.0) or 15.0), 2)
    platform_fee = round(pass_fee * 0.12, 2)
    booking_ref = f"MKT-{uuid.uuid4().hex[:8].upper()}"
    rec = PassBookingRecord(
        booking_ref=booking_ref,
        station_id=st.id,
        station_code=st.code,
        station_name=st.name,
        norad_id=req.norad_id,
        pass_id=req.pass_id,
        aos_utc=req.aos_utc,
        los_utc=req.los_utc,
        pass_fee_usd=pass_fee,
        platform_fee_usd=platform_fee,
        status="CONFIRMED",
        requester=req.requester.strip(),
        created_at=utc_now_iso(),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    _log_system_event(
        db,
        event_type="MARKETPLACE_BOOKING",
        description=(
            f"Booked idle pass slot {booking_ref} on {st.code} for NORAD {req.norad_id} "
            f"(${pass_fee:.2f}, platform fee ${platform_fee:.2f})."
        ),
        data_source="FLEET_MARKETPLACE",
        output_values={
            "booking_ref": booking_ref,
            "station_code": st.code,
            "pass_fee_usd": pass_fee,
            "platform_fee_usd": platform_fee,
        },
        actor_username=actor.username,
        actor_role=actor.role,
    )
    return {
        "id": rec.id,
        "booking_ref": rec.booking_ref,
        "station_id": rec.station_id,
        "station_code": rec.station_code,
        "station_name": rec.station_name,
        "norad_id": rec.norad_id,
        "pass_id": rec.pass_id,
        "pass_fee_usd": rec.pass_fee_usd,
        "platform_fee_usd": rec.platform_fee_usd,
        "status": rec.status,
        "requester": rec.requester,
        "created_at": rec.created_at,
    }


@app.post("/api/fleet", response_model=GroundStationOut)
def create_fleet_station(
    req: GroundStationCreate,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    code_norm = req.code.strip().upper()
    existing = db.query(GroundStationRecord).filter(GroundStationRecord.code == code_norm).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Station code {code_norm} already exists")

    role_norm = req.role.strip().upper()
    if role_norm not in {"PRIMARY", "CAMPUS", "RELAY", "BACKUP"}:
        role_norm = "RELAY"

    station = GroundStationRecord(
        code=code_norm,
        name=req.name.strip(),
        role=role_norm,
        latitude=req.latitude,
        longitude=req.longitude,
        elevation_m=req.elevation_m,
        frequency_ghz=req.frequency_ghz,
        link_margin_db=req.link_margin_db,
        esp32_ip=req.esp32_ip.strip(),
        is_active=False,
        created_at=utc_now_iso(),
    )
    db.add(station)
    db.commit()
    db.refresh(station)

    _log_system_event(
        db,
        event_type="FLEET_STATION_ADDED",
        description=f"Added ground station {station.code} ({station.name}) at {station.latitude:.4f}, {station.longitude:.4f}",
        data_source="USER_INPUT",
        input_values=_station_to_dict(station),
        actor_username=actor.username,
        actor_role=actor.role,
    )
    return _station_to_dict(station)


@app.delete("/api/fleet/{station_id}")
def delete_fleet_station(
    station_id: int,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    station = db.query(GroundStationRecord).filter(GroundStationRecord.id == station_id).first()
    if not station:
        raise HTTPException(status_code=404, detail="Ground station not found")
    if station.is_active:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete the currently active station. Handoff to another station first.",
        )
    info = _station_to_dict(station)
    db.delete(station)
    db.commit()

    _log_system_event(
        db,
        event_type="FLEET_STATION_REMOVED",
        description=f"Removed ground station {info['code']} ({info['name']})",
        data_source="USER_INPUT",
        input_values=info,
        actor_username=actor.username,
        actor_role=actor.role,
    )
    return {"status": "DELETED", "id": station_id}


@app.post("/api/fleet/{station_id}/activate")
def activate_fleet_station(
    station_id: int,
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    target = db.query(GroundStationRecord).filter(GroundStationRecord.id == station_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Ground station not found")

    prev_active = (
        db.query(GroundStationRecord).filter(GroundStationRecord.is_active.is_(True)).first()
    )
    for st in db.query(GroundStationRecord).all():
        st.is_active = st.id == station_id

    cfg = _get_config(db)
    cfg.station_name = target.name
    cfg.latitude = target.latitude
    cfg.longitude = target.longitude
    cfg.elevation_m = target.elevation_m
    cfg.default_frequency_ghz = target.frequency_ghz
    cfg.default_link_margin_db = target.link_margin_db
    cfg.esp32_ip = target.esp32_ip or ""
    cfg.updated_at = utc_now_iso()
    db.commit()

    _log_system_event(
        db,
        event_type="STATION_HANDOFF",
        description=(
            f"Pass handoff activated: {prev_active.code if prev_active else 'NONE'} -> "
            f"{target.code} ({target.name})"
        ),
        data_source="FLEET_ORCHESTRATOR",
        input_values={"from_station": prev_active.code if prev_active else None, "to_station": target.code},
        output_values=_station_to_dict(target),
        actor_username=actor.username,
        actor_role=actor.role,
    )
    return {
        "status": "ACTIVATED",
        "active_station": _station_to_dict(target),
        "timestamp": utc_now_iso(),
    }


@app.get("/api/fleet/network-status")
def get_fleet_network_status(
    norad_id: int = Query(25544, description="NORAD catalog ID to evaluate across all fleet stations"),
    db: Session = Depends(get_db),
):
    stations = (
        db.query(GroundStationRecord)
        .order_by(GroundStationRecord.is_active.desc(), GroundStationRecord.id.asc())
        .all()
    )

    evaluated = []
    for st in stations:
        # 1. Real Skyfield SGP4 position & upcoming pass at this station's coordinates
        pos = None
        next_pass = None
        try:
            pos = calculate_position(
                db,
                norad_id=norad_id,
                latitude=st.latitude,
                longitude=st.longitude,
                elevation_m=st.elevation_m,
                frequency_ghz=st.frequency_ghz,
            )
            passes_data = calculate_upcoming_passes(
                db,
                norad_id=norad_id,
                latitude=st.latitude,
                longitude=st.longitude,
                elevation_m=st.elevation_m,
                hours_ahead=24,
            )
            if passes_data.get("passes"):
                next_pass = passes_data["passes"][0]
        except Exception:
            pos = None

        # 2. Real Open-Meteo live rainfall at this station's coordinates
        live_rain_mm_h = None
        weather_source = "OPEN_METEO_UNAVAILABLE"
        try:
            om = fetch_live_open_meteo_rain(st.latitude, st.longitude)
            live_rain_mm_h = float(om.get("rain_mm_h", om.get("precipitation_mm_h", 0.0)) or 0.0)
            weather_source = om.get("data_source", "OPEN_METEO_LIVE")
        except Exception:
            live_rain_mm_h = None

        # 3. Real ITU-R P.618-13 / P.838-3 attenuation using live rain & station elevation
        el_for_weather = (
            pos["elevation"]
            if pos and pos["elevation"] > 0
            else (next_pass["max_elevation_deg"] if next_pass else -1.0)
        )
        weather_eval = None
        if live_rain_mm_h is not None:
            weather_eval = calculate_weather_risk(
                rain_mm_h=live_rain_mm_h,
                frequency_ghz=st.frequency_ghz,
                elevation_deg=el_for_weather,
                station_lat=st.latitude,
                station_elevation_m=st.elevation_m,
                link_margin_db=st.link_margin_db,
            )

        # 4. Honest ESP32 reachability check if configured
        hw_status = "NOT_CONFIGURED"
        hw_connected = False
        if st.esp32_ip and st.esp32_ip.strip():
            try:
                r = requests.get(
                    f"http://{st.esp32_ip.strip()}/status",
                    timeout=min(_get_esp32_timeout(1.2), 2.5),
                )
                if r.status_code == 200:
                    hw_connected = True
                    hw_status = "CONNECTED"
                else:
                    hw_status = "DISCONNECTED"
            except Exception:
                hw_status = "DISCONNECTED"

        attenuation_db = weather_eval.get("attenuation_db") if weather_eval else None
        remaining_margin_db = weather_eval.get("remaining_margin_db") if weather_eval else None
        link_risk = weather_eval.get("risk") if weather_eval else "UNAVAILABLE"

        # Composite score for pass handoff ranking (higher = cleaner pass)
        visible_now = bool(pos and pos.get("visible"))
        elev_now = float(pos["elevation"]) if pos else -90.0
        best_el = elev_now if visible_now else float(next_pass["max_elevation_deg"]) if next_pass else -90.0
        atten_penalty = float(attenuation_db) * 4.0 if attenuation_db is not None else 0.0
        score = (1000.0 if visible_now else 0.0) + max(0.0, best_el) * 3.0 - atten_penalty + (15.0 if hw_connected else 0.0)

        evaluated.append(
            {
                **_station_to_dict(st),
                "satellite": pos.get("satellite") if pos else f"NORAD {norad_id}",
                "visible": visible_now,
                "azimuth": pos.get("azimuth") if pos else None,
                "elevation": pos.get("elevation") if pos else None,
                "distance_km": pos.get("distance_km") if pos else None,
                "doppler_shift_khz": pos.get("doppler_shift_khz") if pos else None,
                "fspl_db": pos.get("fspl_db") if pos else None,
                "next_pass": next_pass,
                "live_rain_mm_h": live_rain_mm_h,
                "attenuation_db": attenuation_db,
                "remaining_margin_db": remaining_margin_db,
                "link_risk": link_risk,
                "weather_source": weather_source,
                "hardware_status": hw_status,
                "hardware_connected": hw_connected,
                "score": round(score, 2),
            }
        )

    ranked = sorted(evaluated, key=lambda x: x["score"], reverse=True)
    best = ranked[0] if ranked else None
    active = next((x for x in evaluated if x["is_active"]), None)

    handoff_recommended = False
    handoff_reason = "Active station is currently optimal for this satellite."
    if best and active and best["id"] != active["id"]:
        if best["visible"] and not active["visible"]:
            handoff_recommended = True
            handoff_reason = (
                f"{best['code']} ({best['name']}) has live line-of-sight ({best['elevation']}° El) "
                f"while active {active['code']} is below horizon ({active['elevation']}° El)."
            )
        elif (
            active["link_risk"] in ("HIGH", "MEDIUM")
            and best["attenuation_db"] is not None
            and active["attenuation_db"] is not None
            and best["attenuation_db"] + 1.5 < active["attenuation_db"]
        ):
            handoff_recommended = True
            handoff_reason = (
                f"Active {active['code']} has {active['attenuation_db']} dB rain fade ({active['link_risk']}); "
                f"{best['code']} has {best['attenuation_db']} dB ({best['link_risk']})."
            )
        elif best["score"] - active["score"] > 20.0:
            handoff_recommended = True
            handoff_reason = (
                f"{best['code']} offers higher pass geometry / cleaner link margin "
                f"(score {best['score']} vs {active['score']})."
            )

    return {
        "norad_id": norad_id,
        "stations": evaluated,
        "active_station_id": active["id"] if active else None,
        "recommended_station_id": best["id"] if best else None,
        "handoff_recommended": handoff_recommended,
        "handoff_reason": handoff_reason,
        "timestamp": utc_now_iso(),
    }


@app.post("/api/fleet/auto-failover")
def evaluate_rain_fade_failover(
    norad_id: int = Query(25544, gt=0),
    execute: bool = Query(False, description="Force failover execution if recommended"),
    db: Session = Depends(get_db),
    actor: AuthActor = Depends(require_control_auth),
):
    cfg = _get_config(db)
    threshold_db = float(getattr(cfg, "failover_attenuation_threshold_db", 8.0) or 8.0)
    policy_enabled = bool(getattr(cfg, "auto_failover_enabled", False))

    net = get_fleet_network_status(norad_id=norad_id, db=db)
    stations = net.get("stations", [])
    active = next((s for s in stations if s["id"] == net.get("active_station_id")), None)
    best = next((s for s in stations if s["id"] == net.get("recommended_station_id")), None)

    active_attn = active.get("attenuation_db") if active else None
    rain_breach = active_attn is not None and active_attn >= threshold_db
    should_failover = bool(
        active
        and best
        and best["id"] != active["id"]
        and (rain_breach or net.get("handoff_recommended"))
    )

    if not should_failover:
        return {
            "status": "HOLD",
            "auto_failover_enabled": policy_enabled,
            "threshold_db": threshold_db,
            "active_station": active["code"] if active else None,
            "recommended_station": best["code"] if best else None,
            "reason": "Active ground station link is within failover policy bounds.",
            "timestamp": utc_now_iso(),
        }

    reason = (
        f"Active {active['code']} attenuation {active_attn} dB >= {threshold_db} dB threshold"
        if rain_breach
        else net.get("handoff_reason", "Better link available on peer station.")
    )

    if not (execute or policy_enabled):
        return {
            "status": "RECOMMENDED_DRY_RUN",
            "auto_failover_enabled": policy_enabled,
            "threshold_db": threshold_db,
            "from_station": active["code"],
            "to_station": best["code"],
            "reason": reason,
            "timestamp": utc_now_iso(),
        }

    activate_fleet_station(station_id=best["id"], db=db, actor=actor)
    _log_system_event(
        db,
        event_type="AUTO_FAILOVER",
        severity="WARNING",
        description=f"Automated rain-fade failover executed: {active['code']} -> {best['code']} ({reason}).",
        data_source="FAILOVER_POLICY_ENGINE",
        input_values={"norad_id": norad_id, "threshold_db": threshold_db},
        output_values={"from_station": active["code"], "to_station": best["code"]},
        actor_username=actor.username,
        actor_role=actor.role,
    )
    alert = _dispatch_mission_alert(
        db,
        cfg,
        alert_type="AUTO_FAILOVER",
        severity="WARNING",
        title=f"Automated Failover {active['code']} -> {best['code']}",
        message=reason,
        details={"norad_id": norad_id, "from": active["code"], "to": best["code"]},
        actor_username=actor.username,
        actor_role=actor.role,
    )
    return {
        "status": "EXECUTED",
        "auto_failover_enabled": policy_enabled,
        "threshold_db": threshold_db,
        "from_station": active["code"],
        "to_station": best["code"],
        "reason": reason,
        "alert": alert,
        "timestamp": utc_now_iso(),
    }


@app.get("/api/passes/{norad_id}/weather-schedule")
def get_weather_aware_pass_schedule(
    norad_id: int,
    hours_ahead: int = Query(24, ge=6, le=72),
    min_elevation_deg: float = Query(5.0, ge=0.0, le=80.0),
    frequency_ghz: Optional[float] = Query(None, gt=0.1, le=100.0),
    link_margin_db: Optional[float] = Query(None, ge=0.0, le=60.0),
    db: Session = Depends(get_db),
):
    cfg = _get_config(db)
    freq = frequency_ghz if frequency_ghz is not None else cfg.default_frequency_ghz
    margin = link_margin_db if link_margin_db is not None else cfg.default_link_margin_db

    passes_res = calculate_upcoming_passes(
        db,
        norad_id=norad_id,
        latitude=cfg.latitude,
        longitude=cfg.longitude,
        elevation_m=cfg.elevation_m,
        hours_ahead=hours_ahead,
        min_elevation_deg=min_elevation_deg,
    )

    hourly = []
    weather_available = True
    try:
        hourly = fetch_hourly_open_meteo_forecast(
            cfg.latitude, cfg.longitude, hours=min(hours_ahead, 72)
        )
    except Exception:
        weather_available = False

    hourly_map = {pt["time_utc"][:13]: pt for pt in hourly}

    # Pre-fetch backup fleet stations and their forecasts if any exist
    backup_stations = (
        db.query(GroundStationRecord)
        .filter(GroundStationRecord.is_active.is_(False))
        .all()
    )
    backup_forecasts = {}
    for bst in backup_stations:
        try:
            b_hourly = fetch_hourly_open_meteo_forecast(
                bst.latitude, bst.longitude, hours=min(hours_ahead, 72)
            )
            backup_forecasts[bst.id] = {
                "list": b_hourly,
                "map": {pt["time_utc"][:13]: pt for pt in b_hourly},
            }
        except Exception:
            backup_forecasts[bst.id] = {"list": [], "map": {}}

    scored_passes = []
    green_count = 0
    amber_count = 0
    red_count = 0
    alerts = []

    for p in passes_res.get("passes", []):
        matched = _match_forecast_hour(hourly, hourly_map, p["peak_utc"])
        rain_val = float(matched["rain_mm_h"]) if matched else 0.0
        prob_val = int(matched["precipitation_probability"]) if matched else 0

        wx_pass = calculate_weather_risk(
            rain_mm_h=rain_val,
            frequency_ghz=freq,
            elevation_deg=p["max_elevation_deg"],
            station_lat=cfg.latitude,
            station_elevation_m=cfg.elevation_m,
            link_margin_db=margin,
            data_source="OPEN_METEO_FORECAST" if weather_available else "UNAVAILABLE",
        )
        atten = wx_pass.get("attenuation_db") or 0.0
        rem_margin = wx_pass.get("remaining_margin_db")
        risk = wx_pass.get("risk", "LOW")

        if risk == "HIGH" or (rem_margin is not None and rem_margin <= 0.0):
            score_band = "RED"
            red_count += 1
        elif risk == "MEDIUM" or (rem_margin is not None and rem_margin <= 3.0):
            score_band = "AMBER"
            amber_count += 1
        else:
            score_band = "GREEN"
            green_count += 1

        # S-band fallback attenuation + backup station check for AMBER/RED passes
        sband_atten = None
        recommended_station = None
        advice = "Clear link budget — nominal pass."

        if score_band in ("AMBER", "RED"):
            if freq > 4.0:
                wx_sband = calculate_weather_risk(
                    rain_mm_h=rain_val,
                    frequency_ghz=2.2,
                    elevation_deg=p["max_elevation_deg"],
                    station_lat=cfg.latitude,
                    station_elevation_m=cfg.elevation_m,
                    link_margin_db=margin,
                    data_source="OPEN_METEO_FORECAST",
                )
                sband_atten = wx_sband.get("attenuation_db")

            best_backup_atten = atten
            for bst in backup_stations:
                b_entry = backup_forecasts.get(bst.id, {"list": [], "map": {}})
                b_matched = _match_forecast_hour(b_entry["list"], b_entry["map"], p["peak_utc"])
                if not b_matched:
                    continue
                b_rain = float(b_matched["rain_mm_h"])
                b_wx = calculate_weather_risk(
                    rain_mm_h=b_rain,
                    frequency_ghz=freq,
                    elevation_deg=p["max_elevation_deg"],
                    station_lat=bst.latitude,
                    station_elevation_m=bst.elevation_m,
                    link_margin_db=bst.link_margin_db,
                    data_source="OPEN_METEO_FORECAST",
                )
                b_atten = b_wx.get("attenuation_db")
                if b_atten is not None and b_atten + 1.0 < best_backup_atten:
                    best_backup_atten = b_atten
                    recommended_station = {
                        "id": bst.id,
                        "code": bst.code,
                        "name": bst.name,
                        "attenuation_db": b_atten,
                        "rain_mm_h": b_rain,
                    }

            aos_short = p["aos_utc"][11:16] + " UTC"
            parts = [f"{aos_short} pass faces {atten:.2f} dB rain fade ({score_band})"]
            if recommended_station:
                parts.append(
                    f"handoff to {recommended_station['code']} ({recommended_station['attenuation_db']:.2f} dB)"
                )
            elif sband_atten is not None and sband_atten < 3.0:
                parts.append(f"switch to S-band 2.2 GHz ({sband_atten:.2f} dB)")
            else:
                parts.append("reschedule to next GREEN window")
            advice = " — ".join(parts) + "."
            alerts.append(
                {
                    "pass_id": p["pass_id"],
                    "aos_utc": p["aos_utc"],
                    "score_band": score_band,
                    "attenuation_db": atten,
                    "advice": advice,
                    "recommended_station": recommended_station,
                }
            )

        scored_passes.append(
            {
                **p,
                "weather_score": score_band,
                "forecast_rain_mm_h": rain_val,
                "precip_prob_pct": prob_val,
                "attenuation_db": atten,
                "remaining_margin_db": rem_margin,
                "risk": risk,
                "sband_fallback_db": sband_atten,
                "recommended_station": recommended_station,
                "advice": advice,
            }
        )

    radar = fetch_rainviewer_latest_frame()

    return {
        "norad_id": norad_id,
        "satellite": passes_res.get("satellite", f"NORAD {norad_id}"),
        "station": {
            "name": cfg.station_name,
            "lat": cfg.latitude,
            "lon": cfg.longitude,
        },
        "frequency_ghz": freq,
        "link_margin_db": margin,
        "hours_ahead": hours_ahead,
        "weather_available": weather_available,
        "summary": {
            "total": len(scored_passes),
            "green": green_count,
            "amber": amber_count,
            "red": red_count,
            "alerts_count": len(alerts),
        },
        "alerts": alerts,
        "passes": scored_passes,
        "radar": radar,
        "data_source": "SKYFIELD_OPEN_METEO_P618",
        "timestamp": utc_now_iso(),
    }


@app.websocket("/ws/telemetry")
async def websocket_telemetry(websocket: WebSocket):
    await websocket.accept()
    try:
        while True:
            db = SessionLocal()
            try:
                cfg = _get_config(db)
                norad_id = _runtime_state["active_norad_id"]
                pos = None
                try:
                    pos = calculate_position(
                        db,
                        norad_id=norad_id,
                        latitude=cfg.latitude,
                        longitude=cfg.longitude,
                        elevation_m=cfg.elevation_m,
                        frequency_ghz=cfg.default_frequency_ghz,
                    )
                except Exception:
                    pos = None

                payload = {
                    "timestamp": utc_now_iso(),
                    "tracking": {
                        "tracking_active": _runtime_state["tracking_active"],
                        "active_norad_id": norad_id,
                        "auto_tracking_enabled": cfg.auto_tracking_enabled,
                        "daemon_running": _runtime_state["daemon_running"],
                        "daemon_tick_count": _runtime_state["daemon_tick_count"],
                    },
                    "position": pos,
                    "sensors": {
                        "imu": _runtime_state["last_imu_telemetry"],
                        "sdr": _runtime_state["last_sdr_telemetry"],
                    },
                }
            finally:
                db.close()

            await websocket.send_json(payload)
            await asyncio.sleep(2.0)
    except WebSocketDisconnect:
        return
    except Exception:
        return
