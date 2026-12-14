"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import * as THREE from "three";
import { ChevronDown, HelpCircle, MapPin, Settings, UserCheck } from "lucide-react";
import { api, StationConfig } from "@/lib/api";

const TAGS = [
  "All",
  "SGP4",
  "ITU-R P.618",
  "ESP32",
  "Fault AI",
  "Doppler",
  "FSPL",
  "CelesTrak",
  "Radar",
  "3D Globe",
];

const CARDS = [
  {
    video: "/videos/sgp4.mp4",
    left: "Orbit Engine\nSGP4",
    right: "Keplerian Propagator\nReal-Time Ephemeris",
    tags: ["SGP4"],
  },
  {
    video: "/videos/itu-p618.mp4",
    left: "Weather Fade\nITU-R P.618",
    right: "Rain Attenuation\nSlant-Path Loss",
    tags: ["ITU-R P.618"],
  },
  {
    video: "/videos/esp32.mp4",
    left: "Two-Axis Rig\nESP32",
    right: "Pan-Tilt Servos\nPWM Telemetry",
    tags: ["ESP32"],
  },
  {
    video: "/videos/fault-ai.mp4",
    left: "Fault AI\nDiagnostics",
    right: "Pointing vs Rain\nAnomaly Detection",
    tags: ["Fault AI"],
  },
  {
    video: "/videos/doppler.mp4",
    left: "Doppler\nShift",
    right: "Carrier Offset\nRange-Rate Curve",
    tags: ["Doppler"],
  },
  {
    video: "/videos/fspl.mp4",
    left: "FSPL\nLink Budget",
    right: "Free-Space Loss\nRF Propagation",
    tags: ["FSPL"],
  },
  {
    video: "/videos/celestrak.mp4",
    left: "CelesTrak\nTLE Feed",
    right: "NORAD Elements\nEpoch Freshness",
    tags: ["CelesTrak"],
  },
  {
    video: "/videos/radar.mp4",
    left: "Radar\nPrecipitation",
    right: "Live Rain Cells\nStorm Tracking",
    tags: ["Radar"],
  },
  {
    video: "/videos/3d-globe.mp4",
    left: "3D Globe\nDigital Twin",
    right: "Orbital Footprint\nGround Track",
    tags: ["3D Globe"],
  },
];

function createSoftMatcapTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(
    size * 0.38,
    size * 0.34,
    size * 0.04,
    size * 0.5,
    size * 0.5,
    size * 0.5
  );
  grad.addColorStop(0, "#FFFFFF");
  grad.addColorStop(0.32, "#B8860B");
  grad.addColorStop(0.65, "#8F00FF");
  grad.addColorStop(0.88, "#000370");
  grad.addColorStop(1, "#000000");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function clampMap(val: number, inMin: number, inMax: number, outMin: number, outMax: number) {
  const t = Math.max(0, Math.min(1, (val - inMin) / (inMax - inMin)));
  return outMin + t * (outMax - outMin);
}

const FULLSCREEN_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// ---------------- GPU FLUID SHADERS ----------------
const SPLAT_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTarget;
uniform float uAspect;
uniform vec2 uPointA;
uniform vec2 uPointB;
uniform vec3 uColor;
uniform float uRadius;
uniform bool uAdditive;

float distToSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  vec2 p = vUv;
  p.x *= uAspect;
  vec2 a = uPointA; a.x *= uAspect;
  vec2 b = uPointB; b.x *= uAspect;
  float d = distToSegment(p, a, b);
  float splat = exp(- (d * d) / max(uRadius * uRadius, 1e-6));
  vec3 base = texture2D(uTarget, vUv).xyz;
  vec3 res = uAdditive ? (base + uColor * splat) : mix(base, uColor, clamp(splat, 0.0, 1.0));
  gl_FragColor = vec4(res, 1.0);
}
`;

const CURL_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uVelocity;
uniform vec2 uTexelSize;

void main() {
  float L = texture2D(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).y;
  float R = texture2D(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).y;
  float T = texture2D(uVelocity, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture2D(uVelocity, vUv - vec2(0.0, uTexelSize.y)).x;
  float vorticity = R - L - T + B;
  gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
}
`;

const VORTICITY_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform vec2 uTexelSize;
uniform float uCurlStrength;
uniform float uDt;

