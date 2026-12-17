# REST & WebSocket API Contract

All control endpoints (`*`) enforce `X-API-Key` or `Authorization: Bearer <token>` when `CONTROL_API_KEY` is configured. If `OPERATOR_API_KEY` is also set, operator keys are permitted on standard control endpoints while administrator-only operations (`**`) require `CONTROL_API_KEY`.

## System & Authentication

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/` | Service health, active station metadata, ESP32 & auth status |
| `GET` | `/api/auth/status` | Check whether `CONTROL_API_KEY` and `OPERATOR_API_KEY` RBAC are active |
| `POST` | `/api/auth/verify` | Verify `X-API-Key` / Bearer token server-side and return resolved role (`admin` / `operator`) |
| `GET` | `/api/plans` | Commercial SaaS tier definitions (`COMMUNITY`, `PRO`, `FLEET`) and active tier |
| `GET` | `/api/config` | Read ground station configuration (`latitude`, `longitude`, offsets, `backlash_deg`, webhooks, failover policy) |
| `PUT` | `/api/config` \* | Update ground station coordinates, RF defaults, `esp32_ip`, offsets, and `backlash_deg` |
| `POST` | `/api/system/reset-logs` \*\* | Clear historical telemetry/event tables (keeps config & cached TLEs) |

## Satellites & Orbital Prediction

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/satellites` | Curated & cached LEO satellite catalog |
| `GET` | `/api/satellite/{norad_id}` | Real-time Skyfield Az/El/Range/Subpoint, Doppler shift, and FSPL (`record`, `force_refresh`) |
| `GET` | `/api/satellite/{norad_id}/track` | Past & future orbital ground-track subpoints and coverage footprint radius |
| `GET` | `/api/passes/{norad_id}` | Upcoming visibility passes (`hours`, `min_el`, `force_refresh`) |
| `GET` | `/api/passes/{norad_id}/next-timeline` | Sampled Az/El/Doppler/FSPL frames for next pass Time-Lapse (`step_seconds`) |
| `GET` | `/api/passes/{norad_id}/weather-schedule` | Pre-AOS weather-scored pass schedule (`GREEN`/`AMBER`/`RED`) with backup handoff alerts |
| `GET` | `/api/constellation` | Multi-satellite constellation positions, short tracks, and overlapping pass conflicts |

## Tracking & Antenna Hardware Control

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/tracking/state` | Current active satellite, autonomous tracking daemon state, and tick counter |
| `POST` | `/api/satellite/active` | Set active `norad_id` tracked by Mission Control and daemon |
| `POST` | `/api/tracking/start` \* | Start autonomous backend tracking daemon for `norad_id` (blocked below horizon) |
| `POST` | `/api/tracking/stop` \* | Stop autonomous backend tracking daemon |
| `POST` | `/api/antenna/move` \* | Map sky angles to safe servo range (`Az 10–170°`, `El 15–100°`) & command ESP32 |
| `GET` | `/api/antenna/status` | Live ESP32 telemetry (or honest `DISCONNECTED` state) and calibration metadata |
| `GET` | `/api/antenna/history` | Recent motor command & measured pointing error history (`limit`) |
| `POST` | `/api/antenna/calibrate` \* | Save Az/El offsets, `backlash_deg`, and `limit_switches_verified` |
| `POST` | `/api/antenna/emergency-stop` \* | Disable auto-tracking safety interlock and halt tracking |

## Hardware Telemetry Sensors (IMU & SDR)

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/hardware/imu-telemetry` \* | Ingest MPU-6050 IMU orientation (`az_deg`, `el_deg`, pitch/roll/yaw, `temp_c`) |
| `POST` | `/api/hardware/sdr-telemetry` \* | Ingest RTL-SDR RF telemetry (`frequency_mhz`, `snr_db`, `rssi_dbm`, `doppler_measured_khz`) |
| `GET` | `/api/hardware/sensors` | Latest IMU & SDR readings with freshness status and derived SDR link quality |

## Weather & Tropospheric Propagation

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/weather/analyze` | Compute ITU-R P.618-13 / P.838-3 rain attenuation & risk level |
| `GET` | `/api/weather/live` | Fetch real-time station precipitation & weather from Open-Meteo |
| `GET` | `/api/weather/forecast` | Multi-hour Open-Meteo forecast annotated with ITU-R P.618 fade, pass risks & RainViewer radar |
| `GET` | `/api/weather/latest` | Latest persisted `WeatherEventRecord` |

## Fault Diagnosis, AI & Operations Audit

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/diagnosis/run` | Execute deterministic fault diagnosis (couples to SQLite weather & fresh IMU/SDR in live mode) |
| `POST` | `/api/diagnosis/{fault_id}/acknowledge` | Acknowledge fault alert and record resolution timestamp |
| `GET` | `/api/diagnosis/history` | Recent fault diagnosis events (`limit`) |
| `GET` | `/api/ai/predictive-maintenance` | Fit scikit-learn `IsolationForest` & compute pointing drift slope (`min 5 samples`) |
| `GET` | `/api/events` | Filtered system operations audit log (`event_type`, `severity`, `limit`) |
| `GET` | `/api/events/export` | Downloadable CSV export of system operations events |
| `POST` | `/api/alerts/test` \* | Dispatch a test `MISSION_ALERT` event and webhook check |
| `POST` | `/api/alerts/evaluate-pre-aos` \* | Evaluate upcoming passes & drift anomalies and dispatch Pre-AOS webhook alerts |
| `GET` | `/api/reports/summary` | Aggregate counts, average/max rain attenuation, and fault/event breakdowns |
| `GET` | `/api/reports/sla-scorecard` | Auditable link availability %, MTBF, MTTR, 0–100 Station Readiness Score & post-mortems |
| `GET` | `/api/reports/roi` | Pass-Loss ROI & Cost-Savings Calculator grounded in persisted telemetry |
| `GET` | `/api/reports/export/{table_name}` | Downloadable CSV for `observations`, `weather`, `faults`, or `sla-postmortem` |

## Multi-Station Fleet Orchestration

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/fleet` | List registered ground stations |
| `POST` | `/api/fleet` \* | Register a new ground station (`code`, `name`, `role`, coordinates, RF defaults) |
| `DELETE` | `/api/fleet/{station_id}` \* | Remove a non-active ground station |
| `POST` | `/api/fleet/{station_id}/activate` \* | Execute station handoff and sync active station configuration |
| `GET` | `/api/fleet/network-status` | Evaluate live satellite visibility, rain fade, hardware status & handoff score across all stations |
| `POST` | `/api/fleet/auto-failover` \* | Evaluate or execute Automated Rain-Fade Failover Policy to optimal backup station |
| `PUT` | `/api/fleet/{station_id}/marketplace` \* | List/unlist a ground station on the Idle-Dish Sharing Marketplace |
| `GET` | `/api/marketplace/stations` | List stations opted into Idle-Dish Sharing Marketplace |
| `GET` | `/api/marketplace/bookings` | List pass slot bookings and GMV / 12% platform fee totals |
| `POST` | `/api/marketplace/bookings` \* | Book an idle backup pass window on a marketplace-listed station |

## Real-Time Streaming

| Protocol | Endpoint | Description |
| --- | --- | --- |
| `WS` | `/ws/telemetry` | Streams live tracking state, satellite position, and IMU/SDR sensor snapshots every 2s |
