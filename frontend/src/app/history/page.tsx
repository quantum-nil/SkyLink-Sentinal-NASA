"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { History, Download, RefreshCw, AlertTriangle } from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { api, SystemEvent } from "@/lib/api";

const AnomalyLandscape3D = dynamic(
  () => import("@/components/AnomalyLandscape3D").then((m) => m.AnomalyLandscape3D),
  { ssr: false }
);

const EVENT_TYPES = [
  "ALL",
  "SAT_PASS",
  "TRACKING",
  "MOTOR_MOVE",
  "WEATHER_CALC",
  "FAULT_DIAGNOSIS",
  "RECOVERY",
  "CALIBRATION",
  "HARDWARE",
  "AUTH_LOGIN",
  "USER_MANAGEMENT",
  "STATION_HANDOFF",
  "AUTO_FAILOVER",
  "MISSION_ALERT",
];

const SEVERITIES = ["ALL", "INFO", "OK", "WARNING", "MEDIUM", "HIGH", "CRITICAL"];

export default function OperationsHistoryPage() {
  const [events, setEvents] = useState<SystemEvent[]>([]);
  const [eventType, setEventType] = useState<string>("ALL");
  const [severity, setSeverity] = useState<string>("ALL");
  const [actorFilter, setActorFilter] = useState<string>("");
  const [chartMode, setChartMode] = useState<"2D" | "3D">("3D");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getEvents(eventType, severity, 250, actorFilter);
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load operations history");
    } finally {
      setLoading(false);
    }
  }, [eventType, severity, actorFilter]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadEvents();
    });
    return () => {
      cancelled = true;
    };
  }, [loadEvents]);

  const counts = useMemo(() => {
    return {
      total: events.length,
      faults: events.filter((e) => e.event_type === "FAULT_DIAGNOSIS").length,
      weather: events.filter((e) => e.event_type === "WEATHER_CALC").length,
      motors: events.filter((e) => e.event_type === "MOTOR_MOVE").length,
    };
  }, [events]);

  const eventsOverTime = useMemo(() => {
    const buckets: Record<string, { time: string; total: number; alerts: number }> = {};
    for (const ev of [...events].reverse()) {
      const bucketKey = ev.timestamp.slice(0, 16).replace("T", " ");
      if (!buckets[bucketKey]) {
        buckets[bucketKey] = { time: bucketKey.slice(11, 16), total: 0, alerts: 0 };
      }
      buckets[bucketKey].total += 1;
      if (["WARNING", "MEDIUM", "HIGH", "CRITICAL"].includes(ev.severity)) {
        buckets[bucketKey].alerts += 1;
      }
    }
    return Object.values(buckets);
  }, [events]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <History className="h-6 w-6 text-[#B8860B]" aria-hidden="true" />
            Operations History
          </h1>
          <p className="text-sm text-slate-400">
            Audit trail of satellite passes, weather calculations, motor movements, faults &amp; recovery actions
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadEvents}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
          <a
            href={api.getExportCsvUrl(eventType, severity, actorFilter)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8F00FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B8860B]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download CSV
          </a>
        </div>
      </div>

      {/* Summary Cards */}
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl liquid-glass p-4">
          <div className="text-xs text-slate-400">Total Recorded Events</div>
          <div className="mt-1 text-2xl font-bold font-mono text-white">{counts.total}</div>
        </div>
        <div className="rounded-xl liquid-glass p-4">
          <div className="text-xs text-slate-400">Fault Diagnoses</div>
          <div className="mt-1 text-2xl font-bold font-mono text-amber-300">{counts.faults}</div>
        </div>
        <div className="rounded-xl liquid-glass p-4">
          <div className="text-xs text-slate-400">Weather Analyses</div>
          <div className="mt-1 text-2xl font-bold font-mono text-[#B8860B]">{counts.weather}</div>
        </div>
        <div className="rounded-xl liquid-glass p-4">
          <div className="text-xs text-slate-400">Motor Commands</div>
          <div className="mt-1 text-2xl font-bold font-mono text-emerald-300">{counts.motors}</div>
        </div>
      </div>

      {/* Events Over Time Chart (2D / 3D Toggle) */}
      <section className="rounded-xl liquid-glass p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-base font-semibold text-white">
            Operations Events Over Time (Total vs Alerts)
          </h2>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400 hidden sm:inline">
              Grouped per minute from SQLite audit log
            </span>
            <div className="inline-flex rounded-full border border-white/15 bg-black/30 p-0.5 text-[11px]">
              {(["2D", "3D"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setChartMode(m)}
                  className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                    chartMode === m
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
        {eventsOverTime.length === 0 ? (
          <div className="liquid-glass-tile p-6 text-center text-sm text-slate-400">
            No operations recorded yet to chart over time.
          </div>
        ) : chartMode === "3D" ? (
          <AnomalyLandscape3D
            items={eventsOverTime.map((b) => ({
              label: b.time,
              value: b.total,
              alertValue: b.alerts,
              isAnomaly: false,
            }))}
            legendText="X: Time • Green: Total Events • Red: Warning/Critical Alerts"
          />
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={eventsOverTime}>
                <CartesianGrid strokeDasharray="3 3" stroke="#000370" />
                <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#000000",
                    borderColor: "#8F00FF",
                    color: "#f8fafc",
                  }}
                />
                <Legend />
                <Area
                  type="monotone"
                  dataKey="total"
                  name="Total Events"
                  stroke="#B8860B"
                  fill="#8F00FF"
                  fillOpacity={0.28}
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="alerts"
                  name="Warning / Critical Alerts"
                  stroke="#ef4444"
                  strokeWidth={2}
                  dot={{ r: 3.5, fill: "#ef4444" }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-4 rounded-xl liquid-glass p-4">
        <div>
          <label htmlFor="filter-type" className="block text-xs text-slate-400 mb-1">
            Event Type
          </label>
          <select
            id="filter-type"
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
            className="liquid-input px-3 py-1.5 text-xs"
          >
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="filter-sev" className="block text-xs text-slate-400 mb-1">
            Severity
          </label>
          <select
            id="filter-sev"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            className="liquid-input px-3 py-1.5 text-xs"
          >
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="filter-actor" className="block text-xs text-slate-400 mb-1">
            Operator
          </label>
          <input
            id="filter-actor"
            type="text"
            placeholder="e.g. admin, operator"
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            className="liquid-input px-3 py-1.5 text-xs placeholder:text-slate-500"
          />
        </div>
      </div>

      {/* Events Table */}
      <section className="rounded-xl liquid-glass p-5">
        {loading ? (
          <div className="py-8 text-center text-sm text-slate-400">Loading operations history...</div>
        ) : events.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-400">
            No operations recorded yet. Actions from Mission Control, Weather, Hardware, and Fault pages will appear here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs uppercase text-slate-400">
                  <th className="py-2.5 pr-4">Event ID</th>
                  <th className="py-2.5 pr-4">Timestamp (UTC)</th>
                  <th className="py-2.5 pr-4">Operator</th>
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 pr-4">Severity</th>
                  <th className="py-2.5 pr-4">Description</th>
                  <th className="py-2.5 pr-4">Data Source</th>
                  <th className="py-2.5">Mode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {events.map((ev) => (
                  <tr key={ev.event_id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 pr-4 font-mono text-xs text-[#B8860B]">{ev.event_id}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-300">
                      {ev.timestamp.slice(0, 19)}Z
                    </td>
                    <td className="py-2.5 pr-4 text-xs">
                      <span className="font-mono text-slate-200">{ev.actor_username || "system"}</span>
                      {ev.actor_role && (
                        <span className="ml-1.5 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#B8860B]">
                          {ev.actor_role}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-xs font-semibold text-white">{ev.event_type}</td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          ev.severity === "CRITICAL"
                            ? "bg-rose-500/20 text-rose-300"
                            : ev.severity === "HIGH" || ev.severity === "WARNING"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {ev.severity}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-slate-200 max-w-md">
                      {ev.description}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-400">
                      {ev.data_source}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                          ev.is_simulated
                            ? "bg-purple-500/20 text-purple-300"
                            : "bg-emerald-500/20 text-emerald-300"
                        }`}
                      >
                        {ev.is_simulated ? "SIMULATED" : "REAL"}
                      </span>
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
