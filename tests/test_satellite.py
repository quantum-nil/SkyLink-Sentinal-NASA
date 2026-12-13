import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from database import init_db, SessionLocal
from satellite import calculate_ground_track, calculate_position, calculate_upcoming_passes


def test_real_iss_position_and_passes():
    init_db()
    db = SessionLocal()
    try:
        pos = calculate_position(db, norad_id=25544, latitude=22.5726, longitude=88.3639, elevation_m=10.0)
        assert pos["norad_id"] == 25544
        assert "ISS" in pos["satellite"].upper()
        assert 0.0 <= pos["azimuth"] <= 360.0
        assert -90.0 <= pos["elevation"] <= 90.0
        assert pos["distance_km"] > 200.0
        assert pos["data_source"] == "CELESTRAK_SKYFIELD"
        assert pos["is_simulated"] is False

        passes = calculate_upcoming_passes(db, norad_id=25544, latitude=22.5726, longitude=88.3639, hours_ahead=48)
        assert passes["norad_id"] == 25544
        assert isinstance(passes["passes"], list)

        track = calculate_ground_track(db, norad_id=25544, latitude=22.5726, longitude=88.3639, minutes_back=10, minutes_ahead=30)
        assert track["norad_id"] == 25544
        assert track["footprint_radius_deg"] > 10.0
        assert len(track["track"]) > 10
    finally:
        db.close()
