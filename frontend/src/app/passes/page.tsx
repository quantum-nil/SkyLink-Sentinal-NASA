"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  RefreshCw,
  ArrowUpDown,
  Play,
  AlertTriangle,
  CloudRain,
  ArrowRightLeft,
  CheckCircle2,
  ShieldAlert,
} from "lucide-react";
import {
  api,
  SatelliteSummary,
  WeatherPassScheduleResponse,
  WeatherScoredPass,
} from "@/lib/api";

type SortKey = "aos" | "maxEl" | "duration" | "atten";

const BAND_PRESETS = [
  { label: "S-Band (2.2 GHz)", ghz: 2.2 },
  { label: "X-Band (8.4 GHz)", ghz: 8.4 },
  { label: "Ku-Band (14.2 GHz)", ghz: 14.2 },
  { label: "Ka-Band (26.5 GHz)", ghz: 26.5 },
];

function scoreBadgeStyle(score: "GREEN" | "AMBER" | "RED"): string {
  if (score === "GREEN") {
    return "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40";
  }
  if (score === "AMBER") {
    return "bg-amber-500/20 text-amber-300 border border-amber-400/40";
  }
  return "bg-rose-500/20 text-rose-300 border border-rose-400/40";
}

export default function PassPlannerPage() {
  const router = useRouter();
  const [satellites, setSatellites] = useState<SatelliteSummary[]>([]);
  const [noradId, setNoradId] = useState<number>(25544);
  const [hours, setHours] = useState<number>(24);
  const [minEl, setMinEl] = useState<number>(5);
  const [frequencyGhz, setFrequencyGhz] = useState<number>(2.2);
  const [linkMarginDb, setLinkMarginDb] = useState<number>(12.0);
  const [sortBy, setSortBy] = useState<SortKey>("aos");
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [schedule, setSchedule] = useState<WeatherPassScheduleResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [handoffBusyId, setHandoffBusyId] = useState<number | null>(null);
  const [dispatchingAlerts, setDispatchingAlerts] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadSchedule = useCallback(
    async (
      id = noradId,
      h = hours,
      mel = minEl,
      freq = frequencyGhz,
      margin = linkMarginDb,
      force = false
    ) => {
      setLoading(true);
      setError(null);
      try {
        if (force) {
          await api.getPasses(id, h, true, mel);
        }
        const res = await api.getWeatherPassSchedule(id, h, mel, freq, margin);
        setSchedule(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load weather-aware pass schedule");
      } finally {
        setLoading(false);
      }
    },
    [noradId, hours, minEl, frequencyGhz, linkMarginDb]
  );

  useEffect(() => {
    Promise.all([api.getSatellites(), api.getTrackingState(), api.getConfig()])
      .then(([sats, trk, cfg]) => {
        setSatellites(sats.satellites);
        if (trk.active_norad_id) setNoradId(trk.active_norad_id);
        if (cfg.default_frequency_ghz) setFrequencyGhz(cfg.default_frequency_ghz);
        if (cfg.default_link_margin_db) setLinkMarginDb(cfg.default_link_margin_db);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadSchedule(noradId, hours, minEl, frequencyGhz, linkMarginDb, false);
    });
    return () => {
      cancelled = true;
    };
  }, [noradId, hours, minEl, frequencyGhz, linkMarginDb, loadSchedule]);

  const sortedPasses = useMemo(() => {
    const arr = [...(schedule?.passes || [])];
    arr.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "aos") {
        cmp = a.aos_utc.localeCompare(b.aos_utc);
      } else if (sortBy === "maxEl") {
        cmp = a.max_elevation_deg - b.max_elevation_deg;
      } else if (sortBy === "atten") {
        cmp = a.attenuation_db - b.attenuation_db;
      } else {
        cmp = a.duration_sec - b.duration_sec;
      }
      return sortAsc ? cmp : -cmp;
    });
    return arr;
  }, [schedule, sortBy, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortBy(key);
      setSortAsc(key === "aos");
    }
  };

  const handleTrackPass = async (p: WeatherScoredPass) => {
    setStatusMsg(null);
    setError(null);
    try {
      await api.setActiveSatellite(p.norad_id);
      if (p.is_currently_active) {
        await api.startTracking(p.norad_id);
      }
      router.push("/");
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Switched active satellite on Mission Control.");
      router.push("/");
    }
  };

  const handleHandoffStation = async (stationId: number, stationCode: string) => {
    setHandoffBusyId(stationId);
    setError(null);
    setStatusMsg(null);
    try {
      await api.activateFleetStation(stationId);
      setStatusMsg(`Pass handoff completed — switched active ground station to ${stationCode}.`);
      await loadSchedule(noradId, hours, minEl, frequencyGhz, linkMarginDb, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to handoff station");
    } finally {
      setHandoffBusyId(null);
    }
  };

  const handleDispatchPreAosAlerts = async () => {
    setDispatchingAlerts(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.evaluatePreAosAlerts(noradId, hours, frequencyGhz);
      setStatusMsg(
        res.alerts_dispatched > 0
          ? `Dispatched ${res.alerts_dispatched} Pre-AOS mission alert(s) to Operations Log & configured webhook.`
          : "No RED passes or drift anomalies require external alerting right now."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to dispatch Pre-AOS alerts");
    } finally {
      setDispatchingAlerts(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <CalendarClock className="h-6 w-6 text-[#B8860B]" aria-hidden="true" />
            Weather-Aware Pass Scheduler
          </h1>
          <p className="text-sm text-slate-300">
            Skyfield SGP4 passes scored pre-AOS with Open-Meteo forecasts, ITU-R P.618 attenuation &amp; automated handoff alerts
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadSchedule(noradId, hours, minEl, frequencyGhz, linkMarginDb, true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#B8860B]/40 bg-[#000370]/40 px-4 py-2 text-xs font-semibold text-[#B8860B] hover:bg-[#8F00FF]/35"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          Refresh TLE &amp; Forecast
        </button>
      </div>

      {/* Controls Bar */}
      <div className="rounded-xl liquid-glass p-4 space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="pp-sat" className="block text-xs text-slate-300 mb-1">
              Satellite
            </label>
            <select
              id="pp-sat"
              value={noradId}
              onChange={(e) => setNoradId(Number(e.target.value))}
              className="liquid-input px-3 py-2 text-xs"
            >
              {satellites.map((s) => (
                <option key={s.norad_id} value={s.norad_id} className="bg-[#000000]">
                  {s.name} (NORAD {s.norad_id})
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs text-slate-300 mb-1">Forecast Window</span>
            <div className="flex gap-1.5">
              {[24, 48, 72].map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setHours(h)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold border transition-colors ${
                    hours === h
                      ? "border-[#B8860B] bg-[#8F00FF]/40 text-white"
                      : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  Next {h}h
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="pp-mel" className="block text-xs text-slate-300 mb-1">
              Min El (°)
            </label>
            <input
              id="pp-mel"
              type="number"
              min={0}
              max={60}
              value={minEl}
              onChange={(e) => setMinEl(Number(e.target.value))}
              className="liquid-input w-20 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label htmlFor="pp-freq" className="block text-xs text-slate-300 mb-1">
              Frequency (GHz)
            </label>
            <input
              id="pp-freq"
              type="number"
              step="0.1"
              min={0.5}
              max={60}
              value={frequencyGhz}
              onChange={(e) => setFrequencyGhz(Number(e.target.value))}
              className="liquid-input w-24 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label htmlFor="pp-margin" className="block text-xs text-slate-300 mb-1">
              Link Margin (dB)
            </label>
            <input
              id="pp-margin"
              type="number"
              step="0.5"
              min={1}
              max={40}
              value={linkMarginDb}
              onChange={(e) => setLinkMarginDb(Number(e.target.value))}
              className="liquid-input w-24 px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/10">
          <span className="text-[11px] text-slate-400">RF Band Presets:</span>
          {BAND_PRESETS.map((b) => (
            <button
              key={b.label}
              type="button"
              onClick={() => setFrequencyGhz(b.ghz)}
              className={`rounded-full px-3 py-1 text-[11px] font-medium border transition-colors ${
                Math.abs(frequencyGhz - b.ghz) < 0.05
                  ? "border-[#B8860B] bg-[#B8860B]/25 text-[#FBBF24]"
                  : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scorecard */}
      {schedule && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="liquid-glass-tile p-4">
            <div className="text-[11px] text-slate-400">GREEN (Clear Passes)</div>
            <div className="mt-1 text-2xl font-bold font-mono text-emerald-300">
              {schedule.summary.green}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Low attenuation (&lt;3 dB)</div>
          </div>
          <div className="liquid-glass-tile p-4">
            <div className="text-[11px] text-slate-400">AMBER (Marginal Passes)</div>
            <div className="mt-1 text-2xl font-bold font-mono text-amber-300">
              {schedule.summary.amber}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Moderate fade / tight margin</div>
          </div>
          <div className="liquid-glass-tile p-4">
            <div className="text-[11px] text-slate-400">RED (High Fade Risk)</div>
            <div className="mt-1 text-2xl font-bold font-mono text-rose-300">
              {schedule.summary.red}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">≥10 dB or margin exceeded</div>
          </div>
          <div className="liquid-glass-tile p-4">
            <div className="text-[11px] text-slate-400">Active Station</div>
            <div className="mt-1 text-sm font-bold text-white truncate">{schedule.station.name}</div>
            <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
              {schedule.station.lat.toFixed(2)}°, {schedule.station.lon.toFixed(2)}° · {schedule.frequency_ghz} GHz
            </div>
          </div>
        </div>
      )}

      {/* Advance Handoff & Rain Fade Alerts */}
      {schedule && schedule.alerts.length > 0 ? (
        <section className="rounded-xl liquid-glass p-4 border-amber-400/40 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
              <ShieldAlert className="h-4 w-4" />
              Advance Pre-AOS Weather &amp; Handoff Alerts ({schedule.alerts.length})
            </div>
            <button
              type="button"
              onClick={handleDispatchPreAosAlerts}
              disabled={dispatchingAlerts}
              className="rounded-full border border-amber-400/50 bg-amber-500/20 px-3 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/35 disabled:opacity-50"
            >
              {dispatchingAlerts ? "Dispatching..." : "Dispatch Mission Alerts"}
            </button>
          </div>
          <div className="space-y-2">
            {schedule.alerts.map((al) => (
              <div
                key={al.pass_id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 text-slate-200">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${scoreBadgeStyle(al.score_band)}`}>
                    {al.score_band}
                  </span>
                  <span>{al.advice}</span>
                </div>
                {al.recommended_station && (
                  <button
                    type="button"
                    onClick={() =>
                      handleHandoffStation(al.recommended_station!.id, al.recommended_station!.code)
                    }
                    disabled={handoffBusyId === al.recommended_station.id}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#8F00FF] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#B8860B] hover:text-black shrink-0"
                  >
                    <ArrowRightLeft className="h-3 w-3" />
                    Handoff to {al.recommended_station.code}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : (
        schedule && (
          <div className="rounded-xl liquid-glass px-4 py-3 flex items-center gap-2 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              All {schedule.summary.total} upcoming passes at {schedule.frequency_ghz} GHz are scored GREEN based on Open-Meteo precipitation forecasts.
            </span>
          </div>
        )
      )}

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle className="h-4 w-4 text-rose-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {statusMsg && (
        <div className="rounded-lg border border-[#B8860B]/30 bg-[#000370]/40 px-4 py-2.5 text-xs text-[#c8e3cc]">
          {statusMsg}
        </div>
      )}

      {/* Sortable Weather-Scored Pass Table */}
      <section className="rounded-xl liquid-glass p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-base font-semibold text-white">
            {schedule?.satellite || `NORAD ${noradId}`} — {sortedPasses.length} Upcoming Passes (Next {hours}h)
          </h2>
          <span className="text-xs text-slate-400">
            Open-Meteo + ITU-R P.618-13 · Click column headers to sort
          </span>
        </div>

        {loading ? (
          <div className="py-8 text-center text-sm text-slate-400">
            Scoring Skyfield passes with Open-Meteo precipitation forecast...
          </div>
        ) : sortedPasses.length === 0 ? (
          <div className="liquid-glass-tile p-6 text-center text-sm text-slate-400">
            No upcoming passes above {minEl}° elevation in the next {hours} hours.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs uppercase text-slate-400">
                  <th className="py-2.5 pr-4">
                    <button
                      type="button"
                      onClick={() => toggleSort("aos")}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      AOS (UTC) <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 pr-4">
                    <button
                      type="button"
                      onClick={() => toggleSort("maxEl")}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      Max El <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 pr-4">
                    <button
                      type="button"
                      onClick={() => toggleSort("duration")}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      Duration <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 pr-4">Score</th>
                  <th className="py-2.5 pr-4">
                    <button
                      type="button"
                      onClick={() => toggleSort("atten")}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      Rain / Fade <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 pr-4">Scheduler Advice</th>
                  <th className="py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {sortedPasses.map((p) => (
                  <tr key={p.pass_id} className="hover:bg-white/5">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-200">
                      <div>{p.aos_utc.replace("T", " ").slice(0, 19)}</div>
                      <div className="text-[10px] text-slate-400">
                        Peak {p.peak_utc.slice(11, 16)} · {p.aos_azimuth_deg.toFixed(0)}°→{p.los_azimuth_deg.toFixed(0)}°
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 font-mono font-semibold text-[#B8860B]">
                      {p.max_elevation_deg.toFixed(1)}°
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-300">
                      {Math.floor(p.duration_sec / 60)}m {p.duration_sec % 60}s
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${scoreBadgeStyle(p.weather_score)}`}>
                        {p.weather_score}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-200">
                      <div className="flex items-center gap-1">
                        <CloudRain className="h-3 w-3 text-[#B8860B]" />
                        {p.attenuation_db.toFixed(2)} dB
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {p.forecast_rain_mm_h.toFixed(1)} mm/h ({p.precip_prob_pct}%)
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-slate-300 max-w-[260px]">
                      {p.advice}
                    </td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleTrackPass(p)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#8F00FF] px-3 py-1 text-xs font-semibold text-white hover:bg-[#B8860B] hover:text-[#000000]"
                        >
                          <Play className="h-3 w-3" aria-hidden="true" />
                          Track
                        </button>
                        {p.recommended_station && (
                          <button
                            type="button"
                            onClick={() =>
                              handleHandoffStation(
                                p.recommended_station!.id,
                                p.recommended_station!.code
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-[#B8860B]/40 bg-[#B8860B]/15 px-2.5 py-1 text-[11px] font-semibold text-[#FBBF24] hover:bg-[#B8860B]/30"
                          >
                            <ArrowRightLeft className="h-3 w-3" />
                            {p.recommended_station.code}
                          </button>
                        )}
                      </div>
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
