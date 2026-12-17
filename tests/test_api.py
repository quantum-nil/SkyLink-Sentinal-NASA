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


def test_fleet_stations_network_and_handoff():
    # 1. List initial fleet (seeded with active primary station)
    res = client.get("/api/fleet")
    assert res.status_code == 200
    initial_stations = res.json()["stations"]
    assert len(initial_stations) >= 1
    orig_active = next(s for s in initial_stations if s["is_active"])

    existing_test = next((s for s in initial_stations if s["code"] == "STN-TEST-02"), None)
    if existing_test and not existing_test["is_active"]:
        client.delete(f"/api/fleet/{existing_test['id']}")

    # 2. Register a second ground station
    create_res = client.post(
        "/api/fleet",
        json={
            "code": "STN-TEST-02",
            "name": "Bengaluru Relay Test",
            "role": "RELAY",
            "latitude": 13.0358,
            "longitude": 77.5127,
            "elevation_m": 920.0,
            "frequency_ghz": 2.2,
            "link_margin_db": 12.0,
            "esp32_ip": "",
        },
    )
    assert create_res.status_code == 200
    new_st = create_res.json()
    assert new_st["code"] == "STN-TEST-02"

    # 3. Evaluate live multi-station network status for ISS (25544)
    net_res = client.get("/api/fleet/network-status?norad_id=25544")
    assert net_res.status_code == 200
    net = net_res.json()
    assert len(net["stations"]) >= 2
    for s in net["stations"]:
        assert s["azimuth"] is not None
        assert s["elevation"] is not None
        assert s["hardware_status"] in ("CONNECTED", "DISCONNECTED", "NOT_CONFIGURED")

    # 4. Activate / Handoff to new station, then handoff back & delete test station
    act_res = client.post(f"/api/fleet/{new_st['id']}/activate")
    assert act_res.status_code == 200
    assert act_res.json()["active_station"]["id"] == new_st["id"]

    # Restore original active station before deleting test station
    restore_res = client.post(f"/api/fleet/{orig_active['id']}/activate")
    assert restore_res.status_code == 200

    del_res = client.delete(f"/api/fleet/{new_st['id']}")
    assert del_res.status_code == 200


def test_weather_aware_pass_scheduler_and_handoff_alerts():
    res = client.get("/api/passes/25544/weather-schedule?hours_ahead=24&frequency_ghz=14.2")
    assert res.status_code == 200
    data = res.json()
    assert data["norad_id"] == 25544
    assert data["frequency_ghz"] == 14.2
    assert "summary" in data
    assert data["summary"]["total"] == len(data["passes"])
    assert (
        data["summary"]["green"] + data["summary"]["amber"] + data["summary"]["red"]
        == data["summary"]["total"]
    )
    for p in data["passes"]:
        assert p["weather_score"] in ("GREEN", "AMBER", "RED")
        assert "attenuation_db" in p
        assert "advice" in p


def test_calibration_wizard_and_backlash_compensation():
    res = client.post(
        "/api/antenna/calibrate?az_offset_deg=2.5&el_offset_deg=-1.0&backlash_deg=1.5&limit_switches_verified=true"
    )
    assert res.status_code == 200
    body = res.json()
    assert body["az_offset_deg"] == 2.5
    assert body["el_offset_deg"] == -1.0
    assert body["backlash_deg"] == 1.5
    assert body["limit_switches_verified"] is True

    st = client.get("/api/antenna/status").json()
    assert st["calibration_az_offset"] == 2.5
    assert st["calibration_el_offset"] == -1.0
    assert st["backlash_deg"] == 1.5
    assert st["limit_switches_verified"] is True

    # Reset calibration back to clean defaults
    reset_res = client.post(
        "/api/antenna/calibrate?az_offset_deg=0.0&el_offset_deg=0.0&backlash_deg=0.0&limit_switches_verified=false"
    )
    assert reset_res.status_code == 200


