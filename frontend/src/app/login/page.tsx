"use client";

import React, { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Lock, Sparkles, ArrowRight, ShieldCheck, AlertTriangle } from "lucide-react";
import {
  api,
  setControlApiKey,
  setOperatorName,
  setOperatorRole,
} from "@/lib/api";

export default function LandingLoginPage() {
  const router = useRouter();
  const [authMethod, setAuthMethod] = useState<"account" | "apikey">("account");
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOperatorLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim()) {
      setError("Please enter an operator username.");
      return;
    }
    setLoading(true);
    try {
      if (authMethod === "account") {
        if (!password) {
          setError("Please enter your operator account password.");
          setLoading(false);
          return;
        }
        const res = await api.loginOperator(username.trim(), password);
        setControlApiKey(res.token);
        setOperatorName(res.username);
        setOperatorRole(res.role);
        if (typeof window !== "undefined") {
          window.localStorage.setItem(
            "skylink_session",
            JSON.stringify({
              mode: "operator",
              username: res.username,
              display_name: res.display_name,
              role: res.role,
              loggedInAt: new Date().toISOString(),
            })
          );
          window.dispatchEvent(new Event("skylink-session-change"));
        }
        router.push("/");
        return;
      }

      const authStatus = await api.getAuthStatus();
      if (authStatus.control_auth_enforced && !apiKey.trim()) {
        setError("Control API Key is required because backend authentication is enforced.");
        setLoading(false);
        return;
      }
      setOperatorName(username.trim());
      const verified = await api.verifyAuth(apiKey);
      setControlApiKey(apiKey);
      setOperatorRole(verified.role || "operator");
      if (typeof window !== "undefined") {
        window.localStorage.setItem(
          "skylink_session",
          JSON.stringify({
            mode: "operator",
            username: verified.username || username.trim(),
            role: verified.role || "operator",
            loggedInAt: new Date().toISOString(),
          })
        );
        window.dispatchEvent(new Event("skylink-session-change"));
      }
      router.push("/");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to reach backend API.";
      setError(
        msg.includes("401") || msg.toLowerCase().includes("unauthorized") || msg.toLowerCase().includes("invalid")
          ? authMethod === "account"
            ? "Invalid operator username or password."
            : "Invalid Control API Key. Check X-API-Key and try again."
          : msg
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDemoEntry = () => {
    setControlApiKey("");
    setOperatorName("exhibition-guest");
    setOperatorRole("viewer");
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        "skylink_session",
        JSON.stringify({
          mode: "demo",
          username: "Exhibition Guest",
          role: "viewer",
          loggedInAt: new Date().toISOString(),
        })
      );
      window.dispatchEvent(new Event("skylink-session-change"));
    }
    router.push("/");
  };

  return (
    <div className="mx-auto flex min-h-[75vh] max-w-4xl flex-col items-center justify-center py-6">
      <div className="mb-8 text-center space-y-3">
        <div className="mx-auto flex h-16 w-16 items-center justify-center">
          <Image
            src="/icon.png"
            alt="SkyLink Sentinel logo"
            width={64}
            height={64}
            unoptimized
            className="h-16 w-16 rounded-2xl ring-1 ring-[#B8860B]/45 shadow-lg"
          />
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-white">SKYLINK SENTINEL</h1>
        <p className="text-sm text-slate-300 max-w-xl">
          Affordable Ground Station Reliability &amp; Fault-Intelligence Platform — CelesTrak SGP4
          Orbit Prediction, ITU-R P.618 Weather Modeling &amp; Root-Cause Diagnostics.
        </p>
      </div>

      <div className="grid w-full gap-6 md:grid-cols-2">
        {/* Operator Login Panel */}
        <section className="rounded-xl liquid-glass p-6 space-y-5">
          <div className="flex items-center justify-between gap-2.5 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <Lock className="h-5 w-5 text-[#B8860B]" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-white">Operator Login (RBAC)</h2>
                <p className="text-xs text-slate-400">Named audit attribution (Viewer / Operator / Admin)</p>
              </div>
            </div>
            <div className="flex rounded-lg border border-white/10 bg-black/25 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setAuthMethod("account");
                  setError(null);
                }}
                className={`rounded-md px-2 py-1 font-medium transition ${
                  authMethod === "account"
                    ? "bg-[#8F00FF] text-white"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                Account
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMethod("apikey");
                  setError(null);
                }}
                className={`rounded-md px-2 py-1 font-medium transition ${
                  authMethod === "apikey"
                    ? "bg-[#8F00FF] text-white"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                API Key
              </button>
            </div>
          </div>

          <form onSubmit={handleOperatorLogin} className="space-y-4">
            <div>
              <label htmlFor="login-user" className="block text-xs font-medium text-slate-200">
                Operator Username
              </label>
              <input
                id="login-user"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                required
              />
            </div>

            {authMethod === "account" ? (
              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-200">
                  Account Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  placeholder="Default admin password: skylink-admin"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-2 text-sm placeholder:text-slate-400"
                  required
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Manage lab operator accounts (`VIEWER`, `OPERATOR`, `ADMIN`) in Settings.
                </p>
              </div>
            ) : (
              <div>
                <label htmlFor="login-key" className="block text-xs font-medium text-slate-200">
                  Control API Key <span className="text-slate-400">(optional in local mode)</span>
                </label>
                <input
                  id="login-key"
                  type="password"
                  placeholder="Enter X-API-Key if auth is enforced"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-2 text-sm placeholder:text-slate-400"
                />
              </div>
            )}

            {error && (
              <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#8F00FF] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#B8860B] hover:text-[#000000] disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {loading ? "Verifying..." : "Log In to Mission Control"}
            </button>
          </form>
        </section>

        {/* Exhibition / Demo Mode Panel */}
        <section className="rounded-xl liquid-glass p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
              <Sparkles className="h-5 w-5 text-[#B8860B]" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-white">Exhibition &amp; Demo Mode</h2>
                <p className="text-xs text-slate-400">Instant walkthrough without credentials</p>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-300">
              Explore live <strong>CelesTrak + Skyfield</strong> orbital tracking, the{" "}
              <strong>3D Orbital Globe</strong>, <strong>ITU-R P.618</strong> weather attenuation,
              and test all 4 fault-diagnosis scenarios with a clear{" "}
              <span className="text-[#B8860B] font-semibold">Demo / Exhibition Mode</span> banner.
            </p>

            <ul className="space-y-1.5 text-xs text-slate-300">
              <li>• Real orbital calculations &amp; 24h–72h pass predictions</li>
              <li>• Live RainViewer radar &amp; Open-Meteo precipitation forecast</li>
              <li>• Interactive 4-scenario Fault Engine verification</li>
            </ul>
          </div>

          <button
            type="button"
            onClick={handleDemoEntry}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#B8860B]/50 bg-[#000370]/50 px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#8F00FF]"
          >
            <span>Try Demo Mode</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </section>
      </div>
    </div>
  );
}
