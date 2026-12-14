import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from fastapi.testclient import TestClient
from database import init_db
from main import app

init_db()
client = TestClient(app)


def test_root_health():
    r = client.get("/")
    assert r.status_code == 200
    data = r.json()
    assert data["service"] == "SkyLink Sentinel"
    assert data["status"] == "ONLINE"


def test_antenna_status_reports_disconnected_without_esp32():
    r = client.get("/api/antenna/status")
    assert r.status_code == 200
    data = r.json()
    assert data["connected"] is False
    assert data["measured_az"] is None
    assert data["measured_el"] is None


def test_weather_analyze_and_events_export():
    r = client.post(
        "/api/weather/analyze",
        json={"rain_mm_h": 25.0, "frequency_ghz": 12.0, "elevation_deg": 40.0, "link_margin_db": 12.0},
    )
    assert r.status_code == 200
    wx = r.json()
    assert wx["attenuation_db"] > 0

    ev = client.get("/api/events")
    assert ev.status_code == 200
    assert len(ev.json()["events"]) >= 1

    csv_resp = client.get("/api/events/export")
    assert csv_resp.status_code == 200
    assert "event_id,timestamp_utc" in csv_resp.text


def test_cross_page_active_satellite_and_weather_fault_coupling():
    # 1. Set active satellite
    sat_resp = client.post("/api/satellite/active?norad_id=25338")
    assert sat_resp.status_code == 200
    assert sat_resp.json()["active_norad_id"] == 25338
    trk = client.get("/api/tracking/state").json()
    assert trk["active_norad_id"] == 25338

    # 2. Record heavy rain weather analysis
    wx_resp = client.post(
        "/api/weather/analyze",
        json={"rain_mm_h": 65.0, "frequency_ghz": 14.0, "elevation_deg": 25.0, "link_margin_db": 10.0},
    )
    assert wx_resp.status_code == 200
    wx_data = wx_resp.json()
    assert wx_data["risk"] == "HIGH"

    latest = client.get("/api/weather/latest").json()
    assert latest["available"] is True
    assert latest["latest"]["risk"] == "HIGH"

    # 3. Run diagnosis WITHOUT specifying weather_risk -> must pull HIGH from SQLite
    diag_resp = client.post(
        "/api/diagnosis/run",
        json={"actuator_status": "OK", "target_az": 100.0, "actual_az": 100.5, "is_test_injection": False},
    )
    assert diag_resp.status_code == 200
    diag = diag_resp.json()
    assert diag["evaluated_inputs"]["weather_risk"] == "HIGH"
    assert diag["evaluated_inputs"]["attenuation_db"] == wx_data["attenuation_db"]
    assert diag["cause"] == "WEATHER_ATTENUATION"


def test_backend_tracking_daemon_lifespan_and_safety():
    with TestClient(app) as live_client:
        trk = live_client.get("/api/tracking/state").json()
        assert trk["daemon_running"] is True
        assert "daemon_tick_count" in trk

        # Trigger emergency stop -> daemon must respect auto_tracking_enabled=False
        stop_resp = live_client.post("/api/antenna/emergency-stop")
        assert stop_resp.status_code == 200
        assert stop_resp.json()["auto_tracking_enabled"] is False

        # Attempting to start tracking while safety interlock is active must return 409
        start_resp = live_client.post("/api/tracking/start?norad_id=25544")
        assert start_resp.status_code == 409

        # Restore auto_tracking_enabled for subsequent tests
        live_client.put("/api/config", json={"auto_tracking_enabled": True})


def test_antenna_history_records_motor_commands():
    r = client.post("/api/antenna/move", json={"az": 135.0, "el": 42.0})
    assert r.status_code == 200
    hist = client.get("/api/antenna/history?limit=10").json()
    assert len(hist["history"]) >= 1
    last = hist["history"][-1]
    assert last["commanded_az"] == 135.0
    assert last["commanded_el"] == 42.0


def test_weather_forecast_and_pass_risks():
    r = client.get("/api/weather/forecast?frequency_ghz=12.0&link_margin_db=12.0&hours=24")
    assert r.status_code == 200
    data = r.json()
    assert data["data_source"] == "OPEN_METEO_FORECAST"
    assert len(data["hourly"]) >= 6
    assert isinstance(data["pass_weather_risks"], list)


def test_control_endpoints_require_api_key_when_configured(monkeypatch):
    monkeypatch.setenv("CONTROL_API_KEY", "test-secret-key-123")

    # Missing key -> 401
    r_missing = client.post("/api/antenna/move", json={"az": 120.0, "el": 40.0})
    assert r_missing.status_code == 401

    r_estop_missing = client.post("/api/antenna/emergency-stop")
    assert r_estop_missing.status_code == 401

    # Wrong key -> 401
    r_wrong = client.post(
        "/api/antenna/move",
        json={"az": 120.0, "el": 40.0},
        headers={"X-API-Key": "wrong-key"},
    )
    assert r_wrong.status_code == 401

    # Valid X-API-Key -> 200
    r_ok = client.post(
        "/api/antenna/move",
        json={"az": 120.0, "el": 40.0},
        headers={"X-API-Key": "test-secret-key-123"},
    )
    assert r_ok.status_code == 200


def test_reports_summary_and_per_table_csv_exports():
    summary = client.get("/api/reports/summary")
    assert summary.status_code == 200
    assert "counts" in summary.json()

    for table in ("observations", "weather", "faults"):
        resp = client.get(f"/api/reports/export/{table}")
        assert resp.status_code == 200
        assert "timestamp_utc" in resp.text

    bad = client.get("/api/reports/export/invalid_table")
    assert bad.status_code == 400


def test_system_reset_logs_clears_and_audits():
    r = client.post("/api/system/reset-logs")
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "RESET_COMPLETE"
    events = client.get("/api/events").json()["events"]
    assert len(events) == 1
    assert events[0]["event_type"] == "RECOVERY"


def test_doppler_fspl_timelapse_constellation_ai_and_ws():
    # 1. Doppler & FSPL on satellite position
    pos = client.get("/api/satellite/25544").json()
    assert "doppler_shift_khz" in pos and pos["doppler_shift_khz"] is not None
    assert "fspl_db" in pos and pos["fspl_db"] > 100.0

    # 2. Next pass timeline for Time-Lapse
    tl = client.get("/api/passes/25544/next-timeline?step_seconds=20").json()
    assert tl["norad_id"] == 25544
    assert isinstance(tl["frames"], list)

    # 3. Constellation snapshot
    con = client.get("/api/constellation").json()
    assert len(con["satellites"]) >= 3

    # 4. IMU / SDR ingestion + Predictive Maintenance
    imu = client.post("/api/hardware/imu-telemetry", json={"az_deg": 120.5, "el_deg": 45.2})
    assert imu.status_code == 200
    sdr = client.post("/api/hardware/sdr-telemetry", json={"frequency_mhz": 137.1, "snr_db": 18.4, "rssi_dbm": -72.0})
    assert sdr.status_code == 200

    ai = client.get("/api/ai/predictive-maintenance").json()
    assert ai["model"] == "scikit-learn IsolationForest"
    assert ai["status"] in ("INSUFFICIENT_DATA", "TRAINED")

    # 5. Live WebSocket telemetry frame
    with client.websocket_connect("/ws/telemetry") as ws:
        frame = ws.receive_json()
        assert "tracking" in frame
        assert "position" in frame
