"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import countriesAtlas from "world-atlas/countries-110m.json";
import type { ConstellationResponse, GroundTrackResponse } from "@/lib/api";

interface EarthGlobe3DProps {
  trackData: GroundTrackResponse | null;
  constellationData?: ConstellationResponse | null;
  constellationMode?: boolean;
  visible: boolean;
}

const EARTH_RADIUS = 1.0;

function latLonToVec3(latDeg: number, lonDeg: number, radius = EARTH_RADIUS): THREE.Vector3 {
  const phi = (90 - latDeg) * (Math.PI / 180);
  const theta = (lonDeg + 180) * (Math.PI / 180);
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

function buildFootprintRing(centerLat: number, centerLon: number, angularRadiusDeg: number, radius = 1.006): THREE.LineLoop {
  const centerUnit = latLonToVec3(centerLat, centerLon, 1).normalize();
  const up = Math.abs(centerUnit.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const tangent1 = new THREE.Vector3().crossVectors(up, centerUnit).normalize();
  const tangent2 = new THREE.Vector3().crossVectors(centerUnit, tangent1).normalize();

  const alpha = THREE.MathUtils.degToRad(Math.min(85, Math.max(1, angularRadiusDeg)));
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);

  const pts: THREE.Vector3[] = [];
  const segments = 72;
  for (let i = 0; i < segments; i++) {
    const az = (i / segments) * Math.PI * 2;
    const p = new THREE.Vector3()
      .addScaledVector(centerUnit, cosA)
      .addScaledVector(tangent1, sinA * Math.cos(az))
      .addScaledVector(tangent2, sinA * Math.sin(az))
      .normalize()
      .multiplyScalar(radius);
    pts.push(p);
  }
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color: 0x8bbb92, transparent: true, opacity: 0.85 });
  return new THREE.LineLoop(geom, mat);
}

