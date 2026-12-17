import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from weather import calculate_weather_risk, compute_specific_attenuation


def test_zero_rain_gives_zero_attenuation():
    res = calculate_weather_risk(rain_mm_h=0.0, frequency_ghz=12.0, elevation_deg=45.0)
    assert res["attenuation_db"] == 0.0
    assert res["risk"] == "LOW"


def test_below_horizon_returns_not_visible():
    res = calculate_weather_risk(rain_mm_h=50.0, frequency_ghz=12.0, elevation_deg=-5.0)
    assert res["risk"] == "NOT_VISIBLE"
    assert res["attenuation_db"] is None


def test_heavy_rain_ku_band_high_risk():
    res = calculate_weather_risk(rain_mm_h=60.0, frequency_ghz=14.0, elevation_deg=25.0, link_margin_db=10.0)
    assert res["attenuation_db"] is not None
    assert res["attenuation_db"] > 10.0
    assert res["risk"] == "HIGH"


def test_specific_attenuation_increases_with_frequency_and_rain():
    low = compute_specific_attenuation(10.0, 2.2, 45.0)
    high = compute_specific_attenuation(10.0, 20.0, 45.0)
    assert high > low > 0.0


def test_polarization_variants_produce_valid_attenuation():
    h = calculate_weather_risk(rain_mm_h=20.0, frequency_ghz=14.0, elevation_deg=30.0, polarization="horizontal")
    v = calculate_weather_risk(rain_mm_h=20.0, frequency_ghz=14.0, elevation_deg=30.0, polarization="vertical")
    c = calculate_weather_risk(rain_mm_h=20.0, frequency_ghz=14.0, elevation_deg=30.0, polarization="circular")
    assert h["attenuation_db"] > v["attenuation_db"] > 0.0
    assert v["attenuation_db"] <= c["attenuation_db"] <= h["attenuation_db"]
