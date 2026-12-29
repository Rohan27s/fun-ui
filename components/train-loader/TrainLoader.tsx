"use client";

/**
 * Train loader - the React component.
 *
 *   <TrainLoader value={progress} onDone={() => setReady(true)} />
 *
 * Give it your real progress, 0 to 100. The last piece of track is missing,
 * so the ending takes about two and a half seconds: wait for onDone before you
 * swap the loader for the page, or use onFull if you're in a hurry. It's a
 * real progress bar to screen readers. MIT licensed.
 * Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import { useEffect, useRef, useState } from "react";
import { ASPECT, BAR_SIDE, BAR_TOP, TEXT_TOP, createTrain, type Train } from "./train";

export interface TrainLoaderProps {
  /** Progress, 0 to 100. */
  value: number;
  /** Called once the missing piece has turned up. */
  onDone?: () => void;
  /** Called earlier, as soon as the gap is closed and the number says 100. */
  onFull?: () => void;
  /** The word under the bar, and what a screen reader calls it. */
  label?: string;
  /** Show the word and the number under the bar. */
  text?: boolean;
  /** Moonlight and a headlight instead of sun, for dark pages. */
  dark?: boolean;
  className?: string;
}

export function TrainLoader({ value, onDone, onFull, label = "Loading", text = true, dark = false, className }: TrainLoaderProps) {
  const root = useRef<HTMLDivElement>(null);
  const train = useRef<Train | null>(null);
  const [plain, setPlain] = useState(false);
  const [full, setFull] = useState(false);

  // The engine is made once, so it reads the latest props through refs.
  const latest = useRef({ value, dark, onDone, onFull });
  latest.current = { value, dark, onDone, onFull };

  useEffect(() => {
    if (!root.current) return;
    train.current = createTrain(root.current, {
      dark: latest.current.dark,
      still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      onFull: () => {
        setFull(true);
        latest.current.onFull?.();
      },
      onDone: () => latest.current.onDone?.(),
    });
    train.current?.set(latest.current.value);
    setPlain(!train.current);
    return () => {
      train.current?.destroy();
      train.current = null;
    };
  }, []);

  useEffect(() => {
    if (value < 100) setFull(false);
    train.current?.set(value);
    // No WebGL2: a plain bar, done when the progress is.
    if (plain && value >= 100) {
      latest.current.onFull?.();
      latest.current.onDone?.();
    }
  }, [value, plain]);
  useEffect(() => train.current?.setDark(dark), [dark]);

  // It says 99 until he's lying in the gap.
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
        <div style={{ position: "absolute", top: `${BAR_TOP * 100}%`, left: side, right: side, height: "14%", borderRadius: 999, background: "rgb(127 127 127 / 0.3)" }}>
          <div style={{ width: `${shown}%`, height: "100%", borderRadius: 999, background: "#c8553d", transition: "width .3s" }} />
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
            fontSize: "clamp(0.875rem, 2.9cqi, 1.75rem)",
            fontWeight: 600,
            lineHeight: 1.2,
            letterSpacing: "-0.02em",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          <span>{label}</span>
          <span>{shown}%</span>
        </div>
      )}
    </div>
  );
}
