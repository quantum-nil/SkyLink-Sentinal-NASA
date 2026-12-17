import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from ai_predictor import run_predictive_maintenance
from database import Base, FaultEventRecord, MotorEventRecord, utc_now_iso
from models import StationConfigUpdate


def _make_memory_db():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    return Session()


def test_predictive_maintenance_requires_minimum_samples():
    db = _make_memory_db()
    try:
        res = run_predictive_maintenance(db)
        assert res["status"] == "INSUFFICIENT_DATA"
        assert res["samples_count"] == 0
        assert res["samples_required"] == 5
    finally:
        db.close()


def test_predictive_maintenance_trains_on_telemetry_samples():
    db = _make_memory_db()
    try:
        for idx, err in enumerate([0.4, 0.8, 1.5, 3.2, 7.5, 11.2]):
            db.add(
                FaultEventRecord(
                    timestamp=utc_now_iso(),
                    cause="POINTING_ERROR" if err > 5.0 else "NORMAL",
                    severity="HIGH" if err > 5.0 else "OK",
                    explanation=f"Sample {idx}",
                    recommendation="Check servo",
                    pointing_error_deg=err,
                    weather_risk="LOW",
                    actuator_status="OK",
                    link_quality="HIGH",
                )
            )
        db.add(
            MotorEventRecord(
                timestamp=utc_now_iso(),
                commanded_az=120.0,
                commanded_el=45.0,
                measured_az=121.0,
                measured_el=44.8,
                connected=True,
                status="OK",
            )
        )
        db.commit()

        res = run_predictive_maintenance(db)
        assert res["status"] == "TRAINED"
        assert res["samples_count"] == 7
        assert res["pointing_drift_deg_per_event"] is not None
        assert res["pointing_drift_deg_per_event"] > 0.5
    finally:
        db.close()


def test_station_config_update_accepts_backlash_bounds():
    cfg = StationConfigUpdate(backlash_deg=2.5, az_offset_deg=-3.0)
    assert cfg.backlash_deg == 2.5

    with pytest.raises(ValidationError):
        StationConfigUpdate(backlash_deg=25.0)
