import { useEffect, useRef } from "react";
import * as THREE from "three";

import { useSettings } from "../../../stores/settingsStore";

/**
 * A real textured sphere, not a flat map pan. The card clips the globe so the
 * visible surface reads as a high-altitude oblique view with a curved limb.
 */
export function RotatingEarth() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reduceMotion = useSettings((state) => state.reduceMotion);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    let frame = 0;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
    camera.position.set(0.22, 0.52, 2.72);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const geometry = new THREE.SphereGeometry(1, 64, 48);
    const material = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      specular: 0x6b92a8,
      shininess: 24,
    });
    const earth = new THREE.Mesh(geometry, material);
    earth.rotation.z = -0.2;
    earth.rotation.x = 0.2;
    earth.rotation.y = 0.06;
    scene.add(earth);

    const ambient = new THREE.AmbientLight(0xffffff, 0.52);
    const key = new THREE.DirectionalLight(0xfff4de, 3.1);
    key.position.set(-2.4, 2.8, 3.2);
    const fill = new THREE.DirectionalLight(0x7eb8dc, 0.34);
    fill.position.set(2.5, -1, 1.5);
    scene.add(ambient, key, fill);

    // A soft additive atmosphere on a slightly larger back-facing shell.
    const atmosphereGeometry = new THREE.SphereGeometry(1.035, 48, 32);
    const atmosphereMaterial = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(0x73c8ff) } },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          float rim = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.6);
          gl_FragColor = vec4(uColor, rim * 0.92);
        }
      `,
    });
    const atmosphere = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
    scene.add(atmosphere);

    const texture = new THREE.TextureLoader().load("/images/world-map.png");
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    material.map = texture;
    material.needsUpdate = true;

    const resize = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    let previous = performance.now();
    let onScreen = true;
    const animate = (now: number) => {
      if (disposed) return;
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      if (!reduceMotion) {
        earth.rotation.y += delta * 0.055;
        atmosphere.rotation.y += delta * 0.055;
      }
      renderer.render(scene, camera);
      if (onScreen) {
        frame = window.requestAnimationFrame(animate);
      }
    };
    frame = window.requestAnimationFrame(animate);

    // The globe lives near the top of a scrollable profile; stop WebGL work
    // as soon as it leaves the viewport and resume only when it returns.
    const visibilityObserver = new IntersectionObserver(
      ([entry]) => {
        const next = Boolean(entry?.isIntersecting);
        if (next === onScreen) return;
        onScreen = next;
        window.cancelAnimationFrame(frame);
        if (onScreen && !disposed) {
          previous = performance.now();
          frame = window.requestAnimationFrame(animate);
        }
      },
      { threshold: 0.01 },
    );
    visibilityObserver.observe(container);

    const onVisibility = () => {
      if (document.visibilityState === "visible" && onScreen) {
        previous = performance.now();
        window.cancelAnimationFrame(frame);
        frame = window.requestAnimationFrame(animate);
      } else {
        window.cancelAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      visibilityObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      material.dispose();
      geometry.dispose();
      atmosphereGeometry.dispose();
      atmosphereMaterial.dispose();
      texture.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [reduceMotion]);

  return <div className="rf-world-card__globe" ref={containerRef} aria-hidden="true" />;
}
