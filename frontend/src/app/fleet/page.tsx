"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Network,
  Plus,
  RefreshCw,
  ArrowRightLeft,
  Trash2,
  MapPin,
  CloudRain,
  Cpu,
  Satellite,
  CheckCircle2,
  AlertTriangle,
  Store,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import {
  api,
  FleetNetworkStatusResponse,
  FleetStationStatus,
  MarketplaceBookingsResponse,
  SatelliteSummary,
} from "@/lib/api";

const STATION_PRESETS = [
  {
    code: "STN-BLR-02",
    name: "Bengaluru ISTRAC Relay",
    role: "RELAY",
    latitude: 13.0358,
    longitude: 77.5127,
    elevation_m: 920,
    frequency_ghz: 2.2,
    link_margin_db: 12.0,
  },
  {
    code: "STN-PUN-03",
    name: "Pune Campus Backup Dish",
    role: "BACKUP",
    latitude: 19.091,
    longitude: 74.05,
    elevation_m: 650,
    frequency_ghz: 2.2,
    link_margin_db: 14.0,
  },
  {
    code: "STN-SVL-04",
    name: "Svalbard Polar Campus",
    role: "CAMPUS",
    latitude: 78.2298,
    longitude: 15.4078,
    elevation_m: 450,
    frequency_ghz: 2.2,
    link_margin_db: 12.0,
  },
];

function riskBadgeClass(risk: string): string {
  if (risk === "LOW") return "bg-emerald-500/20 text-emerald-300 border-emerald-400/30";
  if (risk === "MEDIUM") return "bg-amber-500/20 text-amber-300 border-amber-400/30";
  if (risk === "HIGH") return "bg-rose-500/20 text-rose-300 border-rose-400/30";
  return "bg-slate-700/40 text-slate-300 border-slate-500/30";
}

