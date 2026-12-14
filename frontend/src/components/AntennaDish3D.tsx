"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

interface AntennaDish3DProps {
  commandedAz: number | null;
  commandedEl: number | null;
  measuredAz: number | null;
  measuredEl: number | null;
  connected: boolean;
}

const HOLO_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const HOLO_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  void main() {
    float fresnel = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 2.1);
    float scanline = 0.55 + 0.45 * sin(vWorldPos.y * 48.0 - uTime * 4.2);
    float fineLine = 0.8 + 0.2 * sin(vWorldPos.y * 140.0 + uTime * 1.5);
    float flicker = 0.94 + 0.06 * sin(uTime * 11.0);
    float alpha = clamp((0.18 + fresnel * 0.82) * scanline * fineLine * flicker * uOpacity, 0.0, 0.95);
    vec3 col = uColor * (0.75 + fresnel * 1.15);
    gl_FragColor = vec4(col, alpha);
  }
`;

const BEAM_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    float fade = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.25, 1.0, vUv.y));
    float pulse = 0.5 + 0.5 * sin(vUv.y * 24.0 - uTime * 5.0);
    float alpha = fade * (0.12 + 0.24 * pulse);
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function createHoloMaterial(colorHex: number, opacity: number, timeUniform: { value: number }) {
  return new THREE.ShaderMaterial({
    vertexShader: HOLO_VERT,
    fragmentShader: HOLO_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: timeUniform,
      uOpacity: { value: opacity },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function buildHologramDishAssembly(
  colorHex: number,
  opacity: number,
  timeUniform: { value: number },
  includeBeam: boolean
): {
  azPivot: THREE.Group;
  elPivot: THREE.Group;
  pulseRing: THREE.Mesh | null;
} {
  const azPivot = new THREE.Group();

  const holoMat = createHoloMaterial(colorHex, opacity, timeUniform);
  const wireMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    wireframe: true,
    transparent: true,
    opacity: opacity * 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const edgeLineMat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: Math.min(1, opacity * 0.95),
    blending: THREE.AdditiveBlending,
  });

  // Azimuth turret cylinder + U-yoke arms
  const turretGeom = new THREE.CylinderGeometry(0.16, 0.2, 0.16, 20);
  const turret = new THREE.Mesh(turretGeom, holoMat);
  turret.position.y = 0.08;
  azPivot.add(turret);
  azPivot.add(new THREE.LineSegments(new THREE.EdgesGeometry(turretGeom), edgeLineMat).translateY(0.08));

  const armGeom = new THREE.BoxGeometry(0.06, 0.36, 0.12);
  [-0.17, 0.17].forEach((xPos) => {
    const arm = new THREE.Mesh(armGeom, holoMat);
    arm.position.set(xPos, 0.3, 0);
    azPivot.add(arm);
    const armEdges = new THREE.LineSegments(new THREE.EdgesGeometry(armGeom), edgeLineMat);
    armEdges.position.set(xPos, 0.3, 0);
    azPivot.add(armEdges);
  });

  // Elevation pivot
  const elPivot = new THREE.Group();
  elPivot.position.y = 0.45;
  azPivot.add(elPivot);

  // Crossbar axle
  const axleGeom = new THREE.CylinderGeometry(0.035, 0.035, 0.42, 12);
  const axle = new THREE.Mesh(axleGeom, holoMat);
  axle.rotation.z = Math.PI / 2;
  elPivot.add(axle);

  // Parabolic Dish Bowl (hologram surface + wireframe ribs + rim ring)
  const dishGeom = new THREE.SphereGeometry(0.62, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.36);
  const dishSurface = new THREE.Mesh(dishGeom, holoMat);
  dishSurface.rotation.x = Math.PI; // open bowl faces +Y at 90° El
  dishSurface.position.y = 0.62;
  elPivot.add(dishSurface);

  const dishWire = new THREE.Mesh(
    new THREE.SphereGeometry(0.622, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.36),
    wireMat
  );
  dishWire.rotation.x = Math.PI;
  dishWire.position.y = 0.62;
  elPivot.add(dishWire);

  // Dish outer rim glowing ring
  const rimRadius = 0.62 * Math.sin(Math.PI * 0.36);
  const rimY = 0.62 - 0.62 * Math.cos(Math.PI * 0.36);
  const rimGeom = new THREE.TorusGeometry(rimRadius, 0.01, 10, 48);
  const rim = new THREE.Mesh(rimGeom, wireMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = rimY;
  elPivot.add(rim);

  // 3 Feedhorn Tripod Struts + LNB Receiver Pod
  const feedTipY = rimY + 0.36;
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const start = new THREE.Vector3(rimRadius * Math.cos(a), rimY, rimRadius * Math.sin(a));
    const end = new THREE.Vector3(0, feedTipY, 0);
    const strutGeom = new THREE.BufferGeometry().setFromPoints([start, end]);
    elPivot.add(new THREE.Line(strutGeom, edgeLineMat));
  }

  const lnbGeom = new THREE.CylinderGeometry(0.032, 0.045, 0.12, 14);
  const lnb = new THREE.Mesh(lnbGeom, holoMat);
  lnb.position.y = feedTipY;
  elPivot.add(lnb);
  const lnbEdges = new THREE.LineSegments(new THREE.EdgesGeometry(lnbGeom), edgeLineMat);
  lnbEdges.position.y = feedTipY;
  elPivot.add(lnbEdges);

  // Volumetric RF Signal Beam Cone (pointing along dish boresight +Y)
  let pulseRing: THREE.Mesh | null = null;
  if (includeBeam) {
    const beamGeom = new THREE.CylinderGeometry(0.46, 0.04, 1.45, 28, 1, true);
    const beamMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uTime: timeUniform,
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(beamGeom, beamMat);
    beam.position.y = feedTipY + 0.72;
    elPivot.add(beam);

    const pGeom = new THREE.TorusGeometry(0.18, 0.008, 8, 36);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    pulseRing = new THREE.Mesh(pGeom, pMat);
    pulseRing.rotation.x = Math.PI / 2;
    pulseRing.position.y = feedTipY + 0.15;
    elPivot.add(pulseRing);
  }

  return { azPivot, elPivot, pulseRing };
}

export function AntennaDish3D({
  commandedAz,
  commandedEl,
  measuredAz,
  measuredEl,
  connected,
}: AntennaDish3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const targetCmdRef = useRef<{ az: number; el: number }>({ az: 90, el: 45 });
  const targetMeasRef = useRef<{ az: number; el: number; visible: boolean }>({
    az: 90,
    el: 45,
    visible: false,
  });

  useEffect(() => {
    targetCmdRef.current = {
      az: commandedAz ?? 90,
      el: commandedEl ?? 45,
    };
    targetMeasRef.current = {
      az: measuredAz ?? 90,
      el: measuredEl ?? 45,
      visible: Boolean(connected && measuredAz !== null && measuredEl !== null),
    };
  }, [commandedAz, commandedEl, measuredAz, measuredEl, connected]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const w = container.clientWidth || 420;
    const h = container.clientHeight || 280;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 50);
    camera.position.set(1.65, 1.45, 2.05);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.target.set(0, 0.55, 0);
    controls.minDistance = 1.4;
    controls.maxDistance = 4.6;

    const timeUniform = { value: 0 };

    // Holographic Emitter Base Rings & Compass Grid
    const grid = new THREE.GridHelper(2.5, 14, 0xd41514, 0x17191c);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.45;
    scene.add(grid);

    const outerRingGeom = new THREE.RingGeometry(0.95, 0.97, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x929da7,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerRing = new THREE.Mesh(outerRingGeom, ringMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.005;
    scene.add(outerRing);

    const innerRingGeom = new THREE.RingGeometry(0.55, 0.565, 48, 1, 0, Math.PI * 1.5);
    const innerRing = new THREE.Mesh(innerRingGeom, ringMat.clone());
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.008;
    scene.add(innerRing);

    // Holographic Projection Pedestal Base
    const pedGeom = new THREE.CylinderGeometry(0.24, 0.3, 0.18, 24);
    const pedMat = createHoloMaterial(0xd41514, 0.7, timeUniform);
    const ped = new THREE.Mesh(pedGeom, pedMat);
    ped.position.y = 0.09;
    scene.add(ped);
    const pedEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(pedGeom),
      new THREE.LineBasicMaterial({
        color: 0x929da7,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
      })
    );
    pedEdges.position.y = 0.09;
    scene.add(pedEdges);

    // Commanded Hologram Dish (Sage Mint / Emerald)
    const cmd = buildHologramDishAssembly(0x929da7, 0.95, timeUniform, true);
    cmd.azPivot.position.y = 0.18;
    scene.add(cmd.azPivot);

    // Measured Ghost Hologram Dish (Amber)
    const meas = buildHologramDishAssembly(0xf59e0b, 0.85, timeUniform, false);
    meas.azPivot.position.y = 0.18;
    meas.azPivot.visible = false;
    scene.add(meas.azPivot);

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const nw = container.clientWidth || 420;
      const nh = container.clientHeight || 280;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(container);

    const clock = new THREE.Clock();
    let animId = 0;
    let curCmdAz = targetCmdRef.current.az;
    let curCmdEl = targetCmdRef.current.el;
    let curMeasAz = targetMeasRef.current.az;
    let curMeasEl = targetMeasRef.current.el;

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      timeUniform.value = t;

      // Smoothly interpolate servo angles
      curCmdAz += (targetCmdRef.current.az - curCmdAz) * 0.12;
      curCmdEl += (targetCmdRef.current.el - curCmdEl) * 0.12;
      cmd.azPivot.rotation.y = -THREE.MathUtils.degToRad(curCmdAz);
      cmd.elPivot.rotation.x = THREE.MathUtils.degToRad(90 - curCmdEl);

      if (cmd.pulseRing) {
        const phase = (t * 0.85) % 1;
        cmd.pulseRing.position.y = 0.78 + phase * 1.25;
        const s = 0.35 + phase * 1.9;
        cmd.pulseRing.scale.set(s, s, 1);
        (cmd.pulseRing.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.85;
      }

      meas.azPivot.visible = targetMeasRef.current.visible;
      if (meas.azPivot.visible) {
        curMeasAz += (targetMeasRef.current.az - curMeasAz) * 0.12;
        curMeasEl += (targetMeasRef.current.el - curMeasEl) * 0.12;
        meas.azPivot.rotation.y = -THREE.MathUtils.degToRad(curMeasAz);
        meas.elPivot.rotation.x = THREE.MathUtils.degToRad(90 - curMeasEl);
      }

      innerRing.rotation.z = t * 0.55;
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div className="liquid-glass-tile p-3 relative">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1 px-1">
        <span className="font-semibold text-white">3D Hologram Pan-Tilt Antenna</span>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1 text-[#929DA7]">
            <span className="h-2 w-2 rounded-full bg-[#929DA7] animate-pulse" />
            Cmd: {commandedAz !== null ? `${commandedAz.toFixed(1)}°` : "--"} /{" "}
            {commandedEl !== null ? `${commandedEl.toFixed(1)}°` : "--"}
          </span>
          <span className="inline-flex items-center gap-1 text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Actual: {measuredAz !== null ? `${measuredAz.toFixed(1)}°` : "Awaiting"}
          </span>
        </div>
      </div>
      <div
        ref={mountRef}
        className="w-full h-[260px] cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D Hologram Pan-Tilt Antenna Dish digital twin"
      />
    </div>
  );
}
