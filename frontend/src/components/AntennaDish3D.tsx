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

function buildDishAssembly(color: number, wireframe: boolean, opacity: number): {
  azPivot: THREE.Group;
  elPivot: THREE.Group;
} {
  const azPivot = new THREE.Group();

  // Turret Yoke
  const yokeMat = new THREE.MeshPhongMaterial({
    color,
    wireframe,
    transparent: opacity < 1,
    opacity,
  });
  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.22), yokeMat);
  yoke.position.y = 0.25;
  azPivot.add(yoke);

  const elPivot = new THREE.Group();
  elPivot.position.y = 0.45;
  azPivot.add(elPivot);

  // Parabolic Dish Bowl
  const dishGeom = new THREE.SphereGeometry(0.55, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.38);
  const dishMat = new THREE.MeshPhongMaterial({
    color,
    wireframe,
    transparent: opacity < 1,
    opacity,
    side: THREE.DoubleSide,
  });
  const dish = new THREE.Mesh(dishGeom, dishMat);
  dish.rotation.x = Math.PI; // open bowl faces +Y (zenith) at 90° El
  dish.position.y = 0.45;
  elPivot.add(dish);

  // Feedhorn Stem
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 12), yokeMat);
  stem.position.y = 0.22;
  elPivot.add(stem);

  return { azPivot, elPivot };
}

export function AntennaDish3D({
  commandedAz,
  commandedEl,
  measuredAz,
  measuredEl,
  connected,
}: AntennaDish3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const cmdRefs = useRef<{ azPivot: THREE.Group; elPivot: THREE.Group } | null>(null);
  const measRefs = useRef<{ azPivot: THREE.Group; elPivot: THREE.Group } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const w = container.clientWidth || 420;
    const h = container.clientHeight || 280;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 50);
    camera.position.set(1.6, 1.4, 1.9);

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
    controls.maxDistance = 4.5;

    scene.add(new THREE.AmbientLight(0x8bbb92, 0.9));
    const dir = new THREE.DirectionalLight(0xffffff, 1.2);
    dir.position.set(3, 5, 4);
    scene.add(dir);

    // Compass Base Grid
    const grid = new THREE.GridHelper(2.4, 12, 0x2a835f, 0x12544f);
    scene.add(grid);

    // Pedestal Base
    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.28, 0.2, 24),
      new THREE.MeshPhongMaterial({ color: 0x092328, specular: 0x2a835f })
    );
    ped.position.y = 0.1;
    scene.add(ped);

    // Commanded Dish (Solid Sage Mint)
    const cmd = buildDishAssembly(0x8bbb92, false, 0.9);
    cmd.azPivot.position.y = 0.2;
    scene.add(cmd.azPivot);
    cmdRefs.current = cmd;

    // Measured Dish (Wireframe Ghost)
    const meas = buildDishAssembly(0xf59e0b, true, 0.75);
    meas.azPivot.position.y = 0.2;
    meas.azPivot.visible = false;
    scene.add(meas.azPivot);
    measRefs.current = meas;

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const nw = container.clientWidth || 420;
      const nh = container.clientHeight || 280;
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
    if (cmdRefs.current) {
      const az = commandedAz ?? 0;
      const el = commandedEl ?? 45;
      cmdRefs.current.azPivot.rotation.y = -THREE.MathUtils.degToRad(az);
      cmdRefs.current.elPivot.rotation.x = THREE.MathUtils.degToRad(90 - el);
    }
    if (measRefs.current) {
      if (connected && measuredAz !== null && measuredEl !== null) {
        measRefs.current.azPivot.visible = true;
        measRefs.current.azPivot.rotation.y = -THREE.MathUtils.degToRad(measuredAz);
        measRefs.current.elPivot.rotation.x = THREE.MathUtils.degToRad(90 - measuredEl);
      } else {
        measRefs.current.azPivot.visible = false;
      }
    }
  }, [commandedAz, commandedEl, measuredAz, measuredEl, connected]);

  return (
    <div className="liquid-glass-tile p-3 relative">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1 px-1">
        <span className="font-semibold text-white">3D Digital-Twin Pan-Tilt Dish</span>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1 text-[#8BBB92]">
            <span className="h-2 w-2 rounded-full bg-[#8BBB92]" />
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
        aria-label="Interactive 3D Pan-Tilt Antenna Dish digital twin"
      />
    </div>
  );
}
