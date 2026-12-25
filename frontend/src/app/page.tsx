"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  Radar,
  Play,
  Square,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  Compass,
  Satellite,
  Globe,
  FastForward,
  Pause,
  Wifi,
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import {
  api,
  ConstellationResponse,
  GroundTrackResponse,
  NextPassTimelineResponse,
  PassInfo,
  SatellitePosition,
  SatelliteSummary,
} from "@/lib/api";
import { SkyPolarPlot } from "@/components/SkyPolarPlot";

const OpenStreetMapView = dynamic(
  () => import("@/components/OpenStreetMapView").then((m) => m.OpenStreetMapView),
  {
    ssr: false,
    loading: () => (
      <div className="h-[360px] flex items-center justify-center text-xs text-slate-400">
        Loading OpenStreetMap...
      </div>
    ),
  }
);

const EarthGlobe3D = dynamic(
  () => import("@/components/EarthGlobe3D").then((m) => m.EarthGlobe3D),
  {
    ssr: false,
    loading: () => (
      <div className="h-[340px] flex items-center justify-center text-xs text-slate-400">
        Initializing 3D WebGL Orbital Globe...
      </div>
    ),
  }
);

const SkyDome3D = dynamic(
  () => import("@/components/SkyDome3D").then((m) => m.SkyDome3D),
  { ssr: false }
);

const TelemetryRibbon3D = dynamic(
  () => import("@/components/TelemetryRibbon3D").then((m) => m.TelemetryRibbon3D),
  { ssr: false }
);

const AxonHeroSection = dynamic(
  () => import("@/components/AxonHeroSection").then((m) => m.AxonHeroSection),
  { ssr: false }
);

interface TelemetryPoint {
  time: string;
  azimuth: number;
  elevation: number;
  distance_km: number;
}

