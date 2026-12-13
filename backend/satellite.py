import math
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Tuple
import requests
from skyfield.api import EarthSatellite, load, wgs84
from sqlalchemy.orm import Session

from database import SatelliteRecord, utc_now_iso

# Curated catalog of real active LEO satellites (NORAD CATNR)
DEFAULT_SATELLITES = [
    {"norad_id": 25544, "name": "ISS (ZARYA)", "orbital_regime": "LEO"},
    {"norad_id": 25338, "name": "NOAA 15", "orbital_regime": "LEO (Sun-Sync)"},
    {"norad_id": 28654, "name": "NOAA 18", "orbital_regime": "LEO (Sun-Sync)"},
    {"norad_id": 33591, "name": "NOAA 19", "orbital_regime": "LEO (Sun-Sync)"},
    {"norad_id": 57166, "name": "METEOR-M2 3", "orbital_regime": "LEO (Sun-Sync)"},
    {"norad_id": 59051, "name": "METEOR-M2 4", "orbital_regime": "LEO (Sun-Sync)"},
    {"norad_id": 20580, "name": "HST (Hubble)", "orbital_regime": "LEO"},
    {"norad_id": 25994, "name": "TERRA", "orbital_regime": "LEO (Sun-Sync)"},
]

_ts = load.timescale()


def _parse_tle_epoch(line1: str) -> Optional[str]:
    """Parse TLE epoch (YYDDD.DDDDDDDD) from line 1 into ISO-8601 UTC string."""
    try:
        epoch_str = line1[18:32].strip()
        year_two = int(epoch_str[:2])
        year = 2000 + year_two if year_two < 57 else 1900 + year_two
        day_of_year = float(epoch_str[2:])
        dt = datetime(year, 1, 1, tzinfo=timezone.utc) + timedelta(days=day_of_year - 1.0)
        return dt.isoformat().replace("+00:00", "Z")
    except Exception:
        return None


def fetch_tle_from_celestrak(norad_id: int) -> Tuple[str, str, str]:
    """Fetch real Two-Line Element (TLE) data from CelesTrak GP API."""
    url = f"https://celestrak.org/NORAD/elements/gp.php?CATNR={norad_id}&FORMAT=TLE"
    response = requests.get(url, timeout=15)
    response.raise_for_status()
    lines = [ln.strip() for ln in response.text.strip().splitlines() if ln.strip()]
    if len(lines) < 3 or not lines[1].startswith("1 ") or not lines[2].startswith("2 "):
        raise ValueError(f"Invalid or unavailable TLE data from CelesTrak for NORAD ID {norad_id}")
    return lines[0], lines[1], lines[2]


def get_or_refresh_tle(
    db: Session,
    norad_id: int,
    max_age_hours: float = 12.0,
    force_refresh: bool = False,
) -> SatelliteRecord:
    """Return cached TLE from SQLite if fresh, otherwise fetch real TLE from CelesTrak."""
    record = db.query(SatelliteRecord).filter(SatelliteRecord.norad_id == norad_id).first()
    now = datetime.now(timezone.utc)

    needs_fetch = force_refresh or record is None
    if record is not None and not needs_fetch:
        try:
            fetched_dt = datetime.fromisoformat(record.fetched_at.replace("Z", "+00:00"))
            age_hours = (now - fetched_dt).total_seconds() / 3600.0
            if age_hours > max_age_hours:
                needs_fetch = True
        except Exception:
            needs_fetch = True

    if needs_fetch:
        try:
            name, line1, line2 = fetch_tle_from_celestrak(norad_id)
            epoch_iso = _parse_tle_epoch(line1)
            fetched_iso = utc_now_iso()
            regime = "LEO"
            for item in DEFAULT_SATELLITES:
                if item["norad_id"] == norad_id:
                    regime = item["orbital_regime"]
                    break
            if record is None:
                record = SatelliteRecord(
                    norad_id=norad_id,
                    name=name,
                    tle_line1=line1,
                    tle_line2=line2,
                    tle_epoch=epoch_iso,
                    fetched_at=fetched_iso,
                    orbital_regime=regime,
                    active=True,
                )
                db.add(record)
            else:
                record.name = name
                record.tle_line1 = line1
                record.tle_line2 = line2
                record.tle_epoch = epoch_iso
                record.fetched_at = fetched_iso
            db.commit()
            db.refresh(record)
        except Exception as exc:
            # If we have a cached TLE, fall back to it and mark stale via tle_epoch age
            if record is None:
                raise exc

    return record


