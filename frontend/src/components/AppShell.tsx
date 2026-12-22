"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  Radar,
  CalendarClock,
  CloudRain,
  Cpu,
  ShieldAlert,
  History,
  FileBarChart2,
  X,
  Settings,
  MapPin,
  Clock,
  UserCheck,
  Sparkles,
  HelpCircle,
  Network,
} from "lucide-react";
import { api, getControlApiKey, setControlApiKey, StationConfig } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/", label: "Mission Control", shortLabel: "Mission", icon: Radar },
  { href: "/passes", label: "Pass Planner", shortLabel: "Passes", icon: CalendarClock },
  { href: "/fleet", label: "Fleet Network", shortLabel: "Fleet", icon: Network },
  { href: "/weather", label: "Weather", shortLabel: "Weather", icon: CloudRain },
  { href: "/hardware", label: "Hardware", shortLabel: "Hardware", icon: Cpu },
  { href: "/faults", label: "Faults", shortLabel: "Faults", icon: ShieldAlert },
  { href: "/history", label: "History", shortLabel: "History", icon: History },
  { href: "/reports", label: "Reports", shortLabel: "Reports", icon: FileBarChart2 },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [utcNow, setUtcNow] = useState("");
  const [config, setConfig] = useState<StationConfig | null>(null);
  const [hwConnected, setHwConnected] = useState<boolean>(false);
  const [backendOnline, setBackendOnline] = useState<boolean>(true);
  const [trackingLive, setTrackingLive] = useState<{ active: boolean; noradId: number }>({
    active: false,
    noradId: 25544,
  });
  const [sessionMode, setSessionMode] = useState<{
    mode: string;
    username: string;
    role?: string;
  } | null>(null);

  useEffect(() => {
    const readSession = () => {
      try {
        const raw = window.localStorage.getItem("skylink_session");
        setSessionMode(raw ? JSON.parse(raw) : null);
      } catch {
        setSessionMode(null);
      }
    };
    readSession();
    window.addEventListener("skylink-session-change", readSession);
    return () => window.removeEventListener("skylink-session-change", readSession);
  }, []);

  // Settings form state
  const [lat, setLat] = useState("22.5726");
  const [lon, setLon] = useState("88.3639");
  const [elev, setElev] = useState("10");
  const [espIp, setEspIp] = useState("");
  const [freq, setFreq] = useState("2.2");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [authEnforced, setAuthEnforced] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setUtcNow(now.toISOString().replace("T", " ").slice(0, 19) + " UTC");
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const refreshStatus = async () => {
    try {
      const [cfg, ant, trk, auth] = await Promise.all([
        api.getConfig(),
        api.getAntennaStatus(),
        api.getTrackingState(),
        api.getAuthStatus(),
      ]);
      setConfig(cfg);
      setLat(String(cfg.latitude));
      setLon(String(cfg.longitude));
      setElev(String(cfg.elevation_m));
      setEspIp(cfg.esp32_ip || "");
      setFreq(String(cfg.default_frequency_ghz));
      setApiKeyInput(getControlApiKey());
      setAuthEnforced(auth.control_auth_enforced);
      setHwConnected(ant.connected);
      setTrackingLive({ active: trk.tracking_active, noradId: trk.active_norad_id });
      setBackendOnline(true);
    } catch {
      setBackendOnline(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void refreshStatus();
    });
    const id = setInterval(refreshStatus, 10000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      setControlApiKey(apiKeyInput);
      const updated = await api.updateConfig({
        latitude: parseFloat(lat),
        longitude: parseFloat(lon),
        elevation_m: parseFloat(elev),
        esp32_ip: espIp.trim(),
        default_frequency_ghz: parseFloat(freq),
      });
      setConfig(updated);
      setSettingsOpen(false);
      await refreshStatus();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col text-slate-100">
      {/* Precision coordinate grid + orbital horizon rim */}
      <div className="liquid-grid-overlay" aria-hidden="true" />
      <div className="liquid-horizon-arc" aria-hidden="true" />

      {/* Drifting atmospheric light pools behind glass chrome & cards */}
      <div
        className="liquid-orb liquid-orb-violet h-[520px] w-[520px] -top-40 left-[8%]"
        aria-hidden="true"
      />
      <div
        className="liquid-orb liquid-orb-navy h-[540px] w-[540px] top-[24%] -right-32"
        aria-hidden="true"
      />
      <div
        className="liquid-orb liquid-orb-gold h-[420px] w-[420px] -bottom-28 left-[32%]"
        aria-hidden="true"
      />

      {/* Top Glass Header (hidden on "/" where the full-bleed WebGL hero embeds these controls) */}
      {pathname !== "/" && (
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-white/10 liquid-glass-chrome px-4 md:px-6">
        <Link href="/" className="flex items-center gap-3 shrink-0 group">
          <Image
            src="/icon.png"
            alt="SkyLink Sentinel logo"
            width={38}
            height={38}
            unoptimized
            className="h-9 w-9 rounded-xl shadow-[0_4px_14px_rgba(143,0,255,0.45)] ring-1 ring-[#B8860B]/45 transition-transform group-hover:scale-105"
          />
          <div className="hidden sm:block">
            <div className="flex items-center gap-2 text-sm font-bold tracking-wide text-white leading-tight">
              <span>SKYLINK SENTINEL</span>
              <span className="rounded bg-[#8F00FF]/35 px-1.5 py-0.5 text-[10px] font-semibold text-[#FBBF24] ring-1 ring-[#B8860B]/40">
                v2.0
              </span>
            </div>
            <div className="text-[11px] text-slate-300/85 leading-tight">
              Ground Station Reliability
            </div>
          </div>
        </Link>

        {/* Right Status Pills & Settings */}
        <div className="flex items-center gap-2 shrink-0">
          {trackingLive.active && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#8F00FF]/40 px-2.5 py-1 text-[11px] font-semibold text-[#c8e3cc] ring-1 ring-[#B8860B]/50 backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-[#B8860B] animate-pulse" />
              TRACKING #{trackingLive.noradId}
            </span>
          )}
          <span
            className={`hidden md:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 backdrop-blur-md ${
              backendOnline
                ? "bg-emerald-500/20 text-emerald-200 ring-emerald-400/30"
                : "bg-rose-500/20 text-rose-200 ring-rose-400/30"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                backendOnline ? "bg-emerald-400" : "bg-rose-400"
              }`}
            />
            {backendOnline ? "API ONLINE" : "API OFFLINE"}
          </span>

          <span
            className={`hidden lg:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 backdrop-blur-md ${
              hwConnected
                ? "bg-emerald-500/20 text-emerald-200 ring-emerald-400/30"
                : "bg-amber-500/20 text-amber-200 ring-amber-400/30"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                hwConnected ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            {hwConnected ? "ESP32 LIVE" : "ESP32 WAITING"}
          </span>

          {config && (
            <span className="hidden xl:inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/6 px-2.5 py-1 text-[11px] text-slate-300 font-mono">
              <MapPin className="h-3 w-3 text-[#B8860B]" aria-hidden="true" />
              {config.latitude.toFixed(2)}°, {config.longitude.toFixed(2)}°
            </span>
          )}

          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/12 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-md hover:bg-white/20 transition-colors shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]"
          >
            <Settings className="h-3.5 w-3.5 text-[#B8860B]" aria-hidden="true" />
            <span className="hidden sm:inline">Settings</span>
          </Link>

          <Link
            href="/help"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/15"
            title="Help & Scientific Documentation"
          >
            <HelpCircle className="h-3.5 w-3.5 text-[#B8860B]" aria-hidden="true" />
            <span className="hidden lg:inline">Help</span>
          </Link>

          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/15"
            title="Switch Operator / Demo Mode"
          >
            <UserCheck className="h-3.5 w-3.5 text-[#B8860B]" aria-hidden="true" />
            <span className="hidden md:inline">
              {sessionMode
                ? `${sessionMode.username} (${(sessionMode.role || "operator").toUpperCase()})`
                : "Login / Demo"}
            </span>
          </Link>
        </div>
        </header>
      )}

      {/* Demo / Exhibition Mode Banner */}
      {sessionMode?.mode === "demo" && (
        <div className="relative z-20 flex flex-wrap items-center justify-center gap-3 border-b border-amber-400/30 bg-amber-500/15 px-4 py-1.5 text-xs text-amber-200 backdrop-blur-md">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            EXHIBITION / DEMO MODE ACTIVE — Hardware sensors wait for ESP32; use Fault Intelligence Test Scenarios for walkthroughs.
          </span>
          <Link href="/login" className="underline hover:text-white">
            Switch to Operator Login
          </Link>
        </div>
      )}

      {/* Main Content (full-bleed on "/" so WebGL hero embeds as the site page) */}
      <main
        className={
          pathname === "/"
            ? "relative z-10 w-full flex-1 pb-28 md:pb-32"
            : "relative z-10 mx-auto w-full max-w-[1440px] flex-1 p-4 pb-28 md:p-6 md:pb-32"
        }
      >
        {children}
      </main>

      {/* Floating Bottom-Center macOS / iOS Liquid Glass Tab Dock */}
      <nav
        aria-label="Primary Navigation"
        className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-fit"
      >
        <div className="liquid-dock flex items-center justify-center gap-1 p-1.5 sm:gap-1.5 sm:p-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-current={active ? "page" : undefined}
                className={`group relative flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-full px-3 py-2 sm:px-4 sm:py-2.5 text-[11px] sm:text-xs font-medium transition-all duration-200 ${
                  active
                    ? "liquid-dock-active text-white"
                    : "border border-transparent text-slate-300 hover:bg-white/10 hover:text-white hover:-translate-y-0.5"
                }`}
              >
                <Icon
                  className={`h-4 w-4 sm:h-[18px] sm:w-[18px] shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                    active ? "text-[#B8860B]" : "text-slate-300 group-hover:text-white"
                  }`}
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap sm:hidden">{item.shortLabel}</span>
                <span className="whitespace-nowrap hidden sm:inline">{item.label}</span>
              </Link>
            );
          })}

          {/* macOS Dock Vertical Divider */}
          <span
            className="mx-1 hidden h-6 w-px shrink-0 bg-white/20 md:block"
            aria-hidden="true"
          />

          {/* Live UTC Clock Pill */}
          <div className="hidden md:flex items-center gap-2 rounded-full border border-white/15 bg-white/8 px-3.5 py-2 text-xs text-slate-100 whitespace-nowrap shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
            <Clock className="h-3.5 w-3.5 text-[#B8860B] shrink-0" aria-hidden="true" />
            <span className="font-mono">{utcNow || "Loading UTC..."}</span>
          </div>
        </div>
      </nav>

      {/* Station Settings Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="station-config-title"
        >
          <div className="liquid-glass w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <h2 id="station-config-title" className="text-lg font-semibold text-white">
                Ground Station Configuration
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close configuration"
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSettings} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cfg-lat" className="block text-xs font-medium text-slate-200">
                    Latitude (°)
                  </label>
                  <input
                    id="cfg-lat"
                    type="number"
                    step="0.0001"
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="cfg-lon" className="block text-xs font-medium text-slate-200">
                    Longitude (°)
                  </label>
                  <input
                    id="cfg-lon"
                    type="number"
                    step="0.0001"
                    value={lon}
                    onChange={(e) => setLon(e.target.value)}
                    className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cfg-elev" className="block text-xs font-medium text-slate-200">
                    Altitude (m)
                  </label>
                  <input
                    id="cfg-elev"
                    type="number"
                    step="1"
                    value={elev}
                    onChange={(e) => setElev(e.target.value)}
                    className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="cfg-freq" className="block text-xs font-medium text-slate-200">
                    Default Freq (GHz)
                  </label>
                  <input
                    id="cfg-freq"
                    type="number"
                    step="0.1"
                    value={freq}
                    onChange={(e) => setFreq(e.target.value)}
                    className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cfg-esp" className="block text-xs font-medium text-slate-200">
                  ESP32 Controller IP (leave blank if not connected)
                </label>
                <input
                  id="cfg-esp"
                  type="text"
                  placeholder="e.g. 192.168.1.45"
                  value={espIp}
                  onChange={(e) => setEspIp(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-2 text-sm placeholder:text-slate-400"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="cfg-apikey" className="block text-xs font-medium text-slate-200">
                    Control API Key (X-API-Key)
                  </label>
                  <span className="text-[10px] text-[#B8860B]">
                    {authEnforced ? "Auth Enforced" : "Open Local Mode"}
                  </span>
                </div>
                <input
                  id="cfg-apikey"
                  type="password"
                  placeholder="Matches CONTROL_API_KEY on backend"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-2 text-sm placeholder:text-slate-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-full bg-[#8F00FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B8860B] hover:text-[#000000] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Configuration"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
