import { useEffect, useRef } from "react";
import * as THREE from "three";

interface FootprintSphereProps {
  reduceMotion: boolean;
  onReady: () => void;
  onFail: () => void;
}

const SECONDS_PER_TURN = 105;
const FRAME_MS = 1000 / 30;

/**
 * Lightweight mobile globe for Android WebView / iOS Safari. The full
 * fullscreen day-night shader is too heavy for some embedded compositors;
 * this textured sphere keeps the card rotating with a much smaller GL load.
 */
export function FootprintSphere({
  reduceMotion,
  onReady,
  onFail,
}: FootprintSphereProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const reduceRef = useRef(reduceMotion);

  useEffect(() => {
    reduceRef.current = reduceMotion;
  }, [reduceMotion]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let frame = 0;
    let last = performance.now();
    let lastDraw = 0;
    let elapsed = 0;
    let visible = true;
    let ready = false;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "default",
      });
    } catch {
      onFail();
      return;
    }
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = "rf-footprint-card__canvas";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    let aspect = 1.99;
    const camera = new THREE.OrthographicCamera(
      -1,
      1,
      1 / aspect,
      -1 / aspect,
      0.1,
      10,
    );
    camera.position.set(0, 0, 3);
    camera.lookAt(0, 0, 0);

    const geometry = new THREE.SphereGeometry(1, 64, 48);
    const material = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      specular: 0x2b4a63,
      shininess: 12,
    });
    material.visible = false;
    const sphere = new THREE.Mesh(geometry, material);
    sphere.position.set(0.72, 0.02, 0);
    sphere.rotation.z = -0.14;
    sphere.rotation.y = 0.6;
    scene.add(sphere);

    const atmosphereGeometry = new THREE.SphereGeometry(1.018, 48, 32);
    const atmosphereMaterial = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(0x7cc8ff) } },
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
          float rim = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.8);
          gl_FragColor = vec4(uColor, rim * 0.78);
        }
      `,
    });
    const atmosphere = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
    atmosphere.position.copy(sphere.position);
    scene.add(atmosphere);

    const ambient = new THREE.AmbientLight(0xffffff, 0.74);
    const key = new THREE.DirectionalLight(0xfff1dc, 2.5);
    key.position.set(-2.6, 2.2, 3.2);
    const fill = new THREE.DirectionalLight(0x8fc7ff, 0.38);
    fill.position.set(2.4, -1, 1.6);
    scene.add(ambient, key, fill);

    const draw = () => {
      if (disposed) return;
      sphere.rotation.y = 0.6 + elapsed * ((Math.PI * 2) / SECONDS_PER_TURN);
      renderer.render(scene, camera);
    };

    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      aspect = width / height;
      camera.left = -1;
      camera.right = 1;
      camera.top = 1 / aspect;
      camera.bottom = -1 / aspect;
      camera.updateProjectionMatrix();
      draw();
    };

    const tick = (now: number) => {
      frame = 0;
      if (disposed) return;
      if (!visible || document.visibilityState !== "visible") {
        last = now;
        return;
      }
      if (reduceRef.current) return;
      if (now - lastDraw < FRAME_MS) {
        frame = window.requestAnimationFrame(tick);
        return;
      }
      elapsed += Math.min((now - last) / 1000, 0.05);
      last = now;
      lastDraw = now;
      draw();
      frame = window.requestAnimationFrame(tick);
    };

    const start = () => {
      if (disposed || !ready || frame || reduceRef.current) return;
      if (!visible || document.visibilityState !== "visible") return;
      last = performance.now();
      lastDraw = 0;
      frame = window.requestAnimationFrame(tick);
    };

    const stop = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
    };

    const loader = new THREE.TextureLoader();
    loader.load(
      "/routeflow-footprint/earth-blue-marble-sphere.jpg",
      (texture) => {
        if (disposed) {
          texture.dispose();
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(
          4,
          renderer.capabilities.getMaxAnisotropy(),
        );
        material.map = texture;
        material.visible = true;
        material.needsUpdate = true;
        draw();
        if (!ready) {
          ready = true;
          onReady();
        }
        start();
      },
      undefined,
      () => onFail(),
    );

    const resizeObserver = new ResizeObserver(() => {
      resize();
      draw();
      if (ready && !reduceRef.current) start();
    });
    resizeObserver.observe(host);
    resize();

    const visibilityObserver = new IntersectionObserver(
      ([entry]) => {
        visible = Boolean(entry?.isIntersecting);
        if (visible) start();
        else stop();
      },
      { threshold: 0.01 },
    );
    visibilityObserver.observe(host);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") start();
      else stop();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      material.map?.dispose();
      material.dispose();
      geometry.dispose();
      atmosphereGeometry.dispose();
      atmosphereMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [onFail, onReady]);

  return (
    <div className="rf-footprint-card__sphere" ref={hostRef} aria-hidden="true" />
  );
}
