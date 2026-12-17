"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Settings,
  Save,
  Trash2,
  Bell,
  Shield,
  Palette,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Users,
  UserPlus,
} from "lucide-react";
import {
  api,
  getControlApiKey,
  OperatorUser,
  SaasPlan,
  setControlApiKey,
  StationConfig,
} from "@/lib/api";

export default function SettingsPage() {
  const [config, setConfig] = useState<StationConfig | null>(null);
  const [stationName, setStationName] = useState("SkyLink Ground Station 01");
  const [lat, setLat] = useState("22.5726");
  const [lon, setLon] = useState("88.3639");
  const [elev, setElev] = useState("10");
  const [espIp, setEspIp] = useState("");
  const [freq, setFreq] = useState("2.2");
  const [margin, setMargin] = useState("12");
  const [autoTrack, setAutoTrack] = useState(true);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [plans, setPlans] = useState<SaasPlan[]>([]);
  const [activeTier, setActiveTier] = useState<string>("COMMUNITY");
  const [apiKey, setApiKey] = useState("");
  const [authEnforced, setAuthEnforced] = useState(false);

  const [notifyCritical, setNotifyCritical] = useState(true);
  const [notifyRain, setNotifyRain] = useState(true);
  const [softTheme, setSoftTheme] = useState(false);

  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [users, setUsers] = useState<OperatorUser[]>([]);
  const [usersForbidden, setUsersForbidden] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newRole, setNewRole] = useState<"VIEWER" | "OPERATOR" | "ADMIN">("OPERATOR");
  const [newPassword, setNewPassword] = useState("");
  const [creatingUser, setCreatingUser] = useState(false);

  useEffect(() => {
    Promise.all([
      api.getConfig(),
      api.getAuthStatus(),
      api.getPlans().catch(() => null),
      api.getUsers().catch(() => null),
    ])
      .then(([cfg, auth, plansRes, usersRes]) => {
        setConfig(cfg);
        setStationName(cfg.station_name);
        setLat(String(cfg.latitude));
        setLon(String(cfg.longitude));
        setElev(String(cfg.elevation_m));
        setEspIp(cfg.esp32_ip || "");
        setFreq(String(cfg.default_frequency_ghz));
        setMargin(String(cfg.default_link_margin_db));
        setAutoTrack(cfg.auto_tracking_enabled);
        setWebhookUrl(cfg.alert_webhook_url || "");
        setActiveTier(cfg.subscription_tier || "COMMUNITY");
        if (plansRes) setPlans(plansRes.plans);
        if (usersRes) {
          setUsers(usersRes.users);
          setUsersForbidden(false);
        } else {
          setUsersForbidden(true);
        }
        setApiKey(getControlApiKey());
        setAuthEnforced(auth.control_auth_enforced);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "Failed to load settings"));

    if (typeof window !== "undefined") {
      Promise.resolve().then(() => {
        setNotifyCritical(window.localStorage.getItem("skylink_notify_critical") !== "false");
        setNotifyRain(window.localStorage.getItem("skylink_notify_rain") !== "false");
        setSoftTheme(window.localStorage.getItem("skylink_soft_theme") === "true");
      });
    }
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      setControlApiKey(apiKey);
      if (typeof window !== "undefined") {
        window.localStorage.setItem("skylink_notify_critical", String(notifyCritical));
        window.localStorage.setItem("skylink_notify_rain", String(notifyRain));
        window.localStorage.setItem("skylink_soft_theme", String(softTheme));
        document.documentElement.style.filter = softTheme ? "brightness(1.08) contrast(0.96)" : "";
      }
      const updated = await api.updateConfig({
        station_name: stationName.trim(),
        latitude: parseFloat(lat),
        longitude: parseFloat(lon),
        elevation_m: parseFloat(elev),
        esp32_ip: espIp.trim(),
        default_frequency_ghz: parseFloat(freq),
        default_link_margin_db: parseFloat(margin),
        auto_tracking_enabled: autoTrack,
        alert_webhook_url: webhookUrl.trim(),
      });
      setConfig(updated);
      setMsg("Station configuration and preferences saved.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to save configuration");
    } finally {
      setSaving(false);
    }
  };

  const handleTestWebhook = async () => {
    setMsg(null);
    setErr(null);
    try {
      const res = await api.sendTestAlert();
      if (!res.webhook_configured) {
        setMsg(`Test alert logged (${res.event_id}). Save a Webhook URL to test external delivery.`);
      } else if (res.webhook_delivered) {
        setMsg(`Webhook delivered (HTTP ${res.webhook_status_code}) — Event ${res.event_id}.`);
      } else {
        setErr(`Alert logged (${res.event_id}), but webhook failed: ${res.webhook_error}`);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to dispatch test alert");
    }
  };

  const handleSelectTier = async (tierId: string) => {
    setMsg(null);
    setErr(null);
    try {
      const updated = await api.updateConfig({ subscription_tier: tierId });
      setConfig(updated);
      setActiveTier(updated.subscription_tier || tierId);
      setMsg(`Active commercial tier switched to ${tierId}.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to switch tier");
    }
  };

  const handleResetLogs = async () => {
    setMsg(null);
    setErr(null);
    try {
      const res = await api.resetLogs();
      setConfirmReset(false);
      setMsg(
        `Logs cleared (${res.deleted.system_events} system events, ${res.deleted.observations} observations).`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to reset logs");
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    setCreatingUser(true);
    try {
      const created = await api.createUser({
        username: newUsername.trim(),
        display_name: newDisplayName.trim(),
        role: newRole,
        password: newPassword,
      });
      setUsers((prev) => [...prev, created]);
      setNewUsername("");
      setNewDisplayName("");
      setNewPassword("");
      setMsg(`Created ${created.role} operator '${created.username}'.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to create operator account");
    } finally {
      setCreatingUser(false);
    }
  };

  const handleDeleteUser = async (userId: number, uname: string) => {
    setMsg(null);
    setErr(null);
    try {
      await api.deleteUser(userId);
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      setMsg(`Removed operator account '${uname}'.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to delete operator account");
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
          <Settings className="h-6 w-6 text-[#B8860B]" aria-hidden="true" />
          Settings &amp; Station Configuration
        </h1>
        <p className="text-sm text-slate-400">
          Ground-station coordinates, ESP32 hardware IP, API authentication, alerts &amp; maintenance
        </p>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{msg}</span>
        </div>
      )}

      {err && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
          <span>{err}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-xl liquid-glass p-5 space-y-4">
            <h2 className="text-base font-semibold text-white">Station &amp; RF Defaults</h2>

            <div>
              <label htmlFor="st-name" className="block text-xs text-slate-300">
                Station Name
              </label>
              <input
                id="st-name"
                type="text"
                value={stationName}
                onChange={(e) => setStationName(e.target.value)}
                className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                required
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="st-lat" className="block text-xs text-slate-300">
                  Latitude (°)
                </label>
                <input
                  id="st-lat"
                  type="number"
                  step="0.0001"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                  required
                />
              </div>
              <div>
                <label htmlFor="st-lon" className="block text-xs text-slate-300">
                  Longitude (°)
                </label>
                <input
                  id="st-lon"
                  type="number"
                  step="0.0001"
                  value={lon}
                  onChange={(e) => setLon(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                  required
                />
              </div>
              <div>
                <label htmlFor="st-alt" className="block text-xs text-slate-300">
                  Altitude (m)
                </label>
                <input
                  id="st-alt"
                  type="number"
                  step="1"
                  value={elev}
                  onChange={(e) => setElev(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="st-freq" className="block text-xs text-slate-300">
                  Default Freq (GHz)
                </label>
                <input
                  id="st-freq"
                  type="number"
                  step="0.1"
                  value={freq}
                  onChange={(e) => setFreq(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                  required
                />
              </div>
              <div>
                <label htmlFor="st-margin" className="block text-xs text-slate-300">
                  Default Margin (dB)
                </label>
                <input
                  id="st-margin"
                  type="number"
                  step="0.5"
                  value={margin}
                  onChange={(e) => setMargin(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                  required
                />
              </div>
            </div>
          </section>

          <section className="rounded-xl liquid-glass p-5 space-y-4">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Shield className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
              Hardware &amp; Control Auth
            </h2>

            <div>
              <label htmlFor="st-esp" className="block text-xs text-slate-300">
                ESP32 Controller IP
              </label>
              <input
                id="st-esp"
                type="text"
                placeholder="e.g. 192.168.1.45 (blank if not wired)"
                value={espIp}
                onChange={(e) => setEspIp(e.target.value)}
                className="liquid-input mt-1 w-full px-3 py-2 text-sm placeholder:text-slate-400"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="st-key" className="block text-xs text-slate-300">
                  Control API Key (X-API-Key)
                </label>
                <span className="text-[11px] text-[#B8860B]">
                  {authEnforced ? "Auth Enforced" : "Open Local Mode"}
                </span>
              </div>
              <input
                id="st-key"
                type="password"
                placeholder="Matches CONTROL_API_KEY env var"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="liquid-input mt-1 w-full px-3 py-2 text-sm placeholder:text-slate-400"
              />
            </div>

            <label className="flex items-center justify-between rounded-lg liquid-glass-tile p-3 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-white">Auto-Tracking Safety Interlock</div>
                <div className="text-[11px] text-slate-400">
                  Allows backend daemon and manual antenna moves
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoTrack}
                onChange={(e) => setAutoTrack(e.target.checked)}
                className="h-4 w-4 accent-[#B8860B]"
              />
            </label>
          </section>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-xl liquid-glass p-5 space-y-3">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
              Alert Preferences
            </h2>
            <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
              <span>Highlight Critical Actuator Faults immediately</span>
              <input
                type="checkbox"
                checked={notifyCritical}
                onChange={(e) => setNotifyCritical(e.target.checked)}
                className="h-4 w-4 accent-[#B8860B]"
              />
            </label>
            <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
              <span>Warn when 24h Forecast Rain Fade exceeds Link Margin</span>
              <input
                type="checkbox"
                checked={notifyRain}
                onChange={(e) => setNotifyRain(e.target.checked)}
                className="h-4 w-4 accent-[#B8860B]"
              />
            </label>
            <div className="pt-2 border-t border-white/10 space-y-2">
              <label htmlFor="st-webhook" className="block text-xs text-slate-300">
                Outbound Webhook URL (Slack / Discord / HTTP)
              </label>
              <div className="flex gap-2">
                <input
                  id="st-webhook"
                  type="url"
                  placeholder="https://hooks.slack.com/services/..."
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  className="liquid-input flex-1 px-3 py-1.5 text-xs placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={handleTestWebhook}
                  className="rounded-lg border border-[#B8860B]/40 bg-[#000370]/40 px-3 py-1.5 text-xs font-semibold text-[#B8860B] hover:bg-[#8F00FF]/30 shrink-0"
                >
                  Test Alert
                </button>
              </div>
            </div>
          </section>

          <section className="rounded-xl liquid-glass p-5 space-y-3">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Palette className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
              Display &amp; Theme
            </h2>
            <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
              <span>Soft Brightened Liquid Glass Mode</span>
              <input
                type="checkbox"
                checked={softTheme}
                onChange={(e) => setSoftTheme(e.target.checked)}
                className="h-4 w-4 accent-[#B8860B]"
              />
            </label>
            {config && (
              <div className="text-[11px] text-slate-400 pt-1">
                Last server update: <span className="font-mono">{config.updated_at}</span>
              </div>
            )}
          </section>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#8F00FF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#B8860B] hover:text-[#000000] disabled:opacity-50"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {saving ? "Saving..." : "Save All Settings"}
          </button>
        </div>
      </form>

      {/* Commercial SaaS Tiers & Plan Showcase */}
      {plans.length > 0 && (
        <section className="rounded-xl liquid-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
                Commercial SaaS Tiers &amp; Packaging
              </h2>
              <p className="text-xs text-slate-400">
                Current station tier: <strong className="text-[#FBBF24]">{activeTier}</strong>
              </p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {plans.map((p) => {
              const selected = activeTier === p.id;
              return (
                <div
                  key={p.id}
                  className={`liquid-glass-tile p-4 flex flex-col justify-between space-y-4 ${
                    selected ? "ring-1 ring-[#B8860B]" : ""
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white">{p.name}</span>
                      {selected && (
                        <span className="rounded-full bg-[#B8860B]/25 px-2 py-0.5 text-[10px] font-bold text-[#FBBF24]">
                          ACTIVE
                        </span>
                      )}
                    </div>
                    <div className="text-lg font-bold font-mono text-[#FBBF24]">
                      {p.price_label}
                    </div>
                    <p className="text-[11px] text-slate-400">{p.target_segment}</p>
                    <ul className="space-y-1 text-xs text-slate-200 pt-1">
                      {p.features.map((feat) => (
                        <li key={feat}>• {feat}</li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSelectTier(p.id)}
                    disabled={selected}
                    className={`w-full rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                      selected
                        ? "border border-[#B8860B]/40 bg-[#B8860B]/15 text-[#FBBF24] cursor-default"
                        : "bg-[#8F00FF] text-white hover:bg-[#B8860B] hover:text-black"
                    }`}
                  >
                    {selected ? "Current Tier" : `Activate ${p.id} Tier`}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Lab Operator Accounts (RBAC) */}
      <section className="rounded-xl liquid-glass p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-[#B8860B]" aria-hidden="true" />
              Lab Operator Accounts &amp; RBAC Audit Trail
            </h2>
            <p className="text-xs text-slate-400">
              Attribute every manual slew, emergency stop, calibration, and fault acknowledgement to a named account.
            </p>
          </div>
          <span className="rounded-full bg-[#8F00FF]/25 px-2.5 py-0.5 text-[11px] font-semibold text-[#FBBF24]">
            {usersForbidden ? "Admin Auth Required" : `${users.length} Account(s)`}
          </span>
        </div>

        {usersForbidden ? (
          <div className="liquid-glass-tile p-4 text-xs text-slate-300">
            Admin credentials are required to list or provision operator accounts. Sign in on{" "}
            <Link href="/login" className="text-[#FBBF24] underline">
              Operator Login
            </Link>{" "}
            as an <strong>ADMIN</strong> (e.g., <code>admin</code>) to manage shared lab accounts.
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-2">
              {users.map((u) => (
                <div
                  key={u.id}
                  className="liquid-glass-tile flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-white">
                      <span>{u.display_name}</span>
                      <span className="font-mono text-slate-400">(@{u.username})</span>
                      <span className="rounded-full border border-[#8F00FF]/45 bg-[#8F00FF]/20 px-2 py-0.5 text-[10px] font-mono text-white">
                        {u.auth_provider || "LOCAL"}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {u.email ? `${u.email} · ` : ""}
                      {u.organization ? `${u.organization} · ` : ""}
                      Last login: {u.last_login_at ? `${u.last_login_at.slice(0, 19)}Z` : "Never"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {u.username !== "admin" ? (
                      <>
                        <select
                          aria-label={`Role for ${u.username}`}
                          value={u.role}
                          onChange={async (e) => {
                            const nextRole = e.target.value as "VIEWER" | "OPERATOR" | "ADMIN";
                            const updated = await api.updateUser(u.id, { role: nextRole });
                            setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
                            setMsg(`Updated '${u.username}' role to ${nextRole}.`);
                          }}
                          className="liquid-input px-2 py-1 text-[11px]"
                        >
                          <option value="VIEWER" className="bg-[#000000]">VIEWER</option>
                          <option value="OPERATOR" className="bg-[#000000]">OPERATOR</option>
                          <option value="ADMIN" className="bg-[#000000]">ADMIN</option>
                        </select>
                        <button
                          type="button"
                          onClick={async () => {
                            const updated = await api.updateUser(u.id, { is_active: !u.is_active });
                            setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
                            setMsg(`${updated.is_active ? "Activated" : "Suspended"} '${u.username}'.`);
                          }}
                          className={`rounded px-2 py-1 text-[11px] font-semibold border ${
                            u.is_active
                              ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                              : "border-amber-400/40 bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {u.is_active ? "Active" : "Suspended"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u.id, u.username)}
                          className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20"
                        >
                          Remove
                        </button>
                      </>
                    ) : (
                      <span className="rounded-full border border-[#B8860B]/40 bg-[#B8860B]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#FBBF24]">
                        PRIMARY ADMIN
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleCreateUser} className="liquid-glass-tile p-4 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <UserPlus className="h-3.5 w-3.5 text-[#B8860B]" aria-hidden="true" />
                Provision Operator Account
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Username (e.g. alice)"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  className="liquid-input px-2.5 py-1.5 text-xs"
                  required
                />
                <input
                  type="text"
                  placeholder="Display Name"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  className="liquid-input px-2.5 py-1.5 text-xs"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as "VIEWER" | "OPERATOR" | "ADMIN")}
                  className="liquid-input px-2.5 py-1.5 text-xs"
                >
                  <option value="VIEWER">VIEWER (Read-Only)</option>
                  <option value="OPERATOR">OPERATOR (Slew &amp; Ack)</option>
                  <option value="ADMIN">ADMIN (Full Control)</option>
                </select>
                <input
                  type="password"
                  placeholder="Password (min 6 chars)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="liquid-input px-2.5 py-1.5 text-xs"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={creatingUser}
                className="w-full rounded-lg bg-[#8F00FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#B8860B] hover:text-black disabled:opacity-50"
              >
                {creatingUser ? "Creating..." : "Create Operator Account"}
              </button>
            </form>
          </div>
        )}
      </section>

      <section className="rounded-xl liquid-glass p-5 border-rose-500/25 space-y-3">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <Trash2 className="h-4 w-4 text-rose-400" aria-hidden="true" />
          Maintenance &amp; Log Reset
        </h2>
        <p className="text-xs text-slate-400">
          Clears recorded observations, weather calculations, motor events, fault logs, and
          operations history from SQLite. Ground-station configuration and cached TLEs are preserved.
        </p>

        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
          >
            Reset Operations Logs...
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-rose-300">
              Confirm permanent deletion of all logged events?
            </span>
            <button
              type="button"
              onClick={handleResetLogs}
              className="rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-500"
            >
              Yes, Clear All Logs
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
            >
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
