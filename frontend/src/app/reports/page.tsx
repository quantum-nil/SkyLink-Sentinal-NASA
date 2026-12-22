"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  FileBarChart2,
  Download,
  Printer,
  RefreshCw,
  ShieldCheck,
  Clock,
  Activity,
  CheckCircle2,
  AlertTriangle,
  DollarSign,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { api, ReportsSummary, RoiReportResponse, SlaScorecardResponse } from "@/lib/api";

export default function ReportsPage() {
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [sla, setSla] = useState<SlaScorecardResponse | null>(null);
  const [roi, setRoi] = useState<RoiReportResponse | null>(null);
  const [passCostUsd, setPassCostUsd] = useState<number>(75);
  const [dataLossUsd, setDataLossUsd] = useState<number>(250);
  const [kitCapexUsd, setKitCapexUsd] = useState<number>(60);
  const [monthlyPasses, setMonthlyPasses] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [repRes, slaRes, roiRes] = await Promise.all([
        api.getReportsSummary(),
        api.getSlaScorecard(),
        api.getRoiReport({
          commercialPassCostUsd: passCostUsd,
          dataLossCostUsd: dataLossUsd,
          kitCapexUsd,
          projectedPassesPerMonth: monthlyPasses,
        }),
      ]);
      setSummary(repRes);
      setSla(slaRes);
      setRoi(roiRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load SLA reports");
    } finally {
      setLoading(false);
    }
  }, [passCostUsd, dataLossUsd, kitCapexUsd, monthlyPasses]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadSummary();
    });
    return () => {
      cancelled = true;
    };
  }, [loadSummary]);

  const exportItems = [
    {
      title: "SLA & Incident Post-Mortems CSV",
      desc: "Structured incident IDs, root-cause categories, MTTR resolution times, and remediation logs.",
      href: api.getTableExportCsvUrl("sla-postmortem"),
      count: sla?.total_incidents ?? 0,
    },
    {
      title: "Satellite Observations CSV",
      desc: "Timestamped Skyfield Az/El, range, subpoints, and visibility flags.",
      href: api.getTableExportCsvUrl("observations"),
      count: summary?.counts.observations ?? 0,
    },
    {
      title: "Weather Analyses CSV",
      desc: "Rainfall rates, frequencies, ITU-R P.618 attenuation (dB), and risk levels.",
      href: api.getTableExportCsvUrl("weather"),
      count: summary?.counts.weather_analyses ?? 0,
    },
    {
      title: "Fault & Diagnosis Logs CSV",
      desc: "Classified causes, severity, pointing errors, and acknowledgement timestamps.",
      href: api.getTableExportCsvUrl("faults"),
      count: summary?.counts.fault_diagnoses ?? 0,
    },
    {
      title: "Full Operations Audit CSV",
      desc: "All system events (passes, tracking, motor moves, weather, faults, recovery).",
      href: api.getExportCsvUrl("ALL", "ALL"),
      count: summary?.counts.system_events ?? 0,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <FileBarChart2 className="h-6 w-6 text-[#B8860B]" aria-hidden="true" />
            SLA Scorecard, Post-Mortems &amp; Reports
          </h1>
          <p className="text-sm text-slate-300">
            Auditable Link Availability %, MTBF/MTTR, root-cause breakdown, automated post-mortems &amp; CSV/PDF exports
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadSummary}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            Refresh
          </button>
          <a
            href={api.getTableExportCsvUrl("sla-postmortem")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B8860B]/45 bg-[#B8860B]/20 px-3.5 py-2 text-xs font-semibold text-[#FBBF24] hover:bg-[#B8860B]/35"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            SLA Post-Mortem CSV
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8F00FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B8860B] hover:text-[#000000]"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print / Save PDF Report
          </button>
        </div>
      </div>

      {/* SLA Uptime & Reliability Scorecard */}
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <section className="rounded-xl liquid-glass p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#B8860B]" aria-hidden="true" />
            SLA Uptime &amp; Reliability Scorecard
          </h2>
          <span className="text-[11px] font-mono text-slate-400">
            Evaluated across {sla?.total_telemetry_samples ?? 0} real telemetry &amp; fault records
          </span>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="liquid-glass-tile p-4">
            <div className="text-xs text-slate-400">Link Availability</div>
            <div className="mt-1 text-2xl font-bold font-mono text-emerald-300">
              {sla?.link_availability_pct !== null && sla?.link_availability_pct !== undefined
                ? `${sla.link_availability_pct.toFixed(2)}%`
                : "Awaiting Data"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Nominal vs. degraded checks</div>
          </div>

          <div className="liquid-glass-tile p-4">
            <div className="text-xs text-slate-400 flex items-center gap-1">
              <Activity className="h-3.5 w-3.5 text-[#B8860B]" /> MTBF
            </div>
            <div className="mt-1 text-2xl font-bold font-mono text-white">
              {sla?.mtbf_minutes !== null && sla?.mtbf_minutes !== undefined
                ? sla.mtbf_minutes >= 60
                  ? `${(sla.mtbf_minutes / 60).toFixed(1)}h`
                  : `${sla.mtbf_minutes.toFixed(1)}m`
                : "Need ≥2 Faults"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Mean Time Between Failures</div>
          </div>

          <div className="liquid-glass-tile p-4">
            <div className="text-xs text-slate-400 flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-[#B8860B]" /> MTTR
            </div>
            <div className="mt-1 text-2xl font-bold font-mono text-[#B8860B]">
              {sla?.mttr_minutes !== null && sla?.mttr_minutes !== undefined
                ? `${sla.mttr_minutes.toFixed(1)}m`
                : "No Acked Yet"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Mean Time To Recovery</div>
          </div>

          <div className="liquid-glass-tile p-4">
            <div className="text-xs text-slate-400">Acknowledge Rate</div>
            <div className="mt-1 text-2xl font-bold font-mono text-white">
              {sla?.ack_rate_pct !== null && sla?.ack_rate_pct !== undefined
                ? `${sla.ack_rate_pct.toFixed(1)}%`
                : "--"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {sla?.acknowledged_incidents ?? 0} / {sla?.total_incidents ?? 0} incidents acked
            </div>
          </div>
        </div>

        {/* Root-Cause Breakdown Pills */}
        {sla && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-slate-400 mr-1">Root-Cause Breakdown:</span>
            {sla.root_cause_breakdown.map((b) => (
              <span
                key={b.category}
                className="rounded-full border border-white/15 bg-white/8 px-3 py-1 text-xs font-mono text-slate-200"
              >
                {b.category}: <strong className="text-[#FBBF24]">{b.count}</strong>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Station Readiness & Insurable SLA Certificate */}
      {sla && sla.readiness_score !== undefined && (
        <section className="rounded-xl liquid-glass border-[#B8860B]/40 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#B8860B]" aria-hidden="true" />
                Station Readiness &amp; SLA Certificate
              </h2>
              <p className="text-xs text-slate-400">
                {sla.station_name || "SkyLink Ground Station"} ·{" "}
                {sla.station_coordinates
                  ? `${sla.station_coordinates.lat.toFixed(3)}°, ${sla.station_coordinates.lon.toFixed(3)}°`
                  : ""}{" "}
                · Issued {sla.generated_at.replace("T", " ").slice(0, 19)} UTC
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="rounded-xl border border-[#B8860B]/50 bg-[#000370]/50 px-4 py-2 text-center">
                <div className="text-[10px] uppercase tracking-wider text-slate-300">
                  Readiness Score
                </div>
                <div className="text-xl font-bold font-mono text-[#FBBF24]">
                  {sla.readiness_score.toFixed(0)}/100 · Grade {sla.readiness_grade}
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print Certificate
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {(sla.readiness_checks || []).map((chk) => (
              <div key={chk.name} className="liquid-glass-tile p-3 space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-white">{chk.name}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      chk.status === "PASS"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : chk.status === "WARN"
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {chk.points}/{chk.max_points}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">{chk.detail}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Business Pitchathon ROI & Cost-Savings Calculator */}
      <section className="rounded-xl liquid-glass p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <DollarSign className="h-5 w-5 text-emerald-400" aria-hidden="true" />
            Pass-Loss ROI &amp; Cost-Savings Calculator
          </h2>
          <span className="text-[11px] text-slate-400">
            Grounded in persisted SQLite handoffs, resolved faults &amp; rain-fade alerts
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="roi-pass-cost" className="block text-[11px] text-slate-300">
              GSaaS Pass Cost ($)
            </label>
            <input
              id="roi-pass-cost"
              type="number"
              min={1}
              max={5000}
              value={passCostUsd}
              onChange={(e) => setPassCostUsd(Math.max(1, Number(e.target.value) || 75))}
              className="liquid-input mt-1 w-full px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="roi-data-loss" className="block text-[11px] text-slate-300">
              Data Value at Risk ($/pass)
            </label>
            <input
              id="roi-data-loss"
              type="number"
              min={0}
              max={50000}
              value={dataLossUsd}
              onChange={(e) => setDataLossUsd(Math.max(0, Number(e.target.value) || 0))}
              className="liquid-input mt-1 w-full px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="roi-capex" className="block text-[11px] text-slate-300">
              Retrofit Kit CapEx ($)
            </label>
            <input
              id="roi-capex"
              type="number"
              min={1}
              max={10000}
              value={kitCapexUsd}
              onChange={(e) => setKitCapexUsd(Math.max(1, Number(e.target.value) || 60))}
              className="liquid-input mt-1 w-full px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="roi-monthly" className="block text-[11px] text-slate-300">
              Passes / Month
            </label>
            <input
              id="roi-monthly"
              type="number"
              min={1}
              max={500}
              value={monthlyPasses}
              onChange={(e) => setMonthlyPasses(Math.max(1, Number(e.target.value) || 30))}
              className="liquid-input mt-1 w-full px-3 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="liquid-glass-tile p-4">
            <div className="text-xs text-slate-400">Realized Value Protected</div>
            <div className="mt-1 text-2xl font-bold font-mono text-emerald-300">
              ${roi ? roi.total_realized_value_usd.toLocaleString() : "--"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {roi?.recorded_counts.saved_passes_recorded ?? 0} saved passes ·{" "}
              {roi?.recorded_counts.high_risk_weather_alerts ?? 0} high-rain alerts
            </div>
          </div>
          <div className="liquid-glass-tile p-4">
            <div className="text-xs text-slate-400">Projected Annual GSaaS Savings</div>
            <div className="mt-1 text-2xl font-bold font-mono text-[#FBBF24]">
              ${roi ? roi.annual_projected_gsaas_savings_usd.toLocaleString() : "--"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              vs. commercial GSaaS @ ${passCostUsd}/pass
            </div>
          </div>
          <div className="liquid-glass-tile p-4">
            <div className="text-xs text-slate-400">Kit Payback Period</div>
            <div className="mt-1 text-2xl font-bold font-mono text-white">
              {roi ? `${roi.payback_passes_needed.toFixed(1)} passes` : "--"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              CapEx ${kitCapexUsd} break-even
            </div>
          </div>
          <div className="liquid-glass-tile p-4">
            <div className="text-xs text-slate-400">Projected Annual ROI</div>
            <div className="mt-1 text-2xl font-bold font-mono text-emerald-300">
              {roi ? `${roi.projected_annual_roi_pct.toLocaleString()}%` : "--"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Realized ROI: {roi ? `${roi.roi_pct}%` : "--"}
            </div>
          </div>
        </div>
      </section>

      {/* Automated Incident Post-Mortems */}
      <section className="rounded-xl liquid-glass p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white">
            Automated Incident Post-Mortems ({sla?.post_mortems.length ?? 0})
          </h2>
          <span className="text-xs text-slate-400">
            Generated from persisted FaultEventRecord timelines &amp; acknowledgements
          </span>
        </div>

        {!sla || sla.post_mortems.length === 0 ? (
          <div className="liquid-glass-tile p-6 text-center text-sm text-slate-400">
            No degraded incident post-mortems recorded yet. Run Fault Intelligence checks or live passes to populate SLA history.
          </div>
        ) : (
          <div className="space-y-3">
            {sla.post_mortems.map((inc) => (
              <div
                key={inc.incident_id}
                className="liquid-glass-tile p-4 space-y-2 border border-white/10"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#FBBF24]">
                      {inc.incident_id}
                    </span>
                    <span className="rounded-full bg-[#8F00FF]/30 border border-[#8F00FF]/50 px-2.5 py-0.5 text-[10px] font-bold text-white">
                      {inc.root_cause_category}
                    </span>
                    <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                      {inc.severity}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        inc.is_simulated
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/20 text-emerald-300"
                      }`}
                    >
                      {inc.is_simulated ? "SIMULATED" : "REAL"}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
                    <span>{inc.timestamp.replace("T", " ").slice(0, 19)} UTC</span>
                    {inc.acknowledged ? (
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Resolved{" "}
                        {inc.resolution_time_min !== null ? `in ${inc.resolution_time_min}m` : ""}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Open / Unacknowledged
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-200">{inc.summary}</p>
                <p className="text-xs text-slate-400">
                  <strong className="text-slate-300">Remediation:</strong> {inc.remediation}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl liquid-glass p-4">
          <div className="text-xs text-slate-400">Observations Logged</div>
          <div className="mt-1 text-2xl font-bold font-mono text-white">
            {loading ? "--" : summary?.counts.observations ?? 0}
          </div>
        </div>
        <div className="rounded-xl liquid-glass p-4">
          <div className="text-xs text-slate-400">Motor Commands</div>
          <div className="mt-1 text-2xl font-bold font-mono text-[#B8860B]">
            {loading ? "--" : summary?.counts.motor_commands ?? 0}
          </div>
        </div>
        <div className="rounded-xl liquid-glass p-4">
          <div className="text-xs text-slate-400">Avg Rain Attenuation</div>
          <div className="mt-1 text-2xl font-bold font-mono text-white">
            {summary?.avg_attenuation_db !== null && summary?.avg_attenuation_db !== undefined
              ? `${summary.avg_attenuation_db} dB`
              : "--"}
          </div>
        </div>
        <div className="rounded-xl liquid-glass p-4">
          <div className="text-xs text-slate-400">Peak Rain Attenuation</div>
          <div className="mt-1 text-2xl font-bold font-mono text-amber-300">
            {summary?.max_attenuation_db !== null && summary?.max_attenuation_db !== undefined
              ? `${summary.max_attenuation_db} dB`
              : "--"}
          </div>
        </div>
      </div>

      {/* Per-Table CSV Export Cards */}
      <section className="rounded-xl liquid-glass p-5 space-y-4">
        <h2 className="text-base font-semibold text-white">Per-Table Raw Data Exports (UTC CSV)</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {exportItems.map((item) => (
            <div
              key={item.title}
              className="liquid-glass-tile p-4 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                  <span className="rounded-full bg-[#000370]/60 px-2.5 py-0.5 text-[11px] font-mono text-[#B8860B]">
                    {item.count} rows
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">{item.desc}</p>
              </div>
              <div>
                <a
                  href={item.href}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#8F00FF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#B8860B] hover:text-[#000000]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download CSV
                </a>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Summary Analytics Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl liquid-glass p-5">
          <h2 className="text-base font-semibold text-white mb-4">Faults by Cause</h2>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary?.faults_by_cause ?? []}>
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
                  name="Faults"
                  fill="#B8860B"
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

        <section className="rounded-xl liquid-glass p-5">
          <h2 className="text-base font-semibold text-white mb-4">System Events by Category</h2>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary?.events_by_type ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#000370" />
                <XAxis dataKey="type" stroke="#94a3b8" fontSize={10} />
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
    </div>
  );
}
