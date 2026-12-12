# Hardware Wiring & Safety Guide

## Components

| Component | Qty | Notes |
| --- | --- | --- |
| ESP32 DevKit V1 | 1 | Wi-Fi microcontroller |
| MG996R / MG90S Servo | 2 | Azimuth & Elevation axes |
| 2-Axis Pan-Tilt Bracket | 1 | Mounts mock dish |
| Limit Switches | 2 | Active-LOW with internal pull-up |
| Regulated 5–6V Power Supply | 1 | External servo power (do NOT power servos from ESP32 3.3V) |

## Pinout

| ESP32 Pin | Connection |
| --- | --- |
| GPIO 18 | Azimuth Servo PWM signal |
| GPIO 19 | Elevation Servo PWM signal |
| GPIO 25 | Azimuth Limit Switch (`INPUT_PULLUP`) |
| GPIO 26 | Elevation Limit Switch (`INPUT_PULLUP`) |
| GND | Common ground between ESP32 and external 5–6V supply |

## Mechanical Safe Limits

- **Azimuth Servo**: `10°` – `170°`
- **Elevation Servo**: `15°` – `100°`
