"use client";

import { useEffect, useRef, useState } from "react";
import { Power, RotateCcw } from "lucide-react";
import { campusPressureDuration } from "../lib/campus";

type Scene = ReturnType<typeof import("./campus-scene")["mountCampusScene"]>;

export default function CampusMotion() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<Scene | undefined>(undefined);
  const started = useRef<number | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [stage, setStage] = useState<"normal" | "playing" | "worn">("normal");

  useEffect(() => {
    const canvas = canvasRef.current;
    const figure = canvas?.parentElement;
    if (!canvas || !figure) return;

    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let busy = false;
    let stopped = false;
    let unavailable = false;
    async function update() {
      if (!visible || busy || stopped || unavailable) return;
      if (sceneRef.current) {
        if (!preference.matches) sceneRef.current.start();
        return;
      }

      busy = true;
      try {
        const { mountCampusScene } = await import("./campus-scene");
        if (!stopped && visible) {
          sceneRef.current = mountCampusScene(canvas!, figure!);
          if (started.current !== undefined) sceneRef.current.setPressure(started.current, preference.matches);
          else if (!preference.matches) sceneRef.current.start();
        }
      } catch {
        // The eager campus image remains visible if the GPU renderer cannot start.
        unavailable = true;
      } finally {
        busy = false;
      }
    }

    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) void update();
      else sceneRef.current?.stop();
    }, { threshold: 0.2 });
    intersection.observe(figure);
    function handleVisibility() {
      if (document.hidden) sceneRef.current?.stop();
      else void update();
    }
    function handlePreference() {
      if (started.current !== undefined) {
        if (preference.matches) {
          clearTimeout(timer.current);
          setStage("worn");
        }
        sceneRef.current?.setPressure(started.current, preference.matches);
      } else if (preference.matches) sceneRef.current?.stop();
      else void update();
    }
    preference.addEventListener("change", handlePreference);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      stopped = true;
      intersection.disconnect();
      preference.removeEventListener("change", handlePreference);
      document.removeEventListener("visibilitychange", handleVisibility);
      sceneRef.current?.dispose();
      sceneRef.current = undefined;
      clearTimeout(timer.current);
    };
  }, []);

  function toggle() {
    if (stage === "playing") return;
    const figure = canvasRef.current?.parentElement;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (stage === "worn") {
      started.current = undefined;
      if (figure) delete figure.dataset.pressure;
      sceneRef.current?.setPressure(undefined, reduced);
      setStage("normal");
      return;
    }
    const since = performance.now();
    started.current = since;
    if (figure) figure.dataset.pressure = "true";
    sceneRef.current?.setPressure(since, reduced);
    setStage(reduced ? "worn" : "playing");
    if (!reduced) timer.current = setTimeout(() => setStage("worn"), campusPressureDuration);
  }

  return <>
    <button type="button" className="button campus-switch" aria-controls="campus-scene" aria-disabled={stage === "playing"}
      aria-label={stage === "worn" ? "Restore MedNexus campus" : "MedNexus off"} onClick={toggle}>
      {stage === "worn" ? <><RotateCcw size={15} aria-hidden="true" /> Restore</> : <><Power size={15} aria-hidden="true" /> MedNexus off</>}
    </button>
    <canvas id="campus-scene" className="campus-motion" ref={canvasRef} aria-hidden="true" />
  </>;
}
