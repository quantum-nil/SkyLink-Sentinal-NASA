"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FileBarChart2, Download, Printer, RefreshCw } from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { api, ReportsSummary } from "@/lib/api";

export default function ReportsPage() {
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getReportsSummary();
      setSummary(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const exportItems = [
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
            <FileBarChart2 className="h-6 w-6 text-[#8BBB92]" aria-hidden="true" />
            Reports &amp; Data Export
          </h1>
          <p className="text-sm text-slate-400">
            Per-table UTC CSV exports, summary analytics, and printable PDF report generation
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadSummary}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2A835F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8BBB92] hover:text-[#092328]"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print / Save PDF Report
          </button>
        </div>
      </div>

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
          <div className="mt-1 text-2xl font-bold font-mono text-[#8BBB92]">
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
                  <span className="rounded-full bg-[#12544F]/60 px-2.5 py-0.5 text-[11px] font-mono text-[#8BBB92]">
                    {item.count} rows
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">{item.desc}</p>
              </div>
              <div>
                <a
                  href={item.href}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2A835F] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#8BBB92] hover:text-[#092328]"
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
                <CartesianGrid strokeDasharray="3 3" stroke="#12544F" />
                <XAxis dataKey="cause" stroke="#94a3b8" fontSize={10} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#092328",
                    borderColor: "#2A835F",
                    color: "#f8fafc",
                  }}
                />
                <Bar dataKey="count" name="Faults" fill="#8BBB92" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl liquid-glass p-5">
          <h2 className="text-base font-semibold text-white mb-4">System Events by Category</h2>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary?.events_by_type ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#12544F" />
                <XAxis dataKey="type" stroke="#94a3b8" fontSize={10} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#092328",
                    borderColor: "#2A835F",
                    color: "#f8fafc",
                  }}
                />
                <Bar dataKey="count" name="Events" fill="#2A835F" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}