def test_sla_scorecard_and_postmortem_export():
    sla_res = client.get("/api/reports/sla-scorecard")
    assert sla_res.status_code == 200
    sla = sla_res.json()
    assert "link_availability_pct" in sla
    assert "mtbf_minutes" in sla
    assert "mttr_minutes" in sla
    assert "root_cause_breakdown" in sla
    assert 0.0 <= sla["readiness_score"] <= 100.0
    assert sla["readiness_grade"] in ("A", "B", "C", "D")
    assert len(sla["readiness_checks"]) == 5
    assert isinstance(sla["post_mortems"], list)

    csv_res = client.get("/api/reports/export/sla-postmortem")
    assert csv_res.status_code == 200
    assert "incident_id,timestamp_utc,root_cause_category" in csv_res.text


def test_config_exposes_backlash_and_motor_event_logs_mapped_servo_el():
    cfg = client.get("/api/config").json()
    assert "backlash_deg" in cfg
    assert "limit_switches_verified" in cfg

    move_res = client.post("/api/antenna/move", json={"az": 180.0, "el": 45.0})
    assert move_res.status_code == 200
    expected_servo_el = move_res.json()["servo_el"]
    assert expected_servo_el != 45

    events = client.get("/api/events?event_type=MOTOR_MOVE&limit=5").json()["events"]
    assert len(events) >= 1
    assert events[0]["output_values"]["servo_el"] == expected_servo_el


def test_imu_and_sdr_telemetry_couple_into_motor_history_and_diagnosis():
    # Post fresh IMU & low-SNR SDR telemetry
    assert client.post("/api/hardware/imu-telemetry", json={"az_deg": 180.2, "el_deg": 45.0}).status_code == 200
    assert (
        client.post(
            "/api/hardware/sdr-telemetry",
            json={"frequency_mhz": 137.1, "snr_db": 4.2, "rssi_dbm": -98.0},
        ).status_code
        == 200
    )

    sensors = client.get("/api/hardware/sensors").json()
    assert sensors["imu"]["fresh"] is True
    assert sensors["sdr"]["fresh"] is True
    assert sensors["sdr"]["derived_link_quality"] == "LOW"

    # Motor move records fresh IMU measured angles into MotorEventRecord history
    assert client.post("/api/antenna/move", json={"az": 180.0, "el": 45.0}).status_code == 200
    hist = client.get("/api/antenna/history?limit=1").json()["history"]
    assert hist[-1]["measured_az"] == 180.2
    assert hist[-1]["measured_el"] == 45.0

    # Live diagnosis couples to fresh IMU + SDR without needing explicit link_quality/actual_az
    diag = client.post(
        "/api/diagnosis/run",
        json={
            "target_az": 180.0,
            "target_el": 45.0,
            "weather_risk": "LOW",
            "attenuation_db": 0.2,
            "actuator_status": "OK",
            "is_test_injection": False,
        },
    ).json()
    assert diag["evaluated_inputs"]["actual_az"] == 180.2
    assert diag["evaluated_inputs"]["link_quality"] == "LOW"
    assert diag["cause"] == "UNKNOWN"


def test_auth_verify_and_rbac_roles(monkeypatch):
    monkeypatch.setenv("CONTROL_API_KEY", "admin-secret-999")
    monkeypatch.setenv("OPERATOR_API_KEY", "operator-secret-111")

    # Bad key -> 401
    bad = client.post("/api/auth/verify", headers={"X-API-Key": "wrong"})
    assert bad.status_code == 401

    # Operator key -> 200 role=operator, allowed to move antenna, forbidden (403) on reset-logs
    op = client.post("/api/auth/verify", headers={"X-API-Key": "operator-secret-111"})
    assert op.status_code == 200
    assert op.json()["role"] == "operator"

    op_move = client.post(
        "/api/antenna/move",
        json={"az": 150.0, "el": 40.0},
        headers={"X-API-Key": "operator-secret-111"},
    )
    assert op_move.status_code == 200

    op_reset = client.post("/api/system/reset-logs", headers={"X-API-Key": "operator-secret-111"})
    assert op_reset.status_code == 403

    # Admin key -> 200 role=admin
    adm = client.post("/api/auth/verify", headers={"X-API-Key": "admin-secret-999"})
    assert adm.status_code == 200
    assert adm.json()["role"] == "admin"


