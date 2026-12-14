"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

interface SkyDome3DProps {
  azimuthDeg: number;
  elevationDeg: number;
  visible: boolean;
  aosAzDeg?: number;
  losAzDeg?: number;
  maxElDeg?: number;
}

const DOME_R = 1.25;

function azElToVec3(azDeg: number, elDeg: number, radius = DOME_R): THREE.Vector3 {
  const elRad = THREE.MathUtils.degToRad(Math.max(-10, Math.min(90, elDeg)));
  const azRad = THREE.MathUtils.degToRad(azDeg);
  const horiz = radius * Math.cos(elRad);
  const x = horiz * Math.sin(azRad);
  const z = -horiz * Math.cos(azRad); // North = -Z
  const y = radius * Math.sin(elRad);
  return new THREE.Vector3(x, y, z);
}

export function SkyDome3D({
  azimuthDeg,
  elevationDeg,
  visible,
  aosAzDeg,
  losAzDeg,
  maxElDeg,
}: SkyDome3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const dynGroupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const w = container.clientWidth || 320;
    const h = container.clientHeight || 260;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 50);
    camera.position.set(1.9, 1.5, 2.2);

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
    controls.maxDistance = 4.5;
    controls.maxPolarAngle = Math.PI / 2 + 0.05;

    // Compass Base Floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(DOME_R, 64),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    // Wireframe Hemisphere Dome
    const domeGeom = new THREE.SphereGeometry(DOME_R, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    const domeWire = new THREE.WireframeGeometry(domeGeom);
    scene.add(
      new THREE.LineSegments(
        domeWire,
        new THREE.LineBasicMaterial({ color: 0x000370, transparent: true, opacity: 0.45 })
      )
    );

    // Horizon ring & N-S / E-W crosshairs
    const ringPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      ringPts.push(new THREE.Vector3(DOME_R * Math.sin(a), 0.005, -DOME_R * Math.cos(a)));
    }
    scene.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(ringPts),
        new THREE.LineBasicMaterial({ color: 0x8f00ff, transparent: true, opacity: 0.85 })
      )
    );
    const axisMat = new THREE.LineBasicMaterial({ color: 0x8f00ff, transparent: true, opacity: 0.55 });
    scene.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0.01, -DOME_R),
          new THREE.Vector3(0, 0.01, DOME_R),
        ]),
        axisMat
      )
    );
    scene.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-DOME_R, 0.01, 0),
          new THREE.Vector3(DOME_R, 0.01, 0),
        ]),
        axisMat
      )
    );

    // Ground Station Center Node
    const stn = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    stn.position.set(0, 0.02, 0);
    scene.add(stn);

    const dynGroup = new THREE.Group();
    scene.add(dynGroup);
    dynGroupRef.current = dynGroup;

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const nw = container.clientWidth || 320;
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
    const dyn = dynGroupRef.current;
    if (!dyn) return;
    while (dyn.children.length > 0) dyn.remove(dyn.children[0]);

    // Next Pass 3D Arc (AOS -> Peak -> LOS)
    if (aosAzDeg !== undefined && losAzDeg !== undefined && maxElDeg !== undefined) {
      const p1 = azElToVec3(aosAzDeg, 5);
      const p2 = azElToVec3((aosAzDeg + losAzDeg) / 2, maxElDeg);
      const p3 = azElToVec3(losAzDeg, 5);
      const curve = new THREE.QuadraticBezierCurve3(p1, p2, p3);
      const arcPts = curve.getPoints(36);
      dyn.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(arcPts),
          new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 })
        )
      );
    }

    // Satellite Marker & RF Beam
    const satPos = azElToVec3(azimuthDeg, visible ? elevationDeg : 0);
    const satMat = new THREE.MeshBasicMaterial({ color: visible ? 0xb8860b : 0xf59e0b });
    const satMesh = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 16), satMat);
    satMesh.position.copy(satPos);
    dyn.add(satMesh);

    if (visible) {
      dyn.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.02, 0), satPos]),
          new THREE.LineBasicMaterial({ color: 0xb8860b, transparent: true, opacity: 0.9 })
        )
      );
    }
  }, [azimuthDeg, elevationDeg, visible, aosAzDeg, losAzDeg, maxElDeg]);

  return (
    <div className="relative w-full h-[265px]">
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="3D Sky Dome showing satellite azimuth, elevation, and pass arc"
      />
      <div className="pointer-events-none absolute bottom-1 left-1 right-1 flex items-center justify-between text-[10px] text-slate-400 px-2">
        <span>N (-Z) • Center: Station</span>
        <span>Drag to orbit • Scroll to zoom</span>
      </div>
    </div>
  );
}
