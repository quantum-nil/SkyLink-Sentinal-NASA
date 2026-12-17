const rawApi = process.env.NEXT_PUBLIC_API_URL;
const API = rawApi !== undefined ? rawApi : "http://127.0.0.1:8000";
const DEFAULT_CONTROL_KEY = process.env.NEXT_PUBLIC_CONTROL_API_KEY || "";

export function getControlApiKey(): string {
  if (typeof window !== "undefined") {
    const stored = window.localStorage.getItem("skylink_control_api_key");
    if (stored !== null && stored.trim() !== "") return stored.trim();
  }
  return DEFAULT_CONTROL_KEY;
}

export function setControlApiKey(key: string): void {
  if (typeof window !== "undefined") {
    if (key.trim()) {
      window.localStorage.setItem("skylink_control_api_key", key.trim());
    } else {
      window.localStorage.removeItem("skylink_control_api_key");
    }
  }
}

export function getOperatorName(): string {
  if (typeof window !== "undefined") {
    const stored = window.localStorage.getItem("skylink_operator_name");
    if (stored !== null && stored.trim() !== "") return stored.trim();
  }
  return "";
}

export function setOperatorName(name: string): void {
  if (typeof window !== "undefined") {
    if (name.trim()) {
      window.localStorage.setItem("skylink_operator_name", name.trim());
    } else {
      window.localStorage.removeItem("skylink_operator_name");
    }
  }
}

export function getOperatorRole(): string {
  if (typeof window !== "undefined") {
    const stored = window.localStorage.getItem("skylink_operator_role");
    if (stored !== null && stored.trim() !== "") return stored.trim();
  }
  return "operator";
}

export function setOperatorRole(role: string): void {
  if (typeof window !== "undefined") {
    if (role.trim()) {
      window.localStorage.setItem("skylink_operator_role", role.trim().toLowerCase());
    } else {
      window.localStorage.removeItem("skylink_operator_role");
    }
  }
}

export interface SatelliteSummary {
  norad_id: number;
  name: string;
  orbital_regime: string;
  tle_epoch: string | null;
  cached: boolean;
}

export interface SatellitePosition {
  norad_id: number;
  satellite: string;
  orbital_regime: string;
  azimuth: number;
  elevation: number;
  distance_km: number;
  subpoint_lat: number;
  subpoint_lon: number;
  altitude_km: number;
  velocity_km_s: number | null;
  range_rate_km_s?: number | null;
  doppler_shift_khz?: number | null;
  fspl_db?: number | null;
  frequency_ghz?: number | null;
  visible: boolean;
  tle_epoch: string | null;
  tle_age_hours: number | null;
  tle_stale: boolean;
  timestamp: string;
  station_lat: number;
  station_lon: number;
  data_source: string;
  is_simulated: boolean;
}

export interface GroundTrackPoint {
  lat: number;
  lon: number;
  alt_km: number;
  timestamp: string;
  is_future: boolean;
}

export interface GroundTrackResponse {
  norad_id: number;
  satellite: string;
  current: {
    lat: number;
    lon: number;
    alt_km: number;
  };
  footprint_radius_deg: number;
  station: {
    lat: number;
    lon: number;
  };
  track: GroundTrackPoint[];
  data_source: string;
}

export interface PassTimelineFrame {
  timestamp: string;
  azimuth: number;
  elevation: number;
  distance_km: number;
  lat: number;
  lon: number;
  alt_km: number;
  range_rate_km_s: number;
  doppler_shift_khz: number;
  fspl_db: number;
}

export interface NextPassTimelineResponse {
  norad_id: number;
  satellite: string;
  pass_info: PassInfo | null;
  frames: PassTimelineFrame[];
  data_source: string;
}

export interface ConstellationResponse {
  station: { lat: number; lon: number };
  satellites: Array<{
    norad_id: number;
    name: string;
    color: string;
    azimuth: number;
    elevation: number;
    visible: boolean;
    current: { lat: number; lon: number; alt_km: number };
    footprint_radius_deg: number;
    track: GroundTrackPoint[];
  }>;
  conflicts: Array<{
    sat_a: string;
    sat_b: string;
    overlap_start_utc: string;
    overlap_end_utc: string;
  }>;
  timestamp: string;
  data_source: string;
}

