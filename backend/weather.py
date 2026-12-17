import math
from typing import Dict, Optional, Tuple
import requests
from database import utc_now_iso

# ITU-R P.838-3 Table 1 & 2 coefficients for specific attenuation: gamma_R = k * R^alpha (dB/km)
# Format: freq_ghz -> (kH, alphaH, kV, alphaV)
_P838_TABLE: Dict[float, Tuple[float, float, float, float]] = {
    1.0: (0.0000259, 0.9691, 0.0000308, 0.8592),
    2.0: (0.0000847, 1.0664, 0.0000998, 0.9490),
    4.0: (0.0001071, 1.6009, 0.0002461, 1.2476),
    6.0: (0.0007056, 1.5900, 0.0004878, 1.5728),
    8.0: (0.004115, 1.3905, 0.003450, 1.3797),
    10.0: (0.01217, 1.2571, 0.01129, 1.2156),
    12.0: (0.02386, 1.1825, 0.02455, 1.1216),
    15.0: (0.04481, 1.1233, 0.05008, 1.0440),
    20.0: (0.09164, 1.0568, 0.09611, 0.9847),
    25.0: (0.1571, 0.9991, 0.1533, 0.9491),
    30.0: (0.2403, 0.9485, 0.2291, 0.9129),
    35.0: (0.3374, 0.9047, 0.3224, 0.8761),
    40.0: (0.4431, 0.8673, 0.4274, 0.8421),
    50.0: (0.6600, 0.8084, 0.6472, 0.7871),
    60.0: (0.8606, 0.7656, 0.8515, 0.7486),
    80.0: (1.1704, 0.7115, 1.1668, 0.7021),
    100.0: (1.3671, 0.6815, 1.3680, 0.6765),
}


def _interpolate_p838_coeffs(frequency_ghz: float) -> Tuple[float, float, float, float]:
    """Interpolate ITU-R P.838-3 k and alpha coefficients in log-frequency space."""
    freqs = sorted(_P838_TABLE.keys())
    f = max(freqs[0], min(freqs[-1], frequency_ghz))
    if f in _P838_TABLE:
        return _P838_TABLE[f]

    for i in range(len(freqs) - 1):
        f1, f2 = freqs[i], freqs[i + 1]
        if f1 <= f <= f2:
            t = (math.log10(f) - math.log10(f1)) / (math.log10(f2) - math.log10(f1))
            kh1, ah1, kv1, av1 = _P838_TABLE[f1]
            kh2, ah2, kv2, av2 = _P838_TABLE[f2]
            kh = 10 ** (math.log10(kh1) + t * (math.log10(kh2) - math.log10(kh1)))
            kv = 10 ** (math.log10(kv1) + t * (math.log10(kv2) - math.log10(kv1)))
            ah = ah1 + t * (ah2 - ah1)
            av = av1 + t * (av2 - av1)
            return kh, ah, kv, av

    return _P838_TABLE[freqs[0]]


def compute_specific_attenuation(
    rain_mm_h: float,
    frequency_ghz: float,
    elevation_deg: float,
    polarization: str = "circular",
) -> float:
    """Compute ITU-R P.838-3 specific rain attenuation gamma_R (dB/km)."""
    if rain_mm_h <= 0:
        return 0.0

    kh, ah, kv, av = _interpolate_p838_coeffs(frequency_ghz)
    pol = polarization.lower()
    if pol == "horizontal":
        tau_deg = 0.0
    elif pol == "vertical":
        tau_deg = 90.0
    else:
        tau_deg = 45.0  # circular polarization

    theta_rad = math.radians(max(0.0, min(90.0, elevation_deg)))
    tau_rad = math.radians(tau_deg)
    cos_sq_theta = math.cos(theta_rad) ** 2
    cos_2tau = math.cos(2.0 * tau_rad)

    k = (kh + kv + (kh - kv) * cos_sq_theta * cos_2tau) / 2.0
    alpha = (kh * ah + kv * av + (kh * ah - kv * av) * cos_sq_theta * cos_2tau) / (2.0 * k)

    return k * (rain_mm_h ** alpha)


def _zero_deg_isotherm_height_km(latitude_deg: float) -> float:
    """ITU-R P.839-4 approximate mean 0°C isotherm height h0 (km)."""
    abs_lat = abs(latitude_deg)
    if abs_lat <= 23.0:
        return 5.0
    return max(0.5, 5.0 - 0.075 * (abs_lat - 23.0))


