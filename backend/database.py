import os
from datetime import datetime, timezone
from sqlalchemy import (
    create_engine,
    Column,
    Integer,
    Float,
    String,
    Boolean,
    Text,
)
from sqlalchemy.orm import declarative_base, sessionmaker
from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./skylink.db")

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class SatelliteRecord(Base):
    __tablename__ = "satellites"

    norad_id = Column(Integer, primary_key=True, index=True)
    name = Column(String(128), nullable=False)
    tle_line1 = Column(String(100), nullable=False)
    tle_line2 = Column(String(100), nullable=False)
    tle_epoch = Column(String(64), nullable=True)
    fetched_at = Column(String(64), nullable=False)
    orbital_regime = Column(String(32), default="LEO")
    active = Column(Boolean, default=True)


class ObservationRecord(Base):
    __tablename__ = "observations"

    id = Column(Integer, primary_key=True, autoincrement=True)
    norad_id = Column(Integer, index=True, nullable=False)
    satellite_name = Column(String(128), nullable=False)
    timestamp = Column(String(64), index=True, nullable=False)
    azimuth = Column(Float, nullable=False)
    elevation = Column(Float, nullable=False)
    distance_km = Column(Float, nullable=False)
    subpoint_lat = Column(Float, nullable=True)
    subpoint_lon = Column(Float, nullable=True)
    altitude_km = Column(Float, nullable=True)
    visible = Column(Boolean, nullable=False)
    data_source = Column(String(64), default="CELESTRAK_SKYFIELD")
    is_simulated = Column(Boolean, default=False)


class MotorEventRecord(Base):
    __tablename__ = "motor_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    timestamp = Column(String(64), index=True, nullable=False)
    commanded_az = Column(Float, nullable=False)
    commanded_el = Column(Float, nullable=False)
    measured_az = Column(Float, nullable=True)
    measured_el = Column(Float, nullable=True)
    servo_az = Column(Integer, nullable=True)
    servo_el = Column(Integer, nullable=True)
    limit1 = Column(Boolean, default=False)
    limit2 = Column(Boolean, default=False)
    connected = Column(Boolean, default=False)
    status = Column(String(32), default="DISCONNECTED")
    data_source = Column(String(64), default="ESP32_SENSOR")
    is_simulated = Column(Boolean, default=False)


class WeatherEventRecord(Base):
    __tablename__ = "weather_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    timestamp = Column(String(64), index=True, nullable=False)
    rainfall_mm_h = Column(Float, nullable=False)
    frequency_ghz = Column(Float, nullable=False)
    elevation_deg = Column(Float, nullable=False)
    link_margin_db = Column(Float, nullable=False)
    attenuation_db = Column(Float, nullable=True)
    remaining_margin_db = Column(Float, nullable=True)
    risk = Column(String(32), nullable=False)
    model_name = Column(String(64), default="ITU-R P.618-13 / P.838-3")
    data_source = Column(String(64), default="ITU_P618_MODEL")
    is_simulated = Column(Boolean, default=False)


class FaultEventRecord(Base):
    __tablename__ = "fault_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    timestamp = Column(String(64), index=True, nullable=False)
    cause = Column(String(64), nullable=False)
    severity = Column(String(32), nullable=False)
    explanation = Column(Text, nullable=False)
    recommendation = Column(Text, nullable=False)
    pointing_error_deg = Column(Float, nullable=True)
    weather_risk = Column(String(32), nullable=True)
    actuator_status = Column(String(32), nullable=True)
    link_quality = Column(String(32), nullable=True)
    acknowledged = Column(Boolean, default=False)
    acknowledged_at = Column(String(64), nullable=True)
    data_source = Column(String(64), default="FAULT_RULE_ENGINE")
    is_simulated = Column(Boolean, default=False)


class SystemEventRecord(Base):
    __tablename__ = "system_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    event_id = Column(String(64), unique=True, index=True, nullable=False)
    timestamp = Column(String(64), index=True, nullable=False)
    event_type = Column(String(64), index=True, nullable=False)
    input_values = Column(Text, nullable=True)
    output_values = Column(Text, nullable=True)
    diagnosis = Column(String(128), nullable=True)
    severity = Column(String(32), default="INFO")
    description = Column(Text, nullable=False)
    data_source = Column(String(64), nullable=False)
    is_simulated = Column(Boolean, default=False)


class StationConfigRecord(Base):
    __tablename__ = "station_config"

    id = Column(Integer, primary_key=True, default=1)
    station_name = Column(String(128), default="SkyLink Ground Station 01")
    latitude = Column(Float, default=22.5726)
    longitude = Column(Float, default=88.3639)
    elevation_m = Column(Float, default=10.0)
    esp32_ip = Column(String(64), default="")
    az_offset_deg = Column(Float, default=0.0)
    el_offset_deg = Column(Float, default=0.0)
    backlash_deg = Column(Float, default=0.0)
    limit_switches_verified = Column(Boolean, default=False)
    last_calibrated_at = Column(String(64), nullable=True)
    default_frequency_ghz = Column(Float, default=2.2)
    default_link_margin_db = Column(Float, default=12.0)
    auto_tracking_enabled = Column(Boolean, default=True)
    auto_failover_enabled = Column(Boolean, default=False)
    failover_attenuation_threshold_db = Column(Float, default=8.0)
    alert_webhook_url = Column(String(512), default="")
    subscription_tier = Column(String(32), default="COMMUNITY")
    updated_at = Column(String(64), nullable=False)


