"use client";

/**
 * Owl toggle - the React component.
 *
 *   const [dark, setDark] = useState(false);
 *   <OwlToggle checked={dark} onChange={setDark} size={64} />
 *
 * A real switch underneath: it works with the keyboard, screen readers and
 * prefers-reduced-motion. MIT licensed.
 * Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import { useEffect, useRef, useState } from "react";
import { ASPECT } from "./acting";
import { createOwl, type Owl, type OwlOptions } from "./owl";
import { createSounds, type Sounds } from "./sound";

export interface OwlToggleProps {
  /** Whether it's dark. Leave it out and the switch keeps track itself. */
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (dark: boolean) => void;
  /** Height in pixels. It's a little over twice as wide, and he sticks out of it. */
  size?: number;
  /**
   * How far his light may reach: pixels past the switch, "page" for the whole
   * window, or a ref to the element it should stay in.
   */
  roam?: number | "page" | React.RefObject<HTMLElement | null>;
  /** Called with the daylight, 1 to 0, as he takes it with him and as it comes back. */
  onLight?: OwlOptions["onLight"];
  /** On by default, and silent until someone clicks. */
  sound?: boolean;
  /** What a screen reader calls it. */
  label?: string;
  className?: string;
}

export function OwlToggle({
  checked,
  defaultChecked = false,
  onChange,
  size = 64,
  roam,
  onLight,
  sound = true,
  label = "Dark mode",
  className,
}: OwlToggleProps) {
  const [own, setOwn] = useState(defaultChecked);
  const dark = checked ?? own;

  const button = useRef<HTMLButtonElement>(null);
  const owl = useRef<Owl | null>(null);
  const sounds = useRef<Sounds | null>(null);
  const [plain, setPlain] = useState(false);

  // The owl is made once, so it reads the latest props through a ref.
  const latest = useRef({ dark, onLight });
  latest.current = { dark, onLight };

  useEffect(() => {
    if (!button.current) return;
    const giveUp = () => {
      owl.current?.destroy();
      owl.current = null;
      setPlain(true);
    };
    owl.current = createOwl(button.current, {
      size,
      dark: latest.current.dark,
      roam: roam && typeof roam === "object" ? (roam.current ?? undefined) : roam,
      still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      onLight: (light, x) => latest.current.onLight?.(light, x),
      onCue: (cue, amount, where) => sounds.current?.cue(cue, amount, where),
      onLost: giveUp,
    });
    setPlain(!owl.current);
    return () => {
      owl.current?.destroy();
      owl.current = null;
    };
  }, [size, roam]);

  useEffect(() => owl.current?.set(dark), [dark]);

  useEffect(() => {
    if (!sound) return;
    const made = (sounds.current = createSounds());
    return () => {
      made.destroy();
      sounds.current = null;
    };
  }, [sound]);

  return (
    <button
      ref={button}
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label={label}
      className={className}
      onClick={() => {
        sounds.current?.wake();
        setOwn(!dark);
        onChange?.(!dark);
      }}
      onFocus={() => sounds.current?.warm()}
      onPointerEnter={() => sounds.current?.warm()}
      onPointerDown={() => owl.current?.press(true)}
      onPointerUp={() => owl.current?.press(false)}
      onPointerLeave={() => owl.current?.press(false)}
      onPointerCancel={() => owl.current?.press(false)}
      style={{
        position: "relative",
        display: "block",
        width: size * ASPECT,
        height: size,
        padding: 0,
        border: 0,
        borderRadius: size,
        background: plain ? "rgb(127 127 127 / 0.3)" : "none",
        cursor: "pointer",
        touchAction: "manipulation",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      {/* No WebGL2: a plain knob, so the switch still works. */}
      {plain && (
        <span
          style={{
            position: "absolute",
            top: size * 0.1,
            left: dark ? size * (ASPECT - 0.9) : size * 0.1,
            width: size * 0.8,
            height: size * 0.8,
            borderRadius: "50%",
            background: dark ? "#f0a020" : "#8a4a22",
          }}
        />
      )}
    </button>
  );
}