def test_roi_calculator_uses_persisted_events():
    res = client.get(
        "/api/reports/roi?commercial_pass_cost_usd=100&data_loss_cost_usd=300&kit_capex_usd=50&projected_passes_per_month=20"
    )
    assert res.status_code == 200
    data = res.json()
    assert data["inputs"]["commercial_pass_cost_usd"] == 100.0
    assert data["annual_projected_gsaas_savings_usd"] == 24000.0
    assert data["payback_passes_needed"] > 0
    assert "recorded_counts" in data


def test_mission_alerts_and_webhook_validation():
    bad = client.put("/api/config", json={"alert_webhook_url": "ftp://invalid.local/hook"})
    assert bad.status_code == 400

    ok_cfg = client.put("/api/config", json={"alert_webhook_url": ""})
    assert ok_cfg.status_code == 200
    assert ok_cfg.json()["alert_webhook_url"] == ""

    test_alert = client.post("/api/alerts/test")
    assert test_alert.status_code == 200
    assert test_alert.json()["alert_type"] == "TEST_ALERT"
    assert test_alert.json()["webhook_configured"] is False

    pre_aos = client.post("/api/alerts/evaluate-pre-aos?norad_id=25544&hours_ahead=24&frequency_ghz=14.2")
    assert pre_aos.status_code == 200
    assert pre_aos.json()["norad_id"] == 25544
    assert isinstance(pre_aos.json()["dispatched"], list)


def test_marketplace_listing_and_pass_booking():
    stations = client.get("/api/fleet").json()["stations"]
    target = next((s for s in stations if s["code"] == "STN-MKT-01"), None)
    if not target:
        target = client.post(
            "/api/fleet",
            json={
                "code": "STN-MKT-01",
                "name": "Marketplace Relay Dish",
                "role": "RELAY",
                "latitude": 12.9716,
                "longitude": 77.5946,
                "elevation_m": 920.0,
                "frequency_ghz": 2.2,
                "link_margin_db": 12.0,
                "esp32_ip": "",
            },
        ).json()

    listed = client.put(
        f"/api/fleet/{target['id']}/marketplace",
        json={"marketplace_listed": True, "pass_rate_usd": 25.0, "supported_bands": "S/X-Band"},
    )
    assert listed.status_code == 200
    assert listed.json()["marketplace_listed"] is True

    mkt_stations = client.get("/api/marketplace/stations").json()
    assert any(s["code"] == "STN-MKT-01" for s in mkt_stations["stations"])

    booked = client.post(
        "/api/marketplace/bookings",
        json={"station_id": target["id"], "norad_id": 25544, "requester": "Pitch Demo Lab"},
    )
    assert booked.status_code == 200
    b = booked.json()
    assert b["pass_fee_usd"] == 25.0
    assert b["platform_fee_usd"] == 3.0

    bookings = client.get("/api/marketplace/bookings").json()
    assert bookings["summary"]["total_bookings"] >= 1
    assert bookings["summary"]["platform_revenue_usd"] >= 3.0

    # Clean up test station
    if not target["is_active"]:
        client.delete(f"/api/fleet/{target['id']}")


def test_automated_rain_fade_failover_policy():
    cfg_res = client.put(
        "/api/config",
        json={"auto_failover_enabled": False, "failover_attenuation_threshold_db": 6.5},
    )
    assert cfg_res.status_code == 200
    assert cfg_res.json()["auto_failover_enabled"] is False
    assert cfg_res.json()["failover_attenuation_threshold_db"] == 6.5

    fo = client.post("/api/fleet/auto-failover?norad_id=25544&execute=false")
    assert fo.status_code == 200
    body = fo.json()
    assert body["status"] in ("HOLD", "RECOMMENDED_DRY_RUN", "EXECUTED")
    assert body["threshold_db"] == 6.5


def test_saas_plans_and_tier_selection():
    plans_res = client.get("/api/plans")
    assert plans_res.status_code == 200
    data = plans_res.json()
    assert len(data["plans"]) == 3
    assert {p["id"] for p in data["plans"]} == {"COMMUNITY", "PRO", "FLEET"}

    bad = client.put("/api/config", json={"subscription_tier": "ENTERPRISE_INVALID"})
    assert bad.status_code == 400

    upd = client.put("/api/config", json={"subscription_tier": "PRO"})
    assert upd.status_code == 200
    assert upd.json()["subscription_tier"] == "PRO"

    # Restore default COMMUNITY tier
    client.put("/api/config", json={"subscription_tier": "COMMUNITY"})


