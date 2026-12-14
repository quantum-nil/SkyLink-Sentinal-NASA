"use client";

import React from "react";

interface AzimuthGaugeProps {
  commandedAz: number | null;
  measuredAz: number | null;
  connected: boolean;
}

interface ElevationGaugeProps {
  commandedEl: number | null;
  measuredEl: number | null;
  connected: boolean;
}

function degToPoint(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

export function AzimuthPolarGauge({ commandedAz, measuredAz, connected }: AzimuthGaugeProps) {
  const size = 210;
  const cx = size / 2;
  const cy = size / 2;
  const r = 74;

  const cmdVal = commandedAz ?? 0;
  const cmdPt = degToPoint(cx, cy, r - 4, cmdVal);
  const measPt = measuredAz !== null ? degToPoint(cx, cy, r - 12, measuredAz) : null;

  const err =
    commandedAz !== null && measuredAz !== null
      ? Math.min(Math.abs((commandedAz - measuredAz) % 360), 360 - Math.abs((commandedAz - measuredAz) % 360))
      : null;
  const highErr = err !== null && err > 5;

  return (
    <div className="liquid-glass-tile p-4 flex flex-col items-center">
      <div className="w-full flex items-center justify-between mb-1">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          Azimuth Polar Gauge
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            connected
              ? highErr
                ? "bg-amber-500/20 text-amber-300"
                : "bg-[#D41514]/40 text-[#929DA7]"
              : "bg-slate-800/80 text-slate-400"
          }`}
        >
          {connected ? (highErr ? `Δ ${err?.toFixed(1)}°` : "ACTIVE") : "WAITING"}
        </span>
      </div>

      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`Azimuth polar gauge: commanded ${commandedAz ?? "none"} degrees`}
        className="overflow-visible"
      >
        <circle cx={cx} cy={cy} r={r} fill="#080808" stroke="#D41514" strokeWidth="1.5" strokeOpacity="0.65" />
        <circle cx={cx} cy={cy} r={r * 0.66} fill="none" stroke="#17191C" strokeDasharray="3 3" />
        <circle cx={cx} cy={cy} r={r * 0.33} fill="none" stroke="#17191C" strokeDasharray="3 3" />
        <line x1={cx - r} y1={cy} x2={cx + r} y2={cy} stroke="#17191C" strokeWidth="1" />
        <line x1={cx} y1={cy - r} x2={cx} y2={cy + r} stroke="#17191C" strokeWidth="1" />

        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
          const lblPt = degToPoint(cx, cy, r + 14, deg);
          return (
            <text
              key={deg}
              x={lblPt.x}
              y={lblPt.y + 3}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="9"
              fontWeight="600"
            >
              {deg}°
            </text>
          );
        })}

        {commandedAz !== null && (
          <>
            <line
              x1={cx}
              y1={cy}
              x2={cmdPt.x}
              y2={cmdPt.y}
              stroke="#929DA7"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx={cmdPt.x} cy={cmdPt.y} r={5.5} fill="#929DA7" stroke="#080808" strokeWidth="1.5" />
          </>
        )}

        {measPt && (
          <>
            <line
              x1={cx}
              y1={cy}
              x2={measPt.x}
              y2={measPt.y}
              stroke={highErr ? "#f59e0b" : "#38bdf8"}
              strokeWidth="2"
              strokeDasharray="3 2"
            />
            <circle
              cx={measPt.x}
              cy={measPt.y}
              r={4.5}
              fill={highErr ? "#f59e0b" : "#38bdf8"}
              stroke="#080808"
              strokeWidth="1.5"
            />
          </>
        )}

        <circle cx={cx} cy={cy} r={4} fill="#929DA7" />
      </svg>

      <div className="mt-2 grid grid-cols-2 gap-4 w-full text-center text-xs">
        <div>
          <div className="text-[11px] text-slate-400">Cmd</div>
          <div className="font-mono font-bold text-[#929DA7]">
            {commandedAz !== null ? `${commandedAz.toFixed(1)}°` : "--"}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Actual</div>
          <div className={`font-mono font-bold ${highErr ? "text-amber-300" : "text-white"}`}>
            {measuredAz !== null ? `${measuredAz.toFixed(1)}°` : "Awaiting"}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ElevationSemiGauge({ commandedEl, measuredEl, connected }: ElevationGaugeProps) {
  const width = 220;
  const height = 140;
  const cx = width / 2;
  const cy = 116;
  const r = 82;

  const elToPoint = (elDeg: number, radius: number) => {
    const clamped = Math.max(0, Math.min(180, elDeg));
    const rad = Math.PI - (clamped * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(rad),
      y: cy - radius * Math.sin(rad),
    };
  };

  const cmdPt = commandedEl !== null ? elToPoint(commandedEl, r - 4) : null;
  const measPt = measuredEl !== null ? elToPoint(measuredEl, r - 12) : null;

  const err =
    commandedEl !== null && measuredEl !== null ? Math.abs(commandedEl - measuredEl) : null;
  const highErr = err !== null && err > 5;

  return (
    <div className="liquid-glass-tile p-4 flex flex-col items-center justify-between">
      <div className="w-full flex items-center justify-between mb-1">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          Elevation Semi-Gauge
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            connected
              ? highErr
                ? "bg-amber-500/20 text-amber-300"
                : "bg-[#D41514]/40 text-[#929DA7]"
              : "bg-slate-800/80 text-slate-400"
          }`}
        >
          {connected ? (highErr ? `Δ ${err?.toFixed(1)}°` : "ACTIVE") : "WAITING"}
        </span>
      </div>

      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Elevation semi-circle gauge: commanded ${commandedEl ?? "none"} degrees`}
        className="overflow-visible my-3"
      >
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy} Z`}
          fill="#080808"
          stroke="#D41514"
          strokeWidth="1.5"
          strokeOpacity="0.65"
        />
        <path
          d={`M ${cx - r * 0.6} ${cy} A ${r * 0.6} ${r * 0.6} 0 0 1 ${cx + r * 0.6} ${cy}`}
          fill="none"
          stroke="#17191C"
          strokeDasharray="3 3"
        />

        {[45, 90, 135].map((deg) => {
          const p = elToPoint(deg, r);
          return <line key={deg} x1={cx} y1={cy} x2={p.x} y2={p.y} stroke="#17191C" strokeWidth="1" />;
        })}

        {[0, 45, 90, 135, 180].map((deg) => {
          const lp = elToPoint(deg, r + 14);
          return (
            <text
              key={deg}
              x={lp.x}
              y={lp.y + 3}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="9"
              fontWeight="600"
            >
              {deg}°
            </text>
          );
        })}

        {cmdPt && (
          <>
            <line
              x1={cx}
              y1={cy}
              x2={cmdPt.x}
              y2={cmdPt.y}
              stroke="#929DA7"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx={cmdPt.x} cy={cmdPt.y} r={5.5} fill="#929DA7" stroke="#080808" strokeWidth="1.5" />
          </>
        )}

        {measPt && (
          <>
            <line
              x1={cx}
              y1={cy}
              x2={measPt.x}
              y2={measPt.y}
              stroke={highErr ? "#f59e0b" : "#38bdf8"}
              strokeWidth="2"
              strokeDasharray="3 2"
            />
            <circle
              cx={measPt.x}
              cy={measPt.y}
              r={4.5}
              fill={highErr ? "#f59e0b" : "#38bdf8"}
              stroke="#080808"
              strokeWidth="1.5"
            />
          </>
        )}

        <circle cx={cx} cy={cy} r={4} fill="#929DA7" />
      </svg>

      <div className="mt-2 grid grid-cols-2 gap-4 w-full text-center text-xs">
        <div>
          <div className="text-[11px] text-slate-400">Cmd</div>
          <div className="font-mono font-bold text-[#929DA7]">
            {commandedEl !== null ? `${commandedEl.toFixed(1)}°` : "--"}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Actual</div>
          <div className={`font-mono font-bold ${highErr ? "text-amber-300" : "text-white"}`}>
            {measuredEl !== null ? `${measuredEl.toFixed(1)}°` : "Awaiting"}
          </div>
        </div>
      </div>
    </div>
  );
}
