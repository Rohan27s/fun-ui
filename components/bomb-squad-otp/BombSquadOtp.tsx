"use client";

/**
 * Bomb squad OTP - the React component.
 *
 *   <BombSquadOtp verify={(code) => checkOnYourServer(code)} />
 *
 * A field for a verification code, guarded by a bomb squad. Every digit
 * brings the spark a box closer. When the code is complete it runs for the
 * bomb, and your answer decides what happens when it gets there. Underneath
 * it's one plain text field, so typing, pasting, codes from a text message,
 * password managers and screen readers all work. MIT licensed.
 * Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { createSounds, type Sounds } from "./sound";
import { createSquad, frameFor, type Squad } from "./squad";
import type { Say } from "./story";

const WORDS: Record<Say, string> = {
  enter: "Enter the code",
  checking: "Checking",
  wrong: "Wrong code",
  late: "Time's up",
  again: "Try again",
  verified: "Verified",
};

export interface BombSquadOtpProps {
  /** Gets the complete code. Answer true or false, or a promise of it. One that fails counts as wrong. */
  verify: (code: string) => boolean | Promise<boolean>;
  /** How many digits, 4 to 8. */
  length?: number;
  /** Seconds to type it in. Without it there's no hurry. */
  seconds?: number;
  /** Only if you want to keep the code yourself. Empty it after a right one to start again. */
  value?: string;
  onChange?: (code: string) => void;
  /** Called when the squad is done celebrating a right code. Move on here. */
  onDone?: () => void;
  /** Called when the time ran out. */
  onExpire?: () => void;
  /** The light on the page: 1 as usual, 0 when only the spark is lit, up to 2 at the bang. Pass it and dim the page yourself. */
  onLight?: (light: number) => void;
  sound?: boolean;
  /** Moonlight instead of sun, for dark pages. */
  dark?: boolean;
  /** The words under the boxes. */
  words?: Partial<Record<Say, string>>;
  /** What a screen reader calls the field. */
  label?: string;
  name?: string;
  autoFocus?: boolean;
  className?: string;
}

