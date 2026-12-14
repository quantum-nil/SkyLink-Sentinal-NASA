"use client";

import React, { useState } from "react";
import { Radio } from "lucide-react";

interface WeatherRadarOverlayProps {
  lat: number;
  lon: number;
  radar: {
    host: string;
    path: string;
    time_unix: number;
    data_source: string;
  } | null;
}

function latLonToTile(lat: number, lon: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const xFloat = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const xTile = Math.floor(xFloat);
  const yTile = Math.floor(yFloat);
  return {
    xTile,
    yTile,
    offsetX: xFloat - xTile,
    offsetY: yFloat - yTile,
    maxIndex: n,
  };
}

export function WeatherRadarOverlay({ lat, lon, radar }: WeatherRadarOverlayProps) {
  const [zoom, setZoom] = useState<number>(7);
  const { xTile, yTile, offsetX, offsetY, maxIndex } = latLonToTile(lat, lon, zoom);

  // Build 3x3 slippy tile grid centered on station's tile
  const gridOffsets = [-1, 0, 1];
  const pinLeftPct = ((1 + offsetX) / 3) * 100;
  const pinTopPct = ((1 + offsetY) / 3) * 100;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-300">
          Station:{" "}
          <span className="font-mono text-[#929DA7]">
            {lat.toFixed(3)}°, {lon.toFixed(3)}°
          </span>{" "}
          •{" "}
          <span>
            {radar
              ? `RainViewer Live (${new Date(radar.time_unix * 1000).toISOString().slice(11, 16)}Z)`
              : "Base Map (Radar Unavailable)"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-slate-400">Zoom:</span>
          {[6, 7, 8].map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => setZoom(z)}
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] border ${
                zoom === z
                  ? "border-[#929DA7] bg-[#D41514]/40 text-white"
                  : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              z{z}
            </button>
          ))}
        </div>
      </div>

      {/* 3x3 Tile Viewport */}
      <div className="relative w-full h-64 overflow-hidden rounded-xl border border-[#929DA7]/25 bg-[#080808]">
        <div className="grid grid-cols-3 grid-rows-3 w-full h-full">
          {gridOffsets.map((dy) =>
            gridOffsets.map((dx) => {
              const tx = (((xTile + dx) % maxIndex) + maxIndex) % maxIndex;
              const ty = Math.max(0, Math.min(maxIndex - 1, yTile + dy));
              const baseUrl = `https://basemaps.cartocdn.com/dark_all/${zoom}/${tx}/${ty}.png`;
              const radarUrl = radar
                ? `${radar.host}${radar.path}/256/${zoom}/${tx}/${ty}/2/1_1.png`
                : null;
              return (
                <div key={`${dx}_${dy}`} className="relative w-full h-full overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={baseUrl}
                    alt=""
                    className="w-full h-full object-cover opacity-85 select-none"
                    draggable={false}
                  />
                  {radarUrl && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={radarUrl}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover opacity-75 select-none"
                      draggable={false}
                    />
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Ground Station Radar Crosshair Pin */}
        <div
          style={{ left: `${pinLeftPct}%`, top: `${pinTopPct}%` }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
        >
          <div className="relative flex h-7 w-7 items-center justify-center rounded-full bg-[#D41514]/60 ring-2 ring-[#929DA7] shadow-lg">
            <Radio className="h-3.5 w-3.5 text-white" aria-hidden="true" />
          </div>
          <span className="mt-1 rounded bg-[#080808]/85 px-1.5 py-0.5 text-[10px] font-semibold text-[#929DA7] border border-[#929DA7]/30 whitespace-nowrap">
            Ground Station
          </span>
        </div>
      </div>

      {/* Radar Intensity Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>Precipitation Intensity:</span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-sky-400" /> Light
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Moderate
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> Heavy
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> Severe
          </span>
        </div>
      </div>
    </div>
  );
}
