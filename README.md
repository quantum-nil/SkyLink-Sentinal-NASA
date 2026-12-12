# SkyLink Sentinel

An affordable, integrated **satellite ground station reliability platform** combining real-time LEO orbit prediction (**CelesTrak TLE + Skyfield SGP4**), **ITU-R P.618-13 / P.838-3** rain attenuation modeling, ESP32 two-axis antenna hardware monitoring, rule-based fault diagnosis, and a persistent SQLite audit log.

## Project Structure

```text
skylink-sentinel/
├── backend/          # FastAPI REST API, Skyfield engine, ITU-R P.618 model, Fault engine, SQLite
├── frontend/         # Next.js (App Router, TypeScript, Tailwind CSS, Recharts) 5-page dashboard
├── firmware/         # ESP32 Arduino firmware (skylink_esp32.ino)
├── tests/            # Pytest unit & API integration tests
├── docs/             # Architecture, hardware wiring, API contract, and demo scenarios
└── .env.example      # Environment configuration template
```

## Five Dashboard Pages

1. **Mission Control (`/`)** — Satellite selector, real-time Az/El/Range/Velocity, sky polar plot, visibility status, tracking controls, upcoming 24h passes.
2. **Weather Intelligence (`/weather`)** — Rainfall input & presets, live Open-Meteo station weather fetch, frequency/elevation/link margin inputs, ITU-R P.618 rain fade attenuation & risk badge, sensitivity curve.
3. **Hardware Monitoring (`/hardware`)** — Commanded vs measured angles, servo health, limit switches, ESP32 connection status (honestly reports waiting for sensors when disconnected), calibration offsets, manual jog & emergency stop.
4. **Fault Intelligence (`/faults`)** — Root-cause diagnosis (`NORMAL`, `POINTING_ERROR`, `WEATHER_ATTENUATION`, `ACTUATOR_FAULT`, `COMBINED_FAULT`, `UNKNOWN`, `WAITING_FOR_TELEMETRY`), evaluated inputs, acknowledgement, and clearly labeled test-scenario verification.
5. **Operations History (`/history`)** — Filterable audit trail of all passes, weather analyses, motor commands, faults, and recovery actions with downloadable CSV export.

## Quick Start

### 1. Backend (FastAPI)

```powershell
cd skylink-sentinel
.\venv\Scripts\activate
cd backend
uvicorn main:app --reload --port 8000
```

API docs: `http://127.0.0.1:8000/docs`

### 2. Frontend (Next.js)

```powershell
cd skylink-sentinel\frontend
npm run dev
```

Dashboard: `http://localhost:3000`

### 3. Run Tests

```powershell
cd skylink-sentinel
.\venv\Scripts\pytest.exe -v
```

### 4. Hardware Setup (Optional until prototype is wired)

1. Open `firmware/skylink_esp32.ino` in Arduino IDE.
2. Set `ssid` and `password`.
3. Install `ESP32Servo` library and upload to ESP32 DevKit.
4. Copy the IP printed on Serial Monitor into **Station Config** in the dashboard header (or `ESP32_IP` in `.env`).
