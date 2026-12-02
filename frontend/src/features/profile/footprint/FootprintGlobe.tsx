import { useEffect, useRef } from "react";
import * as THREE from "three";

import fragmentSource from "./globe.frag?raw";
import vertexSource from "./globe.vert?raw";

interface FootprintGlobeProps {
  dark: boolean;
  reduceMotion: boolean;
  onReady: () => void;
  onFail: () => void;
}

const TURN = Math.PI * 2;
const SECONDS_PER_TURN = 105;
const MAX_RENDER_EDGE = 900;
const FRAME_MS = 1000 / 30;

/**
 * Web port of the supplied Android GLES footprint globe. It deliberately keeps
 * the same equirectangular textures, day/night lighting and 105 s rotation so
 * the card matches the confirmed native composition on both themes.
 */
export function FootprintGlobe({
  dark,
  reduceMotion,
  onReady,
  onFail,
}: FootprintGlobeProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const darkRef = useRef(dark);
  const reduceRef = useRef(reduceMotion);
  const drawRef = useRef<(() => void) | null>(null);
  const startRef = useRef<(() => void) | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const readyRef = useRef(false);

  useEffect(() => {
    darkRef.current = dark;
    drawRef.current?.();
  }, [dark]);

  useEffect(() => {
    reduceRef.current = reduceMotion;
    if (reduceMotion) {
      stopRef.current?.();
      drawRef.current?.();
    } else {
      startRef.current?.();
    }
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
    let texturesReady = false;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      onFail();
      return;
    }
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.domElement.className = "rf-footprint-card__canvas";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.Camera();
    const uniforms = {
      size: { value: new THREE.Vector2(1, 1) },
      rotation: { value: new THREE.Vector2(0, 0) },
      tilt: { value: 0.18 },
      spaceLighting: { value: 0 },
      earth: { value: null as THREE.Texture | null },
      nightLights: { value: null as THREE.Texture | null },
      hasNightLights: { value: true },
      referenceFrame: { value: false },
      referenceTurn: { value: 0 },
      artwork: { value: null as THREE.Texture | null },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: vertexSource,
      fragmentShader: fragmentSource.replace(
        /^\s*precision\s+highp\s+float\s*;\s*/,
        "",
      ),
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "corner",
      new THREE.BufferAttribute(
        new Float32Array([-1, -1, 3, -1, -1, 3]),
        2,
      ),
    );
    // WebGLRenderer derives the draw count from the standard position/uv
    // attributes even when the shader only consumes `corner`. Without a
    // position buffer the mesh is silently skipped.
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(9), 3),
    );
    geometry.setDrawRange(0, 3);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);

    const bufferSize = new THREE.Vector2();
    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const scale = Math.min(
        1,
        MAX_RENDER_EDGE / Math.max(width * dpr, height * dpr),
      );
      renderer.setPixelRatio(dpr * scale);
      renderer.setSize(width, height, false);
      renderer.getDrawingBufferSize(bufferSize);
      uniforms.size.value.set(bufferSize.x, bufferSize.y);
      if (reduceRef.current) draw();
    };

    const draw = () => {
      if (disposed) return;
      const night = darkRef.current;
      const phase =
        TURN * ((elapsed % SECONDS_PER_TURN) / SECONDS_PER_TURN);
      const cloudPeriod = SECONDS_PER_TURN / 1.026;
      const cloudPhase =
        TURN * ((elapsed % cloudPeriod) / cloudPeriod);
      const longitude = night ? 1.97 : 0.12;
      uniforms.tilt.value = night ? 0.35 : 0.18;
      uniforms.spaceLighting.value = night ? 1 : 0;
      uniforms.referenceFrame.value = night;
      uniforms.referenceTurn.value =
        phase > Math.PI ? TURN - phase : -phase;
      uniforms.rotation.value.set(
        -1.48 + longitude - phase,
        -1.58 + longitude - cloudPhase,
      );
      renderer.getDrawingBufferSize(bufferSize);
      uniforms.size.value.set(bufferSize.x, bufferSize.y);
      renderer.render(scene, camera);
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
      if (disposed || !texturesReady || frame || reduceRef.current) return;
      if (!visible || document.visibilityState !== "visible") return;
      last = performance.now();
      lastDraw = 0;
      frame = window.requestAnimationFrame(tick);
    };

    const stop = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
    };

    drawRef.current = draw;
    startRef.current = start;
    stopRef.current = stop;

    const loader = new THREE.TextureLoader();
    const load = (url: string, repeat: boolean) =>
      new Promise<THREE.Texture | null>((resolve) => {
        loader.load(
          url,
          (texture) => {
            texture.flipY = false;
            texture.colorSpace = THREE.NoColorSpace;
            texture.wrapS = repeat
              ? THREE.RepeatWrapping
              : THREE.ClampToEdgeWrapping;
            texture.wrapT = THREE.ClampToEdgeWrapping;
            texture.minFilter = THREE.LinearFilter;
            texture.magFilter = THREE.LinearFilter;
            texture.generateMipmaps = false;
            texture.needsUpdate = true;
            resolve(texture);
          },
          undefined,
          () => resolve(null),
        );
      });

    Promise.all([
      load("/routeflow-footprint/earth-blue-marble-2k.jpg", true),
      load("/routeflow-footprint/earth-night-lights.jpg", true),
      load("/routeflow-footprint/space-artwork.png", false),
    ])
      .then(([earth, night, artwork]) => {
        if (disposed) {
          earth?.dispose();
          night?.dispose();
          artwork?.dispose();
          return;
        }
        if (!earth || !night || !artwork) {
          onFail();
          return;
        }
        uniforms.earth.value = earth;
        uniforms.nightLights.value = night;
        uniforms.artwork.value = artwork;
        uniforms.hasNightLights.value = true;
        texturesReady = true;
        resize();
        draw();
        if (!readyRef.current) {
          readyRef.current = true;
          onReady();
        }
        start();
      })
      .catch(() => onFail());

    const resizeObserver = new ResizeObserver(() => {
      resize();
      draw();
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
      stopRef.current = null;
      startRef.current = null;
      drawRef.current = null;
      readyRef.current = false;
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      geometry.dispose();
      material.dispose();
      const textures = [
        uniforms.earth.value,
        uniforms.nightLights.value,
        uniforms.artwork.value,
      ];
      textures.forEach((texture) => texture?.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [onFail, onReady]);

  return <div className="rf-footprint-card__globe" ref={hostRef} aria-hidden="true" />;
}
