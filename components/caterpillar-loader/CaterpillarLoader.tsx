"use client";

/**
 * Caterpillar loader - the React component.
 *
 *   <CaterpillarLoader value={progress} onDone={() => setReady(true)} />
 *
 * Give it your real progress, 0 to 100. The ending, from the last bite to the
 * butterfly, takes about three and a half seconds: wait for onDone before you
 * swap the loader for the page, or use onFull if you're in a hurry. It's a
 * real progress bar to screen readers. MIT licensed.
 * Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import { useEffect, useRef, useState } from "react";
import { ASPECT, BAR_SIDE, BAR_TOP, TEXT_TOP, createCaterpillar, type Caterpillar } from "./caterpillar";

export interface CaterpillarLoaderProps {
  /** Progress, 0 to 100. */
  value: number;
  /** Called once the butterfly is out. */
  onDone?: () => void;
  /** Called earlier, as soon as the last bite is down and the number says 100. */
  onFull?: () => void;
  /** The word under the bar, and what a screen reader calls it. */
  label?: string;
  /** Show the word and the number under the bar. */
  text?: boolean;
  /** Moonlight instead of sun, for dark pages. */
  dark?: boolean;
  className?: string;
}

export function CaterpillarLoader({ value, onDone, onFull, label = "Loading", text = true, dark = false, className }: CaterpillarLoaderProps) {
  const root = useRef<HTMLDivElement>(null);
  const number = useRef<HTMLSpanElement>(null);
  const caterpillar = useRef<Caterpillar | null>(null);
  const [plain, setPlain] = useState(false);
  const [full, setFull] = useState(false);

  // The engine is made once, so it reads the latest props through refs.
  const latest = useRef({ value, dark, onDone, onFull });
  latest.current = { value, dark, onDone, onFull };

  useEffect(() => {
    if (!root.current) return;
    caterpillar.current = createCaterpillar(root.current, {
      dark: latest.current.dark,
      still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      number: number.current,
      onFull: () => {
        setFull(true);
        latest.current.onFull?.();
      },
      onDone: () => latest.current.onDone?.(),
    });
    caterpillar.current?.set(latest.current.value);
    setPlain(!caterpillar.current);
    return () => {
      caterpillar.current?.destroy();
      caterpillar.current = null;
    };
  }, [text]);

  useEffect(() => {
    if (value < 100) setFull(false);
    caterpillar.current?.set(value);
    // No WebGL2: a plain bar, done when the progress is.
    if (plain && value >= 100) {
      latest.current.onFull?.();
      latest.current.onDone?.();
    }
  }, [value, plain]);
  useEffect(() => caterpillar.current?.setDark(dark), [dark]);

  // It says 99 until the last bite is down.
  const shown = Math.floor(Math.max(0, Math.min(value, full || plain ? 100 : 99)));
  const side = `${BAR_SIDE * 100}%`;

  return (
    <div
      ref={root}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={shown}
      className={className}
      style={{ position: "relative", width: "100%", aspectRatio: ASPECT, containerType: "inline-size" }}
    >
      {plain && (
        <div style={{ position: "absolute", top: `${BAR_TOP * 100}%`, left: side, right: side, height: "16%", borderRadius: 999, background: "rgb(127 127 127 / 0.3)" }}>
          <div style={{ width: `${shown}%`, height: "100%", borderRadius: 999, background: "#6fa53a", transition: "width .3s" }} />
        </div>
      )}
      {text && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: `${TEXT_TOP * 100}%`,
            left: side,
            right: side,
            display: "flex",
            justifyContent: "space-between",
            fontSize: "clamp(0.875rem, 3.1cqi, 2rem)",
            fontWeight: 600,
            lineHeight: 1.2,
            letterSpacing: "-0.02em",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          <span>{label}</span>
          <span ref={number} style={{ display: "inline-block" }}>
            {shown}%
          </span>
        </div>
      )}
    </div>
  );
}
