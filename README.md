# SkyLink Sentinel

> **Affordable Satellite Ground Station Reliability & Fault-Intelligence Platform**  
> *Turning low-cost ground stations into self-diagnosing, weather-aware, mission-reliable orbital gateways.*

---

## 1. Executive Summary

Every day, small satellite missions—university CubeSats, climate-monitoring nanosatellites, disaster-response relays, and independent research teams—lose valuable orbital passes and irreplaceable scientific data due to **unexplained communication degradation**. When a downlink drops, operators struggle to answer one critical question:

> **“Why is my satellite link degrading right now?”**

Is it heavy tropospheric rain fading the microwave signal? Is the antenna mount misaligned by a few degrees? Or has a motor/actuator stalled mechanically?

**SkyLink Sentinel** is a unified, low-cost **digital-twin reliability layer** designed to retrofit existing amateur, academic, and small-commercial ground stations. By combining:

1. **Real-Time LEO Orbit Prediction** (**CelesTrak TLEs + Skyfield SGP4**)
2. **Physics-Based Weather Attenuation Modeling** (**ITU-R P.618-13 / P.838-3** + live **Open-Meteo** precipitation)
3. **Closed-Loop Hardware Monitoring** (**ESP32 + Dual-Axis Pan-Tilt Controller + Limit Switches**)
4. **Deterministic Root-Cause Fault Diagnosis** (*Pointing Error vs. Rain Fade vs. Actuator Fault vs. Combined Fault*)
5. **Persistent Audit & Operations History** (**SQLite + Downloadable CSV Telemetry**)

SkyLink Sentinel delivers enterprise-grade reliability insight at a fraction of commercial Ground-Station-as-a-Service (GSaaS) costs—**without requiring expensive RF hardware changes or cloud lock-in**.

---

## 2. What We Serve to Society

Space data is no longer reserved for billion-dollar space agencies. Today, students, universities, NGOs, and emerging startups depend on Low Earth Orbit (LEO) satellites for **weather forecasting, flood and cyclone warnings, agricultural monitoring, environmental research, and remote connectivity**.

SkyLink Sentinel serves society by:

- **Democratizing Space Reliability:** Giving resource-constrained universities, student CubeSat teams, and community ground stations access to fault intelligence previously available only to large commercial operators.
- **Protecting Critical Public-Interest Data:** Preventing missed satellite passes during severe weather events—precisely when Earth observation and emergency telemetry matter most.
- **Lowering the Barrier to Aerospace Education:** Providing a safe, non-RF-transmitting, open-source hardware + software demonstrator that trains the next generation of engineers in orbital mechanics, RF propagation, embedded systems, and full-stack telemetry.
- **Enabling Smarter, Greener Infrastructure:** Instead of overbuilding massive backup dish farms blindly, operators can distinguish weather fades from mechanical faults and make informed maintenance and routing decisions.

---

## 3. Why We Serve Better Than Others

Existing solutions address **pieces** of the satellite ground-station workflow, but leave a critical gap around **integrated, affordable, weather-aware fault diagnosis**.

| Capability | SatNOGS (Open Source) | AWS Ground Station / Azure Orbital | Enterprise / Proprietary Stations | **SkyLink Sentinel** |
| :--- | :---: | :---: | :---: | :---: |
| **Pass Scheduling & Orbit Tracking** | ✅ Yes | ✅ Yes | ✅ Yes | ✅ Yes (CelesTrak + Skyfield SGP4) |
| **Weather Attenuation Modeling (ITU-R P.618)** | ❌ No | ❌ Not localized | ⚠️ Often add-on | ✅ Built-in (ITU-R P.618-13 / P.838-3 + Open-Meteo) |
| **Root-Cause Fault Diagnosis** *(Pointing vs. Rain vs. Actuator)* | ❌ No | ❌ No (infra only) | ⚠️ Costly custom | ✅ Core differentiator |
| **Affordable Retrofit for Existing Mounts** | ⚠️ DIY packet focus | ❌ Requires cloud GSaaS | ❌ Very high CapEx (\$10k+) | ✅ Designed for low-cost retrofit |
| **Transparent Real vs. Simulated Telemetry** | ⚠️ Hardware-only | 🔒 Black-box | 🔒 Proprietary | ✅ Tagged per record (`data_source`, `is_simulated`) |
| **Educational & Hackathon Accessibility** | ⚠️ Moderate | ❌ Commercial billing | ❌ Closed source | ✅ Safe, modular, open-architecture prototype |