def calculate_position(
    db: Session,
    norad_id: int,
    latitude: float,
    longitude: float,
    elevation_m: float = 0.0,
    max_age_hours: float = 12.0,
    force_refresh: bool = False,
) -> dict:
    """Compute real-time topocentric Azimuth, Elevation, Range, Subpoint using Skyfield SGP4."""
    record = get_or_refresh_tle(db, norad_id, max_age_hours=max_age_hours, force_refresh=force_refresh)
    satellite = EarthSatellite(record.tle_line1, record.tle_line2, record.name, _ts)
    station = wgs84.latlon(latitude, longitude, elevation_m=elevation_m)

    now = datetime.now(timezone.utc)
    t = _ts.from_datetime(now)

    geocentric = satellite.at(t)
    subpoint = wgs84.subpoint(geocentric)
    vel = geocentric.velocity.km_per_s
    speed_km_s = math.sqrt(vel[0] ** 2 + vel[1] ** 2 + vel[2] ** 2)

    difference = satellite - station
    topocentric = difference.at(t)
    alt, az, distance = topocentric.altaz()

    tle_age_hours = None
    tle_stale = False
    if record.tle_epoch:
        try:
            ep_dt = datetime.fromisoformat(record.tle_epoch.replace("Z", "+00:00"))
            tle_age_hours = round((now - ep_dt).total_seconds() / 3600.0, 2)
            tle_stale = tle_age_hours > 24.0
        except Exception:
            pass

    el_deg = round(float(alt.degrees), 2)
    return {
        "norad_id": norad_id,
        "satellite": record.name,
        "orbital_regime": record.orbital_regime or "LEO",
        "azimuth": round(float(az.degrees), 2),
        "elevation": el_deg,
        "distance_km": round(float(distance.km), 2),
        "subpoint_lat": round(float(subpoint.latitude.degrees), 4),
        "subpoint_lon": round(float(subpoint.longitude.degrees), 4),
        "altitude_km": round(float(subpoint.elevation.km), 2),
        "velocity_km_s": round(speed_km_s, 3),
        "visible": el_deg > 0.0,
        "tle_epoch": record.tle_epoch,
        "tle_age_hours": tle_age_hours,
        "tle_stale": tle_stale,
        "timestamp": now.isoformat().replace("+00:00", "Z"),
        "station_lat": latitude,
        "station_lon": longitude,
        "data_source": "CELESTRAK_SKYFIELD",
        "is_simulated": False,
    }