export default function MissionControlPage() {
  const [satellites, setSatellites] = useState<SatelliteSummary[]>([]);
  const [selectedNorad, setSelectedNorad] = useState<number>(25544);
  const [customNorad, setCustomNorad] = useState<string>("");
  const [position, setPosition] = useState<SatellitePosition | null>(null);
  const [groundTrack, setGroundTrack] = useState<GroundTrackResponse | null>(null);
  const [passes, setPasses] = useState<PassInfo[]>([]);
  const [trackingActive, setTrackingActive] = useState(false);
  const [daemonInfo, setDaemonInfo] = useState<{
    running: boolean;
    tickCount: number;
    lastTick: string | null;
  }>({ running: false, tickCount: 0, lastTick: null });
  const [history, setHistory] = useState<TelemetryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [skyViewMode, setSkyViewMode] = useState<"2D" | "3D">("3D");
  const [chartsMode, setChartsMode] = useState<"2D" | "3D">("3D");
  const [mapMode, setMapMode] = useState<"OSM" | "3D">("OSM");
  const [constellationMode, setConstellationMode] = useState<boolean>(false);
  const [constellationData, setConstellationData] = useState<ConstellationResponse | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);

  // Pass Time-Lapse Demo Player state
  const [timelapse, setTimelapse] = useState<NextPassTimelineResponse | null>(null);
  const [timelapsePlaying, setTimelapsePlaying] = useState<boolean>(false);
  const [timelapseIndex, setTimelapseIndex] = useState<number>(0);
  const [timelapseSpeed, setTimelapseSpeed] = useState<10 | 30 | 60>(30);

  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadSatellites = useCallback(async () => {
    try {
      const [res, trk] = await Promise.all([api.getSatellites(), api.getTrackingState()]);
      setSatellites(res.satellites);
      if (trk.active_norad_id) {
        setSelectedNorad(trk.active_norad_id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load satellites");
    }
  }, []);

  const fetchPositionAndTracking = useCallback(
    async (noradId: number, record = false) => {
      try {
        const [pos, trk] = await Promise.all([
          api.getSatellite(noradId, record),
          api.getTrackingState(),
        ]);
        setPosition(pos);
        setTrackingActive(trk.tracking_active && trk.active_norad_id === noradId);
        setDaemonInfo({
          running: trk.daemon_running,
          tickCount: trk.daemon_tick_count,
          lastTick: trk.daemon_last_tick,
        });
        setError(null);

        const timeLabel = new Date(pos.timestamp).toISOString().slice(11, 19);
        setHistory((prev) => {
          const next = [
            ...prev,
            {
              time: timeLabel,
              azimuth: pos.azimuth,
              elevation: pos.elevation,
              distance_km: pos.distance_km,
            },
          ];
          return next.slice(-30);
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to fetch satellite data");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const fetchPasses = useCallback(async (noradId: number, force = false) => {
    try {
      const res = await api.getPasses(noradId, 24, force);
      setPasses(res.passes);
    } catch {
      setPasses([]);
    }
  }, []);

  const fetchGroundTrack = useCallback(async (noradId: number) => {
    try {
      const gt = await api.getGroundTrack(noradId, 15, 75);
      setGroundTrack(gt);
    } catch {
      setGroundTrack(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadSatellites();
    });
    return () => {
      cancelled = true;
    };
  }, [loadSatellites]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setHistory([]);
      setLoading(true);
      setTimelapse(null);
      setTimelapsePlaying(false);
      setTimelapseIndex(0);
      api.setActiveSatellite(selectedNorad).catch(() => {});
      fetchPositionAndTracking(selectedNorad, true);
      fetchPasses(selectedNorad);
      fetchGroundTrack(selectedNorad);
    });

    // WebSocket real-time telemetry stream (falls back to polling if disconnected)
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(api.getWsTelemetryUrl());
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => setWsConnected(false);
      ws.onerror = () => setWsConnected(false);
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.position && msg.position.norad_id === selectedNorad) {
            setPosition(msg.position);
            setLoading(false);
            const tl = new Date(msg.position.timestamp).toISOString().slice(11, 19);
            setHistory((prev) =>
              [
                ...prev,
                {
                  time: tl,
                  azimuth: msg.position.azimuth,
                  elevation: msg.position.elevation,
                  distance_km: msg.position.distance_km,
                },
              ].slice(-30)
            );
          }
          if (msg.tracking && msg.tracking.active_norad_id === selectedNorad) {
            setTrackingActive(msg.tracking.tracking_active);
            setDaemonInfo((prev) => ({
              ...prev,
              running: msg.tracking.daemon_running,
              tickCount: msg.tracking.daemon_tick_count,
            }));
          }
        } catch {
          // ignore malformed ws frame
        }
      };
    } catch {
      Promise.resolve().then(() => {
        if (!cancelled) setWsConnected(false);
      });
    }

    const interval = setInterval(() => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        fetchPositionAndTracking(selectedNorad, false);
      }
    }, 3000);
    const trackInterval = setInterval(() => {
      fetchGroundTrack(selectedNorad);
    }, 30000);
    return () => {
      cancelled = true;
      if (ws) ws.close();
      clearInterval(interval);
      clearInterval(trackInterval);
    };
  }, [selectedNorad, fetchPositionAndTracking, fetchPasses, fetchGroundTrack]);

  // Constellation data loader when Constellation Mode is enabled
  useEffect(() => {
    if (!constellationMode) return;
    api.getConstellation().then(setConstellationData).catch(() => {});
  }, [constellationMode]);

  // Time-Lapse playback timer
  useEffect(() => {
    if (!timelapsePlaying || !timelapse || timelapse.frames.length === 0) return;
    const intervalMs = Math.max(120, Math.round(10000 / timelapseSpeed));
    const id = setInterval(() => {
      setTimelapseIndex((prev) => {
        if (prev + 1 >= timelapse.frames.length) {
          setTimelapsePlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => clearInterval(id);
  }, [timelapsePlaying, timelapse, timelapseSpeed]);

  const handleLoadTimelapse = async () => {
    setError(null);
    try {
      const tl = await api.getNextPassTimeline(selectedNorad, 10);
      if (tl.frames.length === 0) {
        setActionMsg("No upcoming pass above 5° in next 48h to preview.");
        return;
      }
      setTimelapse(tl);
      setTimelapseIndex(0);
      setTimelapsePlaying(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load pass time-lapse");
    }
  };

  const handleSelectCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const id = parseInt(customNorad.trim(), 10);
    if (!Number.isNaN(id) && id > 0) {
      setSelectedNorad(id);
      setCustomNorad("");
    }
  };

  const handleToggleTracking = async () => {
    setActionMsg(null);
    try {
      if (trackingActive) {
        await api.stopTracking();
        setTrackingActive(false);
        setActionMsg("Tracking stopped.");
      } else {
        await api.startTracking(selectedNorad);
        setTrackingActive(true);
        setActionMsg("Tracking started — sending Skyfield Az/El to antenna controller.");
      }
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "Tracking action failed");
    }
  };

  const nextPass = passes.length > 0 ? passes[0] : null;
  const activeFrame =
    timelapse && timelapse.frames.length > 0 ? timelapse.frames[timelapseIndex] : null;
  const displayAz = activeFrame ? activeFrame.azimuth : position?.azimuth ?? 0;
  const displayEl = activeFrame ? activeFrame.elevation : position?.elevation ?? 0;
  const displayVisible = activeFrame ? activeFrame.elevation > 0 : position?.visible ?? false;
  const displayTrackData =
    activeFrame && groundTrack
      ? {
          ...groundTrack,
          current: { lat: activeFrame.lat, lon: activeFrame.lon, alt_km: activeFrame.alt_km },
        }
      : groundTrack;

  return (
    <div>
      {/* Full-Bleed GPU Particle & Fluid WebGL Page Hero */}
      <AxonHeroSection />

      <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 md:px-6 space-y-6">
        {/* Header + Satellite Selector */}
      <div
        id="mission-control-dashboard"
        className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between scroll-mt-20"
      >
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Radar className="h-6 w-6 text-[#B8860B]" aria-hidden="true" />
            Mission Control
          </h1>
          <p className="text-sm text-slate-400">
            Real-time orbital propagation via CelesTrak TLEs &amp; Skyfield SGP4
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="sat-select" className="sr-only">
            Select Satellite
          </label>
          <select
            id="sat-select"
            value={selectedNorad}
            onChange={(e) => setSelectedNorad(Number(e.target.value))}
            className="liquid-input px-3 py-2 text-sm"
          >
            {satellites.map((s) => (
              <option key={s.norad_id} value={s.norad_id}>
                {s.name} (NORAD {s.norad_id})
              </option>
            ))}
          </select>

          <form onSubmit={handleSelectCustom} className="flex items-center gap-1.5">
            <input
              type="number"
              placeholder="Custom NORAD ID"
              value={customNorad}
              onChange={(e) => setCustomNorad(e.target.value)}
              aria-label="Custom NORAD ID"
              className="w-36 liquid-input px-3 py-2 text-sm placeholder:text-slate-500"
            />
            <button
              type="submit"
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              Load
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              fetchPositionAndTracking(selectedNorad, true);
              fetchPasses(selectedNorad, true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B8860B]/40 bg-[#000370]/40 px-3 py-2 text-xs font-semibold text-[#B8860B] hover:bg-[#8F00FF]/30"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh TLE
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {actionMsg && (
        <div className="rounded-lg border border-[#B8860B]/30 bg-[#000370]/40 px-4 py-2.5 text-xs text-[#c8e3cc]">
          {actionMsg}
        </div>
      )}

      {/* Top Grid: Satellite Overview + Sky Polar Plot */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Satellite Overview & Controls */}
        <section className="lg:col-span-2 rounded-xl liquid-glass p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <Satellite className="h-5 w-5 text-[#B8860B]" aria-hidden="true" />
                <h2 className="text-lg font-bold text-white">
                  {position ? position.satellite : loading ? "Loading..." : "No Satellite"}
                </h2>
                {position && (
                  <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-mono text-slate-300">
                    NORAD {position.norad_id} • {position.orbital_regime}
                  </span>
                )}
              </div>
              {position && (
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                  <span>Source: {position.data_source}</span>
                  <span>•</span>
                  <span>
                    TLE Age:{" "}
                    {position.tle_age_hours !== null ? `${position.tle_age_hours}h` : "Unknown"}
                  </span>
                  {position.tle_stale && (
                    <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      TLE older than 24h
                    </span>
                  )}
                </div>
              )}
            </div>

            {position && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  position.visible
                    ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                    : "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40"
                }`}
              >
                {position.visible ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    VISIBLE ABOVE HORIZON
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    BELOW HORIZON
                  </>
                )}
              </span>
            )}
          </div>

          {/* Primary Telemetry Metrics */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="liquid-glass-tile p-3.5">
              <div className="text-xs text-slate-400">Azimuth</div>
              <div className="mt-1 text-2xl font-bold font-mono text-[#B8860B]">
                {activeFrame
                  ? `${activeFrame.azimuth.toFixed(2)}°`
                  : position
                  ? `${position.azimuth.toFixed(2)}°`
                  : "--"}
              </div>
            </div>
            <div className="liquid-glass-tile p-3.5">
              <div className="text-xs text-slate-400">Elevation</div>
              <div
                className={`mt-1 text-2xl font-bold font-mono ${
                  displayVisible ? "text-emerald-300" : "text-amber-300"
                }`}
              >
                {activeFrame
                  ? `${activeFrame.elevation.toFixed(2)}°`
                  : position
                  ? `${position.elevation.toFixed(2)}°`
                  : "--"}
              </div>
            </div>
            <div className="liquid-glass-tile p-3.5">
              <div className="text-xs text-slate-400">Doppler Shift</div>
              <div className="mt-1 text-2xl font-bold font-mono text-white">
                {activeFrame
                  ? `${activeFrame.doppler_shift_khz > 0 ? "+" : ""}${activeFrame.doppler_shift_khz.toFixed(1)} kHz`
                  : position?.doppler_shift_khz !== null && position?.doppler_shift_khz !== undefined
                  ? `${position.doppler_shift_khz > 0 ? "+" : ""}${position.doppler_shift_khz.toFixed(1)} kHz`
                  : "--"}
              </div>
            </div>
            <div className="liquid-glass-tile p-3.5">
              <div className="text-xs text-slate-400">FSPL / Range</div>
              <div className="mt-1 text-xl font-bold font-mono text-white">
                {activeFrame
                  ? `${activeFrame.fspl_db.toFixed(1)} dB`
                  : position?.fspl_db !== null && position?.fspl_db !== undefined
                  ? `${position.fspl_db.toFixed(1)} dB`
                  : "--"}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {activeFrame
                  ? `${activeFrame.distance_km.toFixed(0)} km`
                  : position
                  ? `${position.distance_km.toFixed(0)} km`
                  : ""}
              </div>
            </div>
          </div>

          {/* Subpoint & Tracking Controls */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between pt-2">
            <div className="text-xs text-slate-400 space-y-1">
              <div>
                Subpoint:{" "}
                <span className="font-mono text-slate-200">
                  {position
                    ? `${position.subpoint_lat.toFixed(2)}°, ${position.subpoint_lon.toFixed(2)}°`
                    : "--"}
                </span>{" "}
                • Velocity:{" "}
                <span className="font-mono text-slate-200">
                  {position?.velocity_km_s ? `${position.velocity_km_s} km/s` : "--"}
                </span>
              </div>
              <div>
                Last Update:{" "}
                <span className="font-mono text-slate-300">
                  {position ? position.timestamp : "--"}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  wsConnected
                    ? "bg-[#8F00FF]/35 text-[#B8860B] ring-1 ring-[#B8860B]/40"
                    : "bg-slate-800 text-slate-400"
                }`}
              >
                <Wifi className="h-3 w-3" aria-hidden="true" />
                {wsConnected ? "WS LIVE" : "POLL"}
              </span>

              <button
                type="button"
                onClick={handleLoadTimelapse}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#B8860B]/40 bg-[#000370]/40 px-3 py-2 text-xs font-semibold text-[#B8860B] hover:bg-[#8F00FF]/35"
              >
                <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
                Time-Lapse Next Pass
              </button>

              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  trackingActive
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                    : "bg-slate-800 text-slate-300"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    trackingActive ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
                  }`}
                />
                {trackingActive
                  ? `Daemon Tracking (${daemonInfo.tickCount} ticks)`
                  : daemonInfo.running
                  ? "Tracking: OFF (Daemon Ready)"
                  : "Tracking: OFF"}
              </span>

              <button
                type="button"
                onClick={handleToggleTracking}
                disabled={!trackingActive && (!position || !position.visible)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                  trackingActive
                    ? "bg-rose-500 text-white hover:bg-rose-400"
                    : "bg-[#8F00FF] text-white hover:bg-[#B8860B] disabled:cursor-not-allowed disabled:opacity-40"
                }`}
              >
                {trackingActive ? (
                  <>
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    Stop Tracking
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Start Tracking
                  </>
                )}
              </button>
            </div>
          </div>
        </section>

        {/* Sky Polar Plot / 3D Sky Dome */}
        <section className="rounded-xl liquid-glass p-5 flex flex-col items-center justify-between">
          <div className="w-full flex items-center justify-between pb-2 gap-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Compass className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
              Sky View
            </h2>
            <div className="flex items-center gap-2">
              {nextPass && (
                <span className="text-[11px] text-[#B8860B] hidden sm:inline">
                  Max El: {nextPass.max_elevation_deg}°
                </span>
              )}
              <div className="inline-flex rounded-full border border-white/15 bg-black/30 p-0.5 text-[11px]">
                {(["2D", "3D"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSkyViewMode(m)}
                    className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                      skyViewMode === m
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
          {skyViewMode === "3D" ? (
            <SkyDome3D
              azimuthDeg={displayAz}
              elevationDeg={displayEl}
              visible={displayVisible}
              aosAzDeg={nextPass?.aos_azimuth_deg}
              losAzDeg={nextPass?.los_azimuth_deg}
              maxElDeg={nextPass?.max_elevation_deg}
            />
          ) : (
            <SkyPolarPlot
              azimuthDeg={displayAz}
              elevationDeg={displayEl}
              visible={displayVisible}
              aosAzDeg={nextPass?.aos_azimuth_deg}
              losAzDeg={nextPass?.los_azimuth_deg}
              maxElDeg={nextPass?.max_elevation_deg}
            />
          )}
        </section>
      </div>

      {/* Pass Time-Lapse Scrubber Bar (when active) */}
      {timelapse && timelapse.frames.length > 0 && (
        <section className="rounded-xl liquid-glass p-4 border-[#B8860B]/40 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-[#8F00FF]/40 px-2.5 py-0.5 text-[11px] font-bold text-[#B8860B]">
                TIME-LAPSE PREVIEW
              </span>
              <span className="font-semibold text-white">{timelapse.satellite}</span>
              <span className="font-mono text-slate-300">
                {activeFrame?.timestamp.slice(0, 19)}Z
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTimelapsePlaying(!timelapsePlaying)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#8F00FF] px-3 py-1 text-xs font-semibold text-white"
              >
                {timelapsePlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {timelapsePlaying ? "Pause" : "Play"}
              </button>
              {([10, 30, 60] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setTimelapseSpeed(sp)}
                  className={`rounded px-2 py-1 text-[11px] font-mono ${
                    timelapseSpeed === sp
                      ? "bg-[#B8860B] text-[#000000] font-bold"
                      : "bg-white/10 text-slate-300"
                  }`}
                >
                  {sp}×
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setTimelapsePlaying(false);
                  setTimelapse(null);
                }}
                className="rounded-lg border border-white/15 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10"
              >
                Exit
              </button>
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={timelapse.frames.length - 1}
            value={timelapseIndex}
            onChange={(e) => {
              setTimelapsePlaying(false);
              setTimelapseIndex(Number(e.target.value));
            }}
            aria-label="Time-lapse pass scrubber"
            className="w-full accent-[#B8860B]"
          />
        </section>
      )}

      {/* Interactive OpenStreetMap / 3D Orbital Globe & Constellation Mode */}
      <section className="rounded-xl liquid-glass p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Globe className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
            {mapMode === "OSM" ? "OpenStreetMap" : "3D Orbital Globe"} &amp;{" "}
            {constellationMode ? "LEO Constellation" : "Coverage Footprint"}
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
            <div className="inline-flex rounded-full border border-white/15 bg-black/30 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setMapMode("OSM")}
                className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                  mapMode === "OSM" ? "bg-[#8F00FF] text-white" : "text-slate-300"
                }`}
              >
                OpenStreetMap
              </button>
              <button
                type="button"
                onClick={() => setMapMode("3D")}
                className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                  mapMode === "3D" ? "bg-[#8F00FF] text-white" : "text-slate-300"
                }`}
              >
                3D Globe
              </button>
            </div>
            <div className="inline-flex rounded-full border border-white/15 bg-black/30 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setConstellationMode(false)}
                className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                  !constellationMode ? "bg-[#8F00FF] text-white" : "text-slate-300"
                }`}
              >
                Single Sat
              </button>
              <button
                type="button"
                onClick={() => setConstellationMode(true)}
                className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                  constellationMode ? "bg-[#8F00FF] text-white" : "text-slate-300"
                }`}
              >
                Constellation (5)
              </button>
            </div>
          </div>
        </div>

        {constellationMode && constellationData && constellationData.conflicts.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs text-amber-200">
            <strong>Pass Overlap Detected (Next 12h):</strong>{" "}
            {constellationData.conflicts[0].sat_a} &amp; {constellationData.conflicts[0].sat_b}{" "}
            overlap at {constellationData.conflicts[0].overlap_start_utc.slice(11, 19)}Z.
          </div>
        )}

        {mapMode === "OSM" ? (
          <OpenStreetMapView
            trackData={displayTrackData}
            constellationData={constellationData}
            constellationMode={constellationMode}
            visible={displayVisible}
          />
        ) : (
          <EarthGlobe3D
            trackData={displayTrackData}
            constellationData={constellationData}
            constellationMode={constellationMode}
            visible={displayVisible}
          />
        )}
      </section>

      {/* Live Charts (2D / 3D Toggle) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl liquid-glass p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold text-white">
              Azimuth &amp; Elevation vs Time (Live Skyfield Stream)
            </h2>
            <div className="inline-flex rounded-full border border-white/15 bg-black/30 p-0.5 text-[11px]">
              {(["2D", "3D"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setChartsMode(m)}
                  className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                    chartsMode === m
                      ? "bg-[#8F00FF] text-white"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          {chartsMode === "3D" ? (
            <TelemetryRibbon3D
              series={[
                {
                  name: "Azimuth",
                  color: 0xb8860b,
                  values: history.map((h) => h.azimuth),
                  zOffset: -0.28,
                },
                {
                  name: "Elevation",
                  color: 0x38bdf8,
                  values: history.map((h) => h.elevation),
                  zOffset: 0.28,
                },
              ]}
              minVal={-90}
              maxVal={360}
              legendText="Green: Azimuth (°) • Blue: Elevation (°)"
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#000370" />
                  <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#000000",
                      borderColor: "#8F00FF",
                      color: "#f8fafc",
                    }}
                  />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="azimuth"
                    name="Azimuth (°)"
                    stroke="#B8860B"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="elevation"
                    name="Elevation (°)"
                    stroke="#8F00FF"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl liquid-glass p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold text-white">
              Slant Range vs Time (km)
            </h2>
            <div className="inline-flex rounded-full border border-white/15 bg-black/30 p-0.5 text-[11px]">
              {(["2D", "3D"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setChartsMode(m)}
                  className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                    chartsMode === m
                      ? "bg-[#8F00FF] text-white"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          {chartsMode === "3D" ? (
            <TelemetryRibbon3D
              series={[
                {
                  name: "Slant Range",
                  color: 0xb8860b,
                  values: history.map((h) => h.distance_km),
                  zOffset: 0,
                },
              ]}
              legendText="3D Slant Range Curtain (km over Time)"
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#000370" />
                  <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} domain={["auto", "auto"]} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#000000",
                      borderColor: "#8F00FF",
                      color: "#f8fafc",
                    }}
                  />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="distance_km"
                    name="Range (km)"
                    stroke="#B8860B"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Upcoming Pass Schedule */}
      <section className="rounded-xl liquid-glass p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-white">
            Upcoming Visibility Passes (Next 24h, Min El 5°)
          </h2>
          <span className="text-xs text-slate-400">
            Computed from CelesTrak TLEs via Skyfield
          </span>
        </div>

        {passes.length === 0 ? (
          <div className="rounded-lg border border-slate-800 bg-[#000000]/75 p-6 text-center text-sm text-slate-400">
            No upcoming passes above 5° elevation in the next 24 hours for this satellite.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs uppercase text-slate-400">
                  <th className="py-2.5 pr-4">AOS (UTC)</th>
                  <th className="py-2.5 pr-4">Peak (UTC)</th>
                  <th className="py-2.5 pr-4">LOS (UTC)</th>
                  <th className="py-2.5 pr-4">Max Elevation</th>
                  <th className="py-2.5 pr-4">AOS / LOS Az</th>
                  <th className="py-2.5 pr-4">Duration</th>
                  <th className="py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {passes.map((p) => (
                  <tr key={p.pass_id} className="hover:bg-slate-800/30">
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
                    <td className="py-2.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          p.is_currently_active
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {p.is_currently_active ? "ACTIVE" : "UPCOMING"}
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
    </div>
  );
}
