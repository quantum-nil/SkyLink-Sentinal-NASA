"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export interface TelemetrySeries3D {
  name: string;
  color: number;
  values: number[];
  zOffset: number;
}

interface TelemetryRibbon3DProps {
  series: TelemetrySeries3D[];
  minVal?: number;
  maxVal?: number;
  legendText: string;
}

function buildRibbonMesh(
  points: THREE.Vector3[],
  color: number,
  opacity = 0.28
): THREE.Mesh {
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    positions.push(p.x, 0, p.z);
    positions.push(p.x, p.y, p.z);
    if (i < points.length - 1) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  return new THREE.Mesh(
    geom,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
    })
  );
}

export function TelemetryRibbon3D({
  series,
  minVal,
  maxVal,
  legendText,
}: TelemetryRibbon3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const w = container.clientWidth || 500;
    const h = container.clientHeight || 250;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 50);
    camera.position.set(1.6, 1.45, 2.35);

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
    controls.minDistance = 1.4;
    controls.maxDistance = 5.0;

    scene.add(new THREE.AmbientLight(0xffffff, 0.9));

    const grid = new THREE.GridHelper(2.4, 12, 0xd41514, 0x17191c);
    scene.add(grid);

    const g = new THREE.Group();
    scene.add(g);
    groupRef.current = g;

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const nw = container.clientWidth || 500;
      const nh = container.clientHeight || 250;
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

    const allVals = series.flatMap((s) => s.values);
    if (allVals.length === 0) return;

    const lo = minVal !== undefined ? minVal : Math.min(...allVals);
    const hi = maxVal !== undefined ? maxVal : Math.max(...allVals);
    const spanY = Math.max(1e-3, hi - lo);

    const spanX = 2.1;
    for (const s of series) {
      if (s.values.length === 0) continue;
      const n = s.values.length;
      const pts: THREE.Vector3[] = s.values.map((val, idx) => {
        const x = n === 1 ? 0 : -spanX / 2 + (idx / (n - 1)) * spanX;
        const y = Math.max(0.04, ((val - lo) / spanY) * 1.15 + 0.05);
        return new THREE.Vector3(x, y, s.zOffset);
      });

      if (pts.length >= 2) {
        g.add(buildRibbonMesh(pts, s.color, 0.25));
        g.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(pts),
            new THREE.LineBasicMaterial({ color: s.color })
          )
        );
      }

      const sphereGeom = new THREE.SphereGeometry(0.024, 10, 10);
      const sphereMat = new THREE.MeshBasicMaterial({ color: s.color });
      for (const p of pts) {
        const dot = new THREE.Mesh(sphereGeom, sphereMat);
        dot.position.copy(p);
        g.add(dot);
      }
    }
  }, [series, minVal, maxVal]);

  return (
    <div className="relative w-full h-64">
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label={legendText}
      />
      <div className="pointer-events-none absolute bottom-1 left-2 right-2 flex items-center justify-between text-[10px] text-slate-300 bg-[#080808]/70 rounded px-2 py-1">
        <span>{legendText}</span>
        <span>Drag to rotate • Scroll to zoom</span>
      </div>
    </div>
  );
}