### Our Core Differentiators
1. **Integrated “Why” Engine:** While ESA’s *SatcomWeather* research explored classifying VSAT degradations (pointing vs. rain vs. hardware), SkyLink Sentinel brings that diagnostic thinking down to a **lightweight, low-cost retrofit platform** for LEO ground stations.
2. **Safety-First Hardware Abstraction:** Safe angle clamping (`Az 10–170°`, `El 15–100°`), limit-switch interlocks, emergency stop, and honest disconnection detection (`WAITING_FOR_TELEMETRY`) ensure operators never confuse missing sensor data with healthy hardware.
3. **Zero Fabricated Data Policy:** Every satellite position, pass prediction, attenuation calculation, and audit event is backed by real orbital math, real ITU propagation equations, real weather APIs, or explicitly tagged `TEST_INJECTION` runs.

---

## 4. Business Model

> *Note: SkyLink Sentinel is currently an active hackathon/prototype MVP, not yet a commercialized product. Financial figures below are indicative target estimates grounded in our project research—not live sales data or verified supplier quotes.*

### Value Proposition
**“Preventing a single missed satellite pass or data-loss incident can pay for the entire reliability kit—without replacing your existing ground station.”**

### Target Customer Segments
1. **University Satellite Labs & CubeSat Teams:** Launch student/research satellites, often operate on tight budgets, share ground stations, and lose passes to unmonitored faults.
2. **SmallSat & NewSpace Startups:** Early-stage operators needing reliable monitoring without enterprise \$10k+ proprietary watchdogs.
3. **Amateur Radio (Ham) & Weather Satellite Communities:** Hobbyists tracking ISS, NOAA, and METEOR satellites who want polished tracking, weather risk, and diagnostics.
4. **Small-Tier Remote VSAT / Telecom Operators:** Remote sites affected by tropical rain fade that benefit from lightweight attenuation alerting.

### Revenue Streams
| Stream | Model | Indicative Target |
| :--- | :--- | :--- |
| **1. Hardware + Firmware Retrofit Kit** | One-time purchase (ESP32 controller + sensor interface + mounting guide + pre-flashed firmware) | ~₹3,000–₹5,000 (under \$100 target) |
| **2. Cloud Monitoring Subscription (SaaS)** | Freemium core (open source) + annual subscription for multi-satellite tracking, cloud logs & alerts | ~\$100 / year per station (concept) |
| **3. Educational Simulation Kits** | Classroom-ready digital twin + 2-axis pan-tilt model for aerospace & ECE departments | Institutional licensing / bundles |
| **4. Enterprise & Custom Integration** | API integration, custom SDR receivers, multi-station site-diversity dashboards & SLA support | Custom B2B contracts |

### Prototype Cost Structure (Indicative India-Sourced BOM)
- **Minimal Mock Rig:** ~₹1,500–₹3,500 (ESP32 DevKit, 2× MG90S/MG996R servos, pan-tilt bracket, limit switches, external 5–6V regulated power supply, wiring, lightweight mock dish).
- **Optional Orientation Sensor:** MPU-6050 IMU (~₹300) for real physical feedback.
- **Software Infrastructure:** Built on open-source Python, FastAPI, Skyfield, SQLite, Next.js, and public CelesTrak / Open-Meteo APIs for near-zero operating cost at pilot scale.

### Go-to-Market Strategy
1. **Campus & Hackathon Pilots:** Partner with university space clubs and student CubeSat teams for real-world pilot testing.
2. **SmallSat Conferences & Demos:** Showcase the physical pan-tilt + live diagnostic demo at events such as *IndiaSpaceCon*.
3. **Open-Source Core + Commercial Kit:** Build community trust and adoption through an open-source software core (similar to SatNOGS), monetizing through polished retrofit kits, support, and cloud reliability features.

### Customer Discovery & Validation Plan
Before scaling commercially, our first validation milestone is **5 structured interviews** with university satellite labs and SmallSat teams, asking:
1. How do you currently operate and monitor ground-station reliability?
2. Have you experienced missed contacts due to weather or pointing errors? How did you diagnose the root cause?
3. What tools do you use today to track antenna alignment and link quality?
4. Would an early alert that rain fade is about to degrade your link be valuable?
5. Would your team trust automated software to flag pointing faults—and who acts on the alert?
6. What is your realistic annual budget for reliability improvements vs. alternatives (backup sites, manual labor)?

