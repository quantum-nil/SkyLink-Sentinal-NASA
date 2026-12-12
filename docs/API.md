# REST API Contract

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/` | Service health & station metadata |
| `GET` | `/api/satellites` | Curated & cached LEO satellite catalog |
| `GET` | `/api/satellite/{norad_id}` | Real-time Skyfield Az/El/Range/Subpoint |
| `GET` | `/api/passes/{norad_id}` | Upcoming passes (`hours`, `min_el`) |
| `GET` | `/api/tracking/state` | Current tracking state |
| `POST` | `/api/tracking/start?norad_id={id}` | Start tracking (blocked below horizon) |
| `POST` | `/api/tracking/stop` | Stop tracking |
| `POST` | `/api/antenna/move` | Map sky angles to safe servo range & command ESP32 |
| `GET` | `/api/antenna/status` | Live ESP32 telemetry (or honest `DISCONNECTED`) |
| `POST` | `/api/antenna/calibrate` | Save mechanical Az/El offsets |
| `POST` | `/api/antenna/emergency-stop` | Disable auto-tracking safety interlock |
| `POST` | `/api/weather/analyze` | Compute ITU-R P.618-13 / P.838-3 rain attenuation |
| `GET` | `/api/weather/live` | Fetch real-time precipitation from Open-Meteo |
| `POST` | `/api/diagnosis/run` | Execute rule-based fault diagnosis |
| `POST` | `/api/diagnosis/{id}/acknowledge` | Acknowledge fault alert |
| `GET` | `/api/diagnosis/history` | Recent fault events |
| `GET` | `/api/events` | Filtered system operations log |
| `GET` | `/api/events/export` | Downloadable CSV report |
| `GET` / `PUT` | `/api/config` | Read / update ground station configuration |