def calculate_upcoming_passes(
    db: Session,
    norad_id: int,
    latitude: float,
    longitude: float,
    elevation_m: float = 0.0,
    hours_ahead: int = 24,
    min_elevation_deg: float = 5.0,
    force_refresh: bool = False,
) -> dict:
    """Compute real upcoming visibility passes using Skyfield find_events."""
    record = get_or_refresh_tle(db, norad_id, force_refresh=force_refresh)
    satellite = EarthSatellite(record.tle_line1, record.tle_line2, record.name, _ts)
    station = wgs84.latlon(latitude, longitude, elevation_m=elevation_m)

    now = datetime.now(timezone.utc)
    # Start 20 minutes in the past so an active pass in progress is captured
    t0 = _ts.from_datetime(now - timedelta(minutes=20))
    t1 = _ts.from_datetime(now + timedelta(hours=hours_ahead))

    times, events = satellite.find_events(station, t0, t1, altitude_degrees=min_elevation_deg)

    passes: List[dict] = []
    current_aos = None
    current_peak = None
    current_max_el = 0.0
    current_aos_az = 0.0

    for ti, ev in zip(times, events):
        diff = (satellite - station).at(ti)
        alt, az, _ = diff.altaz()
        dt_utc = ti.utc_datetime()

        if ev == 0:  # Rise (AOS)
            current_aos = dt_utc
            current_aos_az = float(az.degrees)
            current_peak = dt_utc
            current_max_el = float(alt.degrees)
        elif ev == 1:  # Culminate (Max elevation)
            if current_aos is not None:
                current_peak = dt_utc
                current_max_el = float(alt.degrees)
        elif ev == 2:  # Set (LOS)
            if current_aos is not None and dt_utc > now:
                los_az = float(az.degrees)
                duration_sec = int((dt_utc - current_aos).total_seconds())
                is_active = current_aos <= now <= dt_utc
                passes.append(
                    {
                        "pass_id": f"{norad_id}_{int(current_aos.timestamp())}",
                        "norad_id": norad_id,
                        "satellite": record.name,
                        "aos_utc": current_aos.isoformat().replace("+00:00", "Z"),
                        "peak_utc": (current_peak or current_aos).isoformat().replace("+00:00", "Z"),
                        "los_utc": dt_utc.isoformat().replace("+00:00", "Z"),
                        "max_elevation_deg": round(current_max_el, 2),
                        "aos_azimuth_deg": round(current_aos_az, 2),
                        "los_azimuth_deg": round(los_az, 2),
                        "duration_sec": max(duration_sec, 0),
                        "is_currently_active": is_active,
                    }
                )
            current_aos = None
            current_peak = None
            current_max_el = 0.0

    return {
        "norad_id": norad_id,
        "satellite": record.name,
        "station_lat": latitude,
        "station_lon": longitude,
        "hours_ahead": hours_ahead,
        "passes": passes,
        "tle_epoch": record.tle_epoch,
        "data_source": "CELESTRAK_SKYFIELD",
    }


def calculate_ground_track(
    db: Session,
    norad_id: int,
    latitude: float,
    longitude: float,
    minutes_back: int = 15,
    minutes_ahead: int = 75,
    step_seconds: int = 60,
) -> dict:
    """Compute real past & future orbital ground-track subpoints and coverage footprint radius."""
    record = get_or_refresh_tle(db, norad_id)
    satellite = EarthSatellite(record.tle_line1, record.tle_line2, record.name, _ts)

    now = datetime.now(timezone.utc)
    t_now = _ts.from_datetime(now)
    geo_now = satellite.at(t_now)
    sub_now = wgs84.subpoint(geo_now)
    alt_km = float(sub_now.elevation.km)

    # Geometric horizon footprint half-angle on spherical Earth (R_E = 6371 km)
    r_earth_km = 6371.0
    ratio = max(-1.0, min(1.0, r_earth_km / (r_earth_km + max(alt_km, 1.0))))
    footprint_radius_deg = round(math.degrees(math.acos(ratio)), 2)

    points = []
    total_back = max(0, minutes_back * 60)
    total_ahead = max(60, minutes_ahead * 60)
    for offset_sec in range(-total_back, total_ahead + 1, step_seconds):
        dt = now + timedelta(seconds=offset_sec)
        t = _ts.from_datetime(dt)
        sub = wgs84.subpoint(satellite.at(t))
        points.append(
            {
                "lat": round(float(sub.latitude.degrees), 3),
                "lon": round(float(sub.longitude.degrees), 3),
                "alt_km": round(float(sub.elevation.km), 2),
                "timestamp": dt.isoformat().replace("+00:00", "Z"),
                "is_future": offset_sec >= 0,
            }
        )

    return {
        "norad_id": norad_id,
        "satellite": record.name,
        "current": {
            "lat": round(float(sub_now.latitude.degrees), 4),
            "lon": round(float(sub_now.longitude.degrees), 4),
            "alt_km": round(alt_km, 2),
        },
        "footprint_radius_deg": footprint_radius_deg,
        "station": {"lat": latitude, "lon": longitude},
        "track": points,
        "data_source": "CELESTRAK_SKYFIELD",
    }
