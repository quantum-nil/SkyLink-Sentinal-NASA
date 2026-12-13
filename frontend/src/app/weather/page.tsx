"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CloudRain, Radio, AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { api, WeatherAnalysis } from "@/lib/api";

const RAIN_PRESETS = [
  { label: "Clear (0 mm/h)", value: 0 },
  { label: "Light (2.5 mm/h)", value: 2.5 },
  { label: "Moderate (10 mm/h)", value: 10 },
  { label: "Heavy (50 mm/h)", value: 50 },
  { label: "Extreme (100 mm/h)", value: 100 },
];

export default function WeatherIntelligencePage() {
  const [rainRate, setRainRate] = useState<number>(10);
  const [frequencyGhz, setFrequencyGhz] = useState<number>(12.0);
  const [elevationDeg, setElevationDeg] = useState<number>(35.0);
  const [autoSyncElevation, setAutoSyncElevation] = useState<boolean>(true);
  const [syncedSat, setSyncedSat] = useState<{ name: string; noradId: number; elevation: number } | null>(null);
  const [linkMarginDb, setLinkMarginDb] = useState<number>(12.0);
  const [polarization, setPolarization] = useState<string>("circular");
  const [dataSource, setDataSource] = useState<string>("USER_INPUT");

  const [result, setResult] = useState<WeatherAnalysis | null>(null);
  const [liveWeatherNote, setLiveWeatherNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAnalysis = async (
    r = rainRate,
    f = frequencyGhz,
    el = elevationDeg,
    lm = linkMarginDb,
    pol = polarization,
    src = dataSource
  ) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.analyzeWeather({
        rain_mm_h: r,
        frequency_ghz: f,
        elevation_deg: el,
        link_margin_db: lm,
        polarization: pol,
        data_source: src,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Weather analysis failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!autoSyncElevation) return;
    let cancelled = false;

    const syncElevation = async () => {
      try {
        const trk = await api.getTrackingState();
        const pos = await api.getSatellite(trk.active_norad_id || 25544);
        if (cancelled) return;
        setSyncedSat({ name: pos.satellite, noradId: pos.norad_id, elevation: pos.elevation });
        setElevationDeg(pos.elevation);
        await runAnalysis(rainRate, frequencyGhz, pos.elevation, linkMarginDb, polarization, dataSource);
      } catch {
        // Fallback: keep current elevation if satellite lookup temporarily fails
      }
    };

    syncElevation();
    const id = setInterval(syncElevation, 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSyncElevation]);

  const handleFetchLiveWeather = async () => {
    setError(null);
    try {
      const wx = await api.getLiveWeather();
      setRainRate(wx.rain_mm_h);
      setDataSource("OPEN_METEO_LIVE");
      setLiveWeatherNote(
        `Live Open-Meteo station weather: ${wx.rain_mm_h} mm/hr rain, ${wx.temperature_c ?? "--"}°C, ${wx.humidity_pct ?? "--"}% RH`
      );
      await runAnalysis(wx.rain_mm_h, frequencyGhz, elevationDeg, linkMarginDb, polarization, "OPEN_METEO_LIVE");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not fetch live Open-Meteo data");
    }
  };

  // Generate local sensitivity curve across 0-100 mm/h for visual clarity
  const curveData = useMemo(() => {
    const baseAttn = result?.attenuation_db ?? 0;
    const baseRain = rainRate > 0 ? rainRate : 1;
    const points = [0, 5, 10, 20, 35, 50, 75, 100];
    return points.map((r) => {
      const est = rainRate > 0 ? Number(((baseAttn * Math.pow(r / baseRain, 1.1)).toFixed(2))) : 0;
      return { rain: `${r} mm/h`, attenuation: est };
    });
  }, [result, rainRate]);

  const riskBadgeClass =
    result?.risk === "HIGH"
      ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
      : result?.risk === "MEDIUM"
      ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
      : result?.risk === "NOT_VISIBLE"
      ? "bg-slate-700 text-slate-300"
      : "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <CloudRain className="h-6 w-6 text-[#8BBB92]" aria-hidden="true" />
            Weather Intelligence
          </h1>
          <p className="text-sm text-slate-400">
            Tropospheric rain attenuation &amp; link risk via ITU-R P.618-13 / P.838-3
          </p>
        </div>

        <button
          type="button"
          onClick={handleFetchLiveWeather}
          className="inline-flex items-center gap-2 rounded-lg border border-[#8BBB92]/40 bg-[#12544F]/40 px-4 py-2 text-xs font-semibold text-[#8BBB92] hover:bg-[#2A835F]/30"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Fetch Live Station Weather (Open-Meteo)
        </button>
      </div>

      {liveWeatherNote && (
        <div className="rounded-lg border border-[#8BBB92]/30 bg-[#12544F]/40 px-4 py-2.5 text-xs text-[#c8e3cc]">
          {liveWeatherNote}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          <AlertTriangle className="h-4 w-4 text-rose-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Input Panel */}
        <section className="rounded-xl liquid-glass p-5 space-y-5">
          <h2 className="text-base font-semibold text-white">Propagation Parameters</h2>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-2">
              Quick Rainfall Scenarios
            </span>
            <div className="flex flex-wrap gap-2">
              {RAIN_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setRainRate(p.value);
                    setDataSource("USER_INPUT");
                    runAnalysis(p.value, frequencyGhz, elevationDeg, linkMarginDb, polarization, "USER_INPUT");
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors ${
                    rainRate === p.value
                      ? "border-[#8BBB92] bg-[#2A835F]/30 text-[#c8e3cc]"
                      : "border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="wx-rain" className="block text-xs font-medium text-slate-300">
                Rainfall Rate (mm/hr)
              </label>
              <input
                id="wx-rain"
                type="number"
                min={0}
                max={300}
                step={0.5}
                value={rainRate}
                onChange={(e) => {
                  setRainRate(Number(e.target.value));
                  setDataSource("USER_INPUT");
                }}
                className="liquid-input mt-1 w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="wx-freq" className="block text-xs font-medium text-slate-300">
                Frequency (GHz)
              </label>
              <input
                id="wx-freq"
                type="number"
                min={0.5}
                max={100}
                step={0.1}
                value={frequencyGhz}
                onChange={(e) => setFrequencyGhz(Number(e.target.value))}
                className="liquid-input mt-1 w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="wx-el" className="block text-xs font-medium text-slate-300">
                  Satellite Elevation (°)
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[#8BBB92] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSyncElevation}
                    onChange={(e) => setAutoSyncElevation(e.target.checked)}
                    className="accent-[#8BBB92]"
                  />
                  Auto-sync Skyfield
                </label>
              </div>
              <input
                id="wx-el"
                type="number"
                min={-90}
                max={90}
                step={0.5}
                value={elevationDeg}
                disabled={autoSyncElevation}
                onChange={(e) => {
                  setAutoSyncElevation(false);
                  setElevationDeg(Number(e.target.value));
                }}
                className="liquid-input mt-1 w-full px-3 py-2 text-sm disabled:opacity-75"
              />
              {autoSyncElevation && syncedSat && (
                <div className="mt-1 text-[11px] text-[#8BBB92]">
                  Synced to {syncedSat.name} (NORAD {syncedSat.noradId}): {syncedSat.elevation.toFixed(2)}°
                </div>
              )}
            </div>

            <div>
              <label htmlFor="wx-margin" className="block text-xs font-medium text-slate-300">
                Link Margin (dB)
              </label>
              <input
                id="wx-margin"
                type="number"
                min={0}
                max={60}
                step={0.5}
                value={linkMarginDb}
                onChange={(e) => setLinkMarginDb(Number(e.target.value))}
                className="liquid-input mt-1 w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="wx-pol" className="block text-xs font-medium text-slate-300">
              Polarization
            </label>
            <select
              id="wx-pol"
              value={polarization}
              onChange={(e) => setPolarization(e.target.value)}
              className="liquid-input mt-1 w-full px-3 py-2 text-sm"
            >
              <option value="circular">Circular (45° tilt)</option>
              <option value="horizontal">Horizontal</option>
              <option value="vertical">Vertical</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => runAnalysis()}
            disabled={loading}
            className="w-full rounded-lg bg-[#2A835F] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#8BBB92] disabled:opacity-50"
          >
            {loading ? "Calculating ITU-R P.618..." : "Calculate Rain Attenuation"}
          </button>
        </section>

        {/* Results Panel */}
        <section className="rounded-xl liquid-glass p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-semibold text-white">Link Degradation Analysis</h2>
              <p className="text-xs text-slate-400">
                Model: {result?.model_name ?? "ITU-R P.618-13 / P.838-3"} • Source:{" "}
                {result?.data_source ?? dataSource}
              </p>
            </div>
            {result && (
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${riskBadgeClass}`}>
                {result.risk === "LOW" ? (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                RISK: {result.risk}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="liquid-glass-tile p-4">
              <div className="text-xs text-slate-400">Predicted Attenuation</div>
              <div className="mt-1 text-3xl font-bold font-mono text-[#8BBB92]">
                {result?.attenuation_db !== null && result?.attenuation_db !== undefined
                  ? `${result.attenuation_db.toFixed(2)} dB`
                  : "--"}
              </div>
            </div>
            <div className="liquid-glass-tile p-4">
              <div className="text-xs text-slate-400">Remaining Link Margin</div>
              <div
                className={`mt-1 text-3xl font-bold font-mono ${
                  result?.remaining_margin_db !== null &&
                  result?.remaining_margin_db !== undefined &&
                  result.remaining_margin_db <= 0
                    ? "text-rose-400"
                    : "text-emerald-300"
                }`}
              >
                {result?.remaining_margin_db !== null && result?.remaining_margin_db !== undefined
                  ? `${result.remaining_margin_db.toFixed(2)} dB`
                  : "--"}
              </div>
            </div>
            <div className="liquid-glass-tile p-3.5">
              <div className="text-xs text-slate-400">Specific Attenuation (γR)</div>
              <div className="mt-1 text-lg font-mono text-white">
                {result?.specific_attenuation_db_km !== null &&
                result?.specific_attenuation_db_km !== undefined
                  ? `${result.specific_attenuation_db_km.toFixed(4)} dB/km`
                  : "--"}
              </div>
            </div>
            <div className="liquid-glass-tile p-3.5">
              <div className="text-xs text-slate-400">Effective Slant Path (LE)</div>
              <div className="mt-1 text-lg font-mono text-white">
                {result?.effective_path_length_km !== null &&
                result?.effective_path_length_km !== undefined
                  ? `${result.effective_path_length_km.toFixed(2)} km`
                  : "--"}
              </div>
            </div>
          </div>

          {result && (
            <div className="liquid-glass-tile p-4 text-sm text-slate-200 flex items-start gap-2.5">
              <Radio className="h-4 w-4 text-[#8BBB92] mt-0.5 shrink-0" aria-hidden="true" />
              <span>{result.explanation}</span>
            </div>
          )}
        </section>
      </div>

      {/* Attenuation Curve */}
      <section className="rounded-xl liquid-glass p-5">
        <h2 className="text-sm font-semibold text-white mb-4">
          Rain Fade Sensitivity Curve at {frequencyGhz} GHz, {elevationDeg}° Elevation
        </h2>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={curveData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#12544F" />
              <XAxis dataKey="rain" stroke="#94a3b8" fontSize={11} />
              <YAxis stroke="#94a3b8" fontSize={11} unit=" dB" />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#092328",
                  borderColor: "#2A835F",
                  color: "#f8fafc",
                }}
              />
              <ReferenceLine
                y={linkMarginDb}
                stroke="#ef4444"
                strokeDasharray="4 4"
                label={{ value: `Link Margin (${linkMarginDb} dB)`, fill: "#fca5a5", fontSize: 11 }}
              />
              <Area
                type="monotone"
                dataKey="attenuation"
                name="Attenuation (dB)"
                stroke="#8BBB92"
                fill="#12544F"
                fillOpacity={0.25}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