export interface PredictiveMaintenanceResponse {
  status: string;
  model: string;
  samples_count: number;
  samples_required: number;
  anomaly_count: number;
  latest_anomaly_score: number | null;
  latest_is_anomaly?: boolean;
  pointing_drift_deg_per_event: number | null;
  maintenance_recommendation: string;
  timestamp: string;
}

export interface PassInfo {
  pass_id: string;
  norad_id: number;
  satellite: string;
  aos_utc: string;
  peak_utc: string;
  los_utc: string;
  max_elevation_deg: number;
  aos_azimuth_deg: number;
  los_azimuth_deg: number;
  duration_sec: number;
  is_currently_active: boolean;
}

export interface PassesResponse {
  norad_id: number;
  satellite: string;
  station_lat: number;
  station_lon: number;
  hours_ahead: number;
  passes: PassInfo[];
  tle_epoch: string | null;
  data_source: string;
}

export interface AntennaStatus {
  commanded_az: number | null;
  commanded_el: number | null;
  measured_az: number | null;
  measured_el: number | null;
  limit1: boolean | null;
  limit2: boolean | null;
  connected: boolean;
  motor_az_status: string;
  motor_el_status: string;
  esp32_ip: string;
  firmware_version: string | null;
  calibration_az_offset: number;
  calibration_el_offset: number;
  backlash_deg: number;
  limit_switches_verified: boolean;
  last_calibrated_at: string | null;
  auto_tracking_enabled: boolean;
  timestamp: string;
  data_source: string;
  is_simulated: boolean;
  message: string;
}

export interface WeatherAnalysis {
  rainfall_mm_h: number;
  frequency_ghz: number;
  elevation_deg: number;
  link_margin_db: number;
  specific_attenuation_db_km: number | null;
  effective_path_length_km: number | null;
  attenuation_db: number | null;
  remaining_margin_db: number | null;
  risk: string;
  explanation: string;
  model_name: string;
  timestamp: string;
  data_source: string;
  is_simulated: boolean;
}

export interface WeatherForecastResponse {
  station: { lat: number; lon: number };
  norad_id: number;
  satellite: string;
  frequency_ghz: number;
  link_margin_db: number;
  hourly: Array<{
    time_utc: string;
    hour_label: string;
    rain_mm_h: number;
    precipitation_probability: number;
    cloud_cover: number;
    attenuation_db: number | null;
    risk: string;
  }>;
  pass_weather_risks: Array<{
    pass_id: string;
    aos_utc: string;
    peak_utc: string;
    los_utc: string;
    max_elevation_deg: number;
    forecast_rain_mm_h: number;
    precip_prob_pct: number;
    attenuation_db: number | null;
    risk: string;
  }>;
  radar: {
    host: string;
    path: string;
    time_unix: number;
    data_source: string;
  } | null;
  data_source: string;
}

export interface DiagnosisResult {
  id: number | null;
  cause: string;
  severity: string;
  explanation: string;
  recommendation: string;
  evaluated_inputs: Record<string, unknown>;
  acknowledged: boolean;
  timestamp: string;
  data_source: string;
  is_simulated: boolean;
}

export interface SystemEvent {
  id: number;
  event_id: string;
  timestamp: string;
  event_type: string;
  severity: string;
  diagnosis: string | null;
  description: string;
  input_values: Record<string, unknown> | null;
  output_values: Record<string, unknown> | null;
  data_source: string;
  actor_username?: string;
  actor_role?: string;
  is_simulated: boolean;
}

