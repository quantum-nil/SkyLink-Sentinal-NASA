from typing import Optional
from database import utc_now_iso


def _angular_diff_deg(a: float, b: float) -> float:
    """Smallest signed/unsigned angular difference on a 360-degree circle."""
    diff = abs((a - b) % 360.0)
    return min(diff, 360.0 - diff)


def diagnose_link(
    target_az: Optional[float],
    actual_az: Optional[float],
    target_el: Optional[float] = None,
    actual_el: Optional[float] = None,
    weather_risk: Optional[str] = None,
    attenuation_db: Optional[float] = None,
    actuator_status: Optional[str] = None,
    link_quality: Optional[str] = None,
    pointing_threshold_deg: float = 5.0,
    is_test_injection: bool = False,
) -> dict:
    """
    Deterministic rule-based fault diagnosis engine.
    Distinguishes: ACTUATOR_FAULT, POINTING_ERROR, WEATHER_ATTENUATION,
    COMBINED_FAULT, UNKNOWN, NORMAL, and WAITING_FOR_TELEMETRY.
    """
    now_iso = utc_now_iso()
    act_status = (actuator_status or "DISCONNECTED").upper()
    wx_risk = (weather_risk or "UNKNOWN").upper()
    lq = (link_quality or "UNKNOWN").upper()

    az_err = _angular_diff_deg(target_az, actual_az) if (target_az is not None and actual_az is not None) else None
    el_err = abs(target_el - actual_el) if (target_el is not None and actual_el is not None) else None
    max_pointing_err = max(
        [e for e in (az_err, el_err) if e is not None],
        default=None,
    )

    evaluated_inputs = {
        "target_az": target_az,
        "actual_az": actual_az,
        "target_el": target_el,
        "actual_el": actual_el,
        "az_error_deg": round(az_err, 2) if az_err is not None else None,
        "el_error_deg": round(el_err, 2) if el_err is not None else None,
        "pointing_error_deg": round(max_pointing_err, 2) if max_pointing_err is not None else None,
        "weather_risk": wx_risk,
        "attenuation_db": attenuation_db,
        "actuator_status": act_status,
        "link_quality": lq,
    }

    data_source = "TEST_INJECTION" if is_test_injection else "LIVE_TELEMETRY_RULE_ENGINE"

    # 1. If hardware is disconnected and not running a test injection, wait for real sensors
    if act_status == "DISCONNECTED" and not is_test_injection:
        return {
            "cause": "WAITING_FOR_TELEMETRY",
            "severity": "WARNING",
            "explanation": (
                "ESP32 hardware controller is not connected. Waiting for real prototype sensor telemetry "
                "before hardware-dependent fault classification can run."
            ),
            "recommendation": "Connect ESP32 on the network, configure its IP in Settings, or run a Test Scenario.",
            "evaluated_inputs": evaluated_inputs,
            "timestamp": now_iso,
            "data_source": data_source,
            "is_simulated": is_test_injection,
        }

    # 2. Check individual fault conditions
    has_actuator_fault = act_status in ("FAULT", "STALLED", "LIMIT_HIT")
    has_pointing_error = max_pointing_err is not None and max_pointing_err > pointing_threshold_deg
    has_weather_fade = wx_risk == "HIGH" or (attenuation_db is not None and attenuation_db >= 10.0)

    # 3. Actuator fault takes highest safety priority
    if has_actuator_fault:
        return {
            "cause": "ACTUATOR_FAULT",
            "severity": "CRITICAL",
            "explanation": (
                f"Actuator fault detected (status: {act_status})"
                + (f" with {max_pointing_err:.1f}° pointing lag." if max_pointing_err is not None else ".")
            ),
            "recommendation": "Disable automatic tracking immediately, inspect servo power/wiring and mechanical limit switches.",
            "evaluated_inputs": evaluated_inputs,
            "timestamp": now_iso,
            "data_source": data_source,
            "is_simulated": is_test_injection,
        }

    # 4. Multiple simultaneous causes (avoid claiming single-cause certainty)
    if has_pointing_error and has_weather_fade:
        return {
            "cause": "COMBINED_FAULT",
            "severity": "CRITICAL",
            "explanation": (
                f"Both antenna misalignment ({max_pointing_err:.1f}° > {pointing_threshold_deg}°) and "
                f"severe weather attenuation ({attenuation_db or 'HIGH'} dB) are present simultaneously."
            ),
            "recommendation": "Recalibrate antenna alignment first, then monitor rain fade margin or switch to backup link.",
            "evaluated_inputs": evaluated_inputs,
            "timestamp": now_iso,
            "data_source": data_source,
            "is_simulated": is_test_injection,
        }

    # 5. Pointing error
    if has_pointing_error:
        return {
            "cause": "POINTING_ERROR",
            "severity": "HIGH",
            "explanation": (
                f"Pointing error detected: commanded vs measured angle differs by {max_pointing_err:.2f}° "
                f"(exceeds {pointing_threshold_deg:.1f}° threshold)."
            ),
            "recommendation": "Check mechanical mount alignment, verify calibration offsets, and issue safe recalibration.",
            "evaluated_inputs": evaluated_inputs,
            "timestamp": now_iso,
            "data_source": data_source,
            "is_simulated": is_test_injection,
        }

    # 6. Weather attenuation
    if has_weather_fade:
        attn_str = f"{attenuation_db:.2f} dB" if attenuation_db is not None else "HIGH risk"
        return {
            "cause": "WEATHER_ATTENUATION",
            "severity": "HIGH",
            "explanation": (
                f"Antenna alignment is within tolerance, but heavy tropospheric rain fade ({attn_str}) "
                f"is degrading the Earth-space link."
            ),
            "recommendation": "Do not adjust antenna alignment; monitor link margin and consider backup ground station diversity.",
            "evaluated_inputs": evaluated_inputs,
            "timestamp": now_iso,
            "data_source": data_source,
            "is_simulated": is_test_injection,
        }

    # 7. Unexplained link loss
    if lq == "LOW":
        return {
            "cause": "UNKNOWN",
            "severity": "MEDIUM",
            "explanation": (
                "Link quality is reported LOW, but antenna pointing and tropospheric weather attenuation are within normal bounds."
            ),
            "recommendation": "Inspect RF feed, LNA/SDR receiver, cabling, or check TLE freshness for orbital drift.",
            "evaluated_inputs": evaluated_inputs,
            "timestamp": now_iso,
            "data_source": data_source,
            "is_simulated": is_test_injection,
        }

    # 8. Normal operation
    return {
        "cause": "NORMAL",
        "severity": "OK",
        "explanation": "Antenna alignment, actuator health, and tropospheric weather conditions are all nominal.",
        "recommendation": "Continue nominal satellite tracking and periodic telemetry logging.",
        "evaluated_inputs": evaluated_inputs,
        "timestamp": now_iso,
        "data_source": data_source,
        "is_simulated": is_test_injection,
    }
