from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field


class SatellitePositionResponse(BaseModel):
    norad_id: int
    satellite: str
    orbital_regime: str
    azimuth: float
    elevation: float
    distance_km: float
    subpoint_lat: float
    subpoint_lon: float
    altitude_km: float
    velocity_km_s: Optional[float] = None
    range_rate_km_s: Optional[float] = None
    doppler_shift_khz: Optional[float] = None
    fspl_db: Optional[float] = None
    frequency_ghz: Optional[float] = None
    visible: bool
    tle_epoch: Optional[str] = None
    tle_age_hours: Optional[float] = None
    tle_stale: bool = False
    timestamp: str
    station_lat: float
    station_lon: float
    data_source: str = "CELESTRAK_SKYFIELD"
    is_simulated: bool = False


class PassInfo(BaseModel):
    pass_id: str
    norad_id: int
    satellite: str
    aos_utc: str
    peak_utc: str
    los_utc: str
    max_elevation_deg: float
    aos_azimuth_deg: float
    los_azimuth_deg: float
    duration_sec: int
    is_currently_active: bool = False


class PassesResponse(BaseModel):
    norad_id: int
    satellite: str
    station_lat: float
    station_lon: float
    hours_ahead: int
    passes: List[PassInfo]
    tle_epoch: Optional[str] = None
    data_source: str = "CELESTRAK_SKYFIELD"


class AntennaMoveRequest(BaseModel):
    az: float = Field(..., description="Target azimuth in degrees (0-360)")
    el: float = Field(..., description="Target elevation in degrees (0-90)")
    bypass_horizon_check: bool = False


class AntennaMoveResponse(BaseModel):
    commanded_az: float
    commanded_el: float
    servo_az: int
    servo_el: int
    connected: bool
    status: str
    message: str
    timestamp: str
    data_source: str


class AntennaStatusResponse(BaseModel):
    commanded_az: Optional[float] = None
    commanded_el: Optional[float] = None
    measured_az: Optional[float] = None
    measured_el: Optional[float] = None
    limit1: Optional[bool] = None
    limit2: Optional[bool] = None
    connected: bool
    motor_az_status: str
    motor_el_status: str
    esp32_ip: str
    firmware_version: Optional[str] = None
    calibration_az_offset: float
    calibration_el_offset: float
    backlash_deg: float = 0.0
    limit_switches_verified: bool = False
    last_calibrated_at: Optional[str] = None
    auto_tracking_enabled: bool
    timestamp: str
    data_source: str
    is_simulated: bool = False
    message: str


class WeatherAnalyzeRequest(BaseModel):
    rain_mm_h: float = Field(..., ge=0.0, le=300.0)
    frequency_ghz: float = Field(2.2, gt=0.1, le=100.0)
    elevation_deg: float = Field(..., ge=-90.0, le=90.0)
    link_margin_db: float = Field(12.0, ge=0.0, le=60.0)
    polarization: str = Field("circular", description="horizontal, vertical, or circular")
    data_source: str = Field("USER_INPUT", description="USER_INPUT or OPEN_METEO_LIVE")


class WeatherAnalyzeResponse(BaseModel):
    rainfall_mm_h: float
    frequency_ghz: float
    elevation_deg: float
    link_margin_db: float
    specific_attenuation_db_km: Optional[float] = None
    effective_path_length_km: Optional[float] = None
    attenuation_db: Optional[float] = None
    remaining_margin_db: Optional[float] = None
    risk: str
    explanation: str
    model_name: str = "ITU-R P.618-13 / P.838-3"
    timestamp: str
    data_source: str
    is_simulated: bool = False


class DiagnosisRunRequest(BaseModel):
    target_az: Optional[float] = None
    actual_az: Optional[float] = None
    target_el: Optional[float] = None
    actual_el: Optional[float] = None
    weather_risk: Optional[str] = None
    attenuation_db: Optional[float] = None
    actuator_status: Optional[str] = None
    link_quality: Optional[str] = None
    is_test_injection: bool = False
    scenario_name: Optional[str] = None


class DiagnosisResponse(BaseModel):
    id: Optional[int] = None
    cause: str
    severity: str
    explanation: str
    recommendation: str
    evaluated_inputs: Dict[str, Any]
    acknowledged: bool = False
    timestamp: str
    data_source: str
    is_simulated: bool = False


