# Demo Scenarios (Competition Verification)

1. **Normal Satellite Pass** — Aligned antenna, clear weather, servo `OK`. Expected diagnosis: `NORMAL` (`OK`).
2. **Antenna Pointing Error** — +12.5° azimuth offset, clear weather, servo `OK`. Expected diagnosis: `POINTING_ERROR` (`HIGH`).
3. **Heavy Rainfall** — Aligned antenna, heavy rain causing 14.8 dB ITU-R P.618 fade. Expected diagnosis: `WEATHER_ATTENUATION` (`HIGH`).
4. **Actuator Fault** — Servo stalled / `FAULT`. Expected diagnosis: `ACTUATOR_FAULT` (`CRITICAL`) with safety interlock option.

Every scenario execution records a unique `EVT-*` ID in SQLite and is exportable as CSV on the **Operations History** page.
