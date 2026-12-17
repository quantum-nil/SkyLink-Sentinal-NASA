"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Lock,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  UserPlus,
  KeyRound,
  Building2,
} from "lucide-react";
import {
  api,
  setControlApiKey,
  setOperatorName,
  setOperatorRole,
  SsoJetConfigResponse,
} from "@/lib/api";

async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  const verifier = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const digest = await window.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  );
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return { verifier, challenge };
}

export default function LandingLoginPage() {
  const router = useRouter();
  const [portalTab, setPortalTab] = useState<"signin" | "signup" | "sso">("signin");
  const [authMethod, setAuthMethod] = useState<"account" | "apikey">("account");

  // Sign-In state
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [apiKey, setApiKey] = useState("");

  // Sign-Up state
  const [regUsername, setRegUsername] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regDisplayName, setRegDisplayName] = useState("");
  const [regOrg, setRegOrg] = useState("SkyLink Ground Lab");
  const [regPassword, setRegPassword] = useState("");
  const [regRole, setRegRole] = useState<"VIEWER" | "OPERATOR">("OPERATOR");

  // SSOJet Enterprise SSO state
  const [ssoEmail, setSsoEmail] = useState("");
  const [ssoConfig, setSsoConfig] = useState<SsoJetConfigResponse | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSsoJetConfig()
      .then((cfg) => setSsoConfig(cfg))
      .catch(() => {});
  }, []);

  const persistSession = (payload: {
    token: string;
    username: string;
    display_name?: string;
    email?: string | null;
    organization?: string | null;
    auth_provider?: string;
    role: string;
  }) => {
    setControlApiKey(payload.token);
    setOperatorName(payload.username);
    setOperatorRole(payload.role);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        "skylink_session",
        JSON.stringify({
          mode: "operator",
          username: payload.username,
          display_name: payload.display_name || payload.username,
          email: payload.email || null,
          organization: payload.organization || null,
          auth_provider: payload.auth_provider || "LOCAL",
          role: payload.role,
          loggedInAt: new Date().toISOString(),
        })
      );
      window.dispatchEvent(new Event("skylink-session-change"));
    }
  };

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
        persistSession({
          token: res.token,
          username: res.username,
          display_name: res.display_name,
          role: res.role,
        });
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
      persistSession({
        token: apiKey,
        username: verified.username || username.trim(),
        role: verified.role || "operator",
        auth_provider: "API_KEY",
      });
      router.push("/");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to reach backend API.";
      setError(
        msg.includes("401") ||
          msg.toLowerCase().includes("unauthorized") ||
          msg.toLowerCase().includes("invalid")
          ? authMethod === "account"
            ? "Invalid operator username or password."
            : "Invalid Control API Key. Check X-API-Key and try again."
          : msg
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.signupOperator({
        username: regUsername.trim(),
        email: regEmail.trim(),
        display_name: regDisplayName.trim(),
        organization: regOrg.trim(),
        password: regPassword,
        requested_role: regRole,
      });
      persistSession({
        token: res.token,
        username: res.username,
        display_name: res.display_name,
        email: res.email,
        organization: res.organization,
        auth_provider: res.auth_provider,
        role: res.role,
      });
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-up failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleSsoJetLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { verifier, challenge } = await createPkcePair();
      const redirectUri = `${window.location.origin}/auth/callback`;
      const res = await api.getSsoJetAuthorizeUrl(
        ssoEmail.trim() || undefined,
        challenge,
        redirectUri
      );
      window.sessionStorage.setItem("ssojet_pkce_verifier", verifier);
      window.sessionStorage.setItem("ssojet_oidc_state", res.state);
      window.sessionStorage.setItem("ssojet_redirect_uri", res.redirect_uri);
      window.location.href = res.authorize_url;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "SSOJet OIDC is not configured. Set SSOJET_ISSUER and SSOJET_CLIENT_ID in backend .env."
      );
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
          auth_provider: "DEMO",
          loggedInAt: new Date().toISOString(),
        })
      );
      window.dispatchEvent(new Event("skylink-session-change"));
    }
    router.push("/");
  };

  return (
    <div className="mx-auto flex min-h-[75vh] max-w-5xl flex-col items-center justify-center py-6">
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
          SSOJet-Powered Identity, Enterprise SSO &amp; RBAC Access Control for Ground-Station
          Operations — CelesTrak SGP4, ITU-R P.618 &amp; Root-Cause Diagnostics.
        </p>
      </div>

      <div className="grid w-full gap-6 md:grid-cols-2">
        {/* Unified Login / Sign-Up / SSOJet Portal */}
        <section className="rounded-xl liquid-glass p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <Lock className="h-5 w-5 text-[#B8860B]" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-white">Identity &amp; Access Portal</h2>
                <p className="text-xs text-slate-400">Login, Sign-Up &amp; SSOJet Enterprise SSO</p>
              </div>
            </div>

            <div className="flex rounded-lg border border-white/10 bg-black/30 p-0.5 text-[11px]">
              {[
                { id: "signin" as const, label: "Sign In", icon: KeyRound },
                { id: "signup" as const, label: "Sign Up", icon: UserPlus },
                { id: "sso" as const, label: "SSOJet SSO", icon: Building2 },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setPortalTab(t.id);
                    setError(null);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    portalTab === t.id
                      ? "bg-[#8F00FF] text-white"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {portalTab === "signin" && (
            <form onSubmit={handleOperatorLogin} className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-400">Credential Type</span>
                <div className="flex rounded-lg border border-white/10 bg-black/25 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMethod("account");
                      setError(null);
                    }}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      authMethod === "account"
                        ? "bg-[#B8860B]/35 text-[#FBBF24]"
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
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      authMethod === "apikey"
                        ? "bg-[#B8860B]/35 text-[#FBBF24]"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    API Key
                  </button>
                </div>
              </div>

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
                  <label htmlFor="login-pass" className="block text-xs font-medium text-slate-200">
                    Password
                  </label>
                  <input
                    id="login-pass"
                    type="password"
                    placeholder="Default admin: skylink-admin"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="liquid-input mt-1 w-full px-3 py-2 text-sm placeholder:text-slate-400"
                    required
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="login-key" className="block text-xs font-medium text-slate-200">
                    Control API Key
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
                <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#8F00FF] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#B8860B] hover:text-[#000000] transition-colors"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                {loading ? "Verifying..." : "Sign In to Mission Control"}
              </button>
            </form>
          )}

          {portalTab === "signup" && (
            <form onSubmit={handleSignUp} className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="reg-name" className="block text-xs text-slate-200">
                    Full Name
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    placeholder="Dr. Asha Rao"
                    value={regDisplayName}
                    onChange={(e) => setRegDisplayName(e.target.value)}
                    className="liquid-input mt-1 w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-user" className="block text-xs text-slate-200">
                    Username
                  </label>
                  <input
                    id="reg-user"
                    type="text"
                    required
                    placeholder="asha_rao"
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    className="liquid-input mt-1 w-full px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-email" className="block text-xs text-slate-200">
                  Work / University Email
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  placeholder="asha@university-cubesat.edu"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-1.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="reg-org" className="block text-xs text-slate-200">
                    Organization / Lab
                  </label>
                  <input
                    id="reg-org"
                    type="text"
                    required
                    value={regOrg}
                    onChange={(e) => setRegOrg(e.target.value)}
                    className="liquid-input mt-1 w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-role" className="block text-xs text-slate-200">
                    Access Role
                  </label>
                  <select
                    id="reg-role"
                    value={regRole}
                    onChange={(e) => setRegRole(e.target.value as "VIEWER" | "OPERATOR")}
                    className="liquid-input mt-1 w-full px-3 py-1.5 text-sm"
                  >
                    <option value="OPERATOR" className="bg-[#000000]">OPERATOR (Track &amp; Control)</option>
                    <option value="VIEWER" className="bg-[#000000]">VIEWER (Read-Only)</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="reg-pass" className="block text-xs text-slate-200">
                  Password (min 6 chars)
                </label>
                <input
                  id="reg-pass"
                  type="password"
                  required
                  minLength={6}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-1.5 text-sm"
                />
              </div>

              {error && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#8F00FF] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#B8860B] hover:text-[#000000] transition-colors"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                {loading ? "Creating Identity..." : "Create Operator Account"}
              </button>
            </form>
          )}

          {portalTab === "sso" && (
            <form onSubmit={handleSsoJetLaunch} className="space-y-4">
              <div className="rounded-lg border border-[#B8860B]/30 bg-black/30 p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">SSOJet OIDC / PKCE Status</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      ssoConfig?.configured
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-amber-500/20 text-amber-300"
                    }`}
                  >
                    {ssoConfig?.configured ? "OIDC CONNECTED" : "ENV CONFIG NEEDED"}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300">
                  Supports Okta, Microsoft Entra ID, Google Workspace &amp; SAML 2.0 via SSOJet{" "}
                  <code className="text-[#FBBF24]">/authorize</code> + PKCE S256.
                </p>
                {!ssoConfig?.configured && (
                  <p className="text-[11px] text-amber-200/90">
                    Set <code className="text-white">SSOJET_ISSUER</code> and{" "}
                    <code className="text-white">SSOJET_CLIENT_ID</code> in <code className="text-white">.env</code> to enable live IdP redirect.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="sso-email" className="block text-xs font-medium text-slate-200">
                  Enterprise Email / Domain Hint
                </label>
                <input
                  id="sso-email"
                  type="email"
                  placeholder="operator@organization.com"
                  value={ssoEmail}
                  onChange={(e) => setSsoEmail(e.target.value)}
                  className="liquid-input mt-1 w-full px-3 py-2 text-sm"
                />
              </div>

              {error && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#8F00FF] to-[#B8860B] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 transition-opacity"
              >
                <Building2 className="h-4 w-4" aria-hidden="true" />
                {loading ? "Redirecting to SSOJet..." : "Continue with SSOJet SSO"}
              </button>
            </form>
          )}
        </section>

        {/* Exhibition / Demo Mode Entry */}
        <section className="rounded-xl liquid-glass p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
              <Sparkles className="h-5 w-5 text-amber-300" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-white">Exhibition / Demo Mode</h2>
                <p className="text-xs text-slate-400">Read-only Viewer tour with zero fabricated data</p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Ideal for hackathon judges and live demonstrations. Explores real CelesTrak orbital
              propagation, live Open-Meteo ITU-R P.618 attenuation, and deterministic fault
              scenarios while transparently flagging{" "}
              <span className="font-mono text-amber-300">TEST_INJECTION</span> and waiting for live
              ESP32 hardware sensors.
            </p>

            <ul className="space-y-1.5 text-xs text-slate-300">
              <li>• Live ISS / NOAA-19 / METEOR-M2 telemetry</li>
              <li>• Interactive 3D Orbital Globe &amp; 3D Hologram Antenna</li>
              <li>• SSOJet OIDC + PBKDF2 RBAC (Viewer / Operator / Admin)</li>
              <li>• Auditable SQLite history &amp; CSV / PDF reports</li>
            </ul>
          </div>

          <button
            type="button"
            onClick={handleDemoEntry}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-amber-400/40 bg-amber-500/15 px-4 py-2.5 text-sm font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors"
          >
            Enter Exhibition / Demo Mode
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </section>
      </div>
    </div>
  );
}
