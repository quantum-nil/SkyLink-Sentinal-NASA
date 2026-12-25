"use client";

import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { ConstellationResponse, GroundTrackPoint, GroundTrackResponse } from "@/lib/api";

interface OpenStreetMapViewProps {
  trackData: GroundTrackResponse | null;
  constellationData?: ConstellationResponse | null;
  constellationMode?: boolean;
  visible: boolean;
}

const EARTH_RADIUS_M = 6371000;

function splitAntimeridian(points: GroundTrackPoint[]): Array<Array<[number, number]>> {
  const segments: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];
  for (const pt of points) {
    if (
      current.length > 0 &&
      Math.abs(pt.lon - current[current.length - 1][1]) > 180
    ) {
      if (current.length >= 2) segments.push(current);
      current = [[pt.lat, pt.lon]];
    } else {
      current.push([pt.lat, pt.lon]);
    }
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

function makeCircleIcon(color: string, glowColor: string, size = 14): L.DivIcon {
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="
      width:${size}px;
      height:${size}px;
      border-radius:9999px;
      background:${color};
      border:2px solid #ffffff;
      box-shadow:0 0 12px ${glowColor}, 0 0 4px #000000;
    "></div>`,
  });
}

export function OpenStreetMapView({
  trackData,
  constellationData = null,
  constellationMode = false,
  visible,
}: OpenStreetMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);
  const hasCenteredRef = useRef<boolean>(false);

  const [darkTiles, setDarkTiles] = useState<boolean>(true);

  // Initialize Leaflet OpenStreetMap instance once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [22.5726, 88.3639],
      zoom: 3,
      minZoom: 2,
      maxZoom: 18,
      worldCopyJump: true,
      attributionControl: true,
    });

    const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 18,
      className: "osm-dark-tiles",
    }).addTo(map);

    const group = L.layerGroup().addTo(map);

    mapRef.current = map;
    tileLayerRef.current = tiles;
    overlayGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      overlayGroupRef.current = null;
      hasCenteredRef.current = false;
    };
  }, []);

  // Toggle dark/standard OpenStreetMap tile styling
  useEffect(() => {
    const container = tileLayerRef.current?.getContainer();
    if (!container) return;
    if (darkTiles) {
      container.classList.add("osm-dark-tiles");
    } else {
      container.classList.remove("osm-dark-tiles");
    }
  }, [darkTiles]);

  // Update satellite, ground track, footprint & station overlays
  useEffect(() => {
    const map = mapRef.current;
    const group = overlayGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (constellationMode && constellationData) {
      const { station, satellites } = constellationData;

      // Ground station marker
      L.marker([station.lat, station.lon], {
        icon: makeCircleIcon("#fbbf24", "rgba(251,191,36,0.9)", 14),
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.4;">
            <strong>Ground Station</strong><br/>
            Lat: ${station.lat.toFixed(2)}&deg;, Lon: ${station.lon.toFixed(2)}&deg;
          </div>`
        )
        .addTo(group);

      for (const sat of satellites) {
        const segs = splitAntimeridian(sat.track);
        for (const seg of segs) {
          L.polyline(seg, {
            color: sat.color || "#38bdf8",
            weight: 2,
            opacity: 0.75,
          }).addTo(group);
        }

        L.marker([sat.current.lat, sat.current.lon], {
          icon: makeCircleIcon(sat.color || "#38bdf8", sat.color || "#38bdf8", 12),
        })
          .bindPopup(
            `<div style="font-size:12px;line-height:1.4;">
              <strong>${sat.name}</strong> (NORAD ${sat.norad_id})<br/>
              Lat: ${sat.current.lat.toFixed(2)}&deg;, Lon: ${sat.current.lon.toFixed(2)}&deg;<br/>
              Alt: ${sat.current.alt_km.toFixed(1)} km &bull; ${sat.visible ? "VISIBLE" : "BELOW HORIZON"}
            </div>`
          )
          .addTo(group);
      }

      if (!hasCenteredRef.current) {
        map.setView([station.lat, station.lon], 2);
        hasCenteredRef.current = true;
      }
      return;
    }

    if (!trackData) return;

    const { current, station, track, footprint_radius_deg, satellite, norad_id } = trackData;

    // Orbital ground track split cleanly across the antimeridian
    const segs = splitAntimeridian(track);
    for (const seg of segs) {
      L.polyline(seg, {
        color: "#38bdf8",
        weight: 2.5,
        opacity: 0.85,
      }).addTo(group);
    }

    // Horizon coverage footprint circle
    const radiusMeters = Math.min(
      Math.max(10000, (footprint_radius_deg * Math.PI * EARTH_RADIUS_M) / 180),
      5500000
    );
    L.circle([current.lat, current.lon], {
      radius: radiusMeters,
      color: "#b8860b",
      weight: 2,
      fillColor: "#8f00ff",
      fillOpacity: 0.14,
      dashArray: "6 4",
    }).addTo(group);

    // Line connecting ground station to satellite subpoint when visible
    if (visible) {
      L.polyline(
        [
          [station.lat, station.lon],
          [current.lat, current.lon],
        ],
        {
          color: "#34d399",
          weight: 2,
          dashArray: "4 4",
          opacity: 0.85,
        }
      ).addTo(group);
    }

    // Ground Station marker
    L.marker([station.lat, station.lon], {
      icon: makeCircleIcon("#fbbf24", "rgba(251,191,36,0.9)", 14),
    })
      .bindPopup(
        `<div style="font-size:12px;line-height:1.4;">
          <strong>Ground Station</strong><br/>
          Lat: ${station.lat.toFixed(2)}&deg;, Lon: ${station.lon.toFixed(2)}&deg;
        </div>`
      )
      .addTo(group);

    // Active Satellite marker
    const satColor = visible ? "#34d399" : "#f59e0b";
    L.marker([current.lat, current.lon], {
      icon: makeCircleIcon(satColor, satColor, 16),
    })
      .bindPopup(
        `<div style="font-size:12px;line-height:1.4;">
          <strong>${satellite}</strong> (NORAD ${norad_id})<br/>
          Lat: ${current.lat.toFixed(2)}&deg;, Lon: ${current.lon.toFixed(2)}&deg;<br/>
          Alt: ${current.alt_km.toFixed(1)} km &bull; ${visible ? "VISIBLE" : "BELOW HORIZON"}
        </div>`
      )
      .addTo(group);

    if (!hasCenteredRef.current) {
      map.setView([current.lat, current.lon], 3);
      hasCenteredRef.current = true;
    }
  }, [trackData, constellationData, constellationMode, visible]);

  const centerOnSat = () => {
    const map = mapRef.current;
    if (!map || !trackData) return;
    map.setView([trackData.current.lat, trackData.current.lon], Math.max(map.getZoom(), 3), {
      animate: true,
    });
  };

  const centerOnStation = () => {
    const map = mapRef.current;
    const station = constellationMode ? constellationData?.station : trackData?.station;
    if (!map || !station) return;
    map.setView([station.lat, station.lon], Math.max(map.getZoom(), 4), {
      animate: true,
    });
  };

  return (
    <div className="relative h-[360px] w-full overflow-hidden rounded-xl border border-white/15 bg-[#05081F]">
      <div
        ref={containerRef}
        className="h-full w-full z-0"
        aria-label="Interactive OpenStreetMap showing satellite subpoint, ground track, coverage footprint, and ground station"
      />

      {/* Top-right Map Controls */}
      <div className="pointer-events-auto absolute top-2.5 right-2.5 z-[400] flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setDarkTiles((d) => !d)}
          className="rounded-md border border-white/20 bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur-md hover:bg-[#8F00FF]/70 hover:text-white"
        >
          {darkTiles ? "Standard OSM" : "Dark OSM"}
        </button>
        {!constellationMode && trackData && (
          <button
            type="button"
            onClick={centerOnSat}
            className="rounded-md border border-white/20 bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 backdrop-blur-md hover:bg-emerald-600/60 hover:text-white"
          >
            Center Sat
          </button>
        )}
        <button
          type="button"
          onClick={centerOnStation}
          className="rounded-md border border-white/20 bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-[#FBBF24] backdrop-blur-md hover:bg-[#B8860B]/60 hover:text-white"
        >
          Center Station
        </button>
      </div>

      {/* Bottom Status Bar */}
      <div className="pointer-events-none absolute bottom-2 left-2.5 right-2.5 z-[400] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-200 bg-black/70 px-3 py-1 rounded-md border border-white/10 backdrop-blur-sm">
        {constellationMode && constellationData ? (
          <span>
            OpenStreetMap &bull; Constellation: {constellationData.satellites.length} satellites
          </span>
        ) : trackData ? (
          <>
            <span>
              Subpoint: {trackData.current.lat.toFixed(2)}&deg;, {trackData.current.lon.toFixed(2)}&deg;
            </span>
            <span>Footprint Radius: &plusmn;{trackData.footprint_radius_deg.toFixed(1)}&deg;</span>
          </>
        ) : (
          <span>Waiting for ground-track telemetry...</span>
        )}
        <span className="text-slate-400">Drag to pan &bull; Scroll to zoom</span>
      </div>
    </div>
  );
}
