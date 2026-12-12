"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Cpu,
  Wifi,
  WifiOff,
  AlertOctagon,
  Home,
  Sliders,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { api, AntennaStatus } from "@/lib/api";

export default function HardwareMonitoringPage() {
  const [status, setStatus] = useState<AntennaStatus | null>(null);
  const [jogAz, setJogAz] = useState<number>(90);
  const [jogEl, setJogEl] = useState<number>(45);
  const [azOffset, setAzOffset] = useState<number>(0);
  const [elOffset, setElOffset] = useState<number>(0);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pollStatus = useCallback(async () => {
    try {
      const s = await api.getAntennaStatus();
      setStatus(s);
      setAzOffset(s.calibration_az_offset);
      setElOffset(s.calibration_el_offset);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to poll antenna status");
    }
  }, []);

  useEffect(() => {
    pollStatus();
    const id = setInterval(pollStatus, 2000);
    return () => clearInterval(id);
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
    try {
      await api.calibrateAntenna(azOffset, elOffset);
      setActionMsg(`Saved calibration offsets: Az ${azOffset}°, El ${elOffset}°`);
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
            <Cpu className="h-6 w-6 text-[#8BBB92]" aria-hidden="true" />
            Hardware Monitoring
          </h1>
          <p className="text-sm text-slate-400">
            Two-axis pan/tilt antenna controller, servo health, limit switches &amp; calibration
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
        <div className="rounded-lg border border-[#8BBB92]/30 bg-[#12544F]/40 px-4 py-2.5 text-xs text-[#c8e3cc]">
          {actionMsg}
        </div>
      )}

      {/* Position & Motor Status Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Commanded vs Measured Position */}
        <section className="rounded-xl liquid-glass p-5 space-y-4">
          <h2 className="text-base font-semibold text-white">
            Commanded vs Measured Position
          </h2>
          <div className="grid grid-cols-2 gap-4">
            <div className="liquid-glass-tile p-4">
              <div className="text-xs text-slate-400">Commanded Azimuth</div>
              <div className="mt-1 text-2xl font-bold font-mono text-[#8BBB92]">
                {status?.commanded_az !== null && status?.commanded_az !== undefined
                  ? `${status.commanded_az.toFixed(1)}°`
                  : "--"}
              </div>
              <div className="mt-2 text-xs text-slate-400">Measured Azimuth</div>
              <div className="text-xl font-bold font-mono text-white">
                {status?.measured_az !== null && status?.measured_az !== undefined
                  ? `${status.measured_az.toFixed(1)}°`
                  : "Awaiting Sensor"}
              </div>
            </div>

            <div className="liquid-glass-tile p-4">
              <div className="text-xs text-slate-400">Commanded Elevation</div>
              <div className="mt-1 text-2xl font-bold font-mono text-[#8BBB92]">
                {status?.commanded_el !== null && status?.commanded_el !== undefined
                  ? `${status.commanded_el.toFixed(1)}°`
                  : "--"}
              </div>
              <div className="mt-2 text-xs text-slate-400">Measured Elevation</div>
              <div className="text-xl font-bold font-mono text-white">
                {status?.measured_el !== null && status?.measured_el !== undefined
                  ? `${status.measured_el.toFixed(1)}°`
                  : "Awaiting Sensor"}
              </div>
            </div>
          </div>

          {/* Motor Health & Limit Switches */}
          <div className="grid grid-cols-2 gap-4 pt-2">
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
              <Sliders className="h-4 w-4 text-[#8BBB92]" aria-hidden="true" />
              Manual Jog &amp; Calibration
            </h2>
            <span className="text-xs text-slate-400">Safe Range: Az 10–170°, El 15–100°</span>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-1">
                <label htmlFor="jog-az">Target Sky Azimuth</label>
                <span className="font-mono text-[#8BBB92]">{jogAz}°</span>
              </div>
              <input
                id="jog-az"
                type="range"
                min={0}
                max={360}
                value={jogAz}
                onChange={(e) => setJogAz(Number(e.target.value))}
                className="w-full accent-[#8BBB92]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-1">
                <label htmlFor="jog-el">Target Sky Elevation</label>
                <span className="font-mono text-[#8BBB92]">{jogEl}°</span>
              </div>
              <input
                id="jog-el"
                type="range"
                min={5}
                max={90}
                value={jogEl}
                onChange={(e) => setJogEl(Number(e.target.value))}
                className="w-full accent-[#8BBB92]"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleMove(jogAz, jogEl)}
                className="rounded-lg bg-[#2A835F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8BBB92]"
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

          <form onSubmit={handleCalibrate} className="border-t border-slate-800 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Calibration Status</span>
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                {status?.last_calibrated_at ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    Calibrated {status.last_calibrated_at.slice(0, 19)}Z
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                    Uncalibrated (0° offset)
                  </>
                )}
              </span>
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
            <button
              type="submit"
              className="rounded-lg border border-[#8BBB92]/40 bg-[#12544F]/40 px-4 py-1.5 text-xs font-semibold text-[#8BBB92] hover:bg-[#2A835F]/30"
            >
              Save Calibration Offsets
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
