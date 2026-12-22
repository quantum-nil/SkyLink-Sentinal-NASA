"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  AlertOctagon,
  Play,
  Check,
  FlaskConical,
  BrainCircuit,
  Radio,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { api, DiagnosisResult, PredictiveMaintenanceResponse } from "@/lib/api";

const AnomalyLandscape3D = dynamic(
  () => import("@/components/AnomalyLandscape3D").then((m) => m.AnomalyLandscape3D),
  { ssr: false }
);

interface FaultHistoryItem {
  id: number;
  timestamp: string;
  cause: string;
  severity: string;
  explanation: string;
  recommendation: string;
  pointing_error_deg: number | null;
  weather_risk: string | null;
  actuator_status: string | null;
  link_quality: string | null;
  acknowledged: boolean;
  data_source: string;
  is_simulated: boolean;
}

export default function FaultIntelligencePage() {
  const [current, setCurrent] = useState<DiagnosisResult | null>(null);
  const [history, setHistory] = useState<FaultHistoryItem[]>([]);
  const [coupledWeather, setCoupledWeather] = useState<{
    risk: string;
    attenuation_db: number | null;
    timestamp: string;
  } | null>(null);
  const [aiStatus, setAiStatus] = useState<PredictiveMaintenanceResponse | null>(null);
  const [sensors, setSensors] = useState<{
    imu: Record<string, unknown>;
    sdr: Record<string, unknown>;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [timelineMode, setTimelineMode] = useState<"2D" | "3D">("3D");
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const [res, ai, sen] = await Promise.all([
        api.getDiagnosisHistory(30),
        api.getPredictiveMaintenance(),
        api.getHardwareSensors(),
      ]);
      setHistory(res.faults);
      setAiStatus(ai);
      setSensors(sen);
    } catch {
      // ignore initial empty state
    }
  }, []);

  const runLiveDiagnosis = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ant, latestWx, sen] = await Promise.all([
        api.getAntennaStatus(),
        api.getLatestWeather(),
        api.getHardwareSensors().catch(() => null),
      ]);
      if (latestWx.available && latestWx.latest) {
        setCoupledWeather({
          risk: latestWx.latest.risk,
          attenuation_db: latestWx.latest.attenuation_db,
          timestamp: latestWx.latest.timestamp,
        });
      } else {
        setCoupledWeather(null);
      }

      const actuatorStatus = !ant.connected
        ? "DISCONNECTED"
        : ant.motor_az_status === "FAULT" || ant.motor_el_status === "FAULT"
        ? "FAULT"
        : "OK";

      const imuFresh = Boolean(sen?.imu?.fresh);
      const imuAz = imuFresh && typeof sen?.imu?.az_deg === "number" ? sen.imu.az_deg : null;
      const imuEl = imuFresh && typeof sen?.imu?.el_deg === "number" ? sen.imu.el_deg : null;
      const sdrFresh = Boolean(sen?.sdr?.fresh);
      const sdrQuality =
        sdrFresh && typeof sen?.sdr?.derived_link_quality === "string"
          ? sen.sdr.derived_link_quality
          : null;

      const diag = await api.runDiagnosis({
        target_az: ant.commanded_az,
        actual_az: ant.measured_az ?? imuAz,
        target_el: ant.commanded_el,
        actual_el: ant.measured_el ?? imuEl,
        actuator_status: actuatorStatus,
        weather_risk: latestWx.latest?.risk ?? null,
        attenuation_db: latestWx.latest?.attenuation_db ?? null,
        link_quality: sdrQuality ?? (ant.connected ? "HIGH" : "UNKNOWN"),
        is_test_injection: false,
      });
      setCurrent(diag);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run diagnosis");
    } finally {
      setLoading(false);
    }
  }, [loadHistory]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void runLiveDiagnosis();
    });
    return () => {
      cancelled = true;
    };
  }, [runLiveDiagnosis]);

  const runTestScenario = async (
    scenario: "NORMAL" | "POINTING_ERROR" | "WEATHER_ATTENUATION" | "ACTUATOR_FAULT"
  ) => {
    setLoading(true);
    setError(null);
    try {
      const payloads = {
        NORMAL: {
          target_az: 140,
          actual_az: 141.2,
          target_el: 42,
          actual_el: 41.5,
          weather_risk: "LOW",
          attenuation_db: 0.4,
          actuator_status: "OK",
          link_quality: "HIGH",
          is_test_injection: true,
          scenario_name: "Scenario 1: Normal Pass",
        },
        POINTING_ERROR: {
          target_az: 140,
          actual_az: 152.5,
          target_el: 42,
          actual_el: 41.8,
          weather_risk: "LOW",
          attenuation_db: 0.4,
          actuator_status: "OK",
          link_quality: "LOW",
          is_test_injection: true,
          scenario_name: "Scenario 2: Pointing Error",
        },
        WEATHER_ATTENUATION: {
          target_az: 140,
          actual_az: 140.4,
          target_el: 42,
          actual_el: 42.1,
          weather_risk: "HIGH",
          attenuation_db: 14.8,
          actuator_status: "OK",
          link_quality: "LOW",
          is_test_injection: true,
          scenario_name: "Scenario 3: Heavy Rain Fade",
        },
        ACTUATOR_FAULT: {
          target_az: 140,
          actual_az: 90,
          target_el: 42,
          actual_el: 20,
          weather_risk: "LOW",
          attenuation_db: 0.3,
          actuator_status: "FAULT",
          link_quality: "LOW",
          is_test_injection: true,
          scenario_name: "Scenario 4: Actuator Fault",
        },
      };
      const res = await api.runDiagnosis(payloads[scenario]);
      setCurrent(res);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test scenario failed");
    } finally {
      setLoading(false);
    }
  };

  const handleAcknowledge = async (id: number) => {
    setError(null);
    try {
      await api.acknowledgeFault(id);
      if (current?.id === id) {
        setCurrent({ ...current, acknowledged: true });
      }
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to acknowledge fault");
    }
  };

  const chartData = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const f of history) {
      counts[f.cause] = (counts[f.cause] || 0) + 1;
    }
    return Object.entries(counts).map(([cause, count]) => ({ cause, count }));
  }, [history]);

  const anomalyTimeline = useMemo(() => {
    const sevScore: Record<string, number> = {
      OK: 0,
      INFO: 0,
      LOW: 25,
      WARNING: 50,
      MEDIUM: 60,
      HIGH: 80,
      CRITICAL: 100,
    };
    return [...history].reverse().map((f) => ({
      time: f.timestamp.slice(11, 19),
      cause: f.cause,
      severity: f.severity,
      severityScore: sevScore[f.severity.toUpperCase()] ?? 40,
      pointingError: f.pointing_error_deg ?? 0,
      isAnomaly: f.cause !== "NORMAL",
    }));
  }, [history]);

  const severityStyle =
    current?.severity === "CRITICAL"
      ? "border-rose-500/50 bg-rose-500/10 text-rose-200"
      : current?.severity === "HIGH" || current?.severity === "WARNING"
      ? "border-amber-500/50 bg-amber-500/10 text-amber-200"
      : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <ShieldAlert className="h-6 w-6 text-[#B8860B]" aria-hidden="true" />
            Fault Intelligence
          </h1>
          <p className="text-sm text-slate-400">
            Root-cause classification: Pointing Error vs Tropospheric Rain Fade vs Actuator Fault
          </p>
        </div>

        <button
          type="button"
          onClick={runLiveDiagnosis}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg bg-[#8F00FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B8860B] disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          Run Live Telemetry Diagnosis
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="liquid-glass-tile px-4 py-2.5 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong className="text-[#B8860B]">Coupled Weather Source (SQLite):</strong>{" "}
          {coupledWeather
            ? `Risk ${coupledWeather.risk} • Attenuation ${
                coupledWeather.attenuation_db !== null
                  ? `${coupledWeather.attenuation_db.toFixed(2)} dB`
                  : "N/A"
              } (${coupledWeather.timestamp.slice(0, 19)}Z)`
            : "No weather analysis recorded yet (run Weather Intelligence first)"}
        </span>
      </div>

      {/* Current Diagnosis Card */}
      {current && (
        <section className={`liquid-glass rounded-xl border p-6 space-y-4 ${severityStyle}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {current.severity === "OK" ? (
                  <CheckCircle2 className="h-6 w-6 text-emerald-400" aria-hidden="true" />
                ) : current.severity === "CRITICAL" ? (
                  <AlertOctagon className="h-6 w-6 text-rose-400" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-6 w-6 text-amber-400" aria-hidden="true" />
                )}
                <h2 className="text-xl font-bold text-white">{current.cause}</h2>
                <span className="rounded-full bg-black/30 px-3 py-0.5 text-xs font-bold uppercase">
                  Severity: {current.severity}
                </span>
                {current.is_simulated && (
                  <span className="rounded-full bg-purple-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-purple-200">
                    TEST INJECTION
                  </span>
                )}
              </div>
              <p className="text-sm">{current.explanation}</p>
            </div>

            <div className="flex items-center gap-2">
              {current.id && !current.acknowledged && (
                <button
                  type="button"
                  onClick={() => handleAcknowledge(current.id!)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Acknowledge
                </button>
              )}
              {current.severity === "CRITICAL" && (
                <button
                  type="button"
                  onClick={() => api.emergencyStop()}
                  className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-500"
                >
                  Disable Auto-Tracking
                </button>
              )}
            </div>
          </div>

          <div className="rounded-lg bg-black/25 p-3.5 text-xs">
            <span className="font-semibold uppercase tracking-wide text-slate-300">
              Recommended Response:{" "}
            </span>
            <span className="text-white">{current.recommendation}</span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
            <div className="rounded-md bg-black/25 p-2.5">
              <div className="text-slate-400">Pointing Error</div>
              <div className="font-mono text-sm text-white">
                {current.evaluated_inputs.pointing_error_deg !== null &&
                current.evaluated_inputs.pointing_error_deg !== undefined
                  ? `${current.evaluated_inputs.pointing_error_deg}°`
                  : "N/A"}
              </div>
            </div>
            <div className="rounded-md bg-black/25 p-2.5">
              <div className="text-slate-400">Weather Risk</div>
              <div className="font-mono text-sm text-white">
                {String(current.evaluated_inputs.weather_risk ?? "N/A")}
              </div>
            </div>
            <div className="rounded-md bg-black/25 p-2.5">
              <div className="text-slate-400">Attenuation</div>
              <div className="font-mono text-sm text-white">
                {current.evaluated_inputs.attenuation_db !== null &&
                current.evaluated_inputs.attenuation_db !== undefined
                  ? `${current.evaluated_inputs.attenuation_db} dB`
                  : "N/A"}
              </div>
            </div>
            <div className="rounded-md bg-black/25 p-2.5">
              <div className="text-slate-400">Actuator Status</div>
              <div className="font-mono text-sm text-white">
                {String(current.evaluated_inputs.actuator_status ?? "N/A")}
              </div>
            </div>
            <div className="rounded-md bg-black/25 p-2.5">
              <div className="text-slate-400">Data Source</div>
              <div className="font-mono text-xs text-white truncate">{current.data_source}</div>
            </div>
          </div>
        </section>
      )}

      {/* Scenario Verification + Distribution Chart */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl liquid-glass p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-purple-400" aria-hidden="true" />
              Fault Engine Verification (Test Scenarios)
            </h2>
            <span className="text-[11px] rounded bg-purple-500/20 px-2 py-0.5 text-purple-300">
              Labeled as TEST_INJECTION
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Verify the 4 competition scenarios while hardware sensors are disconnected. Every test
            run is explicitly tagged <code className="text-purple-300">is_simulated: true</code> in SQLite.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => runTestScenario("NORMAL")}
              className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-left text-xs hover:bg-emerald-500/20"
            >
              <div className="font-semibold text-emerald-300">1. Normal Pass</div>
              <div className="text-slate-400 mt-0.5">Aligned, clear sky, OK</div>
            </button>
            <button
              type="button"
              onClick={() => runTestScenario("POINTING_ERROR")}
              className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-left text-xs hover:bg-amber-500/20"
            >
              <div className="font-semibold text-amber-300">2. Pointing Error</div>
              <div className="text-slate-400 mt-0.5">+12.5° azimuth offset</div>
            </button>
            <button
              type="button"
              onClick={() => runTestScenario("WEATHER_ATTENUATION")}
              className="rounded-lg border border-[#B8860B]/30 bg-[#000370]/40 p-3 text-left text-xs hover:bg-[#8F00FF]/30"
            >
              <div className="font-semibold text-[#B8860B]">3. Heavy Rain Fade</div>
              <div className="text-slate-400 mt-0.5">Aligned, 14.8 dB fade</div>
            </button>
            <button
              type="button"
              onClick={() => runTestScenario("ACTUATOR_FAULT")}
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-left text-xs hover:bg-rose-500/20"
            >
              <div className="font-semibold text-rose-300">4. Actuator Fault</div>
              <div className="text-slate-400 mt-0.5">Servo stalled / FAULT</div>
            </button>
          </div>
        </section>

        <section className="rounded-xl liquid-glass p-5">
          <h2 className="text-base font-semibold text-white mb-4">
            Diagnosed Faults by Cause
          </h2>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#000370" />
                <XAxis dataKey="cause" stroke="#94a3b8" fontSize={10} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip
                  cursor={false}
                  contentStyle={{
                    backgroundColor: "rgba(0, 0, 0, 0.9)",
                    borderColor: "rgba(184, 134, 11, 0.55)",
                    color: "#f8fafc",
                  }}
                />
                <Bar
                  dataKey="count"
                  name="Events"
                  fill="#8F00FF"
                  radius={[4, 4, 0, 0]}
                  activeBar={{
                    stroke: "#B8860B",
                    strokeWidth: 2,
                    style: { filter: "drop-shadow(0 0 10px rgba(184, 134, 11, 0.85)) drop-shadow(0 0 4px rgba(255, 255, 255, 0.35))" },
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Anomaly Detection Marker Timeline (2D / 3D Toggle) */}
      <section className="rounded-xl liquid-glass p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-base font-semibold text-white">
            Anomaly Detection Timeline (Severity &amp; Pointing Error)
          </h2>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400 hidden sm:inline">
              Red pillars/markers highlight detected faults
            </span>
            <div className="inline-flex rounded-full border border-white/15 bg-black/30 p-0.5 text-[11px]">
              {(["2D", "3D"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setTimelineMode(m)}
                  className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                    timelineMode === m
                      ? "bg-[#8F00FF] text-white"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>
        {anomalyTimeline.length === 0 ? (
          <div className="liquid-glass-tile p-6 text-center text-sm text-slate-400">
            Run a diagnosis or test scenario to visualize anomaly markers over time.
          </div>
        ) : timelineMode === "3D" ? (
          <AnomalyLandscape3D
            items={anomalyTimeline.map((a) => ({
              label: a.time,
              value: Math.max(10, a.severityScore),
              isAnomaly: a.isAnomaly,
            }))}
            maxVal={100}
            legendText="X: Diagnosis Run • Y: Severity Score • Red: Anomaly"
          />
        ) : (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={anomalyTimeline}>
                <CartesianGrid strokeDasharray="3 3" stroke="#000370" />
                <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} domain={[0, 110]} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#000000",
                    borderColor: "#8F00FF",
                    color: "#f8fafc",
                  }}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="severityScore"
                  name="Anomaly Severity Score"
                  stroke="#ef4444"
                  strokeWidth={2.5}
                  dot={(props) => {
                    const { cx, cy, payload, index } = props;
                    if (cx === undefined || cy === undefined) return <g key={index} />;
                    if (payload.isAnomaly) {
                      return (
                        <g key={`anom-${index}`}>
                          <circle cx={cx} cy={cy} r={10} fill="#ef4444" fillOpacity={0.22} />
                          <circle cx={cx} cy={cy} r={5} fill="#ef4444" stroke="#ffffff" strokeWidth={1.5} />
                        </g>
                      );
                    }
                    return <circle key={`ok-${index}`} cx={cx} cy={cy} r={3.5} fill="#B8860B" />;
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="pointingError"
                  name="Pointing Error (°)"
                  stroke="#B8860B"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* AI Predictive Maintenance & IMU/SDR Sensor Ingestion */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl liquid-glass p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <BrainCircuit className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
              AI Predictive Maintenance (scikit-learn)
            </h2>
            <span className="rounded-full bg-[#000370]/60 px-2.5 py-0.5 text-[11px] font-mono text-[#B8860B]">
              {aiStatus?.status ?? "LOADING"}
            </span>
          </div>
          {aiStatus && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="liquid-glass-tile p-3">
                  <div className="text-slate-400">Training Samples</div>
                  <div className="font-mono text-base font-bold text-white">
                    {aiStatus.samples_count} / {aiStatus.samples_required}+
                  </div>
                </div>
                <div className="liquid-glass-tile p-3">
                  <div className="text-slate-400">Anomalies Flagged</div>
                  <div className="font-mono text-base font-bold text-amber-300">
                    {aiStatus.anomaly_count}
                  </div>
                </div>
                <div className="liquid-glass-tile p-3">
                  <div className="text-slate-400">Pointing Drift</div>
                  <div className="font-mono text-base font-bold text-[#B8860B]">
                    {aiStatus.pointing_drift_deg_per_event !== null
                      ? `${aiStatus.pointing_drift_deg_per_event}°/evt`
                      : "N/A"}
                  </div>
                </div>
              </div>
              <div className="liquid-glass-tile p-3 text-slate-200">
                <strong className="text-[#B8860B]">Recommendation: </strong>
                {aiStatus.maintenance_recommendation}
              </div>
            </div>
          )}
        </section>

        <section className="rounded-xl liquid-glass p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Radio className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
              Hardware Add-On Sensors (IMU &amp; RTL-SDR)
            </h2>
            <span className="text-[11px] text-slate-400">Post-Prototype Endpoints Ready</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            <div className="liquid-glass-tile p-3.5 space-y-1">
              <div className="font-semibold text-white">MPU-6050 IMU Orientation</div>
              <div className="font-mono text-[#B8860B]">
                {sensors?.imu?.az_deg !== undefined
                  ? `Az ${sensors.imu.az_deg}° • El ${sensors.imu.el_deg}°`
                  : String(sensors?.imu?.status ?? "WAITING_FOR_SENSOR")}
              </div>
              <div className="text-[11px] text-slate-400">POST /api/hardware/imu-telemetry</div>
            </div>
            <div className="liquid-glass-tile p-3.5 space-y-1">
              <div className="font-semibold text-white">RTL-SDR RF Link Feed</div>
              <div className="font-mono text-[#B8860B]">
                {sensors?.sdr?.snr_db !== undefined
                  ? `SNR ${sensors.sdr.snr_db} dB • RSSI ${sensors.sdr.rssi_dbm} dBm`
                  : String(sensors?.sdr?.status ?? "WAITING_FOR_SENSOR")}
              </div>
              <div className="text-[11px] text-slate-400">POST /api/hardware/sdr-telemetry</div>
            </div>
          </div>
        </section>
      </div>

      {/* Recent Diagnosis History */}
      <section className="rounded-xl liquid-glass p-5">
        <h2 className="text-base font-semibold text-white mb-4">Diagnosis History</h2>
        {history.length === 0 ? (
          <p className="text-sm text-slate-400">No diagnosis records yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs uppercase text-slate-400">
                  <th className="py-2 pr-4">Timestamp (UTC)</th>
                  <th className="py-2 pr-4">Cause</th>
                  <th className="py-2 pr-4">Severity</th>
                  <th className="py-2 pr-4">Explanation</th>
                  <th className="py-2 pr-4">Source</th>
                  <th className="py-2">Ack</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {history.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-300">
                      {f.timestamp.slice(0, 19)}Z
                    </td>
                    <td className="py-2.5 pr-4 font-semibold text-white">{f.cause}</td>
                    <td className="py-2.5 pr-4 text-xs font-bold">{f.severity}</td>
                    <td className="py-2.5 pr-4 text-xs text-slate-300 max-w-md">{f.explanation}</td>
                    <td className="py-2.5 pr-4 text-xs font-mono text-slate-400">
                      {f.is_simulated ? "SIMULATED" : f.data_source}
                    </td>
                    <td className="py-2.5">
                      {f.acknowledged ? (
                        <span className="text-xs text-emerald-400">Acknowledged</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAcknowledge(f.id)}
                          className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800"
                        >
                          Acknowledge
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