---

## 5. Ultimate Goals & Upcoming Execution Roadmap

```text
Phase 1: Hackathon MVP (Dec 2026)     [CURRENT]
├── Real CelesTrak + Skyfield SGP4 orbital tracking & pass prediction
├── ITU-R P.618-13 / P.838-3 weather attenuation + Open-Meteo live rain
├── Deterministic Fault Diagnosis Engine & 4 verified demo scenarios
├── 5-page Liquid Glass Next.js Dashboard + SQLite Audit Log + CSV Export
└── ESP32 firmware ready for physical pan-tilt integration

Phase 2: Hardware-in-the-Loop Pilot (Q1 2027)
├── Connect live ESP32 + MPU-6050 IMU / rotary feedback sensors
├── Move tracking loop to an autonomous backend background daemon
├── Add API authentication & role-based access control for control endpoints
└── Deploy pilot kits with 3–5 university space clubs

Phase 3: Productized Retrofit Kit & RF Awareness (Q2–Q3 2027)
├── Design custom PCB enclosure with voltage/current/temperature ADC telemetry
├── Integrate SDR (Software-Defined Radio) SNR/RSSI feeds for real link quality
├── Migrate SQLite to PostgreSQL + WebSockets/MQTT for real-time fleets
└── Add multi-station Pass Planner, PDF/CSV Reports & alert notifications (Email/SMS)

Phase 4: Scalable Constellation Reliability Platform (2028+)
├── Train ML anomaly detection & predictive maintenance models on real telemetry
├── Multi-ground-station site diversity & weather-aware handover routing
├── Constellation-scale scheduling (hundreds of passes/day)
└── Regulatory compliance pathways for active licensed RF operations
```

---

## 6. Future Scopes & Opportunities for the Next Generation

SkyLink Sentinel is intentionally architected as a **launch pad for innovation**—not just a single hackathon project. Here is how future student teams, researchers, and founders can build entire careers, research papers, and businesses on top of it:

### 1. Real RF Integration via Software-Defined Radio (SDR)
- **Opportunity:** Pair SkyLink Sentinel with affordable SDR receivers (e.g., RTL-SDR, HackRF, LimeSDR) to feed **live signal-to-noise ratio (SNR), Doppler shift, and packet error rate** directly into the fault engine.
- **Impact:** Transitions the platform from weather-modeled simulation to **in-situ, verified RF health diagnostics** for real weather satellites (NOAA APT/HRPT, METEOR LRPT) and CubeSats.

### 2. AI / Machine Learning Predictive Maintenance
- **Opportunity:** As operators accumulate months of timestamped `motor_events`, `weather_events`, and `fault_events` CSV logs, the next generation can train **time-series anomaly detectors** (e.g., Isolation Forest, LSTMs, gradient-boosted regressors) using `scikit-learn` or PyTorch.
- **Impact:** Shift from *reactive diagnosis* (“a servo just stalled”) to **predictive maintenance** (“azimuth servo lag is drifting upward—service before next week’s critical pass”).

### 3. Autonomous Multi-Station Site Diversity
- **Opportunity:** Connect multiple SkyLink Sentinel stations across different cities/climates into one federated dashboard.
- **Impact:** When heavy monsoon rain hits Station A (high ITU-R P.618 attenuation), the platform can automatically recommend or route the satellite pass to Station B under clear skies—solving a real telecom and disaster-management challenge.

### 4. Constellation-Scale Ground Operations
- **Opportunity:** Extend the scheduling and fault engine to handle **multi-satellite constellations** with overlapping passes, automated priority queues, and conflict resolution.
- **Impact:** Positions student/indie founders to serve the rapidly growing NewSpace ecosystem (global ground-station market estimated around ~\$58B in 2025 per project research, growing ~8% annually).

### 5. Open-Hardware Aerospace Education Ecosystem
- **Opportunity:** Turn the pan-tilt mount, PCB, and Liquid Glass web app into a **standardized STEM laboratory kit** for high schools, engineering colleges, and space clubs worldwide.
- **Impact:** Creates a sustainable education-tech business while giving thousands of young engineers hands-on mastery of SGP4, ITU propagation physics, IoT firmware, and fault-tolerant systems.

