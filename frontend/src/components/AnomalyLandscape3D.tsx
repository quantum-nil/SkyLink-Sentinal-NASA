"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export interface LandscapeItem {
  label: string;
  value: number;
  alertValue?: number;
  isAnomaly?: boolean;
}

interface AnomalyLandscape3DProps {
  items: LandscapeItem[];
  maxVal?: number;
  legendText?: string;
}

export function AnomalyLandscape3D({
  items,
  maxVal,
  legendText = "X: Chronological • Y: Magnitude • Red: Alert / Anomaly",
}: AnomalyLandscape3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const w = container.clientWidth || 500;
    const h = container.clientHeight || 240;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 50);
    camera.position.set(1.8, 1.6, 2.5);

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
    controls.minDistance = 1.5;
    controls.maxDistance = 5.2;

    scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const dir = new THREE.DirectionalLight(0xffffff, 0.9);
    dir.position.set(3, 6, 4);
    scene.add(dir);

    const grid = new THREE.GridHelper(2.6, 12, 0xd41514, 0x17191c);
    scene.add(grid);

    const g = new THREE.Group();
    scene.add(g);
    groupRef.current = g;

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const nw = container.clientWidth || 500;
      const nh = container.clientHeight || 240;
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
    const g = groupRef.current;
    if (!g) return;
    while (g.children.length > 0) g.remove(g.children[0]);
    if (items.length === 0) return;

    const slice = items.slice(-24);
    const peak = maxVal || Math.max(1, ...slice.map((i) => Math.max(i.value, i.alertValue ?? 0)));
    const span = 2.2;
    const step = span / Math.max(1, slice.length);
    const barW = Math.min(0.14, step * 0.65);

    slice.forEach((item, idx) => {
      const x = -span / 2 + step * (idx + 0.5);
      const h1 = Math.max(0.05, (item.value / peak) * 1.2);
      const color = item.isAnomaly ? 0xef4444 : 0x929da7;

      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(barW, h1, barW),
        new THREE.MeshPhongMaterial({ color, transparent: true, opacity: 0.9 })
      );
      bar.position.set(x, h1 / 2, item.alertValue !== undefined ? -0.14 : 0);
      g.add(bar);

      if (item.alertValue !== undefined && item.alertValue > 0) {
        const h2 = Math.max(0.05, (item.alertValue / peak) * 1.2);
        const alertBar = new THREE.Mesh(
          new THREE.BoxGeometry(barW, h2, barW),
          new THREE.MeshPhongMaterial({ color: 0xef4444, transparent: true, opacity: 0.92 })
        );
        alertBar.position.set(x, h2 / 2, 0.14);
        g.add(alertBar);
      }
    });
  }, [items, maxVal]);

  return (
    <div className="relative w-full h-60">
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D Anomaly and Operations Landscape"
      />
      <div className="pointer-events-none absolute bottom-1 left-2 right-2 flex items-center justify-between text-[10px] text-slate-300 bg-[#080808]/70 rounded px-2 py-1">
        <span>{legendText}</span>
        <span>Drag to rotate • Scroll to zoom</span>
      </div>
    </div>
  );
}
