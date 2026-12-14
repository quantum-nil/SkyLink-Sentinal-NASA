"use client";

import React from "react";

interface SkyPolarPlotProps {
  azimuthDeg: number;
  elevationDeg: number;
  visible: boolean;
  aosAzDeg?: number;
  losAzDeg?: number;
  maxElDeg?: number;
}

function polarToCartesian(cx: number, cy: number, azDeg: number, elDeg: number, maxRadius: number) {
  const clampedEl = Math.max(0, Math.min(90, elDeg));
  const r = ((90 - clampedEl) / 90) * maxRadius;
  const rad = ((azDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

export function SkyPolarPlot({
  azimuthDeg,
  elevationDeg,
  visible,
  aosAzDeg,
  losAzDeg,
  maxElDeg,
}: SkyPolarPlotProps) {
  const size = 260;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 100;

  const satPt = polarToCartesian(cx, cy, azimuthDeg, visible ? elevationDeg : 0, maxR);

  let passPath = "";
  if (aosAzDeg !== undefined && losAzDeg !== undefined && maxElDeg !== undefined) {
    const p1 = polarToCartesian(cx, cy, aosAzDeg, 5, maxR);
    const midAz = (aosAzDeg + losAzDeg) / 2;
    const p2 = polarToCartesian(cx, cy, midAz, maxElDeg, maxR);
    const p3 = polarToCartesian(cx, cy, losAzDeg, 5, maxR);
    passPath = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`;
  }

  return (
    <div className="flex flex-col items-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`Sky polar plot showing satellite at azimuth ${azimuthDeg} degrees and elevation ${elevationDeg} degrees`}
        className="overflow-visible"
      >
        {/* Elevation rings: 0° (horizon), 30°, 60° */}
        <circle cx={cx} cy={cy} r={maxR} fill="#080808" stroke="#D41514" strokeWidth="1.5" strokeOpacity="0.65" />
        <circle cx={cx} cy={cy} r={(maxR * 2) / 3} fill="none" stroke="#17191C" strokeDasharray="3 3" />
        <circle cx={cx} cy={cy} r={maxR / 3} fill="none" stroke="#17191C" strokeDasharray="3 3" />

        {/* Crosshairs */}
        <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy} stroke="#17191C" strokeWidth="1" />
        <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR} stroke="#17191C" strokeWidth="1" />

        {/* Cardinal Labels */}
        <text x={cx} y={cy - maxR - 8} textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="600">
          N (0°)
        </text>
        <text x={cx + maxR + 12} y={cy + 4} textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="600">
          E
        </text>
        <text x={cx} y={cy + maxR + 16} textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="600">
          S (180°)
        </text>
        <text x={cx - maxR - 12} y={cy + 4} textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="600">
          W
        </text>

        {/* Elevation labels */}
        <text x={cx + 4} y={cy - (maxR * 2) / 3 + 12} fill="#64748b" fontSize="9">
          30°
        </text>
        <text x={cx + 4} y={cy - maxR / 3 + 12} fill="#64748b" fontSize="9">
          60°
        </text>

        {/* Next Pass Trajectory Arc */}
        {passPath && (
          <path d={passPath} fill="none" stroke="#929DA7" strokeWidth="2" strokeDasharray="4 3" opacity={0.85} />
        )}

        {/* Vector line from zenith/center to satellite */}
        <line
          x1={cx}
          y1={cy}
          x2={satPt.x}
          y2={satPt.y}
          stroke={visible ? "#929DA7" : "#f59e0b"}
          strokeWidth="1.5"
          opacity={0.75}
        />

        {/* Satellite Marker */}
        <circle
          cx={satPt.x}
          cy={satPt.y}
          r={7}
          fill={visible ? "#929DA7" : "#f59e0b"}
          stroke="#080808"
          strokeWidth="2"
        />
        <circle
          cx={satPt.x}
          cy={satPt.y}
          r={12}
          fill="none"
          stroke={visible ? "#D41514" : "#f59e0b"}
          strokeWidth="1.5"
          opacity={0.7}
        />
      </svg>
      <div className="mt-1 text-xs text-slate-400">
        {visible ? "Above Horizon (Trackable)" : "Below Horizon (Horizon Clamped)"}
      </div>
    </div>
  );
}
