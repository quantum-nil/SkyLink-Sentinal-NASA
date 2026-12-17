import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  api,
  getControlApiKey,
  setControlApiKey,
  getOperatorName,
  setOperatorName,
} from "../src/lib/api.ts";

describe("SkyLink frontend API client", () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as Record<string, unknown>).window;

  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>).window = {
      localStorage: {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  });

  it("persists and clears control API key in localStorage", () => {
    setControlApiKey("  my-secret-key  ");
    assert.equal(getControlApiKey(), "my-secret-key");

    setControlApiKey("   ");
    assert.equal(getControlApiKey(), "");
  });

  it("builds WebSocket, CSV export, and weather-schedule URLs correctly", () => {
    assert.equal(api.getWsTelemetryUrl(), "ws://127.0.0.1:8000/ws/telemetry");
    assert.equal(
      api.getExportCsvUrl("FAULT_DIAGNOSIS", "HIGH"),
      "http://127.0.0.1:8000/api/events/export?event_type=FAULT_DIAGNOSIS&severity=HIGH"
    );
    assert.equal(
      api.getTableExportCsvUrl("sla-postmortem"),
      "http://127.0.0.1:8000/api/reports/export/sla-postmortem"
    );
  });

  it("sends candidate X-API-Key header on verifyAuth and surfaces HTTP errors", async () => {
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers as Record<string, string>) || {};
      return new Response(
        JSON.stringify({
          authenticated: true,
          role: "operator",
          control_auth_enforced: true,
          timestamp: "2026-12-17T00:00:00Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const res = await api.verifyAuth("operator-key-123");
    assert.equal(capturedUrl, "http://127.0.0.1:8000/api/auth/verify");
    assert.equal(capturedHeaders["X-API-Key"], "operator-key-123");
    assert.equal(res.role, "operator");

    globalThis.fetch = (async () =>
      new Response("Unauthorized", { status: 401 })) as typeof fetch;

    await assert.rejects(() => api.verifyAuth("bad"), /Unauthorized/);
  });

  it("serializes ROI calculator query parameters", async () => {
    let capturedUrl = "";
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return new Response(
        JSON.stringify({
          inputs: {
            commercial_pass_cost_usd: 120,
            data_loss_cost_usd: 400,
            kit_capex_usd: 80,
            projected_passes_per_month: 25,
          },
          recorded_counts: {
            handoffs_executed: 1,
            faults_resolved: 2,
            high_risk_weather_alerts: 1,
            observations_logged: 10,
            saved_passes_recorded: 3,
          },
          gsaas_savings_usd: 360,
          data_value_protected_usd: 1600,
          total_realized_value_usd: 1960,
          annual_projected_gsaas_savings_usd: 36000,
          payback_passes_needed: 0.36,
          roi_pct: 2350,
          projected_annual_roi_pct: 44900,
          methodology: "test",
          generated_at: "2026-12-17T00:00:00Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const roi = await api.getRoiReport({
      commercialPassCostUsd: 120,
      dataLossCostUsd: 400,
      kitCapexUsd: 80,
      projectedPassesPerMonth: 25,
    });
    assert.match(capturedUrl, /commercial_pass_cost_usd=120/);
    assert.match(capturedUrl, /projected_passes_per_month=25/);
    assert.equal(roi.total_realized_value_usd, 1960);
  });

  it("sends X-Operator-Name header on loginOperator & SDR ingestion", async () => {
    setOperatorName("alice");
    assert.equal(getOperatorName(), "alice");

    let capturedHeaders: Record<string, string> = {};
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = (init?.headers as Record<string, string>) || {};
      return new Response(
        JSON.stringify({
          status: "RECORDED",
          sdr: {
            id: 1,
            timestamp: "2026-12-17T00:00:00Z",
            norad_id: 25544,
            frequency_mhz: 137.5,
            snr_db: 14.2,
            eb_n0_db: 19.94,
            rssi_dbm: -86.5,
            noise_floor_dbm: -100.7,
            doppler_measured_khz: -2.4,
            predicted_fspl_db: 145.2,
            predicted_rain_fade_db: 0.1,
            link_quality: "GOOD",
            spectrum_bins_dbm: [-101, -78, -99],
            receiver_name: "RTL-SDR v4",
            operator_username: "alice",
            data_source: "RTL_SDR",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const res = await api.postSdrTelemetry({
      frequency_mhz: 137.5,
      snr_db: 14.2,
      rssi_dbm: -86.5,
    });
    assert.equal(capturedHeaders["X-Operator-Name"], "alice");
    assert.equal(res.sdr.eb_n0_db, 19.94);

    setOperatorName("");
    assert.equal(getOperatorName(), "");
  });
});