def test_rbac_multi_user_login_and_audit_trail():
    import os

    admin_pw = os.getenv("DEFAULT_ADMIN_PASSWORD", "skylink-admin")
    login_res = client.post("/api/auth/login", json={"username": "admin", "password": admin_pw})
    assert login_res.status_code == 200
    admin_data = login_res.json()
    assert admin_data["role"] == "admin"
    admin_headers = {"X-API-Key": admin_data["token"]}

    # Clean up leftovers if test DB persisted
    existing = client.get("/api/users", headers=admin_headers)
    assert existing.status_code == 200
    for u in existing.json()["users"]:
        if u["username"] in ("test_viewer", "test_operator"):
            client.delete(f"/api/users/{u['id']}", headers=admin_headers)

    v_res = client.post(
        "/api/users",
        headers=admin_headers,
        json={
            "username": "test_viewer",
            "display_name": "Lab Viewer",
            "role": "VIEWER",
            "password": "viewer-pass-123",
        },
    )
    assert v_res.status_code == 200
    viewer_id = v_res.json()["id"]

    o_res = client.post(
        "/api/users",
        headers=admin_headers,
        json={
            "username": "test_operator",
            "display_name": "Lab Operator",
            "role": "OPERATOR",
            "password": "operator-pass-123",
        },
    )
    assert o_res.status_code == 200
    op_id = o_res.json()["id"]

    v_login = client.post(
        "/api/auth/login", json={"username": "test_viewer", "password": "viewer-pass-123"}
    ).json()
    o_login = client.post(
        "/api/auth/login", json={"username": "test_operator", "password": "operator-pass-123"}
    ).json()
    viewer_headers = {"X-API-Key": v_login["token"]}
    op_headers = {"X-API-Key": o_login["token"]}

    # VIEWER cannot slew or list admin user directory
    assert (
        client.post(
            "/api/antenna/move",
            headers=viewer_headers,
            json={"az": 100.0, "el": 45.0, "bypass_horizon_check": True},
        ).status_code
        == 403
    )
    assert client.get("/api/users", headers=viewer_headers).status_code == 403

    # OPERATOR cannot manage users, CAN slew and acknowledge faults with attribution
    assert client.get("/api/users", headers=op_headers).status_code == 403
    slew = client.post(
        "/api/antenna/move",
        headers=op_headers,
        json={"az": 105.0, "el": 50.0, "bypass_horizon_check": True},
    )
    assert slew.status_code == 200

    fault = client.post(
        "/api/diagnosis/run",
        json={"target_az": 120.0, "actual_az": 132.0, "actuator_status": "STALLED", "is_test_injection": True},
    ).json()
    ack = client.post(f"/api/diagnosis/{fault['id']}/acknowledge", headers=op_headers)
    assert ack.status_code == 200

    hist = client.get("/api/diagnosis/history?limit=5").json()
    acked_row = next(f for f in hist["faults"] if f["id"] == fault["id"])
    assert acked_row["acknowledged_by"] == "test_operator"

    ev_res = client.get("/api/events?actor=test_operator&limit=10").json()
    assert len(ev_res["events"]) >= 2
    assert all(e["actor_username"] == "test_operator" for e in ev_res["events"])

    csv_res = client.get("/api/events/export?actor=test_operator")
    assert csv_res.status_code == 200
    assert "actor_username" in csv_res.text
    assert "test_operator" in csv_res.text

    # Clean up created accounts
    assert client.delete(f"/api/users/{viewer_id}", headers=admin_headers).status_code == 200
    assert client.delete(f"/api/users/{op_id}", headers=admin_headers).status_code == 200


