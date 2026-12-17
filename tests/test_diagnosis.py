import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from diagnosis import diagnose_link


def test_waiting_for_telemetry_when_disconnected():
    res = diagnose_link(target_az=120.0, actual_az=None, actuator_status="DISCONNECTED", is_test_injection=False)
    assert res["cause"] == "WAITING_FOR_TELEMETRY"


def test_normal_operation():
    res = diagnose_link(
        target_az=120.0,
        actual_az=121.5,
        target_el=45.0,
        actual_el=44.5,
        weather_risk="LOW",
        attenuation_db=0.4,
        actuator_status="OK",
        link_quality="HIGH",
        is_test_injection=True,
    )
    assert res["cause"] == "NORMAL"
    assert res["severity"] == "OK"


def test_pointing_error_detected():
    res = diagnose_link(
        target_az=120.0,
        actual_az=132.0,
        weather_risk="LOW",
        attenuation_db=0.5,
        actuator_status="OK",
        link_quality="LOW",
        is_test_injection=True,
    )
    assert res["cause"] == "POINTING_ERROR"
    assert res["severity"] == "HIGH"


def test_weather_attenuation_detected():
    res = diagnose_link(
        target_az=120.0,
        actual_az=120.2,
        weather_risk="HIGH",
        attenuation_db=14.2,
        actuator_status="OK",
        link_quality="LOW",
        is_test_injection=True,
    )
    assert res["cause"] == "WEATHER_ATTENUATION"
    assert res["severity"] == "HIGH"


def test_actuator_fault_detected():
    res = diagnose_link(
        target_az=120.0,
        actual_az=90.0,
        weather_risk="LOW",
        actuator_status="FAULT",
        link_quality="LOW",
        is_test_injection=True,
    )
    assert res["cause"] == "ACTUATOR_FAULT"
    assert res["severity"] == "CRITICAL"


def test_combined_fault_avoids_false_certainty():
    res = diagnose_link(
        target_az=120.0,
        actual_az=135.0,
        weather_risk="HIGH",
        attenuation_db=12.0,
        actuator_status="OK",
        link_quality="LOW",
        is_test_injection=True,
    )
    assert res["cause"] == "COMBINED_FAULT"
    assert res["severity"] == "CRITICAL"


def test_azimuth_wraparound_shortest_angular_difference():
    res = diagnose_link(
        target_az=359.0,
        actual_az=1.0,
        target_el=45.0,
        actual_el=45.0,
        weather_risk="LOW",
        attenuation_db=0.2,
        actuator_status="OK",
        link_quality="HIGH",
        is_test_injection=True,
    )
    assert res["evaluated_inputs"]["az_error_deg"] == 2.0
    assert res["cause"] == "NORMAL"


def test_unknown_cause_when_link_low_without_pointing_or_weather_fault():
    res = diagnose_link(
        target_az=180.0,
        actual_az=180.5,
        weather_risk="LOW",
        attenuation_db=0.5,
        actuator_status="OK",
        link_quality="LOW",
        is_test_injection=True,
    )
    assert res["cause"] == "UNKNOWN"
    assert res["severity"] == "MEDIUM"


def test_high_attenuation_db_triggers_weather_fault_without_risk_label():
    res = diagnose_link(
        target_az=180.0,
        actual_az=180.2,
        weather_risk=None,
        attenuation_db=11.5,
        actuator_status="OK",
        link_quality="LOW",
        is_test_injection=True,
    )
    assert res["cause"] == "WEATHER_ATTENUATION"