class GroundStationRecord(Base):
    __tablename__ = "ground_stations"

    id = Column(Integer, primary_key=True, autoincrement=True)
    code = Column(String(32), unique=True, index=True, nullable=False)
    name = Column(String(128), nullable=False)
    role = Column(String(32), default="PRIMARY")
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    elevation_m = Column(Float, default=10.0)
    frequency_ghz = Column(Float, default=2.2)
    link_margin_db = Column(Float, default=12.0)
    esp32_ip = Column(String(64), default="")
    is_active = Column(Boolean, default=False)
    marketplace_listed = Column(Boolean, default=False)
    pass_rate_usd = Column(Float, default=15.0)
    supported_bands = Column(String(128), default="S-Band (2.2 GHz)")
    created_at = Column(String(64), nullable=False)


class PassBookingRecord(Base):
    __tablename__ = "pass_bookings"

    id = Column(Integer, primary_key=True, autoincrement=True)
    booking_ref = Column(String(32), unique=True, index=True, nullable=False)
    station_id = Column(Integer, nullable=False)
    station_code = Column(String(32), nullable=False)
    station_name = Column(String(128), nullable=False)
    norad_id = Column(Integer, nullable=False)
    pass_id = Column(String(64), nullable=True)
    aos_utc = Column(String(64), nullable=True)
    los_utc = Column(String(64), nullable=True)
    pass_fee_usd = Column(Float, nullable=False)
    platform_fee_usd = Column(Float, nullable=False)
    status = Column(String(32), default="CONFIRMED")
    requester = Column(String(64), default="Campus Lab")
    created_at = Column(String(64), nullable=False)


def init_db():
    Base.metadata.create_all(bind=engine)
    # Safe additive column migrations for existing SQLite databases
    if DATABASE_URL.startswith("sqlite"):
        with engine.begin() as conn:
            cols = {
                row[1]
                for row in conn.exec_driver_sql("PRAGMA table_info(station_config)").fetchall()
            }
            if "backlash_deg" not in cols:
                conn.exec_driver_sql(
                    "ALTER TABLE station_config ADD COLUMN backlash_deg FLOAT DEFAULT 0.0"
                )
            if "limit_switches_verified" not in cols:
                conn.exec_driver_sql(
                    "ALTER TABLE station_config ADD COLUMN limit_switches_verified BOOLEAN DEFAULT 0"
                )
            if "alert_webhook_url" not in cols:
                conn.exec_driver_sql(
                    "ALTER TABLE station_config ADD COLUMN alert_webhook_url VARCHAR(512) DEFAULT ''"
                )
            if "auto_failover_enabled" not in cols:
                conn.exec_driver_sql(
                    "ALTER TABLE station_config ADD COLUMN auto_failover_enabled BOOLEAN DEFAULT 0"
                )
            if "failover_attenuation_threshold_db" not in cols:
                conn.exec_driver_sql(
                    "ALTER TABLE station_config ADD COLUMN failover_attenuation_threshold_db FLOAT DEFAULT 8.0"
                )
            if "subscription_tier" not in cols:
                conn.exec_driver_sql(
                    "ALTER TABLE station_config ADD COLUMN subscription_tier VARCHAR(32) DEFAULT 'COMMUNITY'"
                )
            st_cols = {
                row[1]
                for row in conn.exec_driver_sql("PRAGMA table_info(ground_stations)").fetchall()
            }
            if "marketplace_listed" not in st_cols:
                conn.exec_driver_sql(
                    "ALTER TABLE ground_stations ADD COLUMN marketplace_listed BOOLEAN DEFAULT 0"
                )
            if "pass_rate_usd" not in st_cols:
                conn.exec_driver_sql(
                    "ALTER TABLE ground_stations ADD COLUMN pass_rate_usd FLOAT DEFAULT 15.0"
                )
            if "supported_bands" not in st_cols:
                conn.exec_driver_sql(
                    "ALTER TABLE ground_stations ADD COLUMN supported_bands VARCHAR(128) DEFAULT 'S-Band (2.2 GHz)'"
                )
    db = SessionLocal()
    try:
        cfg = db.query(StationConfigRecord).filter(StationConfigRecord.id == 1).first()
        if not cfg:
            cfg = StationConfigRecord(
                id=1,
                station_name=os.getenv("STATION_NAME", "SkyLink Ground Station 01"),
                latitude=float(os.getenv("STATION_LATITUDE", "22.5726")),
                longitude=float(os.getenv("STATION_LONGITUDE", "88.3639")),
                elevation_m=float(os.getenv("STATION_ELEVATION_M", "10.0")),
                esp32_ip=os.getenv("ESP32_IP", ""),
                default_frequency_ghz=float(os.getenv("DEFAULT_FREQUENCY_GHZ", "2.2")),
                default_link_margin_db=float(os.getenv("DEFAULT_LINK_MARGIN_DB", "12.0")),
                updated_at=utc_now_iso(),
            )
            db.add(cfg)
            db.commit()
            db.refresh(cfg)

        if db.query(GroundStationRecord).count() == 0:
            db.add(
                GroundStationRecord(
                    code="STN-01",
                    name=cfg.station_name,
                    role="PRIMARY",
                    latitude=cfg.latitude,
                    longitude=cfg.longitude,
                    elevation_m=cfg.elevation_m,
                    frequency_ghz=cfg.default_frequency_ghz,
                    link_margin_db=cfg.default_link_margin_db,
                    esp32_ip=cfg.esp32_ip or "",
                    is_active=True,
                    created_at=utc_now_iso(),
                )
            )
            db.commit()
    finally:
        db.close()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