export function BombSquadOtp({
  verify,
  length: wanted = 4,
  seconds = 0,
  value,
  onChange,
  onDone,
  onExpire,
  onLight,
  sound = true,
  dark = false,
  words,
  label = "Verification code",
  name,
  autoFocus,
  className,
}: BombSquadOtpProps) {
  const length = Math.min(8, Math.max(4, Math.round(wanted)));
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const said = useRef<HTMLParagraphElement>(null);
  const squad = useRef<Squad | null>(null);
  const sounds = useRef<Sounds | null>(null);
  const attempt = useRef(0);
  const verdict = useRef<boolean | null>(null); // the squad knows it, but you don't yet
  const status = useId();

  const [typed, setTyped] = useState("");
  const [say, setSay] = useState<Say | null>("enter");
  const [locked, setLocked] = useState(false);
  const [plain, setPlain] = useState(false);
  const code = (value ?? typed).replace(/\D/g, "").slice(0, length);

  // The squad is made once, so it reads the latest props through a ref.
  const latest = useRef({ verify, onChange, onDone, onExpire, onLight, code, dark });
  latest.current = { verify, onChange, onDone, onExpire, onLight, code, dark };

  const change = useCallback((next: string) => {
    setTyped(next);
    latest.current.onChange?.(next);
  }, []);
  /** The boxes are empty again. */
  const clear = useCallback(() => {
    attempt.current++;
    setLocked(false);
    change("");
  }, [change]);

  /** The outcome, without the squad. */
  const tell = useCallback(
    (right: boolean) => {
      verdict.current = null;
      setSay(right ? "verified" : "wrong");
      if (right) latest.current.onDone?.();
      else clear();
    },
    [clear],
  );

  const shared = Boolean(onLight);
  useEffect(() => {
    if (!stage.current) return;
    const giveUp = () => {
      squad.current?.destroy();
      squad.current = null;
      setPlain(true);
      if (verdict.current !== null) tell(verdict.current);
      else setSay((now) => now ?? "again");
    };
    const made = createSquad(stage.current, {
      length,
      seconds,
      shared,
      dark: latest.current.dark,
      still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      onSay: setSay,
      onBang(late) {
        verdict.current = null;
        setSay(null); // it speaks for itself
        clear();
        if (late) latest.current.onExpire?.();
      },
      onDone() {
        verdict.current = null;
        latest.current.onDone?.();
      },
      onCue: (cue, who) => sounds.current?.cue(cue, who),
      onFuse: (loud, where) => sounds.current?.fuse(loud, where),
      onLight(light) {
        root.current?.style.setProperty("--dusk", `${Math.round(100 * Math.max(0, 1 - light))}%`);
        latest.current.onLight?.(light);
      },
      onLost: giveUp,
    });
    squad.current = made;
    setPlain(!made);
    made?.type(latest.current.code);
    if (document.activeElement === field.current) made?.focus(true);
    return () => {
      squad.current?.destroy();
      squad.current = null;
    };
  }, [length, seconds, shared, clear, tell]);

  // Every digit goes to the squad, and a complete code goes to you.
  useEffect(() => {
    squad.current?.type(code);
    if (!code) setLocked(false);
    if (code.length < length) return;
    const mine = ++attempt.current;
    setLocked(true);
    if (squad.current) squad.current.check();
    else setSay("checking");
    const answer = (right: boolean) => {
      if (mine !== attempt.current) return;
      if (!squad.current) return tell(right);
      verdict.current = right;
      squad.current.answer(right);
    };
    // a function that throws right away is caught too
    void Promise.resolve(code)
      .then((complete) => latest.current.verify(complete))
      .then(answer, () => answer(false));
  }, [code, length, tell]);
  useEffect(() => () => void attempt.current++, []);

  useEffect(() => squad.current?.setDark(dark), [dark]);

  useEffect(() => {
    if (!sound) return;
    const made = (sounds.current = createSounds(length));
    return () => {
      made.destroy();
      sounds.current = null;
    };
  }, [sound, length]);

  // New words pop in, and the dots after "Checking" count.
  useEffect(() => {
    const line = said.current;
    if (!line || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (say && say !== "enter") line.animate([{ opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1 }], { duration: 260, easing: "cubic-bezier(.3, 1.8, .5, 1)" });
    line.querySelectorAll("i").forEach((dot, i) =>
      dot.animate([{ opacity: 0 }, { opacity: 0, offset: i * 0.2 + 0.1 }, { opacity: 1, offset: i * 0.2 + 0.2 }, { opacity: 1 }], { duration: 1200, iterations: Infinity }),
    );
  }, [say]);

  const { left, right, aspect } = frameFor(length);
  const unit = 100 / (right - left); // one of the squad's units, in percent of the width
  const bad = say === "wrong" || say === "late";
  const ink = bad ? (dark ? "#ff8d84" : "#c4202d") : say === "verified" ? (dark ? "#74e09b" : "#16743d") : "currentColor";

  return (
    <div
      ref={root}
      className={className}
      style={{ position: "relative", containerType: "inline-size" }}
      onPointerEnter={() => sounds.current?.warm()}
      onPointerDown={() => sounds.current?.wake()}
      onKeyDown={() => sounds.current?.wake()}
      onPointerMove={(event) => {
        const box = stage.current?.getBoundingClientRect();
        if (box) squad.current?.notice(event.clientX - box.left, event.clientY - box.top);
      }}
    >
      <div ref={stage} style={{ position: "relative", aspectRatio: String(aspect) }}>
        {plain && <PlainBoxes code={code} length={length} right={say === "verified"} />}
        <input
          ref={field}
          name={name}
          aria-label={label}
          aria-describedby={status}
          aria-invalid={bad || undefined}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus={autoFocus}
          spellCheck={false}
          readOnly={locked}
          value={code}
          onChange={(event) => !locked && change(event.target.value.replace(/\D/g, "").slice(0, length))}
          onFocus={() => {
            sounds.current?.warm();
            squad.current?.focus(true);
          }}
          onBlur={() => squad.current?.focus(false)}
          // There's nothing to see in here, so the caret stays at the end.
          onSelect={({ currentTarget: at }) => {
            const end = at.value.length;
            if (at.selectionStart !== end) at.setSelectionRange(end, end);
          }}
          style={FIELD}
        />
      </div>
      <p
        ref={said}
        id={status}
        role="status"
        style={{
          position: "relative",
          margin: "0.1em 0 0",
          color: `color-mix(in srgb, #f3f5ff var(--dusk, 0%), ${ink})`,
          fontSize: `max(1.25rem, ${(0.47 * unit).toFixed(2)}cqi)`,
          fontWeight: 600,
          lineHeight: 1.2,
          textAlign: "center",
          pointerEvents: "none",
        }}
      >
        {say ? (words?.[say] ?? WORDS[say]) : "\u00a0"}
        {say === "checking" && (
          <span aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <i key={i} style={{ fontStyle: "normal" }}>
                .
              </i>
            ))}
          </span>
        )}
      </p>
    </div>
  );
}

/** Lies over the boxes, unseen: whoever presses one is really pressing this. */
const FIELD: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  margin: 0,
  padding: 0,
  border: 0,
  opacity: 0,
  // smaller than 16px and phones zoom in on it
  fontSize: 16,
  textAlign: "center",
  cursor: "text",
  WebkitTapHighlightColor: "transparent",
};

/** No WebGL2: the same boxes, without the squad. */
function PlainBoxes({ code, length, right }: { code: string; length: number; right: boolean }) {
  return (
    <div aria-hidden="true" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: "2cqi" }}>
      {Array.from({ length }, (_, i) => (
        <span
          key={i}
          style={{
            display: "grid",
            placeItems: "center",
            width: `${Math.min(14, 72 / length)}cqi`,
            aspectRatio: "0.95",
            border: `2px solid ${i === code.length ? "currentColor" : "rgb(120 130 145 / 0.4)"}`,
            borderRadius: "22%",
            background: right ? "#1f8f4e" : "#fff",
            color: right ? "#fff" : "#17181c",
            fontSize: `${Math.min(8, 42 / length)}cqi`,
            fontWeight: 600,
          }}
        >
          {code[i]}
        </span>
      ))}
    </div>
  );
}
