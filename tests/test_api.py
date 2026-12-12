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
