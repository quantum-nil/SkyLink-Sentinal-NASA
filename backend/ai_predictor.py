from typing import Dict, Any
import numpy as np
from sklearn.ensemble import IsolationForest
from sqlalchemy.orm import Session

from database import FaultEventRecord, MotorEventRecord, WeatherEventRecord, utc_now_iso


def run_predictive_maintenance(db: Session) -> Dict[str, Any]:
    """
    Train scikit-learn IsolationForest on recorded SQLite fault & weather telemetry.
    Honestly reports INSUFFICIENT_DATA when fewer than 5 samples exist (never fabricates).
    """
    faults = db.query(FaultEventRecord).order_by(FaultEventRecord.id.asc()).all()
    motors = db.query(MotorEventRecord).order_by(MotorEventRecord.id.asc()).all()
    weathers = db.query(WeatherEventRecord).order_by(WeatherEventRecord.id.asc()).all()

    sev_map = {"OK": 0.0, "INFO": 0.1, "LOW": 0.25, "WARNING": 0.5, "MEDIUM": 0.6, "HIGH": 0.85, "CRITICAL": 1.0}

    features = []
    pointing_series = []
    for f in faults:
        pe = float(f.pointing_error_deg) if f.pointing_error_deg is not None else 0.0
        sev = sev_map.get((f.severity or "OK").upper(), 0.3)
        wx_flag = 1.0 if (f.weather_risk or "").upper() == "HIGH" else 0.0
        features.append([pe, sev, wx_flag])
        if f.pointing_error_deg is not None:
            pointing_series.append(pe)

    # Also include motor pointing errors when measured_az exists
    for m in motors:
        if m.measured_az is not None:
            diff = abs((m.commanded_az - m.measured_az) % 360.0)
            pe = min(diff, 360.0 - diff)
            features.append([pe, 0.2 if pe > 5.0 else 0.0, 0.0])
            pointing_series.append(pe)

    sample_count = len(features)
    if sample_count < 5:
        return {
            "status": "INSUFFICIENT_DATA",
            "model": "scikit-learn IsolationForest",
            "samples_count": sample_count,
            "samples_required": 5,
            "anomaly_count": 0,
            "latest_anomaly_score": None,
            "pointing_drift_deg_per_event": None,
            "maintenance_recommendation": (
                f"Need {5 - sample_count} more recorded fault or sensor telemetry samples to fit IsolationForest."
            ),
            "timestamp": utc_now_iso(),
        }

    X = np.array(features, dtype=float)
    clf = IsolationForest(contamination=0.2, random_state=42)
    preds = clf.fit_predict(X)
    scores = clf.decision_function(X)

    anomaly_count = int(np.sum(preds == -1))
    latest_score = round(float(scores[-1]), 4)
    latest_is_anomaly = bool(preds[-1] == -1)

    drift_slope = None
    if len(pointing_series) >= 3:
        x_idx = np.arange(len(pointing_series), dtype=float)
        slope, _ = np.polyfit(x_idx, np.array(pointing_series, dtype=float), 1)
        drift_slope = round(float(slope), 4)

    if latest_is_anomaly or (drift_slope is not None and drift_slope > 0.5):
        rec = (
            "Elevated anomaly score or positive pointing drift detected — "
            "schedule mechanical backlash inspection and servo recalibration before next pass."
        )
    elif anomaly_count > 0:
        rec = f"{anomaly_count} historical anomalies detected across {sample_count} samples; monitor servo stability."
    else:
        rec = "Telemetry pattern nominal; no predictive maintenance intervention required."

    return {
        "status": "TRAINED",
        "model": "scikit-learn IsolationForest",
        "samples_count": sample_count,
        "samples_required": 5,
        "weather_samples_count": len(weathers),
        "anomaly_count": anomaly_count,
        "latest_anomaly_score": latest_score,
        "latest_is_anomaly": latest_is_anomaly,
        "pointing_drift_deg_per_event": drift_slope,
        "maintenance_recommendation": rec,
        "timestamp": utc_now_iso(),
    }
