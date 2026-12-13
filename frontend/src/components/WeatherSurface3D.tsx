"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

interface WeatherSurface3DProps {
  frequencyGhz: number;
  linkMarginDb: number;
  currentRainRate: number;
  currentElevation: number;
  currentAttenuationDb: number | null;
}

export function WeatherSurface3D({
  frequencyGhz,
  linkMarginDb,
  currentRainRate,
  currentElevation,
  currentAttenuationDb,
}: WeatherSurface3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const surfaceGroupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const w = container.clientWidth || 500;
    const h = container.clientHeight || 260;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, w / h, 0.1, 50);
    camera.position.set(2.2, 1.85, 2.35);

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
    controls.minDistance = 1.6;
    controls.maxDistance = 5.0;

    scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const dir = new THREE.DirectionalLight(0xffffff, 0.9);
    dir.position.set(4, 6, 4);
    scene.add(dir);

    const grid = new THREE.GridHelper(2.2, 10, 0x2a835f, 0x12544f);
    scene.add(grid);

    const group = new THREE.Group();
    scene.add(group);
    surfaceGroupRef.current = group;

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const nw = container.clientWidth || 500;
      const nh = container.clientHeight || 260;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(container);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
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

  useEffect(() => {
    const group = surfaceGroupRef.current;
    if (!group) return;
    while (group.children.length > 0) group.remove(group.children[0]);

    // Scale attenuation surface across Rain (0..100 mm/h) x Elevation (5..90 deg)
    const baseAttn = currentAttenuationDb !== null && currentAttenuationDb > 0 ? currentAttenuationDb : 1.0;
    const baseRain = currentRainRate > 0 ? currentRainRate : 10.0;
    const baseElSin = Math.sin(THREE.MathUtils.degToRad(Math.max(5, currentElevation)));

    const segs = 20;
    const width = 2.0;
    const geom = new THREE.PlaneGeometry(width, width, segs, segs);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    const colors: number[] = [];
    const maxDisplayDb = Math.max(linkMarginDb * 1.5, 20);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i); // -1..1 -> Rain 0..100 mm/h
      const z = pos.getZ(i); // -1..1 -> Elevation 5..90 deg
      const rain = ((x + 1) / 2) * 100;
      const elDeg = 5 + ((z + 1) / 2) * 85;
      const elSin = Math.sin(THREE.MathUtils.degToRad(elDeg));

      // Physics-informed scaling from live ITU-R P.618 point
      const estDb =
        rain === 0
          ? 0
          : baseAttn * Math.pow(rain / baseRain, 1.08) * (baseElSin / elSin) * Math.pow(frequencyGhz / Math.max(1, frequencyGhz), 0.1);
      const y = Math.min(1.4, (estDb / maxDisplayDb) * 1.2);
      pos.setY(i, y);

      const c = new THREE.Color();
      if (estDb >= linkMarginDb || estDb >= 10) {
        c.setHex(0xef4444);
      } else if (estDb >= 3) {
        c.setHex(0xf59e0b);
      } else {
        c.setHex(0x2a835f).lerp(new THREE.Color(0x8bbb92), Math.min(1, estDb / 3));
      }
      colors.push(c.r, c.g, c.b);
    }

    geom.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geom.computeVertexNormals();

    const mesh = new THREE.Mesh(
      geom,
      new THREE.MeshPhongMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.84,
      })
    );
    group.add(mesh);

    // Wireframe overlay for crisp depth perception
    group.add(
      new THREE.Mesh(
        geom,
        new THREE.MeshBasicMaterial({
          color: 0x8bbb92,
          wireframe: true,
          transparent: true,
          opacity: 0.18,
        })
      )
    );

    // Link Margin Cutoff Plane
    const cutoffY = Math.min(1.4, (linkMarginDb / maxDisplayDb) * 1.2);
    const cutoffPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(width, width),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
      })
    );
    cutoffPlane.rotation.x = -Math.PI / 2;
    cutoffPlane.position.y = cutoffY;
    group.add(cutoffPlane);
  }, [frequencyGhz, linkMarginDb, currentRainRate, currentElevation, currentAttenuationDb]);

  return (
    <div className="relative w-full h-64">
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="3D ITU-R P.618 attenuation surface across rain rate and elevation"
      />
      <div className="pointer-events-none absolute bottom-1 left-2 right-2 flex flex-wrap items-center justify-between text-[10px] text-slate-300 bg-[#092328]/70 rounded px-2 py-1">
        <span>Axes: Rain (0–100 mm/h) × Elevation (5–90°) × Fade (dB)</span>
        <span className="text-rose-300">Red Plane: {linkMarginDb} dB Margin Limit</span>
      </div>
    </div>
  );
}
