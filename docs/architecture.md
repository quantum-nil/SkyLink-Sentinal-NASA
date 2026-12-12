# SkyLink Sentinel — System Architecture

## 3-Tier Data Flow

```text
CelesTrak GP API (Real TLEs) ──┐
Open-Meteo API (Live Weather) ─┼─> FastAPI Backend (Python 3.12)
ESP32 Controller (Wi-Fi HTTP) ─┘     ├── satellite.py   (Skyfield + SGP4)
                                      ├── weather.py     (ITU-R P.618-13 / P.838-3)
                                      ├── diagnosis.py   (Deterministic Rule Engine)
                                      └── database.py    (SQLite Audit & Telemetry Store)
                                                │
                                                ▼ REST JSON / CSV
                                    Next.js 16 Dashboard (5 Pages)
```

## Real vs Simulated Data Policy

- **Satellite Ephemeris**: Real TLEs fetched from CelesTrak and cached in SQLite with epoch timestamps and staleness warnings (>24h).
- **Weather / Propagation**: Real ITU-R P.838-3 specific attenuation and ITU-R P.618-13 slant-path equations. Optional live station rainfall from Open-Meteo.
- **Hardware Telemetry**: No fabricated sensor values. When the ESP32 is unconfigured or unreachable, `GET /api/antenna/status` returns `connected: false`, `measured_az: null`, `measured_el: null`, and the fault engine reports `WAITING_FOR_TELEMETRY`.
- **Test Injections**: The 4 verification buttons on the Fault Intelligence page explicitly tag events with `data_source: "TEST_INJECTION"` and `is_simulated: true`.