void main() {
  float L = texture2D(uCurl, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture2D(uCurl, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture2D(uCurl, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture2D(uCurl, vUv - vec2(0.0, uTexelSize.y)).x;
  float C = texture2D(uCurl, vUv).x;

  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= uCurlStrength * C;
  force.y *= -1.0;

  vec2 vel = texture2D(uVelocity, vUv).xy;
  gl_FragColor = vec4(vel + force * uDt, 0.0, 1.0);
}
`;

const DIVERGENCE_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uVelocity;
uniform vec2 uTexelSize;

void main() {
  float L = texture2D(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture2D(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture2D(uVelocity, vUv + vec2(0.0, uTexelSize.y)).y;
  float B = texture2D(uVelocity, vUv - vec2(0.0, uTexelSize.y)).y;
  float div = 0.5 * (R - L + T - B);
  gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
}
`;

const CLEAR_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform float uValue;
void main() {
  gl_FragColor = uValue * texture2D(uTexture, vUv);
}
`;

const PRESSURE_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform vec2 uTexelSize;

void main() {
  float L = texture2D(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture2D(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture2D(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture2D(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;
  float div = texture2D(uDivergence, vUv).x;
  float pressure = (L + R + B + T - div) * 0.25;
  gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
}
`;

const GRADIENT_SUBTRACT_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
uniform vec2 uTexelSize;

void main() {
  float L = texture2D(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture2D(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture2D(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture2D(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;
  vec2 vel = texture2D(uVelocity, vUv).xy;
  vel -= vec2(R - L, T - B);
  gl_FragColor = vec4(vel, 0.0, 1.0);
}
`;

const ADVECT_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 uTexelSize;
uniform float uDt;
uniform float uDissipation;

void main() {
  vec2 coord = vUv - uDt * texture2D(uVelocity, vUv).xy * uTexelSize;
  gl_FragColor = uDissipation * texture2D(uSource, coord);
}
`;

const DISPLAY_MASK_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uDensity;
void main() {
  vec3 c = texture2D(uDensity, vUv).rgb;
  float a = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(a, a, a, 1.0);
}
`;

// ---------------- GPU PARTICLE SIMULATION SHADER ----------------
const SIM_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uPosition;
uniform sampler2D uOrigin;
uniform sampler2D uFluidVelocity;
uniform sampler2D uFluidDensity;
uniform float uTime;
uniform float uHZ;
uniform mat4 uProjView;
uniform mat4 uModel;
uniform mat3 uNormalMatrix;

vec3 curlNoise(vec3 p) {
  float e = 0.01;
  float n1 = sin(p.y * 3.1 + p.z * 2.7) + cos(p.z * 3.7 - p.x * 2.3);
  float n2 = sin(p.z * 2.9 + p.x * 3.3) + cos(p.x * 2.5 - p.y * 3.9);
  float n3 = sin(p.x * 3.5 + p.y * 2.1) + cos(p.y * 3.1 - p.z * 2.8);
  vec3 c = vec3(
    (sin((p.y + e) * 3.1 + p.z * 2.7) - n1) - (sin(p.x * 3.5 + (p.z + e) * 2.1) - n3),
    (sin((p.z + e) * 2.9 + p.x * 3.3) - n2) - (sin((p.x + e) * 3.1 + p.z * 2.7) - n1),
    (sin((p.x + e) * 3.5 + p.y * 2.1) - n3) - (sin(p.z * 2.9 + (p.y + e) * 3.3) - n2)
  );
  float len = length(c);
  return len > 1e-5 ? c / len : vec3(0.0);
}

vec3 rotateQuat(vec3 v, vec4 q) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

float sdfShape(vec3 p) {
  if (length(p) > 0.8) return length(p) - 0.7;
  p.z = sqrt(p.z * p.z + 0.0215) - sqrt(0.012);
  p = rotateQuat(p, normalize(vec4(0.5, 0.5, 0.5, 0.5)));
  // Sculpted twisted hollow ring / torus with organic lobes
  float twist = p.y * 1.8;
  float ct = cos(twist), st = sin(twist);
  p.xz = mat2(ct, -st, st, ct) * p.xz;
  vec2 q = vec2(length(p.xz) - 0.34, p.y);
  float lobe = 0.035 * sin(p.x * 7.0) * cos(p.z * 7.0);
  return length(q) - (0.145 + lobe);
}

vec3 sdfNormal(vec3 p) {
  float e = 0.001;
  return normalize(vec3(
    sdfShape(p + vec3(e, 0.0, 0.0)) - sdfShape(p - vec3(e, 0.0, 0.0)),
    sdfShape(p + vec3(0.0, e, 0.0)) - sdfShape(p - vec3(0.0, e, 0.0)),
    sdfShape(p + vec3(0.0, 0.0, e)) - sdfShape(p - vec3(0.0, 0.0, e))
  ));
}

void main() {
  vec3 pos = texture2D(uPosition, vUv).xyz;
  vec3 origin = texture2D(uOrigin, vUv).xyz;

  if (length(pos) > 0.7) pos /= 2.0;

  pos += curlNoise(pos * 0.1 + uTime * 0.05) * 0.0002 * uHZ;

  vec3 grad = sdfNormal(pos);
  float sdf = sdfShape(pos);

  vec3 nPos = length(pos) > 1e-5 ? normalize(pos) : vec3(0.0, 1.0, 0.0);
  pos += cross(nPos, grad) * 0.0004;

  // Sample fluid field first so active cursor wakes soften the restoring pull
  vec4 clip = uProjView * uModel * vec4(pos, 1.0);
  vec2 screenUV = (clip.xy / max(clip.w, 0.0001)) * 0.5 + 0.5;
  float fDens = 0.0;
  vec3 flow = vec3(0.0);
  if (screenUV.x >= 0.0 && screenUV.x <= 1.0 && screenUV.y >= 0.0 && screenUV.y <= 1.0) {
    vec2 fVel = texture2D(uFluidVelocity, screenUV).xy;
    fDens = texture2D(uFluidDensity, screenUV).r;
    flow = uNormalMatrix * vec3(fVel, 0.0);
    float flowLen = length(flow);
    if (flowLen > 12.0) flow = (flow / flowLen) * 12.0;
  }

  // Gentle SDF pull (weaker while cursor is actively disturbing -> slow, graceful recovery)
  float restoreScale = mix(0.14, 0.02, clamp(fDens, 0.0, 1.0));
  pos += -grad * sdf * restoreScale;
  pos += (origin - pos) * 0.00015 * uHZ;
  pos += flow * 0.0001 * uHZ * 0.35 * fDens;

  gl_FragColor = vec4(pos, 1.0);
}
`;

// ---------------- POINT CLOUD RENDER SHADERS ----------------
const PARTICLES_VERT = `
attribute vec4 aRandom;
uniform sampler2D uPosition;
uniform float uDpr;
varying vec4 vRandom;
varying float vScale;

void main() {
  vec3 pos = texture2D(uPosition, position.xy).xyz;
  pos *= mix(1.0, 1.5, pow(aRandom.y, 150.0));

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  float dist = length(mvPos.xyz);
  float scale = smoothstep(3.0, 15.0, dist) * mix(0.5, 1.0, aRandom.z);

  vRandom = aRandom;
  vScale = scale;

  gl_PointSize = 0.04 * uDpr * 2.0 * scale * (1000.0 / max(dist, 0.1));
  gl_Position = projectionMatrix * mvPos;
}
`;

const PARTICLES_FRAG = `
precision highp float;
uniform sampler2D uMatcap;
uniform float uTime;
varying vec4 vRandom;
varying float vScale;

float softLight(float b, float s) {
  return (s < 0.5)
    ? (2.0 * b * s + b * b * (1.0 - 2.0 * s))
    : (sqrt(b) * (2.0 * s - 1.0) + 2.0 * b * (1.0 - s));
}

float overlay(float b, float s) {
  return b < 0.5 ? (2.0 * b * s) : (1.0 - 2.0 * (1.0 - b) * (1.0 - s));
}

void main() {
  vec2 uv = gl_PointCoord - 0.5;
  if (length(uv) > 0.5) discard;
  if (vScale < 0.1) discard;

  // Harmonized with site palette: #000000 / #000370 / #8F00FF / #B8860B / #FFFFFF
  vec3 neonBlue = vec3(0.0, 0.012, 0.439);  // #000370
  vec3 violet = vec3(0.561, 0.0, 1.0);      // #8F00FF
  vec3 gold = vec3(0.722, 0.525, 0.043);    // #B8860B
  vec3 pureWhite = vec3(1.0, 1.0, 1.0);     // #FFFFFF

  vec3 baseCol = mix(neonBlue * 0.85, violet * 0.9, vRandom.x);
  baseCol = mix(baseCol, gold, pow(vRandom.z, 18.0));
  baseCol = mix(baseCol, pureWhite, pow(vRandom.z, 60.0));

  float sparkle = 0.5 + (0.4 + sin(uTime * 4.0 + vRandom.y * 20.0)) * pow(vRandom.z, 10.0) * 2.5;
  baseCol *= sparkle;

  float rot = sin(uTime + vRandom.z * 20.0) * 0.5 + 1.0;
  float cr = cos(rot), sr = sin(rot);
  vec2 mUv = mat2(cr, -sr, sr, cr) * uv + 0.5;
  vec3 matcap = texture2D(uMatcap, clamp(mUv, 0.0, 1.0)).rgb;

  vec3 sl = vec3(
    softLight(baseCol.r, matcap.r),
    softLight(baseCol.g, matcap.g),
    softLight(baseCol.b, matcap.b)
  );
  vec3 col = mix(baseCol, sl, 0.8);
  vec3 ov = vec3(
    overlay(col.r, matcap.r),
    overlay(col.g, matcap.g),
    overlay(col.b, matcap.b)
  );
  col = mix(col, ov, 0.2);

  gl_FragColor = vec4(col, 1.0);
}
`;

export function AxonHeroSection() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [activeTag, setActiveTag] = useState<string>("All");
  const [config, setConfig] = useState<StationConfig | null>(null);
  const [hwConnected, setHwConnected] = useState<boolean>(false);
  const [backendOnline, setBackendOnline] = useState<boolean>(true);
  const [trackingLive, setTrackingLive] = useState<{ active: boolean; noradId: number }>({
    active: false,
    noradId: 25544,
  });
  const [sessionMode, setSessionMode] = useState<{ mode: string; username: string } | null>(null);

  useEffect(() => {
    const readSession = () => {
      try {
        const raw = window.localStorage.getItem("skylink_session");
        setSessionMode(raw ? JSON.parse(raw) : null);
      } catch {
        setSessionMode(null);
      }
    };
    readSession();
    window.addEventListener("skylink-session-change", readSession);
    return () => window.removeEventListener("skylink-session-change", readSession);
  }, []);

  useEffect(() => {
    const refreshStatus = async () => {
      try {
        const [cfg, ant, trk] = await Promise.all([
          api.getConfig(),
          api.getAntennaStatus(),
          api.getTrackingState(),
        ]);
        setConfig(cfg);
        setHwConnected(ant.connected);
        setTrackingLive({ active: trk.tracking_active, noradId: trk.active_norad_id });
        setBackendOnline(true);
      } catch {
        setBackendOnline(false);
      }
    };
    refreshStatus();
    const id = setInterval(refreshStatus, 10000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const isMobile = window.innerWidth < 768;
    const texSize = isMobile ? 128 : 512;
    const particleCount = texSize * texSize;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: true,
      powerPreference: "high-performance",
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(container.clientWidth, container.clientHeight, false);
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      30,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      1000
    );
    const baseCamPos = new THREE.Vector3(-1.17, 0, 6);
    camera.position.copy(baseCamPos);
    camera.lookAt(0, 0, 0);

    // Particle Group Transform
    const group = new THREE.Group();
    group.position.set(0.343, 0.16, -1);
    group.rotation.set(
      THREE.MathUtils.degToRad(-28.4),
      THREE.MathUtils.degToRad(390),
      THREE.MathUtils.degToRad(4.92)
    );
    group.scale.set(5, 5, 6);
    scene.add(group);

    // Check float support for simulation FBOs
    const gl = renderer.getContext();
    const floatSupported =
      renderer.capabilities.isWebGL2 || !!gl.getExtension("OES_texture_float");
    const simType = floatSupported ? THREE.FloatType : THREE.HalfFloatType;

    // Origin random positions in [-1, 1]^3
    const originData = new Float32Array(particleCount * 4);
    for (let i = 0; i < particleCount; i++) {
      originData[i * 4] = Math.random() * 2 - 1;
      originData[i * 4 + 1] = Math.random() * 2 - 1;
      originData[i * 4 + 2] = Math.random() * 2 - 1;
      originData[i * 4 + 3] = 1;
    }
    const originTex = new THREE.DataTexture(
      originData,
      texSize,
      texSize,
      THREE.RGBAFormat,
      THREE.FloatType
    );
    originTex.minFilter = THREE.NearestFilter;
    originTex.magFilter = THREE.NearestFilter;
    originTex.needsUpdate = true;

    const rtOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: simType,
      depthBuffer: false,
      stencilBuffer: false,
    };
    let simA = new THREE.WebGLRenderTarget(texSize, texSize, rtOpts);
    let simB = new THREE.WebGLRenderTarget(texSize, texSize, rtOpts);

    // Initialize simA with originData
    const orthoScene = new THREE.Scene();
    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeom = new THREE.PlaneGeometry(2, 2);
    const quadMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.Material> = new THREE.Mesh(
      quadGeom,
      new THREE.MeshBasicMaterial({ map: originTex }) as THREE.Material
    );
    orthoScene.add(quadMesh);
    renderer.setRenderTarget(simA);
    renderer.render(orthoScene, orthoCam);
    renderer.setRenderTarget(null);

    // ---------------- GPU FLUID FBOs ----------------
    const simRes = 256;
    const dyeRes = 512;
    const fluidOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
    };
    let velA = new THREE.WebGLRenderTarget(simRes, simRes, fluidOpts);
    let velB = new THREE.WebGLRenderTarget(simRes, simRes, fluidOpts);
    let densA = new THREE.WebGLRenderTarget(dyeRes, dyeRes, fluidOpts);
    let densB = new THREE.WebGLRenderTarget(dyeRes, dyeRes, fluidOpts);
    const curlFBO = new THREE.WebGLRenderTarget(simRes, simRes, fluidOpts);
    const divFBO = new THREE.WebGLRenderTarget(simRes, simRes, fluidOpts);
    let pressA = new THREE.WebGLRenderTarget(simRes, simRes, fluidOpts);
    let pressB = new THREE.WebGLRenderTarget(simRes, simRes, fluidOpts);
    const maskFBO = new THREE.WebGLRenderTarget(
      Math.max(2, container.clientWidth),
      Math.max(2, container.clientHeight),
      fluidOpts
    );

    const splatMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SPLAT_FRAG,
      uniforms: {
        uTarget: { value: null },
        uAspect: { value: 1 },
        uPointA: { value: new THREE.Vector2(0.5, 0.5) },
        uPointB: { value: new THREE.Vector2(0.5, 0.5) },
        uColor: { value: new THREE.Vector3() },
        uRadius: { value: 0.05 },
        uAdditive: { value: true },
      },
    });
    const curlMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: CURL_FRAG,
      uniforms: {
        uVelocity: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / simRes, 1 / simRes) },
      },
    });
    const vorticityMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: VORTICITY_FRAG,
      uniforms: {
        uVelocity: { value: null },
        uCurl: { value: curlFBO.texture },
        uTexelSize: { value: new THREE.Vector2(1 / simRes, 1 / simRes) },
        uCurlStrength: { value: 18.0 },
        uDt: { value: 1 / 60 },
      },
    });
    const divMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: DIVERGENCE_FRAG,
      uniforms: {
        uVelocity: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / simRes, 1 / simRes) },
      },
    });
    const clearMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: CLEAR_FRAG,
      uniforms: { uTexture: { value: null }, uValue: { value: 0.95 } },
    });
    const pressMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: PRESSURE_FRAG,
      uniforms: {
        uPressure: { value: null },
        uDivergence: { value: divFBO.texture },
        uTexelSize: { value: new THREE.Vector2(1 / simRes, 1 / simRes) },
      },
    });
    const gradSubMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: GRADIENT_SUBTRACT_FRAG,
      uniforms: {
        uPressure: { value: null },
        uVelocity: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / simRes, 1 / simRes) },
      },
    });
    const advectMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: ADVECT_FRAG,
      uniforms: {
        uVelocity: { value: null },
        uSource: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / simRes, 1 / simRes) },
        uDt: { value: 1 / 60 },
        uDissipation: { value: 0.98 },
      },
    });
    const maskMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: DISPLAY_MASK_FRAG,
      uniforms: { uDensity: { value: null } },
    });

    const simMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SIM_FRAG,
      uniforms: {
        uPosition: { value: simA.texture },
        uOrigin: { value: originTex },
        uFluidVelocity: { value: velA.texture },
        uFluidDensity: { value: maskFBO.texture },
        uTime: { value: 0 },
        uHZ: { value: 1 },
        uProjView: { value: new THREE.Matrix4() },
        uModel: { value: new THREE.Matrix4() },
        uNormalMatrix: { value: new THREE.Matrix3() },
      },
    });

    const renderPass = (mat: THREE.Material, target: THREE.WebGLRenderTarget | null) => {
      quadMesh.material = mat;
      renderer.setRenderTarget(target);
      renderer.render(orthoScene, orthoCam);
    };

    // ---------------- PARTICLE GEOMETRY ----------------
    const posAttribs = new Float32Array(particleCount * 3);
    const randAttribs = new Float32Array(particleCount * 4);
    for (let i = 0; i < particleCount; i++) {
      const u = ((i % texSize) + 0.5) / texSize;
      const v = (Math.floor(i / texSize) + 0.5) / texSize;
      posAttribs[i * 3] = u;
      posAttribs[i * 3 + 1] = v;
      posAttribs[i * 3 + 2] = 0;
      randAttribs[i * 4] = Math.random();
      randAttribs[i * 4 + 1] = Math.random();
      randAttribs[i * 4 + 2] = Math.random();
      randAttribs[i * 4 + 3] = Math.random();
    }
    const ptGeom = new THREE.BufferGeometry();
    ptGeom.setAttribute("position", new THREE.BufferAttribute(posAttribs, 3));
    ptGeom.setAttribute("aRandom", new THREE.BufferAttribute(randAttribs, 4));

    const matcapTex = createSoftMatcapTexture();
    const ptMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLES_VERT,
      fragmentShader: PARTICLES_FRAG,
      uniforms: {
        uPosition: { value: simA.texture },
        uMatcap: { value: matcapTex },
        uDpr: { value: dpr },
        uTime: { value: 0 },
      },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(ptGeom, ptMat);
    points.frustumCulled = false;
    group.add(points);

    // ---------------- POINTER & RESIZE ----------------
    let mouseNormX = 0;
    let mouseNormY = 0;
    let curPxX = container.clientWidth * 0.5;
    let curPxY = container.clientHeight * 0.5;
    let prevPxX = curPxX;
    let prevPxY = curPxY;
    let lastSplatTime = 0;

    const updatePointer = (clientX: number, clientY: number) => {
      const rect = container.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      mouseNormX = (x / Math.max(1, rect.width)) * 2 - 1;
      mouseNormY = (y / Math.max(1, rect.height)) * 2 - 1;
      curPxX = x;
      curPxY = y;
    };

    const onPointerMove = (e: PointerEvent) => updatePointer(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) updatePointer(e.touches[0].clientX, e.touches[0].clientY);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(2, container.clientWidth);
      const h = Math.max(2, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      maskFBO.setSize(w, h);
    });
    ro.observe(container);

    // ---------------- MAIN LOOP ----------------
    let animId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    const camTarget = new THREE.Vector3();
    const projView = new THREE.Matrix4();
    const camRotMat = new THREE.Matrix3();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;
      const hz = dt * 60;

      // 1. Gaze Camera (smooth drift)
      camTarget.set(
        baseCamPos.x + mouseNormX * -0.8,
        baseCamPos.y + mouseNormY * 1.4,
        baseCamPos.z
      );
      camera.position.lerp(camTarget, 0.035);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      group.updateMatrixWorld();

      // 2. Fluid Splat from cursor delta
      const dx = Math.max(-28, Math.min(28, curPxX - prevPxX));
      const dy = Math.max(-28, Math.min(28, curPxY - prevPxY));
      const len = Math.hypot(dx, dy);
      const cw = Math.max(1, container.clientWidth);
      const ch = Math.max(1, container.clientHeight);
      const aspect = cw / ch;

      if (len > 0.01) {
        const startX = now - lastSplatTime > 50 ? curPxX : prevPxX;
        const startY = now - lastSplatTime > 50 ? curPxY : prevPxY;
        const rad = clampMap(len, 0, 8, 10, 48) * 0.55 * (isMobile ? 0.8 : 1.0);
        const mult = clampMap(len, 0, 15, 0, 6.0);

        splatMat.uniforms.uAspect.value = aspect;
        splatMat.uniforms.uPointA.value.set(startX / cw, 1 - startY / ch);
        splatMat.uniforms.uPointB.value.set(curPxX / cw, 1 - curPxY / ch);
        splatMat.uniforms.uRadius.value = rad / 200;

        splatMat.uniforms.uTarget.value = velA.texture;
        splatMat.uniforms.uColor.value.set(dx * mult, -dy * mult, 1);
        splatMat.uniforms.uAdditive.value = true;
        renderPass(splatMat, velB);
        [velA, velB] = [velB, velA];

        splatMat.uniforms.uTarget.value = densA.texture;
        splatMat.uniforms.uColor.value.set(1, 1, 1);
        renderPass(splatMat, densB);
        [densA, densB] = [densB, densA];

        lastSplatTime = now;
      }
      prevPxX = curPxX;
      prevPxY = curPxY;

      // 3. Fluid Step
      curlMat.uniforms.uVelocity.value = velA.texture;
      renderPass(curlMat, curlFBO);

      vorticityMat.uniforms.uVelocity.value = velA.texture;
      renderPass(vorticityMat, velB);
      [velA, velB] = [velB, velA];

      divMat.uniforms.uVelocity.value = velA.texture;
      renderPass(divMat, divFBO);

      clearMat.uniforms.uTexture.value = pressA.texture;
      renderPass(clearMat, pressB);
      [pressA, pressB] = [pressB, pressA];

      for (let i = 0; i < 5; i++) {
        pressMat.uniforms.uPressure.value = pressA.texture;
        renderPass(pressMat, pressB);
        [pressA, pressB] = [pressB, pressA];
      }

      gradSubMat.uniforms.uPressure.value = pressA.texture;
      gradSubMat.uniforms.uVelocity.value = velA.texture;
      renderPass(gradSubMat, velB);
      [velA, velB] = [velB, velA];

      advectMat.uniforms.uVelocity.value = velA.texture;
      advectMat.uniforms.uSource.value = velA.texture;
      advectMat.uniforms.uTexelSize.value.set(1 / simRes, 1 / simRes);
      advectMat.uniforms.uDissipation.value = 0.97;
      renderPass(advectMat, velB);
      [velA, velB] = [velB, velA];

      advectMat.uniforms.uVelocity.value = velA.texture;
      advectMat.uniforms.uSource.value = densA.texture;
      advectMat.uniforms.uTexelSize.value.set(1 / dyeRes, 1 / dyeRes);
      advectMat.uniforms.uDissipation.value = 0.96;
      renderPass(advectMat, densB);
      [densA, densB] = [densB, densA];

      maskMat.uniforms.uDensity.value = densA.texture;
      renderPass(maskMat, maskFBO);

      // 4. Particle Simulation Step
      projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      camRotMat.setFromMatrix4(camera.matrixWorld);

      simMat.uniforms.uPosition.value = simA.texture;
      simMat.uniforms.uFluidVelocity.value = velA.texture;
      simMat.uniforms.uTime.value = elapsed;
      simMat.uniforms.uHZ.value = hz;
      simMat.uniforms.uProjView.value.copy(projView);
      simMat.uniforms.uModel.value.copy(group.matrixWorld);
      simMat.uniforms.uNormalMatrix.value.copy(camRotMat);
      renderPass(simMat, simB);
      [simA, simB] = [simB, simA];

      // 5. Render Particle Cloud
      ptMat.uniforms.uPosition.value = simA.texture;
      ptMat.uniforms.uTime.value = elapsed;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("touchmove", onTouchMove);
      [
        simA,
        simB,
        velA,
        velB,
        densA,
        densB,
        curlFBO,
        divFBO,
        pressA,
        pressB,
        maskFBO,
        originTex,
        matcapTex,
        ptGeom,
        quadGeom,
      ].forEach((r) => r.dispose());
      renderer.dispose();
    };
  }, []);

  const visibleCards =
    activeTag === "All" ? CARDS : CARDS.filter((c) => c.tags.includes(activeTag));

  const scrollToDashboard = () => {
    const el = document.getElementById("mission-control-dashboard");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section
      ref={containerRef}
      aria-label="SkyLink Sentinel Interactive Orbital Hero"
      className="relative w-full h-screen min-h-[680px] overflow-hidden bg-[#000000]"
      style={{
        backgroundImage:
          "linear-gradient(90deg, #000000 0%, rgba(0, 3, 112, 0.78) 30%, rgba(143, 0, 255, 0.28) 62%, rgba(184, 134, 11, 0.2) 86%, rgba(255, 255, 255, 0.08) 100%)",
        fontFamily: '"SF Mono", "Menlo", "Consolas", "Liberation Mono", monospace',
        fontSize: "13px",
        lineHeight: 1.35,
        letterSpacing: "0.02em",
        textTransform: "uppercase",
      }}
    >
      {/* Layer 1: GPU Particle & Fluid WebGL Canvas */}
      <canvas
        ref={canvasRef}
        id="bg"
        className="absolute inset-0 z-0 block w-full h-full"
      />

      {/* Layer 2: Thin Monospace UI Overlay */}
      <div className="pointer-events-none absolute inset-0 z-10">
        {/* Brand (Top-Left Transparent Glass Panel) */}
        <div className="pointer-events-auto absolute top-5 left-6 flex items-center gap-3.5 rounded-xl border border-white/20 bg-white/[0.06] px-3.5 py-2 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_8px_32px_rgba(0,0,0,0.35)]">
          <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
            <circle
              cx="20"
              cy="20"
              r="18.5"
              fill="none"
              stroke="#ffffff"
              strokeWidth="1.6"
            />
            <polygon
              points="20,6 22.8,15.2 32,12 24.8,18.8 34,20 24.8,21.2 32,28 22.8,24.8 20,34 17.2,24.8 8,28 15.2,21.2 6,20 15.2,18.8 8,12 17.2,15.2"
              fill="#ffffff"
            />
          </svg>
          <div>
            <div className="text-[18px] font-bold text-white leading-none">
              SKYLINK SENTINEL
            </div>
            <div className="mt-1 text-[11px] text-[#B8860B]/90">
              GROUND STATION RELIABILITY
            </div>
          </div>
        </div>

        {/* Top-Right Transparent Glass Panel: Status Pills + Settings/Help/Operator */}
        <div className="pointer-events-auto absolute top-5 right-6 flex items-center justify-end gap-2 flex-wrap max-w-[calc(100%-340px)] rounded-xl border border-white/20 bg-white/[0.06] px-3 py-1.5 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_8px_32px_rgba(0,0,0,0.35)]">
          {trackingLive.active && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#8F00FF]/40 px-2.5 py-1 text-[11px] font-semibold text-[#c8e3cc] ring-1 ring-[#B8860B]/50 backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-[#B8860B] animate-pulse" />
              TRACKING #{trackingLive.noradId}
            </span>
          )}
          <span
            className={`hidden md:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 backdrop-blur-md ${
              backendOnline
                ? "bg-emerald-500/20 text-emerald-200 ring-emerald-400/30"
                : "bg-rose-500/20 text-rose-200 ring-rose-400/30"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                backendOnline ? "bg-emerald-400" : "bg-rose-400"
              }`}
            />
            {backendOnline ? "API ONLINE" : "API OFFLINE"}
          </span>

          <span
            className={`hidden lg:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 backdrop-blur-md ${
              hwConnected
                ? "bg-emerald-500/20 text-emerald-200 ring-emerald-400/30"
                : "bg-amber-500/20 text-amber-200 ring-amber-400/30"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                hwConnected ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            {hwConnected ? "ESP32 LIVE" : "ESP32 WAITING"}
          </span>

          {config && (
            <span className="hidden xl:inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/6 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur-md">
              <MapPin className="h-3 w-3 text-[#B8860B]" aria-hidden="true" />
              {config.latitude.toFixed(2)}°, {config.longitude.toFixed(2)}°
            </span>
          )}

          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/12 px-3 py-1.5 text-[11px] font-medium text-white backdrop-blur-md hover:bg-white/20 transition-colors"
          >
            <Settings className="h-3.5 w-3.5 text-[#B8860B]" aria-hidden="true" />
            <span className="hidden sm:inline">Settings</span>
          </Link>

          <Link
            href="/help"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1.5 text-[11px] font-medium text-slate-200 backdrop-blur-md hover:bg-white/15"
            title="Help & Scientific Documentation"
          >
            <HelpCircle className="h-3.5 w-3.5 text-[#B8860B]" aria-hidden="true" />
            <span className="hidden lg:inline">Help</span>
          </Link>

          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1.5 text-[11px] font-medium text-slate-200 backdrop-blur-md hover:bg-white/15"
            title="Switch Operator / Demo Mode"
          >
            <UserCheck className="h-3.5 w-3.5 text-[#B8860B]" aria-hidden="true" />
            <span className="hidden md:inline">
              {sessionMode ? sessionMode.username : "Login / Demo"}
            </span>
          </Link>
        </div>

        {/* Tag Chips (Hidden < 760px) */}
        <div className="pointer-events-auto hidden md:flex absolute top-[104px] left-6 w-[320px] flex-wrap gap-1.5">
          {TAGS.map((tag) => {
            const active = activeTag === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setActiveTag(tag)}
                className={`px-[9px] py-[5px] text-[11px] transition-colors rounded-sm ${
                  active
                    ? "bg-[#8F00FF] text-white font-bold"
                    : "bg-[#000370]/75 text-[#d7ece0] hover:bg-[#8F00FF]/75 border border-[#B8860B]/20"
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>

        {/* Scrollable Video Card List (Hidden < 760px) */}
        <div
          className="pointer-events-auto hidden md:block absolute top-[210px] left-6 bottom-4 w-[320px] overflow-y-auto pr-1"
          style={{ scrollbarWidth: "none" }}
        >
          {visibleCards.map((c) => (
            <div
              key={c.video}
              className="py-[16px] border-t border-[#B8860B]/25"
            >
              <div className="h-[150px] rounded-[2px] bg-[#000000] overflow-hidden border border-[#000370]">
                <video
                  src={c.video}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="mt-[10px] flex justify-between gap-4 text-[12px]">
                <div className="text-white whitespace-pre-line">{c.left}</div>
                <div className="text-[#B8860B]/80 text-right whitespace-pre-line">
                  {c.right}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Right Text Column (Transparent Frosted Glass Panel) */}
        <div className="pointer-events-auto absolute left-6 right-6 bottom-16 md:left-auto md:bottom-auto md:top-1/2 md:-translate-y-1/2 md:right-6 lg:right-[72px] md:w-[340px] lg:w-[400px] space-y-5 md:space-y-[1.75em] rounded-xl border border-white/20 bg-white/[0.06] p-5 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_12px_36px_rgba(0,0,0,0.35)]">
          <div>
            <h2 className="text-[13px] font-bold text-[#FBBF24] mb-2">[info]</h2>
            <p className="text-[#F1F5F9] md:text-justify">
              Real-time LEO tracking via CelesTrak TLEs &amp; Skyfield SGP4. Hardware telemetry
              waits honestly for live ESP32 prototype sensors.
            </p>
          </div>

          <div>
            <h2 className="text-[13px] font-bold text-[#FBBF24] mb-2">[aims]</h2>
            <p className="text-[#F1F5F9] md:text-justify mb-2">
              An affordable ground-station reliability platform answering one question: why is my
              satellite link degrading right now?
            </p>
            <p className="text-[#F1F5F9] md:text-justify">
              It unites orbit prediction, ITU-R P.618 weather modeling, and closed-loop fault
              diagnosis inside a unified digital twin.
            </p>
          </div>

          <div className="hidden sm:block">
            <h2 className="text-[13px] font-bold text-[#FBBF24] mb-2">[exploring]</h2>
            <ul className="list-inside text-[#F1F5F9] space-y-0.5">
              <li>• SGP4 orbit &amp; Doppler</li>
              <li>• ITU-R P.618 rain fade</li>
              <li>• ESP32 servo telemetry</li>
              <li>• Isolation Forest AI</li>
            </ul>
          </div>

          <div>
            <h2 className="text-[13px] font-bold text-[#FBBF24] mb-2">[connect]</h2>
            <a
              href="#mission-control-dashboard"
              onClick={(e) => {
                e.preventDefault();
                scrollToDashboard();
              }}
              className="block underline my-1 text-[#FBBF24] hover:text-white transition-colors duration-200"
            >
              Console -&gt; Mission Control
            </a>
            <a
              href="https://github.com/quantum-nil/SkyLink-Sentinal-NASA"
              target="_blank"
              rel="noreferrer"
              className="block underline my-1 text-[#FBBF24] hover:text-white transition-colors duration-200"
            >
              Repo -&gt; SkyLink-Sentinal-NASA
            </a>
          </div>
        </div>

        {/* Scroll to Mission Control CTA */}
        <button
          type="button"
          onClick={scrollToDashboard}
          className="pointer-events-auto absolute bottom-4 right-6 inline-flex items-center gap-1.5 rounded-full border border-[#B8860B]/45 bg-[#000370]/75 px-4 py-2 text-[11px] font-bold text-white backdrop-blur-md hover:bg-[#8F00FF] transition-colors"
        >
          <span>Mission Control</span>
          <ChevronDown className="h-3.5 w-3.5 text-[#B8860B]" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