export function EarthGlobe3D({
  trackData,
  constellationData = null,
  constellationMode = false,
  visible,
}: EarthGlobe3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);

  // Initialize Three.js Scene + Static Earth + Natural Earth Coastlines once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 500;
    const height = container.clientHeight || 360;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 1.1, 2.75);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 1.45;
    controls.maxDistance = 4.8;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.45;

    // Lighting
    const ambient = new THREE.AmbientLight(0x8bbb92, 0.85);
    scene.add(ambient);
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
    dirLight.position.set(5, 3, 4);
    scene.add(dirLight);

    // Base Earth Sphere (#092328)
    const earthGeom = new THREE.SphereGeometry(EARTH_RADIUS, 64, 64);
    const earthMat = new THREE.MeshPhongMaterial({
      color: 0x092328,
      emissive: 0x06191c,
      specular: 0x12544f,
      shininess: 18,
    });
    scene.add(new THREE.Mesh(earthGeom, earthMat));

    // Atmospheric Rim Halo
    const atmosGeom = new THREE.SphereGeometry(EARTH_RADIUS * 1.035, 48, 48);
    const atmosMat = new THREE.MeshBasicMaterial({
      color: 0x2a835f,
      transparent: true,
      opacity: 0.12,
      side: THREE.BackSide,
    });
    scene.add(new THREE.Mesh(atmosGeom, atmosMat));

    // Lat/Lon Graticule Grid
    const gridMat = new THREE.LineBasicMaterial({ color: 0x12544f, transparent: true, opacity: 0.42 });
    for (let lat = -60; lat <= 60; lat += 30) {
      const pts: THREE.Vector3[] = [];
      for (let lon = -180; lon <= 180; lon += 6) {
        pts.push(latLonToVec3(lat, lon, 1.002));
      }
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
    }
    for (let lon = -180; lon < 180; lon += 30) {
      const pts: THREE.Vector3[] = [];
      for (let lat = -90; lat <= 90; lat += 6) {
        pts.push(latLonToVec3(lat, lon, 1.002));
      }
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
    }

    // Natural Earth 110m Country Coastlines
    try {
      const topology = countriesAtlas as unknown as Topology;
      const geo = feature(topology, topology.objects.countries as never) as unknown as {
        features: Array<{ geometry: { type: string; coordinates: unknown } }>;
      };
      const coastMat = new THREE.LineBasicMaterial({ color: 0x2a835f, transparent: true, opacity: 0.85 });

      const addRing = (ring: number[][]) => {
        if (ring.length < 2) return;
        const pts = ring.map(([lon, lat]) => latLonToVec3(lat, lon, 1.003));
        scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), coastMat));
      };

      for (const feat of geo.features) {
        const g = feat.geometry;
        if (!g) continue;
        if (g.type === "Polygon") {
          for (const ring of g.coordinates as number[][][]) addRing(ring);
        } else if (g.type === "MultiPolygon") {
          for (const poly of g.coordinates as number[][][][]) {
            for (const ring of poly) addRing(ring);
          }
        }
      }
    } catch {
      // Fallback gracefully if GeoJSON parse fails
    }

    // Dynamic Group for Track, Satellite, Station & Footprint
    const dynGroup = new THREE.Group();
    scene.add(dynGroup);
    dynamicGroupRef.current = dynGroup;

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 500;
      const h = container.clientHeight || 360;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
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

  // Update Dynamic Orbital Track, Footprint, Satellite & Ground Station
  useEffect(() => {
    const dynGroup = dynamicGroupRef.current;
    if (!dynGroup) return;

    while (dynGroup.children.length > 0) {
      const child = dynGroup.children[0];
      dynGroup.remove(child);
    }

    if (constellationMode && constellationData) {
      // Ground Station Pin
      const stnPos = latLonToVec3(constellationData.station.lat, constellationData.station.lon, 1.012);
      const stnMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.024, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      stnMesh.position.copy(stnPos);
      dynGroup.add(stnMesh);

      for (const sat of constellationData.satellites) {
        const hexColor = new THREE.Color(sat.color);
        const pts = sat.track.map((pt) =>
          latLonToVec3(pt.lat, pt.lon, EARTH_RADIUS + Math.min(0.28, Math.max(0.055, pt.alt_km / 6371)))
        );
        if (pts.length > 1) {
          dynGroup.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints(pts),
              new THREE.LineBasicMaterial({ color: hexColor, transparent: true, opacity: 0.75 })
            )
          );
        }
        const satOrbitR =
          EARTH_RADIUS + Math.min(0.28, Math.max(0.06, sat.current.alt_km / 6371));
        const satPos = latLonToVec3(sat.current.lat, sat.current.lon, satOrbitR);
        const satMesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.025, 14, 14),
          new THREE.MeshBasicMaterial({ color: hexColor })
        );
        satMesh.position.copy(satPos);
        dynGroup.add(satMesh);
      }
      return;
    }

    if (!trackData) return;

    const satOrbitR = EARTH_RADIUS + Math.min(0.28, Math.max(0.06, trackData.current.alt_km / 6371));

    // Past vs Future orbital track arcs
    const pastPts: THREE.Vector3[] = [];
    const futurePts: THREE.Vector3[] = [];
    for (const pt of trackData.track) {
      const r = EARTH_RADIUS + Math.min(0.28, Math.max(0.055, pt.alt_km / 6371));
      const v = latLonToVec3(pt.lat, pt.lon, r);
      if (pt.is_future) {
        futurePts.push(v);
      } else {
        pastPts.push(v);
      }
    }
    if (pastPts.length > 1) {
      dynGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pastPts),
          new THREE.LineBasicMaterial({ color: 0x8bbb92, transparent: true, opacity: 0.45 })
        )
      );
    }
    if (futurePts.length > 1) {
      dynGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(futurePts),
          new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 })
        )
      );
    }

    // Real Horizon Coverage Footprint Ring
    dynGroup.add(
      buildFootprintRing(trackData.current.lat, trackData.current.lon, trackData.footprint_radius_deg)
    );

    // Satellite Marker & Nadir Line
    const satPos = latLonToVec3(trackData.current.lat, trackData.current.lon, satOrbitR);
    const subPos = latLonToVec3(trackData.current.lat, trackData.current.lon, 1.005);

    const satMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 16, 16),
      new THREE.MeshBasicMaterial({ color: visible ? 0x8bbb92 : 0xf59e0b })
    );
    satMesh.position.copy(satPos);
    dynGroup.add(satMesh);

    dynGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([subPos, satPos]),
        new THREE.LineBasicMaterial({ color: 0x8bbb92, transparent: true, opacity: 0.65 })
      )
    );

    // Ground Station Pin
    const stnPos = latLonToVec3(trackData.station.lat, trackData.station.lon, 1.012);
    const stnMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    stnMesh.position.copy(stnPos);
    dynGroup.add(stnMesh);

    // Line-of-Sight Link Beam when satellite is visible above horizon
    if (visible) {
      dynGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([stnPos, satPos]),
          new THREE.LineBasicMaterial({ color: 0x8bbb92, transparent: true, opacity: 0.9 })
        )
      );
    }
  }, [trackData, constellationData, constellationMode, visible]);

  return (
    <div className="relative w-full h-[320px] sm:h-[360px]">
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D Earth globe showing satellite orbit, coverage footprint, and ground station"
      />
      {trackData && (
        <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 bg-[#092328]/75 backdrop-blur-md border border-[#8BBB92]/20 rounded-lg px-3 py-1.5">
          <span>
            Subpoint:{" "}
            <strong className="font-mono text-[#8BBB92]">
              {trackData.current.lat.toFixed(2)}°, {trackData.current.lon.toFixed(2)}°
            </strong>
          </span>
          <span>
            Footprint Radius:{" "}
            <strong className="font-mono text-white">
              ±{trackData.footprint_radius_deg.toFixed(1)}°
            </strong>
          </span>
          <span className="text-slate-400">Drag to rotate • Scroll to zoom</span>
        </div>
      )}
    </div>
  );
}