export default function FleetPage() {
  const [satellites, setSatellites] = useState<SatelliteSummary[]>([]);
  const [noradId, setNoradId] = useState<number>(25544);
  const [fleet, setFleet] = useState<FleetNetworkStatusResponse | null>(null);
  const [marketplace, setMarketplace] = useState<MarketplaceBookingsResponse | null>(null);
  const [bookingBusyId, setBookingBusyId] = useState<number | null>(null);
  const [autoFailoverEnabled, setAutoFailoverEnabled] = useState<boolean>(false);
  const [failoverThresholdDb, setFailoverThresholdDb] = useState<number>(8.0);
  const [failoverBusy, setFailoverBusy] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [activatingId, setActivatingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);

  // Add Station form state
  const [code, setCode] = useState("STN-02");
  const [name, setName] = useState("");
  const [role, setRole] = useState("RELAY");
  const [latitude, setLatitude] = useState("13.0358");
  const [longitude, setLongitude] = useState("77.5127");
  const [elevationM, setElevationM] = useState("920");
  const [frequencyGhz, setFrequencyGhz] = useState("2.2");
  const [linkMarginDb, setLinkMarginDb] = useState("12");
  const [esp32Ip, setEsp32Ip] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadFleet = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      setRefreshing(true);
      setError(null);
      try {
        const [res, mkt, cfg] = await Promise.all([
          api.getFleetNetworkStatus(noradId),
          api.getMarketplaceBookings(15).catch(() => null),
          api.getConfig().catch(() => null),
        ]);
        setFleet(res);
        if (mkt) setMarketplace(mkt);
        if (cfg) {
          setAutoFailoverEnabled(Boolean(cfg.auto_failover_enabled));
          setFailoverThresholdDb(cfg.failover_attenuation_threshold_db ?? 8.0);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load fleet status");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [noradId]
  );

  useEffect(() => {
    api
      .getSatellites()
      .then((res) => setSatellites(res.satellites))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadFleet(false);
    });
    const id = setInterval(() => loadFleet(true), 15000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [loadFleet]);

  const handleActivate = async (st: FleetStationStatus) => {
    setActivatingId(st.id);
    setError(null);
    setNotice(null);
    try {
      await api.activateFleetStation(st.id);
      setNotice(`Pass handoff complete — ${st.code} (${st.name}) is now the active ground station.`);
      await loadFleet(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to activate station");
    } finally {
      setActivatingId(null);
    }
  };

  const handleDelete = async (st: FleetStationStatus) => {
    setError(null);
    setNotice(null);
    try {
      await api.deleteFleetStation(st.id);
      setNotice(`Removed ${st.code} from fleet.`);
      await loadFleet(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove station");
    }
  };

  const handleToggleMarketplace = async (st: FleetStationStatus) => {
    setError(null);
    setNotice(null);
    try {
      const nextListed = !st.marketplace_listed;
      await api.updateStationMarketplace(st.id, {
        marketplace_listed: nextListed,
        pass_rate_usd: st.pass_rate_usd ?? 15.0,
        supported_bands: st.supported_bands || `${st.frequency_ghz} GHz`,
      });
      setNotice(
        `${st.code} ${nextListed ? "listed on" : "unlisted from"} Idle-Dish Sharing Marketplace.`
      );
      await loadFleet(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update marketplace listing");
    }
  };

  const handleBookPassSlot = async (st: FleetStationStatus) => {
    setBookingBusyId(st.id);
    setError(null);
    setNotice(null);
    try {
      const booked = await api.createMarketplaceBooking({
        station_id: st.id,
        norad_id: noradId,
        pass_id: st.next_pass?.pass_id ?? null,
        aos_utc: st.next_pass?.aos_utc ?? null,
        los_utc: st.next_pass?.los_utc ?? null,
        requester: "Mission Control Operator",
      });
      setNotice(
        `Booked idle pass slot ${booked.booking_ref} on ${booked.station_code} ($${booked.pass_fee_usd.toFixed(
          2
        )} · 12% platform fee $${booked.platform_fee_usd.toFixed(2)}).`
      );
      await loadFleet(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to book pass slot");
    } finally {
      setBookingBusyId(null);
    }
  };

  const handleSaveFailoverPolicy = async () => {
    setError(null);
    setNotice(null);
    try {
      await api.updateConfig({
        auto_failover_enabled: autoFailoverEnabled,
        failover_attenuation_threshold_db: failoverThresholdDb,
      });
      setNotice(
        `Failover policy saved (${autoFailoverEnabled ? "AUTO-EXECUTE" : "DRY-RUN"}, threshold ${failoverThresholdDb} dB).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save failover policy");
    }
  };

  const handleRunFailoverCheck = async (execute: boolean) => {
    setFailoverBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.evaluateAutoFailover(noradId, execute);
      setNotice(
        res.status === "EXECUTED"
          ? `Automated failover EXECUTED (${res.from_station} → ${res.to_station}): ${res.reason}`
          : `${res.status}: ${res.reason}`
      );
      await loadFleet(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failover policy check failed");
    } finally {
      setFailoverBusy(false);
    }
  };

  const handleAddStation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const created = await api.createFleetStation({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        role,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        elevation_m: parseFloat(elevationM),
        frequency_ghz: parseFloat(frequencyGhz),
        link_margin_db: parseFloat(linkMarginDb),
        esp32_ip: esp32Ip.trim(),
      });
      setNotice(`Registered ${created.code} (${created.name}) in ground-station fleet.`);
      setShowAddForm(false);
      setName("");
      setEsp32Ip("");
      await loadFleet(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add ground station");
    } finally {
      setSubmitting(false);
    }
  };

  const applyPreset = (p: (typeof STATION_PRESETS)[number]) => {
    setCode(p.code);
    setName(p.name);
    setRole(p.role);
    setLatitude(String(p.latitude));
    setLongitude(String(p.longitude));
    setElevationM(String(p.elevation_m));
    setFrequencyGhz(String(p.frequency_ghz));
    setLinkMarginDb(String(p.link_margin_db));
  };

  const recommendedStation = fleet?.stations.find(
    (s) => s.id === fleet.recommended_station_id
  );

  const chartData =
    fleet?.stations.map((s) => ({
      code: s.code,
      elevation: s.elevation !== null ? Number(s.elevation.toFixed(1)) : 0,
      attenuation: s.attenuation_db !== null ? Number(s.attenuation_db.toFixed(2)) : 0,
    })) || [];

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Network className="h-6 w-6 text-[#B8860B]" aria-hidden="true" />
            Multi-Station Fleet &amp; Network View
          </h1>
          <p className="text-sm text-slate-300">
            Unified pass geometry, live Open-Meteo rain fade (ITU-R P.618), and automated pass handoff across ground stations
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select Satellite for Fleet Evaluation"
            value={noradId}
            onChange={(e) => setNoradId(Number(e.target.value))}
            className="liquid-input px-3 py-2 text-xs text-white"
          >
            {satellites.length > 0 ? (
              satellites.map((s) => (
                <option key={s.norad_id} value={s.norad_id} className="bg-[#000000]">
                  {s.name} (#{s.norad_id})
                </option>
              ))
            ) : (
              <option value={25544} className="bg-[#000000]">
                ISS (ZARYA) (#25544)
              </option>
            )}
          </select>

          <button
            type="button"
            onClick={() => loadFleet(false)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#B8860B] ${refreshing ? "animate-spin" : ""}`} />
            Refresh Fleet
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#8F00FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F00FF]/85 transition-colors shadow-[0_6px_18px_-4px_rgba(143,0,255,0.6)]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Ground Station
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {/* Add Station Form */}
      {showAddForm && (
        <section className="liquid-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Register Ground Station Node</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 mr-1">Quick-fill real coordinates:</span>
              {STATION_PRESETS.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className="rounded-full border border-[#B8860B]/35 bg-[#B8860B]/15 px-2.5 py-1 text-[11px] text-[#FBBF24] hover:bg-[#B8860B]/30 transition-colors"
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleAddStation} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-slate-300 mb-1">Station Code</label>
              <input
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="STN-BLR-02"
                className="liquid-input w-full px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Station Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="University Lab Rooftop"
                className="liquid-input w-full px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="liquid-input w-full px-3 py-2"
              >
                <option value="PRIMARY" className="bg-[#000000]">PRIMARY</option>
                <option value="CAMPUS" className="bg-[#000000]">CAMPUS</option>
                <option value="RELAY" className="bg-[#000000]">RELAY</option>
                <option value="BACKUP" className="bg-[#000000]">BACKUP</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">ESP32 IP (Optional)</label>
              <input
                value={esp32Ip}
                onChange={(e) => setEsp32Ip(e.target.value)}
                placeholder="192.168.1.45"
                className="liquid-input w-full px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Latitude (°)</label>
              <input
                type="number"
                step="0.0001"
                required
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                className="liquid-input w-full px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Longitude (°)</label>
              <input
                type="number"
                step="0.0001"
                required
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                className="liquid-input w-full px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Frequency (GHz) &amp; Elev (m)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.1"
                  required
                  value={frequencyGhz}
                  onChange={(e) => setFrequencyGhz(e.target.value)}
                  className="liquid-input w-1/2 px-2 py-2"
                  title="Frequency GHz"
                />
                <input
                  type="number"
                  step="1"
                  required
                  value={elevationM}
                  onChange={(e) => setElevationM(e.target.value)}
                  className="liquid-input w-1/2 px-2 py-2"
                  title="Elevation meters"
                />
              </div>
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#8F00FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F00FF]/85 transition-colors"
              >
                {submitting ? "Saving..." : "Save Station"}
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-slate-300 hover:bg-white/10"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Automated Pass Handoff Banner */}
      {fleet && (
        <section
          className={`liquid-glass p-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between ${
            fleet.handoff_recommended ? "border-[#B8860B]/60" : ""
          }`}
        >
          <div className="flex items-start gap-3">
            {fleet.handoff_recommended ? (
              <AlertTriangle className="h-6 w-6 text-[#FBBF24] shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="h-6 w-6 text-emerald-400 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white">
                  {fleet.handoff_recommended
                    ? "Automated Pass Handoff Recommended"
                    : "Active Station Optimal"}
                </span>
                <span className="rounded-full border border-[#B8860B]/40 bg-[#B8860B]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[#FBBF24]">
                  {fleet.stations.length} STATIONS IN NETWORK
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1">{fleet.handoff_reason}</p>
            </div>
          </div>

          {fleet.handoff_recommended && recommendedStation && (
            <button
              type="button"
              onClick={() => handleActivate(recommendedStation)}
              disabled={activatingId === recommendedStation.id}
              className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#8F00FF] to-[#B8860B] px-5 py-2.5 text-xs font-bold text-white shadow-lg hover:opacity-90 transition-opacity shrink-0"
            >
              <ArrowRightLeft className="h-4 w-4" />
              {activatingId === recommendedStation.id
                ? "Handing Off..."
                : `Handoff to ${recommendedStation.code}`}
            </button>
          )}
        </section>
      )}

      {/* Automated Rain-Fade Failover Policy Bar */}
      <section className="liquid-glass p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 cursor-pointer text-slate-200 font-semibold">
            <input
              type="checkbox"
              checked={autoFailoverEnabled}
              onChange={(e) => setAutoFailoverEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#B8860B]"
            />
            Auto-Execute Rain-Fade Failover
          </label>
          <div className="flex items-center gap-2">
            <label htmlFor="failover-thresh" className="text-slate-400">
              Threshold (dB):
            </label>
            <input
              id="failover-thresh"
              type="number"
              min={1}
              max={30}
              step={0.5}
              value={failoverThresholdDb}
              onChange={(e) => setFailoverThresholdDb(Math.max(1, Number(e.target.value) || 8))}
              className="liquid-input w-20 px-2.5 py-1 text-xs"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSaveFailoverPolicy}
            className="rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 font-semibold text-white hover:bg-white/20"
          >
            Save Policy
          </button>
          <button
            type="button"
            onClick={() => handleRunFailoverCheck(false)}
            disabled={failoverBusy}
            className="rounded-full border border-[#B8860B]/45 bg-[#B8860B]/20 px-3.5 py-1.5 font-semibold text-[#FBBF24] hover:bg-[#B8860B]/35 disabled:opacity-50"
          >
            {failoverBusy ? "Checking..." : "Evaluate Failover"}
          </button>
        </div>
      </section>

      {/* Fleet Station Cards */}
      {loading && !fleet ? (
        <div className="liquid-glass p-8 text-center text-sm text-slate-300">
          Evaluating live Skyfield SGP4 geometry &amp; Open-Meteo ITU-R P.618 attenuation across fleet...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {fleet?.stations.map((st) => {
            const isRecommended = st.id === fleet.recommended_station_id;
            return (
              <section
                key={st.id}
                className={`liquid-glass p-5 space-y-4 ${
                  st.is_active ? "ring-1 ring-[#8F00FF]/60" : ""
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-white">{st.name}</span>
                      <span className="rounded-md border border-white/15 bg-white/8 px-2 py-0.5 text-[10px] font-mono text-slate-200">
                        {st.code}
                      </span>
                      <span className="rounded-full border border-[#B8860B]/35 bg-[#B8860B]/15 px-2 py-0.5 text-[10px] font-semibold text-[#FBBF24]">
                        {st.role}
                      </span>
                      {st.is_active && (
                        <span className="rounded-full bg-[#8F00FF]/35 border border-[#8F00FF]/60 px-2.5 py-0.5 text-[10px] font-bold text-white">
                          ACTIVE
                        </span>
                      )}
                      {isRecommended && (
                        <span className="rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          BEST LINK
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-400 font-mono">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-[#B8860B]" />
                        {st.latitude.toFixed(4)}°, {st.longitude.toFixed(4)}° ({st.elevation_m}m)
                      </span>
                      <span>{st.frequency_ghz} GHz</span>
                      <span className="inline-flex items-center gap-1">
                        <Cpu className="h-3 w-3 text-[#B8860B]" />
                        ESP32: {st.hardware_status}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleMarketplace(st)}
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                        st.marketplace_listed
                          ? "border-emerald-400/45 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                          : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/15"
                      }`}
                    >
                      <Store className="h-3 w-3" />
                      {st.marketplace_listed
                        ? `Listed ($${(st.pass_rate_usd ?? 15).toFixed(0)}/pass)`
                        : "List Idle Dish"}
                    </button>
                    {st.marketplace_listed && !st.is_active && (
                      <button
                        type="button"
                        onClick={() => handleBookPassSlot(st)}
                        disabled={bookingBusyId === st.id}
                        className="inline-flex items-center gap-1 rounded-full bg-[#8F00FF] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#B8860B] hover:text-black disabled:opacity-50"
                      >
                        {bookingBusyId === st.id ? "Booking..." : "Book Pass"}
                      </button>
                    )}
                    {!st.is_active && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleActivate(st)}
                          disabled={activatingId === st.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#B8860B]/45 bg-[#B8860B]/20 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#B8860B]/35 transition-colors"
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          {activatingId === st.id ? "Switching..." : "Set Active"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(st)}
                          title="Remove station"
                          className="rounded-full border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:bg-rose-500/25 hover:text-rose-200 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Live Geometry + Weather Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="liquid-glass-tile p-3">
                    <div className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Satellite className="h-3 w-3 text-[#B8860B]" /> Az / El
                    </div>
                    <div className="mt-1 font-mono font-bold text-white">
                      {st.azimuth !== null ? `${st.azimuth.toFixed(1)}°` : "--"} /{" "}
                      {st.elevation !== null ? `${st.elevation.toFixed(1)}°` : "--"}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {st.visible ? "ABOVE HORIZON" : "BELOW HORIZON"}
                    </div>
                  </div>

                  <div className="liquid-glass-tile p-3">
                    <div className="text-[10px] text-slate-400 flex items-center gap-1">
                      <CloudRain className="h-3 w-3 text-[#B8860B]" /> Live Rain
                    </div>
                    <div className="mt-1 font-mono font-bold text-white">
                      {st.live_rain_mm_h !== null ? `${st.live_rain_mm_h.toFixed(2)} mm/h` : "--"}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">Open-Meteo</div>
                  </div>

                  <div className="liquid-glass-tile p-3">
                    <div className="text-[10px] text-slate-400">ITU-R P.618 Fade</div>
                    <div className="mt-1 font-mono font-bold text-white">
                      {st.attenuation_db !== null ? `${st.attenuation_db.toFixed(2)} dB` : "--"}
                    </div>
                    <div className="mt-0.5">
                      <span
                        className={`inline-block rounded-full border px-2 py-0.2 text-[10px] font-semibold ${riskBadgeClass(
                          st.link_risk
                        )}`}
                      >
                        {st.link_risk}
                      </span>
                    </div>
                  </div>

                  <div className="liquid-glass-tile p-3">
                    <div className="text-[10px] text-slate-400">Next Pass</div>
                    <div className="mt-1 font-mono font-bold text-white">
                      {st.next_pass ? `${st.next_pass.max_elevation_deg.toFixed(1)}° Max` : "None 24h"}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                      {st.next_pass ? st.next_pass.aos_utc.slice(11, 19) + " UTC" : "--"}
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Fleet Comparison Chart */}
      {chartData.length > 0 && (
        <section className="liquid-glass p-5">
          <h2 className="text-sm font-semibold text-white mb-3">
            Fleet Link Geometry vs. ITU-R P.618 Rain Attenuation
          </h2>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="code" stroke="#cbd5e1" fontSize={12} />
                <YAxis stroke="#cbd5e1" fontSize={12} />
                <Tooltip
                  cursor={false}
                  contentStyle={{
                    backgroundColor: "rgba(0, 0, 0, 0.9)",
                    borderColor: "rgba(184, 134, 11, 0.55)",
                    borderRadius: "0.75rem",
                    color: "#fff",
                  }}
                />
                <Legend />
                <Bar
                  dataKey="elevation"
                  name="Elevation (°)"
                  fill="#8F00FF"
                  radius={[6, 6, 0, 0]}
                  activeBar={{
                    stroke: "#B8860B",
                    strokeWidth: 2,
                    style: { filter: "drop-shadow(0 0 10px rgba(184, 134, 11, 0.85)) drop-shadow(0 0 4px rgba(255, 255, 255, 0.35))" },
                  }}
                />
                <Bar
                  dataKey="attenuation"
                  name="Rain Fade (dB)"
                  fill="#B8860B"
                  radius={[6, 6, 0, 0]}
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
      )}

      {/* Idle-Dish Sharing Marketplace Ledger */}
      <section className="liquid-glass p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Store className="h-4 w-4 text-[#B8860B]" />
              Idle-Dish Sharing Marketplace (&ldquo;Airbnb for Ground Stations&rdquo;)
            </h2>
            <p className="text-xs text-slate-400">
              Lease idle satellite pass windows across peer stations (12% SkyLink platform fee)
            </p>
          </div>
          {marketplace && (
            <div className="flex flex-wrap gap-2 text-xs font-mono">
              <span className="rounded-full border border-white/15 bg-white/8 px-3 py-1 text-slate-200">
                Bookings: <strong className="text-white">{marketplace.summary.total_bookings}</strong>
              </span>
              <span className="rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-emerald-200">
                GMV: <strong>${marketplace.summary.total_gmv_usd.toFixed(2)}</strong>
              </span>
              <span className="rounded-full border border-[#B8860B]/40 bg-[#B8860B]/15 px-3 py-1 text-[#FBBF24]">
                Platform Fee (12%): <strong>${marketplace.summary.platform_revenue_usd.toFixed(2)}</strong>
              </span>
            </div>
          )}
        </div>

        {!marketplace || marketplace.bookings.length === 0 ? (
          <div className="liquid-glass-tile p-4 text-xs text-slate-400">
            No pass slots booked yet. Click &ldquo;List Idle Dish&rdquo; on any backup station above and book a pass window.
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {marketplace.bookings.map((b) => (
              <div key={b.booking_ref} className="liquid-glass-tile p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-[#FBBF24]">{b.booking_ref}</span>
                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    {b.status}
                  </span>
                </div>
                <div className="font-semibold text-white">
                  {b.station_code} · NORAD #{b.norad_id}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  Fee ${b.pass_fee_usd.toFixed(2)} (Platform ${b.platform_fee_usd.toFixed(2)}) · {b.requester}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