def calculate_weather_risk(
    rain_mm_h: float,
    frequency_ghz: float,
    elevation_deg: float,
    station_lat: float = 22.5726,
    station_elevation_m: float = 10.0,
    link_margin_db: float = 12.0,
    polarization: str = "circular",
    data_source: str = "USER_INPUT",
) -> dict:
    """
    Calculate Earth-space rain attenuation using ITU-R P.838-3 and ITU-R P.618-13.
    """
    now_iso = utc_now_iso()
    if elevation_deg <= 0:
        return {
            "rainfall_mm_h": round(rain_mm_h, 2),
            "frequency_ghz": round(frequency_ghz, 3),
            "elevation_deg": round(elevation_deg, 2),
            "link_margin_db": round(link_margin_db, 2),
            "specific_attenuation_db_km": None,
            "effective_path_length_km": None,
            "attenuation_db": None,
            "remaining_margin_db": None,
            "risk": "NOT_VISIBLE",
            "explanation": "Satellite is at or below local horizon (elevation <= 0°); link path is obstructed.",
            "model_name": "ITU-R P.618-13 / P.838-3",
            "timestamp": now_iso,
            "data_source": data_source,
            "is_simulated": False,
        }

    gamma_r = compute_specific_attenuation(rain_mm_h, frequency_ghz, elevation_deg, polarization)

    # ITU-R P.618-13 slant-path geometry
    h0 = _zero_deg_isotherm_height_km(station_lat)
    h_r = h0 + 0.36  # Rain height (km) per ITU-R P.839-4
    h_s = station_elevation_m / 1000.0  # Station altitude (km)
    r_earth = 8500.0  # Effective Earth radius (km) per ITU-R P.618

    theta_clamped = max(5.0, elevation_deg)
    theta_rad = math.radians(theta_clamped)

    if h_r <= h_s:
        l_s = 0.0
    elif elevation_deg >= 5.0:
        l_s = (h_r - h_s) / math.sin(theta_rad)
    else:
        sin_t = math.sin(math.radians(max(0.5, elevation_deg)))
        l_s = 2.0 * (h_r - h_s) / (math.sqrt(sin_t ** 2 + 2.0 * (h_r - h_s) / r_earth) + sin_t)

    l_g = l_s * math.cos(theta_rad)

    # Horizontal reduction factor r_0.01 (ITU-R P.618-13 Step 6)
    if gamma_r > 0 and l_g > 0:
        r_001 = 1.0 / (1.0 + 0.78 * math.sqrt((l_g * gamma_r) / frequency_ghz) - 0.38 * (1.0 - math.exp(-2.0 * l_g)))
    else:
        r_001 = 1.0

    # Vertical adjustment factor v_0.01 (ITU-R P.618-13 Step 7)
    zeta_deg = math.degrees(math.atan2(h_r - h_s, l_g * r_001)) if (l_g * r_001) > 0 else 90.0
    if zeta_deg > theta_clamped:
        l_r = (l_g * r_001) / math.cos(theta_rad)
    else:
        l_r = (h_r - h_s) / math.sin(theta_rad)

    abs_lat = abs(station_lat)
    chi = 36.0 - abs_lat if abs_lat < 36.0 else 0.0
    if gamma_r > 0 and l_r > 0:
        v_001 = 1.0 / (
            1.0
            + math.sqrt(math.sin(theta_rad))
            * (31.0 * (1.0 - math.exp(-(theta_clamped / (1.0 + chi)))) * math.sqrt(l_r * gamma_r) / (frequency_ghz ** 2) - 0.45)
        )
        v_001 = max(0.2, min(1.5, v_001))
    else:
        v_001 = 1.0

    l_e = l_r * v_001
    attenuation_db = round(gamma_r * l_e, 3)
    remaining_margin = round(link_margin_db - attenuation_db, 2)

    if attenuation_db >= 10.0 or remaining_margin <= 0.0:
        risk = "HIGH"
    elif attenuation_db >= 3.0 or remaining_margin <= 4.0:
        risk = "MEDIUM"
    else:
        risk = "LOW"

    note = ""
    if elevation_deg < 10.0:
        note = " (Note: Low elevation <10° increases slant path and horizon multipath)."

    explanation = (
        f"At {frequency_ghz:.2f} GHz and {elevation_deg:.1f}° elevation with {rain_mm_h:.1f} mm/hr rainfall, "
        f"ITU-R P.618 predicts {attenuation_db:.2f} dB rain fade (remaining margin: {remaining_margin:.2f} dB). "
        f"Link risk is {risk}.{note}"
    )

    return {
        "rainfall_mm_h": round(rain_mm_h, 2),
        "frequency_ghz": round(frequency_ghz, 3),
        "elevation_deg": round(elevation_deg, 2),
        "link_margin_db": round(link_margin_db, 2),
        "specific_attenuation_db_km": round(gamma_r, 4),
        "effective_path_length_km": round(l_e, 2),
        "attenuation_db": attenuation_db,
        "remaining_margin_db": remaining_margin,
        "risk": risk,
        "explanation": explanation,
        "model_name": "ITU-R P.618-13 / P.838-3",
        "timestamp": now_iso,
        "data_source": data_source,
        "is_simulated": False,
    }