### 6. Climate Resilience & Precision Earth Observation
- **Opportunity:** Combine long-term local rain-attenuation logs with satellite pass success rates to map micro-climate RF reliability across tropical and monsoon-prone regions.
- **Impact:** Enables researchers to design more resilient rural telecom, emergency communications, and climate-monitoring networks.

### 7. Security & Resilient Space Infrastructure
- **Opportunity:** Build authenticated telemetry pipelines, signed TLE verification, anti-spoofing checks, and zero-trust hardware control for community and institutional ground stations.
- **Impact:** Trains the next generation in **space cybersecurity**—one of the fastest-growing fields in aerospace.

---

## 7. Current Prototype Architecture & Tech Stack

```text
CelesTrak GP API (Real TLEs) ──┐
Open-Meteo API (Live Weather) ─┼─> FastAPI Backend (Python 3.12)
ESP32 Controller (Wi-Fi HTTP) ─┘     ├── satellite.py   (Skyfield + SGP4 + Doppler + FSPL)
                                      ├── weather.py     (ITU-R P.618-13 / P.838-3 + Radar)
                                      ├── diagnosis.py   (Rule Engine + Isolation Forest AI)
                                      └── database.py    (SQLite Audit & Telemetry Store)
                                                │
                                                ▼ REST JSON / CSV
                                    Next.js 16 Dashboard + Three.js 3D/WebGL
                                    Liquid Glass UI · Sansation Typography
```

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Next.js 16 (App Router, TypeScript), Tailwind CSS, Three.js / WebGL, Recharts, Lucide React |
| **Design System** | Transparent Liquid Glassmorphism (`#000000` → `#000370` → `#8F00FF` → `#B8860B` → `#FFFFFF` left-to-right gradient), Sansation Font, Floating Bottom Dock |
| **WebGL & 3D Twin** | Full-bleed GPU particle & fluid hero with 9 custom `.mp4` showcase loops, 3D Orbital Globe, 3D Hologram Pan-Tilt Antenna, 3D Sky Dome, 3D Telemetry Ribbon, 3D Weather Surface, and 3D Anomaly Landscape (with 2D/3D toggles) |
| **Backend** | FastAPI, Python 3.12, SQLAlchemy, SQLite, scikit-learn (Isolation Forest), SSOJet OIDC/PKCE SSO, Multi-User RBAC (`Viewer` / `Operator` / `Admin`), API-key control gate & autonomous tracking loop |
| **Astrodynamics** | Skyfield + SGP4 with cached CelesTrak TLEs, Doppler shift, and Free-Space Path Loss (FSPL) |
| **Propagation Model** | ITU-R P.838-3 & ITU-R P.618-13 (with ITU-R P.839-4 rain height) + Open-Meteo & live precipitation radar |
| **Hardware & RF** | ESP32 DevKit (`firmware/skylink_esp32.ino`), `ESP32Servo`, dual limit switches, MPU-6050 IMU & RTL-SDR RF spectrum / `Eb/N0` bridge |
| **Desktop & CI** | PyInstaller Windows `.exe` launcher (`desktop/launcher.py`, `desktop/build_exe.ps1`) + GitHub Release workflow |
| **Testing** | Pytest (44 backend unit & integration tests) + Node native TypeScript tests (`frontend/tests/api.test.ts`) |

