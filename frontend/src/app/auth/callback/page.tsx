"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, AlertTriangle, Loader2 } from "lucide-react";
import {
  api,
  setControlApiKey,
  setOperatorName,
  setOperatorRole,
} from "@/lib/api";

export default function SsoJetCallbackPage() {
  const router = useRouter();
  const [status, setStatus] = useState<"exchanging" | "success" | "error">("exchanging");
  const [message, setMessage] = useState("Completing SSOJet OIDC token exchange...");

  useEffect(() => {
    const runExchange = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const errParam = params.get("error_description") || params.get("error");
        if (errParam) {
          setStatus("error");
          setMessage(`SSOJet authorization error: ${errParam}`);
          return;
        }

        const code = params.get("code");
        const state = params.get("state") || undefined;
        if (!code) {
          setStatus("error");
          setMessage("Missing OIDC authorization code in callback URL.");
          return;
        }

        const codeVerifier = window.sessionStorage.getItem("ssojet_pkce_verifier") || undefined;
        const redirectUri =
          window.sessionStorage.getItem("ssojet_redirect_uri") ||
          `${window.location.origin}/auth/callback`;

        const res = await api.exchangeSsoJetCode({
          code,
          state,
          code_verifier: codeVerifier,
          redirect_uri: redirectUri,
        });

        window.sessionStorage.removeItem("ssojet_pkce_verifier");
        window.sessionStorage.removeItem("ssojet_oidc_state");
        window.sessionStorage.removeItem("ssojet_redirect_uri");

        setControlApiKey(res.token);
        setOperatorName(res.username);
        setOperatorRole(res.role);
        window.localStorage.setItem(
          "skylink_session",
          JSON.stringify({
            mode: "operator",
            username: res.username,
            display_name: res.display_name,
            email: res.email || null,
            organization: res.organization || null,
            auth_provider: res.auth_provider,
            role: res.role,
            loggedInAt: new Date().toISOString(),
          })
        );
        window.dispatchEvent(new Event("skylink-session-change"));

        setStatus("success");
        setMessage(`Authenticated as ${res.display_name} (${res.role.toUpperCase()}). Redirecting...`);
        setTimeout(() => router.push("/"), 900);
      } catch (err) {
        setStatus("error");
        setMessage(err instanceof Error ? err.message : "SSOJet token exchange failed.");
      }
    };

    runExchange();
  }, [router]);

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md items-center justify-center px-4">
      <div className="liquid-glass w-full p-6 text-center space-y-4">
        {status === "exchanging" && (
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-[#B8860B]" />
        )}
        {status === "success" && (
          <ShieldCheck className="mx-auto h-10 w-10 text-emerald-400" />
        )}
        {status === "error" && (
          <AlertTriangle className="mx-auto h-10 w-10 text-rose-400" />
        )}

        <h1 className="text-lg font-bold text-white">SSOJet Single Sign-On</h1>
        <p className="text-xs text-slate-300">{message}</p>

        {status === "error" && (
          <button
            type="button"
            onClick={() => router.push("/login")}
            className="rounded-lg bg-[#8F00FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B8860B] hover:text-black"
          >
            Back to Login Portal
          </button>
        )}
      </div>
    </div>
  );
}
