/*
 * SkyLink Sentinel — ESP32 Two-Axis Antenna Controller Firmware
 *
 * Hardware Connections:
 *   GPIO 18 -> Azimuth Servo Signal (MG996R / MG90S)
 *   GPIO 19 -> Elevation Servo Signal (MG996R / MG90S)
 *   GPIO 25 -> Azimuth Limit Switch (INPUT_PULLUP, active LOW)
 *   GPIO 26 -> Elevation Limit Switch (INPUT_PULLUP, active LOW)
 *   External 5-6V Supply -> Servo VCC (Share GND with ESP32!)
 *
 * Endpoints:
 *   GET /move?az=<10..170>&el=<15..100>
 *   GET /status
 */

#include <WiFi.h>
#include <WebServer.h>
#include <ESP32Servo.h>

// Configure your local Wi-Fi credentials
const char* ssid = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";

const char* FIRMWARE_VERSION = "skylink-esp32-v1.0.0";

const int AZ_SERVO_PIN = 18;
const int EL_SERVO_PIN = 19;
const int LIMIT_AZ_PIN = 25;
const int LIMIT_EL_PIN = 26;

const int AZ_MIN = 10;
const int AZ_MAX = 170;
const int EL_MIN = 15;
const int EL_MAX = 100;

Servo azServo;
Servo elServo;
WebServer server(80);

int currentAz = 90;
int currentEl = 45;
unsigned long lastCommandMs = 0;
unsigned long lastWifiCheckMs = 0;
const unsigned long WIFI_RETRY_INTERVAL_MS = 10000;

bool isLimitAzTriggered() {
  return digitalRead(LIMIT_AZ_PIN) == LOW;
}

bool isLimitElTriggered() {
  return digitalRead(LIMIT_EL_PIN) == LOW;
}

void handleMove() {
  if (!server.hasArg("az") || !server.hasArg("el")) {
    server.send(400, "application/json", "{\"error\":\"Missing az or el query parameter\"}");
    return;
  }

  bool lim1 = isLimitAzTriggered();
  bool lim2 = isLimitElTriggered();
  if (lim1 || lim2) {
    String err = "{\"error\":\"Limit switch triggered - movement halted\",\"limit1\":" +
                 String(lim1 ? "true" : "false") + ",\"limit2\":" +
                 String(lim2 ? "true" : "false") + "}";
    server.send(409, "application/json", err);
    return;
  }

  int reqAz = server.arg("az").toInt();
  int reqEl = server.arg("el").toInt();

  int safeAz = constrain(reqAz, AZ_MIN, AZ_MAX);
  int safeEl = constrain(reqEl, EL_MIN, EL_MAX);

  azServo.write(safeAz);
  elServo.write(safeEl);
  currentAz = safeAz;
  currentEl = safeEl;
  lastCommandMs = millis();

  String response = "{\"az\":" + String(currentAz) +
                    ",\"el\":" + String(currentEl) +
                    ",\"limit1\":false,\"limit2\":false}";
  server.send(200, "application/json", response);
}

void handleStatus() {
  bool lim1 = isLimitAzTriggered();
  bool lim2 = isLimitElTriggered();

  String response = "{\"currentAz\":" + String(currentAz) +
                    ",\"currentEl\":" + String(currentEl) +
                    ",\"limit1\":" + String(lim1 ? "true" : "false") +
                    ",\"limit2\":" + String(lim2 ? "true" : "false") +
                    ",\"connected\":true" +
                    ",\"firmware\":\"" + String(FIRMWARE_VERSION) + "\"" +
                    ",\"wifi_rssi\":" + String(WiFi.RSSI()) +
                    ",\"uptime_ms\":" + String(millis()) + "}";
  server.send(200, "application/json", response);
}

void setup() {
  Serial.begin(115200);

  pinMode(LIMIT_AZ_PIN, INPUT_PULLUP);
  pinMode(LIMIT_EL_PIN, INPUT_PULLUP);

  azServo.setPeriodHertz(50);
  elServo.setPeriodHertz(50);
  azServo.attach(AZ_SERVO_PIN, 500, 2500);
  elServo.attach(EL_SERVO_PIN, 500, 2500);

  azServo.write(currentAz);
  elServo.write(currentEl);

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(ssid, password);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("SkyLink ESP32 IP Address: ");
  Serial.println(WiFi.localIP());

  server.on("/move", HTTP_GET, handleMove);
  server.on("/status", HTTP_GET, handleStatus);
  server.begin();
}

void loop() {
  unsigned long now = millis();
  if (WiFi.status() != WL_CONNECTED && (now - lastWifiCheckMs) >= WIFI_RETRY_INTERVAL_MS) {
    lastWifiCheckMs = now;
    WiFi.reconnect();
  }
  server.handleClient();
}