### Implemented Dashboard Pages & Views
1. **Mission Control (`/`)** — Full-bleed WebGL GPU particle & fluid hero with 9 custom `.mp4` tech cards and transparent glass status bar, plus satellite selector, live Az/El/Range/Altitude/Velocity/Doppler/FSPL, 3D Orbital Globe, 2D/3D Sky Dome, 2D/3D Hologram Pan-Tilt Antenna, tracking controls, live charts, and 24h upcoming passes.
2. **Pass Planner (`/passes`)** — Weather-aware Skyfield pass scheduler scoring upcoming passes (`GREEN` / `AMBER` / `RED`) pre-AOS using Open-Meteo forecasts, ITU-R P.618 attenuation, RF band presets, and automated handoff alerts.
3. **Fleet Network (`/fleet`)** — Multi-station ground-station network console comparing live geometry, Open-Meteo rain fade, and ESP32 readiness across sites, with one-click pass handoff, Automated Rain-Fade Failover Policy (with dry-run), and Idle-Dish Sharing Marketplace listings & pass bookings.
4. **Weather Intelligence (`/weather`)** — Rainfall rate presets, live Open-Meteo fetch, live precipitation radar overlay, frequency/elevation/link-margin/polarization controls, ITU-R P.618 attenuation & risk badge, and 2D/3D attenuation sensitivity surface.
5. **Hardware Monitoring (`/hardware`)** — Commanded vs. measured position, 2D servo gauges & 3D Hologram Antenna digital twin, limit switches, honest ESP32 disconnection state (*waiting for sensors*), manual jog sliders, 3-step Closed-Loop Calibration Wizard with backlash compensation, SDR RF spectrum & `Eb/N0` bridge, and Emergency Stop.
6. **Fault Intelligence (`/faults`)** — Deterministic root-cause diagnosis + Isolation Forest anomaly scoring, 2D/3D anomaly landscape, severity, explanation, recommended action, outbound alert webhook dispatch, evaluated inputs transparency grid, acknowledgement, and `TEST_INJECTION` verification buttons for all 4 scenarios.
7. **Operations History (`/history`) & Reports (`/reports`)** — Filterable RBAC-attributed audit log (`REAL` vs. `SIMULATED` badges), SLA Uptime Scorecard (Link Availability %, MTBF, MTTR), Automated Incident Post-Mortems, Station Readiness Score & printable SLA Certificate, Pass-Loss ROI & Cost-Savings Calculator, and **downloadable CSV/PDF reports**.
8. **Station Settings (`/settings`), Help (`/help`), Identity Portal (`/login`) & SSO Callback (`/auth/callback`)** — Station coordinates, ESP32 IP, outbound alert webhooks (Discord / Slack / Email / Webhook), Pre-AOS alerting, Commercial SaaS Tier showcase, Admin User Identity & RBAC manager (role updates & suspend/reactivate), SSOJet OIDC + PKCE S256 Enterprise SSO (Okta / Microsoft Entra ID / Google Workspace / SAML 2.0), self-service Sign-Up, and Exhibition Demo mode.

---

## 8. Quick Start

```powershell
# 1. Backend (FastAPI)
cd backend
..\venv\Scripts\uvicorn.exe main:app --reload --port 8000

# 2. Frontend (Next.js)
cd frontend
npm run dev

# 3. Backend & Frontend Tests
..\venv\Scripts\pytest.exe -v
cd frontend && npm test

# 4. Windows Desktop .exe Launcher (optional)
powershell -ExecutionPolicy Bypass -File desktop\build_exe.ps1
```

- **Dashboard:** `http://localhost:3000`
- **Interactive API Docs:** `http://127.0.0.1:8000/docs`
- **Hardware Guide:** [docs/hardware.md](docs/hardware.md) · **API Contract:** [docs/API.md](docs/API.md) · **Architecture:** [docs/architecture.md](docs/architecture.md) · **Demo Scenarios:** [docs/demo-scenarios.md](docs/demo-scenarios.md)

---

## 9. Risks, Limitations & Transparency

- **No RF Transmission:** The current prototype is a safe, non-transmitting digital-twin demonstrator. Future real-RF integrations must comply with applicable national/ITU spectrum licensing.
- **Simulation vs. Real Telemetry:** Until the physical ESP32 + sensors are connected, hardware endpoints honestly return `DISCONNECTED` / `null` measured angles, and fault-verification buttons explicitly mark records `is_simulated: true`.
- **Orbital & Weather Currency:** SGP4 accuracy is typically ~1–3 km/day and degrades with stale TLEs (the UI flags TLEs older than 24h). ITU-R P.618 slant-path accuracy decreases at very low elevations (<10°) due to horizon effects.
- **Mechanical Precision:** Low-cost hobby servos (MG90S/MG996R) exhibit backlash and are intended for conceptual tracking demos, not sub-degree operational pointing.

---

## 10. References & Standards

- **CelesTrak** — Public NORAD Two-Line Element (TLE) orbital catalogs
- **Skyfield / SGP4** — Near-Earth satellite orbital propagation
- **ITU-R P.618-13 / P.838-3 / P.839-4** — Tropospheric rain attenuation prediction standards for Earth-space links
- **Open-Meteo** — Live station precipitation & weather data API
- **SatNOGS (Libre Space Foundation)** — Open-source global ground-station network inspiration
- **ESA *SatcomWeather*** — Research motivation for correlating weather data with link telemetry to classify pointing vs. rain vs. hardware faults

---

*Built with care for affordable, transparent, and resilient space access — SkyLink Sentinel.*