def fetch_live_open_meteo_rain(latitude: float, longitude: float) -> dict:
    """Fetch real-time local precipitation (mm/hr) from Open-Meteo API for the ground station."""
    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={latitude}&longitude={longitude}"
        f"&current=precipitation,rain,temperature_2m,relative_humidity_2m,wind_speed_10m"
    )
    resp = requests.get(url, timeout=10)
    resp.raise_for_status()
    data = resp.json()
    current = data.get("current", {})
    return {
        "rain_mm_h": float(current.get("rain", current.get("precipitation", 0.0)) or 0.0),
        "precipitation_mm_h": float(current.get("precipitation", 0.0) or 0.0),
        "temperature_c": current.get("temperature_2m"),
        "humidity_pct": current.get("relative_humidity_2m"),
        "wind_kmh": current.get("wind_speed_10m"),
        "observed_at": current.get("time"),
        "data_source": "OPEN_METEO_LIVE",
    }


_FORECAST_CACHE: dict[tuple[float, float, int], tuple[float, list[dict]]] = {}


def fetch_hourly_open_meteo_forecast(latitude: float, longitude: float, hours: int = 24) -> list[dict]:
    """Fetch real multi-hour UTC precipitation forecast from Open-Meteo API."""
    import time as _time

    cache_key = (round(latitude, 3), round(longitude, 3), int(hours))
    cached = _FORECAST_CACHE.get(cache_key)
    if cached and (_time.monotonic() - cached[0]) < 300.0:
        return [dict(item) for item in cached[1]]

    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={latitude}&longitude={longitude}"
        f"&hourly=precipitation,rain,precipitation_probability,cloud_cover"
        f"&forecast_hours={hours}&timezone=UTC"
    )
    last_exc: Optional[Exception] = None
    resp = None
    for attempt in range(2):
        try:
            resp = requests.get(url, timeout=15)
            resp.raise_for_status()
            break
        except Exception as exc:
            last_exc = exc
            resp = None
            if attempt == 0:
                _time.sleep(0.5)
    if resp is None:
        assert last_exc is not None
        raise last_exc

    hourly = resp.json().get("hourly", {})
    times = hourly.get("time", [])
    precips = hourly.get("precipitation", [])
    rains = hourly.get("rain", [])
    probs = hourly.get("precipitation_probability", [])
    clouds = hourly.get("cloud_cover", [])

    result = []
    for i, t_str in enumerate(times[:hours]):
        rain_val = float((rains[i] if i < len(rains) else None) or (precips[i] if i < len(precips) else 0.0) or 0.0)
        prob_val = int(probs[i]) if i < len(probs) and probs[i] is not None else 0
        cloud_val = int(clouds[i]) if i < len(clouds) and clouds[i] is not None else 0
        result.append(
            {
                "time_utc": f"{t_str}:00Z" if len(t_str) == 16 else t_str,
                "hour_label": t_str[11:16] if len(t_str) >= 16 else t_str,
                "rain_mm_h": round(rain_val, 2),
                "precipitation_probability": prob_val,
                "cloud_cover": cloud_val,
            }
        )
    _FORECAST_CACHE[cache_key] = (_time.monotonic(), [dict(item) for item in result])
    return result


def fetch_rainviewer_latest_frame() -> Optional[dict]:
    """Fetch latest real global precipitation radar tile path from RainViewer public API."""
    try:
        resp = requests.get("https://api.rainviewer.com/public/weather-maps.json", timeout=8)
        resp.raise_for_status()
        data = resp.json()
        host = data.get("host", "https://tilecache.rainviewer.com")
        past = data.get("radar", {}).get("past", [])
        nowcast = data.get("radar", {}).get("nowcast", [])
        latest = past[-1] if past else (nowcast[0] if nowcast else None)
        if not latest:
            return None
        return {
            "host": host,
            "path": latest.get("path"),
            "time_unix": latest.get("time"),
            "data_source": "RAINVIEWER_LIVE",
        }
    except Exception:
        return None