def test_sdr_bridge_eb_n0_and_spectrum_history():
    res = client.post(
        "/api/hardware/sdr-telemetry",
        headers={"X-Operator-Name": "rf_engineer"},
        json={
            "frequency_mhz": 137.5,
            "snr_db": 14.0,
            "rssi_dbm": -85.0,
            "bandwidth_khz": 36.0,
            "bitrate_kbps": 9.6,
            "doppler_measured_khz": -2.1,
            "spectrum_bins_dbm": [-101.0, -82.0, -71.5, -84.0, -100.5],
            "receiver_name": "RTL-SDR v4",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "RECORDED"
    sdr = body["sdr"]
    assert sdr["eb_n0_db"] == 19.74
    assert sdr["noise_floor_dbm"] == -99.0
    assert sdr["derived_link_quality"] == "HIGH"
    assert sdr["spectrum_bins_dbm"] == [-101.0, -82.0, -71.5, -84.0, -100.5]
    assert sdr["operator_username"] == "rf_engineer"

    hist = client.get("/api/hardware/sdr-history?limit=10")
    assert hist.status_code == 200
    assert len(hist.json()["history"]) >= 1
    assert hist.json()["history"][-1]["receiver_name"] == "RTL-SDR v4"

    sensors = client.get("/api/hardware/sensors").json()
    assert sensors["sdr"]["fresh"] is True
    assert sensors["sdr"]["eb_n0_db"] == 19.74


def test_ssojet_oidc_signup_identity_and_rbac_update(monkeypatch):
    import os

    admin_pw = os.getenv("DEFAULT_ADMIN_PASSWORD", "skylink-admin")
    admin_login = client.post("/api/auth/login", json={"username": "admin", "password": admin_pw})
    assert admin_login.status_code == 200
    admin_headers = {"X-API-Key": admin_login.json()["token"]}

    # Cleanup leftover signup test user if present
    for u in client.get("/api/users", headers=admin_headers).json()["users"]:
        if u["username"] == "ssojet_signup_user":
            client.delete(f"/api/users/{u['id']}", headers=admin_headers)

    # 1. Self-service Sign-Up
    signup_res = client.post(
        "/api/auth/signup",
        json={
            "username": "ssojet_signup_user",
            "email": "ssojet_signup_user@university.edu",
            "display_name": "SSOJet Signup User",
            "organization": "University CubeSat Lab",
            "password": "secure-password-123",
            "requested_role": "OPERATOR",
        },
    )
    assert signup_res.status_code == 200
    signup_data = signup_res.json()
    assert signup_data["authenticated"] is True
    assert signup_data["role"] == "operator"
    assert signup_data["email"] == "ssojet_signup_user@university.edu"

    # 2. Verify /api/auth/me returns full identity profile
    me_res = client.get("/api/auth/me", headers={"X-API-Key": signup_data["token"]})
    assert me_res.status_code == 200
    me = me_res.json()
    assert me["username"] == "ssojet_signup_user"
    assert me["organization"] == "University CubeSat Lab"
    assert me["auth_provider"] == "LOCAL"

    # 3. Admin updates user role & suspends/reactivates via PATCH /api/users/{id}
    patch_res = client.patch(
        f"/api/users/{me['id']}",
        headers=admin_headers,
        json={"role": "VIEWER", "is_active": False},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["role"] == "VIEWER"
    assert patch_res.json()["is_active"] is False

    # 4. SSOJet config & PKCE authorize URL generation when configured
    cfg_res = client.get("/api/auth/ssojet/config")
    assert cfg_res.status_code == 200
    assert "Okta" in cfg_res.json()["supported_idps"]

    monkeypatch.setenv("SSOJET_ISSUER", "https://demo.auth.ssojet.com")
    monkeypatch.setenv("SSOJET_CLIENT_ID", "client_demo_123")
    auth_url_res = client.get(
        "/api/auth/ssojet/authorize?login_hint=alice@org.com&code_challenge=abc123challenge"
    )
    assert auth_url_res.status_code == 200
    auth_data = auth_url_res.json()
    assert "https://demo.auth.ssojet.com/authorize?" in auth_data["authorize_url"]
    assert "code_challenge=abc123challenge" in auth_data["authorize_url"]
    assert "code_challenge_method=S256" in auth_data["authorize_url"]
    assert "login_hint=alice%40org.com" in auth_data["authorize_url"]

    # Cleanup
    del_res = client.delete(f"/api/users/{me['id']}", headers=admin_headers)
    assert del_res.status_code == 200
