import {
  ACESFilmicToneMapping, DirectionalLight, HemisphereLight, Mesh,
  OrthographicCamera, PCFShadowMap, PlaneGeometry, Scene, ShadowMaterial, WebGLRenderer,
} from "three";
import type { BufferGeometry, Material, Texture } from "three";
import { buildCampus } from "./campus-model";
import { campusPressureDuration } from "../lib/campus";

const motionDuration = 4600;
const cameraWidth = 20.1;
const cameraAngle = 0.69;

export function mountCampusScene(canvas: HTMLCanvasElement, figure: HTMLElement) {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) throw new Error("WebGL 2 is unavailable");
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new Scene();
  const ambient = new HemisphereLight("#fff0d7", "#546551", 1.68);
  scene.add(ambient);
  const sun = new DirectionalLight("#fff1d7", 3.34);
  sun.position.set(-6, 13, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 0.5, far: 33 });
  sun.shadow.normalBias = 0.035;
  sun.shadow.bias = -0.0003;
  scene.add(sun);

  const fill = new DirectionalLight("#c3d7c0", 0.36);
  fill.position.set(9, 6, -5);
  scene.add(fill);
  const { move, pressure } = buildCampus(scene);
  const shadow = new Mesh(new PlaneGeometry(34, 34), new ShadowMaterial({ color: "#101916", opacity: 0.38 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.65;
  shadow.receiveShadow = true;
  scene.add(shadow);

  const camera = new OrthographicCamera(-cameraWidth / 2, cameraWidth / 2, 1, -1, 0.1, 90);
  camera.position.set(Math.sin(cameraAngle) * 25, 17.4, Math.cos(cameraAngle) * 25);
  camera.lookAt(0, 0.65, 0);

  let raf = 0;
  let startTime = 0;
  let previousTime = 0;
  let sceneTime = 0;
  let shown = false;
  let pressureStart: number | undefined;
  let staticPressure = false;
  let lastPaint = 0;

  function resize() {
    const { width, height } = figure.getBoundingClientRect();
    if (!width || !height || context!.isContextLost()) return;
    const halfHeight = cameraWidth * (height / width) / 2;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    renderer.render(scene, camera);
    canvas.dataset.ready = "true";
  }

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function draw(now: number) {
    const elevated = pressureStart !== undefined;
    if (elevated && now - lastPaint < 27) {
      raf = requestAnimationFrame(draw);
      return;
    }
    lastPaint = now;
    const progress = pressureStart === undefined ? 0 : staticPressure ? 1 : Math.min(1, (now - pressureStart) / campusPressureDuration);
    const time = elevated ? now : Math.min(now, startTime + motionDuration);
    const pace = elevated ? 1.85 * Math.max(0, 1 - progress * 1.16) : 1;
    sceneTime += Math.max(0, Math.min(time - previousTime, 100)) * .00165 * pace;
    previousTime = time;
    move(sceneTime);
    pressure(progress);
    sun.intensity = 3.34 - .98 * progress;
    ambient.intensity = 1.68 - .34 * progress;
    renderer.render(scene, camera);
    if (elevated ? progress < 1 : now - startTime < motionDuration) raf = requestAnimationFrame(draw);
    else raf = 0;
  }

  function play() {
    if (raf || document.hidden || context!.isContextLost()) return;
    startTime = previousTime = performance.now();
    raf = requestAnimationFrame(draw);
  }

  function start() {
    if (document.hidden || context!.isContextLost()) return;
    if (pressureStart !== undefined) { play(); return; }
    if (shown) return;
    shown = true;
    play();
  }

  function replay(event: PointerEvent) {
    if (pressureStart === undefined && !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
        (event.pointerType === "mouse" || event.pointerType === "pen")) play();
  }

  function onContextLost() {
    stop();
    delete canvas.dataset.ready;
  }

  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(figure);
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", resize);
  figure.addEventListener("pointerenter", replay);

  return {
    start,
    stop,
    setPressure(since?: number, reducedMotion = false) {
      stop();
      pressureStart = since;
      staticPressure = reducedMotion;
      previousTime = performance.now();
      lastPaint = 0;
      if (since === undefined) {
        pressure(0);
        sun.intensity = 3.34;
        ambient.intensity = 1.68;
        renderer.render(scene, camera);
        if (!reducedMotion) play();
      } else if (reducedMotion) {
        draw(performance.now());
      } else {
        play();
      }
    },
    dispose() {
      stop();
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", resize);
      figure.removeEventListener("pointerenter", replay);
      delete canvas.dataset.ready;

      const geometries = new Set<BufferGeometry>();
      const materials = new Set<Material>();
      const textures = new Set<Texture>();
      scene.traverse(object => {
        if (!(object instanceof Mesh)) return;
        geometries.add(object.geometry);
        for (const material of [object.material].flat()) {
          if ("map" in material && material.map) textures.add(material.map);
          materials.add(material);
        }
      });
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      textures.forEach(texture => texture.dispose());
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
}
