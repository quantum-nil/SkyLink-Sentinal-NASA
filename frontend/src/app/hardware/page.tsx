"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  Cpu,
  Wifi,
  WifiOff,
  AlertOctagon,
  Home,
  Sliders,
  CheckCircle2,
  AlertTriangle,
  Activity,
  Radio,
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { api, AntennaStatus, SdrTelemetryRecord } from "@/lib/api";
import { AzimuthPolarGauge, ElevationSemiGauge } from "@/components/ServoGauges";

const AntennaDish3D = dynamic(
  () => import("@/components/AntennaDish3D").then((m) => m.AntennaDish3D),
  { ssr: false }
);

interface HistoryPoint {
  time: string;
  commanded_az: number;
  commanded_el: number;
  measured_az: number | null;
  measured_el: number | null;
}

export default function HardwareMonitoringPage() {
  const [status, setStatus] = useState<AntennaStatus | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [jogAz, setJogAz] = useState<number>(90);
  const [jogEl, setJogEl] = useState<number>(45);
  const [azOffset, setAzOffset] = useState<number>(0);
  const [elOffset, setElOffset] = useState<number>(0);
  const [backlashDeg, setBacklashDeg] = useState<number>(0);
  const [limitVerified, setLimitVerified] = useState<boolean>(false);
  const [wizStep, setWizStep] = useState<1 | 2 | 3>(1);
  const calSyncedRef = React.useRef<boolean>(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [gaugeMode, setGaugeMode] = useState<"2D" | "3D">("3D");
  const [error, setError] = useState<string | null>(null);

  const [sdrHistory, setSdrHistory] = useState<SdrTelemetryRecord[]>([]);
  const [sdrFreqMhz, setSdrFreqMhz] = useState<string>("137.500");
  const [sdrSnrDb, setSdrSnrDb] = useState<string>("14.2");
  const [sdrRssiDbm, setSdrRssiDbm] = useState<string>("-86.5");
  const [sdrBwKhz, setSdrBwKhz] = useState<string>("36.0");
  const [sdrBitrateKbps, setSdrBitrateKbps] = useState<string>("9.6");
  const [sdrDopplerKhz, setSdrDopplerKhz] = useState<string>("-2.45");
  const [sdrReceiver, setSdrReceiver] = useState<string>("RTL-SDR v4");
  const [sdrBinsInput, setSdrBinsInput] = useState<string>(
    "-102,-101,-100,-99,-97,-91,-78,-72,-79,-93,-98,-100,-101,-102"
  );
  const [sdrSubmitting, setSdrSubmitting] = useState<boolean>(false);

  const pollStatus = useCallback(async () => {
    try {
      const [s, hist, sdrRes] = await Promise.all([
        api.getAntennaStatus(),
        api.getAntennaHistory(40),
        api.getSdrHistory(30).catch(() => ({ history: [] as SdrTelemetryRecord[] })),
      ]);
      setStatus(s);
      setSdrHistory(sdrRes.history);
      if (!calSyncedRef.current) {
        setAzOffset(s.calibration_az_offset);
        setElOffset(s.calibration_el_offset);
        setBacklashDeg(s.backlash_deg ?? 0);
        setLimitVerified(Boolean(s.limit_switches_verified));
        calSyncedRef.current = true;
      }
      setHistory(
        hist.history.map((pt) => ({
          time: pt.timestamp.slice(11, 19),
          commanded_az: pt.commanded_az,
          commanded_el: pt.commanded_el,
          measured_az: pt.measured_az,
          measured_el: pt.measured_el,
        }))
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to poll antenna status");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void pollStatus();
    });
    const id = setInterval(pollStatus, 2000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [pollStatus]);

  const handleMove = async (az: number, el: number) => {
    setActionMsg(null);
    setError(null);
    try {
      const res = (await api.moveAntenna(az, el, true)) as { message: string };
      setActionMsg(res.message);
      await pollStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Move command failed");
    }
  };

  const handleCalibrate = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMsg(null);
    setError(null);
    try {
      await api.calibrateAntenna(azOffset, elOffset, backlashDeg, limitVerified);
      setActionMsg(
        `Saved 3-step calibration to SQLite: Az ${azOffset}°, El ${elOffset}°, Backlash ${backlashDeg}°, Limits Verified: ${limitVerified ? "YES" : "NO"}`
      );
      calSyncedRef.current = false;
      await pollStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Calibration failed");
    }
  };

  const handleEmergencyStop = async () => {
    setActionMsg(null);
    try {
      await api.emergencyStop();
      setActionMsg("EMERGENCY STOP activated — auto-tracking disabled.");
      await pollStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Emergency stop failed");
    }
  };

  const connected = status?.connected ?? false;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Cpu className="h-6 w-6 text-[#B8860B]" aria-hidden="true" />
            Hardware Monitoring
          </h1>
          <p className="text-sm text-slate-400">
            Two-axis pan/tilt antenna controller, polar servo gauges, limit switches &amp; calibration
          </p>
        </div>

        <button
          type="button"
          onClick={handleEmergencyStop}
          className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 shadow-lg shadow-rose-950/50"
        >
          <AlertOctagon className="h-4 w-4" aria-hidden="true" />
          EMERGENCY STOP
        </button>
      </div>

      {/* ESP32 Connection Banner */}
      <div
        role="status"
        className={`flex flex-col gap-2 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
          connected
            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
            : "border-amber-500/40 bg-amber-500/10 text-amber-200"
        }`}
      >
        <div className="flex items-center gap-3">
          {connected ? (
            <Wifi className="h-5 w-5 text-emerald-400 shrink-0" aria-hidden="true" />
          ) : (
            <WifiOff className="h-5 w-5 text-amber-400 shrink-0" aria-hidden="true" />
          )}
          <div>
            <div className="text-sm font-semibold">
              {connected
                ? `ESP32 Controller Connected (${status?.esp32_ip})`
                : "ESP32 Controller Disconnected — Waiting for Prototype Sensors"}
            </div>
            <div className="text-xs opacity-90">
              {status?.message || "Checking hardware status..."}
            </div>
          </div>
        </div>
        <span className="text-xs font-mono uppercase px-2.5 py-1 rounded-md bg-black/30">
          Source: {status?.data_source ?? "UNKNOWN"}
        </span>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {actionMsg && (
        <div className="rounded-lg border border-[#B8860B]/30 bg-[#000370]/40 px-4 py-2.5 text-xs text-[#c8e3cc]">
          {actionMsg}
        </div>
      )}

      {/* Dual Servo Gauges + Motor Health & Manual Jog */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl liquid-glass p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">
              Antenna Position &amp; Servo Visualizer
            </h2>
            <div className="inline-flex rounded-full border border-white/15 bg-black/30 p-0.5 text-[11px]">
              {(["2D", "3D"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setGaugeMode(m)}
                  className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                    gaugeMode === m
                      ? "bg-[#8F00FF] text-white"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {gaugeMode === "3D" ? (
            <AntennaDish3D
              commandedAz={status?.commanded_az ?? jogAz}
              commandedEl={status?.commanded_el ?? jogEl}
              measuredAz={status?.measured_az ?? null}
              measuredEl={status?.measured_el ?? null}
              connected={connected}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <AzimuthPolarGauge
                commandedAz={status?.commanded_az ?? null}
                measuredAz={status?.measured_az ?? null}
                connected={connected}
              />
              <ElevationSemiGauge
                commandedEl={status?.commanded_el ?? null}
                measuredEl={status?.measured_el ?? null}
                connected={connected}
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 pt-1">
            <div className="liquid-glass-tile p-3.5 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-400">Azimuth Servo</div>
                <div className="text-sm font-semibold text-white">GPIO 18 • MG996R</div>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  status?.motor_az_status === "OK"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : status?.motor_az_status === "FAULT"
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-slate-800 text-slate-300"
                }`}
              >
                {status?.motor_az_status ?? "DISCONNECTED"}
              </span>
            </div>

            <div className="liquid-glass-tile p-3.5 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-400">Elevation Servo</div>
                <div className="text-sm font-semibold text-white">GPIO 19 • MG996R</div>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  status?.motor_el_status === "OK"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : status?.motor_el_status === "FAULT"
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-slate-800 text-slate-300"
                }`}
              >
                {status?.motor_el_status ?? "DISCONNECTED"}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300 pt-1">
            <span className="inline-flex items-center gap-1.5">
              Limit Switch 1 (Az):{" "}
              <strong className="font-mono text-white">
                {status?.limit1 === null || status?.limit1 === undefined
                  ? "N/A"
                  : status.limit1
                  ? "TRIGGERED"
                  : "OPEN"}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              Limit Switch 2 (El):{" "}
              <strong className="font-mono text-white">
                {status?.limit2 === null || status?.limit2 === undefined
                  ? "N/A"
                  : status.limit2
                  ? "TRIGGERED"
                  : "OPEN"}
              </strong>
            </span>
            <span>
              Firmware:{" "}
              <strong className="font-mono text-white">
                {status?.firmware_version ?? "Not connected"}
              </strong>
            </span>
          </div>
        </section>

        {/* Manual Jog & Calibration */}
        <section className="rounded-xl liquid-glass p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
              Manual Jog &amp; Calibration
            </h2>
            <span className="text-xs text-slate-400">Safe Range: Az 10–170°, El 15–100°</span>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-1">
                <label htmlFor="jog-az">Target Sky Azimuth</label>
                <span className="font-mono text-[#B8860B]">{jogAz}°</span>
              </div>
              <input
                id="jog-az"
                type="range"
                min={0}
                max={360}
                value={jogAz}
                onChange={(e) => setJogAz(Number(e.target.value))}
                className="w-full accent-[#B8860B]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-1">
                <label htmlFor="jog-el">Target Sky Elevation</label>
                <span className="font-mono text-[#B8860B]">{jogEl}°</span>
              </div>
              <input
                id="jog-el"
                type="range"
                min={5}
                max={90}
                value={jogEl}
                onChange={(e) => setJogEl(Number(e.target.value))}
                className="w-full accent-[#B8860B]"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleMove(jogAz, jogEl)}
                className="rounded-lg bg-[#8F00FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B8860B]"
              >
                Send Move Command
              </button>
              <button
                type="button"
                onClick={() => {
                  setJogAz(180);
                  setJogEl(45);
                  handleMove(180, 45);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                <Home className="h-3.5 w-3.5" aria-hidden="true" />
                Home (180° / 45°)
              </button>
              <button
                type="button"
                onClick={() => {
                  setJogAz(0);
                  setJogEl(15);
                  handleMove(0, 15);
                }}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Park (0° / 15°)
              </button>
            </div>
          </div>

          {/* Guided 3-Step Closed-Loop Calibration Wizard */}
          <form onSubmit={handleCalibrate} className="border-t border-white/10 pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">
                3-Step Closed-Loop Calibration Wizard
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                {status?.last_calibrated_at ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    Calibrated {status.last_calibrated_at.slice(0, 19)}Z · Backlash {status.backlash_deg ?? 0}°
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                    Uncalibrated (0° offset)
                  </>
                )}
              </span>
            </div>

            {/* Wizard Stepper Pills */}
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              {[
                { step: 1 as const, label: "1. North-Zeroing" },
                { step: 2 as const, label: "2. Limit Switches" },
                { step: 3 as const, label: "3. Backlash Offset" },
              ].map((s) => (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => setWizStep(s.step)}
                  className={`rounded-lg px-2.5 py-2 font-semibold border transition-colors text-center ${
                    wizStep === s.step
                      ? "border-[#B8860B] bg-[#8F00FF]/35 text-white"
                      : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {wizStep === 1 && (
              <div className="liquid-glass-tile p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-300">
                    Align the dish boresight to True North (0° Az, 45° El) and trim mechanical offsets.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleMove(0, 45)}
                    className="rounded-lg border border-[#B8860B]/40 bg-[#B8860B]/15 px-3 py-1 text-[11px] font-semibold text-[#FBBF24] hover:bg-[#B8860B]/30"
                  >
                    Command North Reference (0° / 45°)
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="cal-az" className="block text-xs text-slate-400">
                      Azimuth Offset (°)
                    </label>
                    <input
                      id="cal-az"
                      type="number"
                      step="0.5"
                      value={azOffset}
                      onChange={(e) => setAzOffset(Number(e.target.value))}
                      className="liquid-input mt-1 w-full px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="cal-el" className="block text-xs text-slate-400">
                      Elevation Offset (°)
                    </label>
                    <input
                      id="cal-el"
                      type="number"
                      step="0.5"
                      value={elOffset}
                      onChange={(e) => setElOffset(Number(e.target.value))}
                      className="liquid-input mt-1 w-full px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setWizStep(2)}
                    className="rounded-lg bg-[#8F00FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#8F00FF]/85"
                  >
                    Next: Limit Switches →
                  </button>
                </div>
              </div>
            )}

            {wizStep === 2 && (
              <div className="liquid-glass-tile p-3.5 space-y-3">
                <p className="text-xs text-slate-300">
                  Verify both mechanical end-stop switches respond cleanly before enabling auto-tracking.
                </p>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-lg border border-white/10 bg-black/30 p-2.5">
                    <div className="text-[10px] text-slate-400">Limit Switch 1 (Azimuth)</div>
                    <div className="mt-1 font-mono font-bold text-white">
                      {status?.limit1 === null || status?.limit1 === undefined
                        ? "AWAITING ESP32"
                        : status.limit1
                        ? "TRIGGERED"
                        : "CLEAR (READY)"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/30 p-2.5">
                    <div className="text-[10px] text-slate-400">Limit Switch 2 (Elevation)</div>
                    <div className="mt-1 font-mono font-bold text-white">
                      {status?.limit2 === null || status?.limit2 === undefined
                        ? "AWAITING ESP32"
                        : status.limit2
                        ? "TRIGGERED"
                        : "CLEAR (READY)"}
                    </div>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={limitVerified}
                    onChange={(e) => setLimitVerified(e.target.checked)}
                    className="accent-[#8F00FF]"
                  />
                  <span>Horizon &amp; end-stop limit switches physically verified</span>
                </label>
                <div className="flex justify-between">
                  <button
                    type="button"
                    onClick={() => setWizStep(1)}
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setWizStep(3)}
                    className="rounded-lg bg-[#8F00FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#8F00FF]/85"
                  >
                    Next: Backlash Offset →
                  </button>
                </div>
              </div>
            )}

            {wizStep === 3 && (
              <div className="liquid-glass-tile p-3.5 space-y-3">
                <p className="text-xs text-slate-300">
                  Compensate for pan-tilt gear play/deadband on direction reversals (typical MG996R: 1.0°–2.5°).
                </p>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="cal-backlash" className="text-slate-300">
                      Servo Backlash / Deadband Compensation (°)
                    </label>
                    <span className="font-mono font-semibold text-[#B8860B]">{backlashDeg.toFixed(1)}°</span>
                  </div>
                  <input
                    id="cal-backlash"
                    type="range"
                    min={0}
                    max={10}
                    step={0.5}
                    value={backlashDeg}
                    onChange={(e) => setBacklashDeg(Number(e.target.value))}
                    className="w-full accent-[#8F00FF]"
                  />
                </div>
                <div className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-[11px] font-mono text-slate-300">
                  Summary: Az={azOffset}° · El={elOffset}° · Backlash={backlashDeg}° · Limits=
                  {limitVerified ? "VERIFIED" : "UNVERIFIED"}
                </div>
                <div className="flex justify-between items-center">
                  <button
                    type="button"
                    onClick={() => setWizStep(2)}
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                  >
                    ← Back
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-gradient-to-r from-[#8F00FF] to-[#B8860B] px-4 py-1.5 text-xs font-bold text-white hover:opacity-90"
                  >
                    Complete &amp; Save Calibration to SQLite
                  </button>
                </div>
              </div>
            )}
          </form>
        </section>
      </div>

      {/* Live Servo Monitor: Commanded vs Measured Time-Series */}
      <section className="rounded-xl liquid-glass p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
            Live Servo Monitor — Commanded vs Measured Angles
          </h2>
          <span className="text-xs text-slate-400">
            Persisted SQLite motor telemetry ({history.length} samples)
          </span>
        </div>

        {history.length === 0 ? (
          <div className="liquid-glass-tile p-6 text-center text-sm text-slate-400">
            No motor commands recorded yet. Use Manual Jog or Start Tracking to record commanded vs measured angles.
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={history}>
                <CartesianGrid strokeDasharray="3 3" stroke="#000370" />
                <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} unit="°" />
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
                  dataKey="commanded_az"
                  name="Commanded Az (°)"
                  stroke="#B8860B"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="measured_az"
                  name="Measured Az (°)"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  dot={false}
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="commanded_el"
                  name="Commanded El (°)"
                  stroke="#8F00FF"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="measured_el"
                  name="Measured El (°)"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  dot={false}
                  connectNulls={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* SDR / RF Spectrum & SNR Bridge */}
      <section className="rounded-xl liquid-glass p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Radio className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
              SDR / RF Spectrum &amp; SNR Bridge
            </h2>
            <p className="text-xs text-slate-400">
              Closes the loop between predicted FSPL + ITU-R P.618 link budget and real RTL-SDR / beacon receiver SNR &amp; Eb/N0 measurements.
            </p>
          </div>
          <span className="text-xs text-slate-400">
            {sdrHistory.length} persisted SDR frame(s)
          </span>
        </div>

        {(() => {
          const latestSdr = sdrHistory.length > 0 ? sdrHistory[sdrHistory.length - 1] : null;
          const sdrChartData = sdrHistory.map((item) => ({
            time: item.timestamp.slice(11, 19),
            snr_db: item.snr_db,
            eb_n0_db: item.eb_n0_db,
          }));
          const spectrumBins = (latestSdr?.spectrum_bins_dbm || []).map((pwr, idx) => ({
            bin: `B${idx + 1}`,
            dbm: pwr,
          }));

          const handleIngestSdr = async (e: React.FormEvent) => {
            e.preventDefault();
            setError(null);
            setActionMsg(null);
            setSdrSubmitting(true);
            try {
              const parsedBins = sdrBinsInput
                .split(",")
                .map((v) => Number(v.trim()))
                .filter((v) => Number.isFinite(v));
              const res = await api.postSdrTelemetry({
                frequency_mhz: Number(sdrFreqMhz),
                snr_db: Number(sdrSnrDb),
                rssi_dbm: Number(sdrRssiDbm),
                bandwidth_khz: Number(sdrBwKhz) > 0 ? Number(sdrBwKhz) : undefined,
                bitrate_kbps: Number(sdrBitrateKbps) > 0 ? Number(sdrBitrateKbps) : undefined,
                doppler_measured_khz: Number.isFinite(Number(sdrDopplerKhz))
                  ? Number(sdrDopplerKhz)
                  : undefined,
                spectrum_bins_dbm: parsedBins.length > 0 ? parsedBins : undefined,
                receiver_name: sdrReceiver.trim() || "RTL-SDR",
              });
              setActionMsg(
                `Recorded SDR RF frame: SNR ${res.sdr.snr_db} dB` +
                  (res.sdr.eb_n0_db !== null ? `, Eb/N0 ${res.sdr.eb_n0_db} dB` : "") +
                  ` (${res.sdr.link_quality || res.sdr.derived_link_quality || "OK"}).`
              );
              await pollStatus();
            } catch (err) {
              setError(err instanceof Error ? err.message : "Failed to ingest SDR frame");
            } finally {
              setSdrSubmitting(false);
            }
          };

          return (
            <div className="space-y-4">
              {latestSdr ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="liquid-glass-tile p-3">
                    <div className="text-[11px] text-slate-400">Measured SNR</div>
                    <div className="text-lg font-bold font-mono text-emerald-300">
                      {latestSdr.snr_db.toFixed(1)} dB
                    </div>
                  </div>
                  <div className="liquid-glass-tile p-3">
                    <div className="text-[11px] text-slate-400">Derived Eb/N0</div>
                    <div className="text-lg font-bold font-mono text-[#FBBF24]">
                      {latestSdr.eb_n0_db !== null ? `${latestSdr.eb_n0_db.toFixed(1)} dB` : "N/A"}
                    </div>
                  </div>
                  <div className="liquid-glass-tile p-3">
                    <div className="text-[11px] text-slate-400">RSSI / Noise Floor</div>
                    <div className="text-sm font-bold font-mono text-white">
                      {latestSdr.rssi_dbm.toFixed(1)} /{" "}
                      {latestSdr.noise_floor_dbm !== null
                        ? `${latestSdr.noise_floor_dbm.toFixed(1)} dBm`
                        : "N/A"}
                    </div>
                  </div>
                  <div className="liquid-glass-tile p-3">
                    <div className="text-[11px] text-slate-400">Predicted FSPL</div>
                    <div className="text-sm font-bold font-mono text-sky-300">
                      {latestSdr.predicted_fspl_db !== null
                        ? `${latestSdr.predicted_fspl_db.toFixed(1)} dB`
                        : "N/A"}
                    </div>
                  </div>
                  <div className="liquid-glass-tile p-3">
                    <div className="text-[11px] text-slate-400">Measured Doppler</div>
                    <div className="text-sm font-bold font-mono text-purple-300">
                      {latestSdr.doppler_measured_khz !== null
                        ? `${latestSdr.doppler_measured_khz.toFixed(2)} kHz`
                        : "N/A"}
                    </div>
                  </div>
                  <div className="liquid-glass-tile p-3">
                    <div className="text-[11px] text-slate-400">Link Quality / Actor</div>
                    <div className="text-xs font-bold font-mono text-white">
                      {latestSdr.link_quality} ({latestSdr.operator_username})
                    </div>
                  </div>
                </div>
              ) : (
                <div className="liquid-glass-tile p-4 text-xs text-slate-300">
                  Waiting for RTL-SDR / beacon receiver telemetry on{" "}
                  <code className="text-[#FBBF24]">POST /api/hardware/sdr-telemetry</code>. Submit a
                  receiver frame below or stream from your Python SDR bridge.
                </div>
              )}

              {sdrChartData.length > 0 && (
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="h-56 w-full liquid-glass-tile p-3">
                    <div className="text-xs font-semibold text-slate-300 mb-2">
                      Measured SNR vs Eb/N0 History (dB)
                    </div>
                    <ResponsiveContainer width="100%" height="88%">
                      <LineChart data={sdrChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#000370" />
                        <XAxis dataKey="time" stroke="#94a3b8" fontSize={10} />
                        <YAxis stroke="#94a3b8" fontSize={10} unit=" dB" />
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
                          dataKey="snr_db"
                          name="SNR (dB)"
                          stroke="#34d399"
                          strokeWidth={2}
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="eb_n0_db"
                          name="Eb/N0 (dB)"
                          stroke="#FBBF24"
                          strokeWidth={2}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="h-56 w-full liquid-glass-tile p-3">
                    <div className="text-xs font-semibold text-slate-300 mb-2">
                      Latest RF Spectrum FFT Bins (dBm) — {latestSdr?.frequency_mhz.toFixed(3)} MHz
                    </div>
                    {spectrumBins.length === 0 ? (
                      <div className="flex h-[85%] items-center justify-center text-xs text-slate-400">
                        No FFT spectrum_bins_dbm attached to latest SDR frame.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="88%">
                        <BarChart data={spectrumBins}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#000370" />
                          <XAxis dataKey="bin" stroke="#94a3b8" fontSize={10} />
                          <YAxis stroke="#94a3b8" fontSize={10} unit=" dBm" />
                          <Tooltip
                            cursor={false}
                            contentStyle={{
                              backgroundColor: "rgba(0, 0, 0, 0.9)",
                              borderColor: "rgba(184, 134, 11, 0.55)",
                              color: "#f8fafc",
                            }}
                          />
                          <Bar
                            dataKey="dbm"
                            name="Power (dBm)"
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
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={handleIngestSdr} className="liquid-glass-tile p-4 space-y-3">
                <div className="text-xs font-semibold text-white">
                  Ingest SDR / Beacon Receiver Frame (Manual Verification or RF Bridge)
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                  <div>
                    <label className="block text-[11px] text-slate-400">Freq (MHz)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={sdrFreqMhz}
                      onChange={(e) => setSdrFreqMhz(e.target.value)}
                      className="liquid-input mt-1 w-full px-2 py-1 text-xs font-mono"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400">SNR (dB)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={sdrSnrDb}
                      onChange={(e) => setSdrSnrDb(e.target.value)}
                      className="liquid-input mt-1 w-full px-2 py-1 text-xs font-mono"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400">RSSI (dBm)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={sdrRssiDbm}
                      onChange={(e) => setSdrRssiDbm(e.target.value)}
                      className="liquid-input mt-1 w-full px-2 py-1 text-xs font-mono"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400">BW (kHz)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={sdrBwKhz}
                      onChange={(e) => setSdrBwKhz(e.target.value)}
                      className="liquid-input mt-1 w-full px-2 py-1 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400">Bitrate (kbps)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={sdrBitrateKbps}
                      onChange={(e) => setSdrBitrateKbps(e.target.value)}
                      className="liquid-input mt-1 w-full px-2 py-1 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400">Doppler (kHz)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={sdrDopplerKhz}
                      onChange={(e) => setSdrDopplerKhz(e.target.value)}
                      className="liquid-input mt-1 w-full px-2 py-1 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400">Receiver</label>
                    <input
                      type="text"
                      value={sdrReceiver}
                      onChange={(e) => setSdrReceiver(e.target.value)}
                      className="liquid-input mt-1 w-full px-2 py-1 text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    placeholder="Optional comma-separated FFT bins (dBm), e.g. -102,-95,-78,-94,-101"
                    value={sdrBinsInput}
                    onChange={(e) => setSdrBinsInput(e.target.value)}
                    className="liquid-input flex-1 px-2.5 py-1.5 text-xs font-mono"
                  />
                  <button
                    type="submit"
                    disabled={sdrSubmitting}
                    className="rounded-lg bg-[#8F00FF] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#B8860B] hover:text-black disabled:opacity-50"
                  >
                    {sdrSubmitting ? "Uploading..." : "Ingest SDR Frame"}
                  </button>
                </div>
              </form>
            </div>
          );
        })()}
      </section>
    </div>
  );
}
