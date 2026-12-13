"use client";

import React from "react";
import { HelpCircle, BookOpen, ShieldAlert, Cpu, CloudRain, Radar } from "lucide-react";

const PAGE_GUIDES = [
  {
    icon: Radar,
    title: "Mission Control (/)",
    desc: "Select any NORAD LEO satellite, inspect real-time Skyfield Azimuth/Elevation/Range, explore the interactive 3D Orbital Globe & coverage footprint, and start/stop the autonomous backend tracking daemon.",
  },
  {
    icon: CloudRain,
    title: "Weather Intelligence (/weather)",
    desc: "Auto-syncs with the active satellite's elevation, computes ITU-R P.618-13 / P.838-3 rain fade attenuation, fetches live Open-Meteo precipitation, and overlays RainViewer global weather radar on a 24-hour pass-risk forecast.",
  },
  {
    icon: Cpu,
    title: "Hardware Monitoring (/hardware)",
    desc: "Displays dual-axis polar & semi-circle servo gauges, commanded vs. measured angle time-series, limit-switch states, manual jog controls (clamped to Az 10–170°, El 15–100°), and mechanical calibration offsets.",
  },
  {
    icon: ShieldAlert,
    title: "Fault Intelligence (/faults)",
    desc: "Correlates pointing error, coupled SQLite weather risk, and actuator health to classify NORMAL, POINTING_ERROR, WEATHER_ATTENUATION, ACTUATOR_FAULT, COMBINED_FAULT, or WAITING_FOR_TELEMETRY.",
  },
];

export default function HelpDocsPage() {
  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
          <HelpCircle className="h-6 w-6 text-[#8BBB92]" aria-hidden="true" />
          Help, Documentation &amp; Standards
        </h1>
        <p className="text-sm text-slate-400">
          Operator guide, fault classification logic, and scientific references powering SkyLink Sentinel
        </p>
      </div>

      <section className="rounded-xl liquid-glass p-5 space-y-3">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-[#8BBB92]" aria-hidden="true" />
          About SkyLink Sentinel
        </h2>
        <p className="text-sm text-slate-300 leading-relaxed">
          SkyLink Sentinel is an affordable ground-station reliability and fault-intelligence
          platform. It answers one critical operational question:{" "}
          <strong className="text-[#8BBB92]">“Why is my satellite link degrading?”</strong>{" "}
          By combining orbital prediction, tropospheric propagation physics, and closed-loop
          hardware telemetry, operators can distinguish weather-induced rain fade from mechanical
          misalignment or servo failure.
        </p>
        <div className="liquid-glass-tile p-3.5 text-xs text-slate-300">
          <strong className="text-white">Zero-Fabricated-Data Policy:</strong> All satellite
          positions and passes use real CelesTrak TLEs via Skyfield SGP4. Hardware telemetry
          honestly reports <code className="text-[#8BBB92]">WAITING_FOR_SENSORS</code> until a real
          ESP32 controller is connected, and test injections are explicitly tagged{" "}
          <code className="text-purple-300">is_simulated: true</code>.
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        {PAGE_GUIDES.map((g) => {
          const Icon = g.icon;
          return (
            <div key={g.title} className="rounded-xl liquid-glass p-5 space-y-2">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Icon className="h-4 w-4 text-[#8BBB92]" aria-hidden="true" />
                {g.title}
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">{g.desc}</p>
            </div>
          );
        })}
      </section>

      <section className="rounded-xl liquid-glass p-5 space-y-3">
        <h2 className="text-base font-semibold text-white">Fault Classification Rules</h2>
        <div className="grid gap-3 sm:grid-cols-2 text-xs text-slate-300">
          <div className="liquid-glass-tile p-3.5">
            <div className="font-semibold text-rose-300">ACTUATOR_FAULT (Critical)</div>
            <p className="mt-1">
              Triggered when servo status reports FAULT/STALLED or a limit switch is hit.
              Recommended action: engage Emergency Stop and inspect hardware.
            </p>
          </div>
          <div className="liquid-glass-tile p-3.5">
            <div className="font-semibold text-amber-300">POINTING_ERROR (High)</div>
            <p className="mt-1">
              Triggered when |commanded − measured| angle exceeds 5° while actuators are healthy.
              Recommended action: recalibrate mount offsets in Hardware Monitoring.
            </p>
          </div>
          <div className="liquid-glass-tile p-3.5">
            <div className="font-semibold text-[#8BBB92]">WEATHER_ATTENUATION (High)</div>
            <p className="mt-1">
              Triggered when antenna pointing is nominal, but ITU-R P.618 predicts ≥10 dB rain
              fade or HIGH risk. Do not adjust antenna alignment; monitor link margin.
            </p>
          </div>
          <div className="liquid-glass-tile p-3.5">
            <div className="font-semibold text-purple-300">COMBINED_FAULT (Critical)</div>
            <p className="mt-1">
              Triggered when both misalignment (&gt;5°) and severe rain fade occur simultaneously,
              preventing false single-cause certainty.
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-xl liquid-glass p-5 space-y-2 text-xs text-slate-300">
        <h2 className="text-base font-semibold text-white mb-2">
          Scientific Standards &amp; Data Sources
        </h2>
        <ul className="space-y-1.5 list-disc list-inside">
          <li>
            <strong>CelesTrak GP API &amp; Skyfield (SGP4):</strong> Near-Earth LEO orbital
            propagation and topocentric Az/El/Range calculation (~1–3 km/day accuracy with fresh
            TLEs).
          </li>
          <li>
            <strong>ITU-R P.618-13 &amp; ITU-R P.838-3 / P.839-4:</strong> International
            telecommunications standard for Earth-space tropospheric rain attenuation modeling.
          </li>
          <li>
            <strong>Open-Meteo &amp; RainViewer:</strong> Real-time local precipitation, hourly UTC
            forecasts, and live global radar tile overlays.
          </li>
          <li>
            <strong>SatNOGS &amp; ESA SatcomWeather:</strong> Open-source ground-station community
            inspiration and weather-correlated link-quality diagnosis methodology.
          </li>
        </ul>
      </section>
    </div>
  );
}