class StationConfigUpdate(BaseModel):
    station_name: Optional[str] = None
    latitude: Optional[float] = Field(None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(None, ge=-180.0, le=180.0)
    elevation_m: Optional[float] = Field(None, ge=-500.0, le=9000.0)
    esp32_ip: Optional[str] = None
    az_offset_deg: Optional[float] = Field(None, ge=-45.0, le=45.0)
    el_offset_deg: Optional[float] = Field(None, ge=-45.0, le=45.0)
    backlash_deg: Optional[float] = Field(None, ge=0.0, le=15.0)
    default_frequency_ghz: Optional[float] = Field(None, gt=0.1, le=100.0)
    default_link_margin_db: Optional[float] = Field(None, ge=0.0, le=60.0)
    auto_tracking_enabled: Optional[bool] = None
    auto_failover_enabled: Optional[bool] = None
    failover_attenuation_threshold_db: Optional[float] = Field(None, ge=1.0, le=30.0)
    alert_webhook_url: Optional[str] = Field(None, max_length=512)
    subscription_tier: Optional[str] = Field(None, max_length=32)


class GroundStationCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=32)
    name: str = Field(..., min_length=2, max_length=128)
    role: str = Field("RELAY", description="PRIMARY, CAMPUS, RELAY, or BACKUP")
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    elevation_m: float = Field(10.0, ge=-500.0, le=9000.0)
    frequency_ghz: float = Field(2.2, gt=0.1, le=100.0)
    link_margin_db: float = Field(12.0, ge=0.0, le=60.0)
    esp32_ip: str = Field("", max_length=64)


class GroundStationOut(BaseModel):
    id: int
    code: str
    name: str
    role: str
    latitude: float
    longitude: float
    elevation_m: float
    frequency_ghz: float
    link_margin_db: float
    esp32_ip: str
    is_active: bool
    marketplace_listed: bool = False
    pass_rate_usd: float = 15.0
    supported_bands: str = "S-Band (2.2 GHz)"
    created_at: str


class MarketplaceListingUpdate(BaseModel):
    marketplace_listed: bool
    pass_rate_usd: float = Field(15.0, ge=1.0, le=2000.0)
    supported_bands: str = Field("S-Band (2.2 GHz)", min_length=2, max_length=128)


class MarketplaceBookingCreate(BaseModel):
    station_id: int
    norad_id: int = Field(25544, gt=0)
    pass_id: Optional[str] = None
    aos_utc: Optional[str] = None
    los_utc: Optional[str] = None
    requester: str = Field("Campus Lab", min_length=2, max_length=64)


class UserLoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=1, max_length=128)


class UserCreateRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    display_name: str = Field(..., min_length=2, max_length=128)
    email: Optional[str] = Field(None, max_length=255)
    organization: Optional[str] = Field(None, max_length=128)
    role: str = Field("OPERATOR", description="VIEWER, OPERATOR, or ADMIN")
    password: str = Field(..., min_length=4, max_length=128)


class UserSignUpRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    email: str = Field(..., min_length=5, max_length=255)
    display_name: str = Field(..., min_length=2, max_length=128)
    organization: str = Field("SkyLink Ground Lab", min_length=2, max_length=128)
    password: str = Field(..., min_length=6, max_length=128)
    requested_role: str = Field("VIEWER", description="VIEWER or OPERATOR")


class UserUpdateRequest(BaseModel):
    display_name: Optional[str] = Field(None, min_length=2, max_length=128)
    email: Optional[str] = Field(None, max_length=255)
    organization: Optional[str] = Field(None, max_length=128)
    role: Optional[str] = Field(None, description="VIEWER, OPERATOR, or ADMIN")
    is_active: Optional[bool] = None


class SsoExchangeRequest(BaseModel):
    code: str = Field(..., min_length=1)
    state: Optional[str] = None
    code_verifier: Optional[str] = None
    redirect_uri: Optional[str] = None


class UserOut(BaseModel):
    id: int
    username: str
    email: Optional[str] = None
    display_name: str
    role: str
    organization: Optional[str] = None
    auth_provider: str = "LOCAL"
    sso_subject: Optional[str] = None
    is_active: bool
    created_at: str
    last_login_at: Optional[str] = None