export interface OperatorUser {
  id: number;
  username: string;
  email?: string | null;
  display_name: string;
  role: "VIEWER" | "OPERATOR" | "ADMIN";
  organization?: string | null;
  auth_provider?: string;
  sso_subject?: string | null;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface SsoJetConfigResponse {
  configured: boolean;
  mode: "SSOJET_LIVE" | "SSOJET_UNCONFIGURED";
  issuer: string | null;
  client_id: string | null;
  redirect_uri: string;
  api_url: string;
  supported_idps: string[];
}

export interface SdrTelemetryPayload {
  frequency_mhz: number;
  snr_db: number;
  rssi_dbm: number;
  eb_n0_db?: number | null;
  bandwidth_khz?: number | null;
  bitrate_kbps?: number | null;
  noise_floor_dbm?: number | null;
  doppler_measured_khz?: number | null;
  norad_id?: number | null;
  spectrum_bins_dbm?: number[] | null;
  receiver_name?: string;
}

export interface SdrTelemetryRecord {
  id: number;
  timestamp: string;
  norad_id: number | null;
  frequency_mhz: number;
  snr_db: number;
  eb_n0_db: number | null;
  rssi_dbm: number;
  noise_floor_dbm: number | null;
  doppler_measured_khz: number | null;
  predicted_fspl_db: number | null;
  predicted_rain_fade_db: number | null;
  link_quality: string;
  spectrum_bins_dbm: number[] | null;
  receiver_name: string;
  operator_username: string;
  data_source: string;
}

export interface ReportsSummary {
  counts: {
    observations: number;
    weather_analyses: number;
    fault_diagnoses: number;
    motor_commands: number;
    system_events: number;
  };
  avg_attenuation_db: number | null;
  max_attenuation_db: number | null;
  faults_by_cause: Array<{ cause: string; count: number }>;
  events_by_type: Array<{ type: string; count: number }>;
  generated_at: string;
}

export interface SaasPlan {
  id: "COMMUNITY" | "PRO" | "FLEET";
  name: string;
  price_label: string;
  target_segment: string;
  features: string[];
}

export interface SaasPlansResponse {
  current_tier: string;
  plans: SaasPlan[];
  generated_at: string;
}

export interface StationConfig {
  station_name: string;
  latitude: number;
  longitude: number;
  elevation_m: number;
  esp32_ip: string;
  az_offset_deg: number;
  el_offset_deg: number;
  backlash_deg?: number;
  limit_switches_verified?: boolean;
  last_calibrated_at: string | null;
  default_frequency_ghz: number;
  default_link_margin_db: number;
  auto_tracking_enabled: boolean;
  auto_failover_enabled?: boolean;
  failover_attenuation_threshold_db?: number;
  alert_webhook_url?: string;
  subscription_tier?: string;
  updated_at: string;
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const apiKey = getControlApiKey();
  const opName = getOperatorName();
  const res = await fetch(`${API}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { "X-API-Key": apiKey } : {}),
      ...(opName ? { "X-Operator-Name": opName } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || `Request failed (${res.status})`);
  }
  return res.json();
}

export const api = {
  getAuthStatus: () =>
    fetchJson<{ control_auth_enforced: boolean; rbac_enabled?: boolean; users_count?: number }>(
      "/api/auth/status"
    ),
  getPlans: () => fetchJson<SaasPlansResponse>("/api/plans"),
  loginOperator: (username: string, password: string) =>
    fetchJson<{
      authenticated: boolean;
      token: string;
      username: string;
      display_name: string;
      role: string;
      timestamp: string;
    }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  signupOperator: (payload: {
    username: string;
    email: string;
    display_name: string;
    organization: string;
    password: string;
    requested_role?: "VIEWER" | "OPERATOR";
  }) =>
    fetchJson<{
      authenticated: boolean;
      token: string;
      username: string;
      email: string;
      display_name: string;
      organization: string;
      auth_provider: string;
      role: string;
      timestamp: string;
    }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getCurrentIdentity: () =>
    fetchJson<OperatorUser & { authenticated: boolean }>("/api/auth/me"),
  getSsoJetConfig: () => fetchJson<SsoJetConfigResponse>("/api/auth/ssojet/config"),
  getSsoJetAuthorizeUrl: (loginHint?: string, codeChallenge?: string, redirectUri?: string) => {
    const params = new URLSearchParams();
    if (loginHint) params.set("login_hint", loginHint);
    if (codeChallenge) params.set("code_challenge", codeChallenge);
    if (redirectUri) params.set("redirect_uri", redirectUri);
    const q = params.toString();
    return fetchJson<{
      authorize_url: string;
      state: string;
      redirect_uri: string;
      issuer: string;
    }>(`/api/auth/ssojet/authorize${q ? `?${q}` : ""}`);
  },
  exchangeSsoJetCode: (payload: {
    code: string;
    state?: string;
    code_verifier?: string;
    redirect_uri?: string;
  }) =>
    fetchJson<{
      authenticated: boolean;
      token: string;
      username: string;
      email?: string | null;
      display_name: string;
      organization?: string | null;
      auth_provider: string;
      role: string;
      timestamp: string;
    }>("/api/auth/ssojet/exchange", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getUsers: () => fetchJson<{ users: OperatorUser[]; count: number }>("/api/users"),
  createUser: (payload: {
    username: string;
    display_name: string;
    email?: string;
    organization?: string;
    role: "VIEWER" | "OPERATOR" | "ADMIN";
    password: string;
  }) =>
    fetchJson<OperatorUser>("/api/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateUser: (
    userId: number,
    payload: {
      display_name?: string;
      email?: string;
      organization?: string;
      role?: "VIEWER" | "OPERATOR" | "ADMIN";
      is_active?: boolean;
    }
  ) =>
    fetchJson<OperatorUser>(`/api/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteUser: (userId: number) =>
    fetchJson<{ status: string; id: number; username: string }>(`/api/users/${userId}`, {
      method: "DELETE",
    }),
  verifyAuth: (candidateKey?: string) =>
    fetchJson<{
      authenticated: boolean;
      username?: string;
      role: string;
      control_auth_enforced: boolean;
      timestamp: string;
    }>("/api/auth/verify", {
      method: "POST",
      ...(candidateKey !== undefined && candidateKey.trim()
        ? { headers: { "X-API-Key": candidateKey.trim() } }
        : {}),
    }),
  getSatellites: () => fetchJson<{ satellites: SatelliteSummary[] }>("/api/satellites"),
  getSatellite: (noradId: number, record = false, forceRefresh = false) =>
    fetchJson<SatellitePosition>(
      `/api/satellite/${noradId}?record=${record}&force_refresh=${forceRefresh}`
    ),
  getGroundTrack: (noradId: number, minutesBack = 15, minutesAhead = 75) =>
    fetchJson<GroundTrackResponse>(
      `/api/satellite/${noradId}/track?minutes_back=${minutesBack}&minutes_ahead=${minutesAhead}`
    ),
  getNextPassTimeline: (noradId: number, stepSeconds = 10) =>
    fetchJson<NextPassTimelineResponse>(
      `/api/passes/${noradId}/next-timeline?step_seconds=${stepSeconds}`
    ),
  getConstellation: () => fetchJson<ConstellationResponse>("/api/constellation"),
  getPredictiveMaintenance: () =>
    fetchJson<PredictiveMaintenanceResponse>("/api/ai/predictive-maintenance"),
  getHardwareSensors: () =>
    fetchJson<{
      imu: Record<string, unknown>;
      sdr: Record<string, unknown>;
      timestamp: string;
    }>("/api/hardware/sensors"),
  postSdrTelemetry: (payload: SdrTelemetryPayload) =>
    fetchJson<{ status: string; sdr: SdrTelemetryRecord & { derived_link_quality?: string } }>(
      "/api/hardware/sdr-telemetry",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  getSdrHistory: (limit = 40) =>
    fetchJson<{ history: SdrTelemetryRecord[] }>(`/api/hardware/sdr-history?limit=${limit}`),
  getWsTelemetryUrl: () => {
    if (!API) {
      const origin =
        typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8000";
      return origin.replace(/^http/, "ws") + "/ws/telemetry";
    }
    return API.replace(/^http/, "ws") + "/ws/telemetry";
  },
  getPasses: (noradId: number, hours = 24, forceRefresh = false, minEl = 5) =>
    fetchJson<PassesResponse>(
      `/api/passes/${noradId}?hours=${hours}&min_el=${minEl}&force_refresh=${forceRefresh}`
    ),
  getTrackingState: () =>
    fetchJson<{
      tracking_active: boolean;
      active_norad_id: number;
      auto_tracking_enabled: boolean;
      last_commanded_az: number | null;
      last_commanded_el: number | null;
      daemon_running: boolean;
      daemon_last_tick: string | null;
      daemon_tick_count: number;
      daemon_last_error: string | null;
    }>("/api/tracking/state"),
  setActiveSatellite: (noradId: number) =>
    fetchJson<{ active_norad_id: number }>(`/api/satellite/active?norad_id=${noradId}`, {
      method: "POST",
    }),
  startTracking: (noradId: number) =>
    fetchJson<{ tracking_active: boolean; active_norad_id: number }>(
      `/api/tracking/start?norad_id=${noradId}`,
      { method: "POST" }
    ),
  stopTracking: () =>
    fetchJson<{ tracking_active: boolean }>("/api/tracking/stop", { method: "POST" }),
  getAntennaStatus: () => fetchJson<AntennaStatus>("/api/antenna/status"),
  getAntennaHistory: (limit = 40) =>
    fetchJson<{
      history: Array<{
        id: number;
        timestamp: string;
        commanded_az: number;
        commanded_el: number;
        measured_az: number | null;
        measured_el: number | null;
        servo_az: number | null;
        servo_el: number | null;
        connected: boolean;
        status: string;
        pointing_error_deg: number | null;
        data_source: string;
      }>;
    }>(`/api/antenna/history?limit=${limit}`),
  moveAntenna: (az: number, el: number, bypassHorizonCheck = false) =>
    fetchJson("/api/antenna/move", {
      method: "POST",
      body: JSON.stringify({ az, el, bypass_horizon_check: bypassHorizonCheck }),
    }),
  calibrateAntenna: (
    azOffset: number,
    elOffset: number,
    backlashDeg = 0,
    limitSwitchesVerified = false
  ) =>
    fetchJson(
      `/api/antenna/calibrate?az_offset_deg=${azOffset}&el_offset_deg=${elOffset}&backlash_deg=${backlashDeg}&limit_switches_verified=${limitSwitchesVerified}`,
      {
        method: "POST",
      }
    ),
  emergencyStop: () => fetchJson("/api/antenna/emergency-stop", { method: "POST" }),
  analyzeWeather: (payload: {
    rain_mm_h: number;
    frequency_ghz: number;
    elevation_deg: number;
    link_margin_db: number;
    polarization?: string;
    data_source?: string;
  }) =>
    fetchJson<WeatherAnalysis>("/api/weather/analyze", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getLiveWeather: () =>
    fetchJson<{
      rain_mm_h: number;
      precipitation_mm_h: number;
      temperature_c: number | null;
      humidity_pct: number | null;
      wind_kmh: number | null;
      observed_at: string | null;
      data_source: string;
    }>("/api/weather/live"),
  getWeatherForecast: (frequencyGhz?: number, linkMarginDb?: number) => {
    const params = new URLSearchParams();
    if (frequencyGhz !== undefined) params.set("frequency_ghz", String(frequencyGhz));
    if (linkMarginDb !== undefined) params.set("link_margin_db", String(linkMarginDb));
    const q = params.toString();
    return fetchJson<WeatherForecastResponse>(`/api/weather/forecast${q ? `?${q}` : ""}`);
  },
  getLatestWeather: () =>
    fetchJson<{
      available: boolean;
      latest: {
        id: number;
        timestamp: string;
        rainfall_mm_h: number;
        frequency_ghz: number;
        elevation_deg: number;
        link_margin_db: number;
        attenuation_db: number | null;
        remaining_margin_db: number | null;
        risk: string;
        model_name: string;
        data_source: string;
      } | null;
    }>("/api/weather/latest"),
  runDiagnosis: (payload: {
    target_az?: number | null;
    actual_az?: number | null;
    target_el?: number | null;
    actual_el?: number | null;
    weather_risk?: string | null;
    attenuation_db?: number | null;
    actuator_status?: string | null;
    link_quality?: string | null;
    is_test_injection?: boolean;
    scenario_name?: string;
  }) =>
    fetchJson<DiagnosisResult>("/api/diagnosis/run", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  acknowledgeFault: (faultId: number) =>
    fetchJson(`/api/diagnosis/${faultId}/acknowledge`, { method: "POST" }),
  getDiagnosisHistory: (limit = 25) =>
    fetchJson<{
      faults: Array<{
        id: number;
        timestamp: string;
        cause: string;
        severity: string;
        explanation: string;
        recommendation: string;
        pointing_error_deg: number | null;
        weather_risk: string | null;
        actuator_status: string | null;
        link_quality: string | null;
        acknowledged: boolean;
        acknowledged_by?: string | null;
        data_source: string;
        is_simulated: boolean;
      }>;
    }>(`/api/diagnosis/history?limit=${limit}`),
  getEvents: (eventType = "ALL", severity = "ALL", limit = 200, actor = "") => {
    const q = new URLSearchParams({
      event_type: eventType,
      severity,
      limit: String(limit),
    });
    if (actor.trim()) q.set("actor", actor.trim());
    return fetchJson<{ events: SystemEvent[] }>(`/api/events?${q.toString()}`);
  },
  getExportCsvUrl: (eventType = "ALL", severity = "ALL", actor = "") => {
    const q = new URLSearchParams({ event_type: eventType, severity });
    if (actor.trim()) q.set("actor", actor.trim());
    return `${API}/api/events/export?${q.toString()}`;
  },
  getReportsSummary: () => fetchJson<ReportsSummary>("/api/reports/summary"),
  getSlaScorecard: () => fetchJson<SlaScorecardResponse>("/api/reports/sla-scorecard"),
  getRoiReport: (params?: {
    commercialPassCostUsd?: number;
    dataLossCostUsd?: number;
    kitCapexUsd?: number;
    projectedPassesPerMonth?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.commercialPassCostUsd !== undefined)
      q.set("commercial_pass_cost_usd", String(params.commercialPassCostUsd));
    if (params?.dataLossCostUsd !== undefined)
      q.set("data_loss_cost_usd", String(params.dataLossCostUsd));
    if (params?.kitCapexUsd !== undefined)
      q.set("kit_capex_usd", String(params.kitCapexUsd));
    if (params?.projectedPassesPerMonth !== undefined)
      q.set("projected_passes_per_month", String(params.projectedPassesPerMonth));
    const qs = q.toString();
    return fetchJson<RoiReportResponse>(`/api/reports/roi${qs ? `?${qs}` : ""}`);
  },
  getTableExportCsvUrl: (table: "observations" | "weather" | "faults" | "sla-postmortem") =>
    `${API}/api/reports/export/${table}`,
  getConfig: () => fetchJson<StationConfig>("/api/config"),
  updateConfig: (payload: Partial<StationConfig>) =>
    fetchJson<StationConfig>("/api/config", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  resetLogs: () =>
    fetchJson<{ status: string; deleted: Record<string, number>; timestamp: string }>(
      "/api/system/reset-logs",
      { method: "POST" }
    ),
  sendTestAlert: () =>
    fetchJson<{
      event_id: string;
      alert_type: string;
      severity: string;
      title: string;
      message: string;
      webhook_configured: boolean;
      webhook_delivered: boolean;
      webhook_status_code: number | null;
      webhook_error: string | null;
    }>("/api/alerts/test", { method: "POST" }),
  evaluatePreAosAlerts: (noradId?: number, hoursAhead = 24, frequencyGhz?: number) => {
    const params = new URLSearchParams({ hours_ahead: String(hoursAhead) });
    if (noradId !== undefined) params.set("norad_id", String(noradId));
    if (frequencyGhz !== undefined) params.set("frequency_ghz", String(frequencyGhz));
    return fetchJson<{
      norad_id: number;
      satellite: string;
      alerts_dispatched: number;
      dispatched: Array<{
        event_id: string;
        alert_type: string;
        severity: string;
        title: string;
        message: string;
        webhook_configured: boolean;
        webhook_delivered: boolean;
      }>;
      timestamp: string;
    }>(`/api/alerts/evaluate-pre-aos?${params.toString()}`, { method: "POST" });
  },
  getFleet: () => fetchJson<{ stations: GroundStation[]; count: number }>("/api/fleet"),
  createFleetStation: (payload: GroundStationCreate) =>
    fetchJson<GroundStation>("/api/fleet", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteFleetStation: (stationId: number) =>
    fetchJson<{ status: string; id: number }>(`/api/fleet/${stationId}`, {
      method: "DELETE",
    }),
  activateFleetStation: (stationId: number) =>
    fetchJson<{ status: string; active_station: GroundStation; timestamp: string }>(
      `/api/fleet/${stationId}/activate`,
      { method: "POST" }
    ),
  getFleetNetworkStatus: (noradId: number) =>
    fetchJson<FleetNetworkStatusResponse>(`/api/fleet/network-status?norad_id=${noradId}`),
  evaluateAutoFailover: (noradId: number, execute = false) =>
    fetchJson<{
      status: "HOLD" | "RECOMMENDED_DRY_RUN" | "EXECUTED";
      auto_failover_enabled: boolean;
      threshold_db: number;
      from_station?: string;
      to_station?: string;
      reason: string;
      timestamp: string;
    }>(`/api/fleet/auto-failover?norad_id=${noradId}&execute=${execute}`, {
      method: "POST",
    }),
  updateStationMarketplace: (
    stationId: number,
    payload: { marketplace_listed: boolean; pass_rate_usd: number; supported_bands: string }
  ) =>
    fetchJson<GroundStation>(`/api/fleet/${stationId}/marketplace`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  getMarketplaceStations: () =>
    fetchJson<{ stations: GroundStation[]; count: number }>("/api/marketplace/stations"),
  getMarketplaceBookings: (limit = 25) =>
    fetchJson<MarketplaceBookingsResponse>(`/api/marketplace/bookings?limit=${limit}`),
  createMarketplaceBooking: (payload: {
    station_id: number;
    norad_id: number;
    pass_id?: string | null;
    aos_utc?: string | null;
    los_utc?: string | null;
    requester?: string;
  }) =>
    fetchJson<MarketplaceBooking>("/api/marketplace/bookings", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getWeatherPassSchedule: (
    noradId: number,
    hours = 24,
    minEl = 5,
    frequencyGhz?: number,
    linkMarginDb?: number
  ) => {
    const params = new URLSearchParams({
      hours_ahead: String(hours),
      min_elevation_deg: String(minEl),
    });
    if (frequencyGhz !== undefined) params.set("frequency_ghz", String(frequencyGhz));
    if (linkMarginDb !== undefined) params.set("link_margin_db", String(linkMarginDb));
    return fetchJson<WeatherPassScheduleResponse>(
      `/api/passes/${noradId}/weather-schedule?${params.toString()}`
    );
  },
};

export interface GroundStation {
  id: number;
  code: string;
  name: string;
  role: string;
  latitude: number;
  longitude: number;
  elevation_m: number;
  frequency_ghz: number;
  link_margin_db: number;
  esp32_ip: string;
  is_active: boolean;
  marketplace_listed?: boolean;
  pass_rate_usd?: number;
  supported_bands?: string;
  created_at: string;
}

export interface MarketplaceBooking {
  id: number;
  booking_ref: string;
  station_id: number;
  station_code: string;
  station_name: string;
  norad_id: number;
  pass_id: string | null;
  aos_utc: string | null;
  los_utc: string | null;
  pass_fee_usd: number;
  platform_fee_usd: number;
  status: string;
  requester: string;
  created_at: string;
}

export interface MarketplaceBookingsResponse {
  bookings: MarketplaceBooking[];
  summary: {
    total_bookings: number;
    total_gmv_usd: number;
    platform_revenue_usd: number;
    platform_take_rate_pct: number;
  };
}

export interface GroundStationCreate {
  code: string;
  name: string;
  role: string;
  latitude: number;
  longitude: number;
  elevation_m: number;
  frequency_ghz: number;
  link_margin_db: number;
  esp32_ip: string;
}

export interface FleetStationStatus extends GroundStation {
  satellite: string;
  visible: boolean;
  azimuth: number | null;
  elevation: number | null;
  distance_km: number | null;
  doppler_shift_khz: number | null;
  fspl_db: number | null;
  next_pass: {
    pass_id: string;
    aos_utc: string;
    peak_utc: string;
    los_utc: string;
    max_elevation_deg: number;
    duration_sec: number;
    is_currently_active: boolean;
  } | null;
  live_rain_mm_h: number | null;
  attenuation_db: number | null;
  remaining_margin_db: number | null;
  link_risk: string;
  weather_source: string;
  hardware_status: string;
  hardware_connected: boolean;
  score: number;
}

export interface FleetNetworkStatusResponse {
  norad_id: number;
  stations: FleetStationStatus[];
  active_station_id: number | null;
  recommended_station_id: number | null;
  handoff_recommended: boolean;
  handoff_reason: string;
  timestamp: string;
}

export interface WeatherScoredPass extends PassInfo {
  weather_score: "GREEN" | "AMBER" | "RED";
  forecast_rain_mm_h: number;
  precip_prob_pct: number;
  attenuation_db: number;
  remaining_margin_db: number | null;
  risk: string;
  sband_fallback_db: number | null;
  recommended_station: {
    id: number;
    code: string;
    name: string;
    attenuation_db: number;
    rain_mm_h: number;
  } | null;
  advice: string;
}

export interface WeatherPassScheduleResponse {
  norad_id: number;
  satellite: string;
  station: { name: string; lat: number; lon: number };
  frequency_ghz: number;
  link_margin_db: number;
  hours_ahead: number;
  weather_available: boolean;
  summary: {
    total: number;
    green: number;
    amber: number;
    red: number;
    alerts_count: number;
  };
  alerts: Array<{
    pass_id: string;
    aos_utc: string;
    score_band: "AMBER" | "RED";
    attenuation_db: number;
    advice: string;
    recommended_station: {
      id: number;
      code: string;
      name: string;
      attenuation_db: number;
      rain_mm_h: number;
    } | null;
  }>;
  passes: WeatherScoredPass[];
  radar: {
    host: string;
    path: string;
    time_unix: number;
    data_source: string;
  } | null;
  data_source: string;
  timestamp: string;
}

export interface IncidentPostMortem {
  incident_id: string;
  fault_id: number;
  timestamp: string;
  cause: string;
  root_cause_category: string;
  severity: string;
  summary: string;
  remediation: string;
  pointing_error_deg: number | null;
  weather_risk: string | null;
  actuator_status: string | null;
  acknowledged: boolean;
  acknowledged_at: string | null;
  resolution_time_min: number | null;
  data_source: string;
  is_simulated: boolean;
}

export interface ReadinessCheckItem {
  name: string;
  points: number;
  max_points: number;
  status: "PASS" | "WARN" | "FAIL";
  detail: string;
}

export interface SlaScorecardResponse {
  station_name?: string;
  station_coordinates?: { lat: number; lon: number; elevation_m: number };
  link_availability_pct: number | null;
  mtbf_minutes: number | null;
  mttr_minutes: number | null;
  ack_rate_pct: number | null;
  total_incidents: number;
  acknowledged_incidents: number;
  total_telemetry_samples: number;
  readiness_score?: number;
  readiness_grade?: "A" | "B" | "C" | "D";
  readiness_checks?: ReadinessCheckItem[];
  root_cause_breakdown: Array<{ category: string; count: number }>;
  post_mortems: IncidentPostMortem[];
  generated_at: string;
}

export interface SaasPlan {
  id: "COMMUNITY" | "PRO" | "FLEET";
  name: string;
  price_label: string;
  target_segment: string;
  features: string[];
}

export interface SaasPlansResponse {
  current_tier: string;
  plans: SaasPlan[];
  generated_at: string;
}

export interface RoiReportResponse {
  inputs: {
    commercial_pass_cost_usd: number;
    data_loss_cost_usd: number;
    kit_capex_usd: number;
    projected_passes_per_month: number;
  };
  recorded_counts: {
    handoffs_executed: number;
    faults_resolved: number;
    high_risk_weather_alerts: number;
    observations_logged: number;
    saved_passes_recorded: number;
  };
  gsaas_savings_usd: number;
  data_value_protected_usd: number;
  total_realized_value_usd: number;
  annual_projected_gsaas_savings_usd: number;
  payback_passes_needed: number;
  roi_pct: number;
  projected_annual_roi_pct: number;
  methodology: string;
  generated_at: string;
}

export interface SaasPlan {
  id: "COMMUNITY" | "PRO" | "FLEET";
  name: string;
  price_label: string;
  target_segment: string;
  features: string[];
}

export interface SaasPlansResponse {
  current_tier: string;
  plans: SaasPlan[];
  generated_at: string;
}
