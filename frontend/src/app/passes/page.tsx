"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, RefreshCw, ArrowUpDown, Play, AlertTriangle } from "lucide-react";
import { api, PassInfo, SatelliteSummary } from "@/lib/api";

type SortKey = "aos" | "maxEl" | "duration";

export default function PassPlannerPage() {
  const router = useRouter();
  const [satellites, setSatellites] = useState<SatelliteSummary[]>([]);
  const [noradId, setNoradId] = useState<number>(25544);
  const [hours, setHours] = useState<number>(24);
  const [minEl, setMinEl] = useState<number>(5);
  const [sortBy, setSortBy] = useState<SortKey>("aos");
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [passes, setPasses] = useState<PassInfo[]>([]);
  const [satName, setSatName] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadPasses = useCallback(async (id = noradId, h = hours, mel = minEl, force = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPasses(id, h, force, mel);
      setPasses(res.passes);
      setSatName(res.satellite);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load satellite passes");
    } finally {
      setLoading(false);
    }
  }, [noradId, hours, minEl]);

  useEffect(() => {
    Promise.all([api.getSatellites(), api.getTrackingState()])
      .then(([sats, trk]) => {
        setSatellites(sats.satellites);
        if (trk.active_norad_id) setNoradId(trk.active_norad_id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadPasses(noradId, hours, minEl, false);
  }, [noradId, hours, minEl, loadPasses]);

  const sortedPasses = useMemo(() => {
    const arr = [...passes];
    arr.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "aos") {
        cmp = a.aos_utc.localeCompare(b.aos_utc);
      } else if (sortBy === "maxEl") {
        cmp = a.max_elevation_deg - b.max_elevation_deg;
      } else {
        cmp = a.duration_sec - b.duration_sec;
      }
      return sortAsc ? cmp : -cmp;
    });
    return arr;
  }, [passes, sortBy, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortBy(key);
      setSortAsc(key === "aos");
    }
  };

  const handleTrackPass = async (p: PassInfo) => {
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <CalendarClock className="h-6 w-6 text-[#B8860B]" aria-hidden="true" />
            Satellite Pass Planner
          </h1>
          <p className="text-sm text-slate-400">
            Filterable, sortable 24h / 48h / 72h Skyfield visibility schedule with one-click tracking
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadPasses(noradId, hours, minEl, true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#B8860B]/40 bg-[#000370]/40 px-4 py-2 text-xs font-semibold text-[#B8860B] hover:bg-[#8F00FF]/35"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh TLE &amp; Passes
        </button>
      </div>

      {/* Controls Bar */}
      <div className="rounded-xl liquid-glass p-4 flex flex-wrap items-end gap-4">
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
              <option key={s.norad_id} value={s.norad_id}>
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
            Min Elevation (°)
          </label>
          <input
            id="pp-mel"
            type="number"
            min={0}
            max={60}
            value={minEl}
            onChange={(e) => setMinEl(Number(e.target.value))}
            className="liquid-input w-24 px-3 py-2 text-xs"
          />
        </div>
      </div>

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

      {/* Sortable Pass Table */}
      <section className="rounded-xl liquid-glass p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-white">
            {satName || `NORAD ${noradId}`} — {sortedPasses.length} Upcoming Passes (Next {hours}h)
          </h2>
          <span className="text-xs text-slate-400">Click column headers to sort</span>
        </div>

        {loading ? (
          <div className="py-8 text-center text-sm text-slate-400">Computing Skyfield passes...</div>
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
                  <th className="py-2.5 pr-4">Peak (UTC)</th>
                  <th className="py-2.5 pr-4">LOS (UTC)</th>
                  <th className="py-2.5 pr-4">
                    <button
                      type="button"
                      onClick={() => toggleSort("maxEl")}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      Max El <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 pr-4">AOS → LOS Az</th>
                  <th className="py-2.5 pr-4">
                    <button
                      type="button"
                      onClick={() => toggleSort("duration")}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      Duration <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {sortedPasses.map((p) => (
                  <tr key={p.pass_id} className="hover:bg-white/5">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-200">
                      {p.aos_utc.replace("T", " ").slice(0, 19)}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-300">
                      {p.peak_utc.replace("T", " ").slice(0, 19)}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-300">
                      {p.los_utc.replace("T", " ").slice(0, 19)}
                    </td>
                    <td className="py-2.5 pr-4 font-mono font-semibold text-[#B8860B]">
                      {p.max_elevation_deg.toFixed(1)}°
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-300">
                      {p.aos_azimuth_deg.toFixed(0)}° → {p.los_azimuth_deg.toFixed(0)}°
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-300">
                      {Math.floor(p.duration_sec / 60)}m {p.duration_sec % 60}s
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          p.is_currently_active
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {p.is_currently_active ? "ACTIVE NOW" : "SCHEDULED"}
                      </span>
                    </td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => handleTrackPass(p)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#8F00FF] px-3 py-1 text-xs font-semibold text-white hover:bg-[#B8860B] hover:text-[#000000]"
                      >
                        <Play className="h-3 w-3" aria-hidden="true" />
                        Track
                      </button>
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
