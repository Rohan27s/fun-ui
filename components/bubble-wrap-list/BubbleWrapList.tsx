"use client";

/**
 * Bubble wrap list - the React component.
 *
 *   <BubbleWrapList items={tasks} onChange={(id, done) => ...} />
 *
 * A to-do list where every checkbox is a bubble. Press one and it pops, press
 * it again and it fills back up. Each row is a real checkbox underneath, so it
 * works with the keyboard and with screen readers. Everything is sized in em:
 * set the font size and the wrap follows. MIT licensed.
 * Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import { useEffect, useRef, useState } from "react";
import { MOST, OVERLAP, ROW_HEIGHT, WRAP_WIDTH, createBubbles, type Bubbles } from "./bubbles";
import { createSounds, type Sounds } from "./sound";

export interface BubbleWrapItem {
  id: string;
  text: string;
  done: boolean;
}

export interface BubbleWrapListProps {
  /** Your tasks, in order. */
  items: BubbleWrapItem[];
  /** Called when a bubble pops (true) or gets filled up again (false). */
  onChange: (id: string, done: boolean) => void;
  /** What a screen reader calls the list. */
  label?: string;
  /** Pops you can hear. */
  sound?: boolean;
  /** The colour of the ticks and the lines through the words. */
  color?: string;
  /** The colour behind the list, when it isn't a plain CSS background. */
  background?: string;
  className?: string;
}

const LEFT = `${WRAP_WIDTH + 0.48}em`;

export function BubbleWrapList({ items, onChange, label = "To do", sound = true, color = "#e8431f", background, className }: BubbleWrapListProps) {
  const root = useRef<HTMLDivElement>(null);
  const bubbles = useRef<Bubbles | null>(null);
  const sounds = useRef<Sounds | null>(null);
  const [plain, setPlain] = useState(false);

  // The engine is made once, so it reads the latest props through refs.
  const latest = useRef({ items, onChange, background });
  latest.current = { items, onChange, background };

  const change = useRef((row: number) => {
    const { items: now, onChange: tell } = latest.current;
    const item = now[row];
    if (!item) return;
    if (item.done) sounds.current?.fill();
    else sounds.current?.pop(now.length > 1 && now.every((other) => other === item || other.done));
    if (!item.done) navigator.vibrate?.(12);
    tell(item.id, !item.done);
  });

  const tooMany = items.length > MOST;
  useEffect(() => {
    if (!root.current) return;
    bubbles.current = tooMany
      ? null
      : createBubbles(root.current, {
          color,
          background: latest.current.background,
          still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          onPop: (row) => change.current(row),
        });
    bubbles.current?.set(latest.current.items.map((item) => item.done));
    setPlain(!bubbles.current);
    return () => {
      bubbles.current?.destroy();
      bubbles.current = null;
    };
  }, [color, tooMany]);

  const state = items.map((item) => `${item.id}:${item.done}`).join();
  useEffect(() => bubbles.current?.set(latest.current.items.map((item) => item.done)), [state]);
  useEffect(() => bubbles.current?.setBackground(background), [background]);

  useEffect(() => {
    if (!sound) return;
    const made = (sounds.current = createSounds());
    return () => {
      made.destroy();
      sounds.current = null;
    };
  }, [sound]);
  // Browsers only let a page make noise after a click.
  const listen = () => sounds.current?.wake();
  const warm = () => sounds.current?.warm();

  return (
    <div
      ref={root}
      className={className}
      style={{ position: "relative", paddingBlock: `${OVERLAP}em` }}
      onPointerEnter={warm}
      onFocus={warm}
      onPointerDown={listen}
      onKeyDown={listen}
    >
      <ul aria-label={label} style={{ display: "grid", gridAutoRows: "1fr", margin: 0, padding: 0, listStyle: "none" }}>
        {items.map((item, row) => (
          <li key={item.id} data-row="" style={{ position: "relative", display: "grid" }}>
            <button
              type="button"
              role="checkbox"
              aria-checked={item.done}
              onClick={(event) => {
                listen();
                // A mouse pops it on the way down, so by now there's nothing left to do.
                if (event.detail && bubbles.current?.handled()) return;
                if (item.done || !bubbles.current) change.current(row);
                else bubbles.current.poke(row);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                width: "100%",
                minHeight: `${ROW_HEIGHT}em`,
                padding: `0.35em 0 0.35em ${LEFT}`,
                border: 0,
                borderRadius: "0.3em",
                background: "none",
                color: "inherit",
                font: "inherit",
                letterSpacing: "inherit",
                lineHeight: 1.12,
                textAlign: "left",
                cursor: "pointer",
                userSelect: "none",
                WebkitUserSelect: "none",
                WebkitTouchCallout: "none",
                WebkitTapHighlightColor: "transparent",
                touchAction: "manipulation",
              }}
            >
              <span data-words="" style={{ position: "relative", minWidth: 0, overflowWrap: "anywhere" }}>
                <span style={{ opacity: item.done ? 0.42 : 1, transition: `opacity .25s ${item.done ? ".24s" : "0s"}` }}>{item.text}</span>
                {/* The same words again, unseen, so the line runs over them and follows them onto a second row. */}
                <span aria-hidden="true" style={{ position: "absolute", inset: 0, color: "transparent" }}>
                  <span
                    style={{
                      background: `linear-gradient(${color}, ${color}) 0 56% / ${item.done ? 100 : 0}% 0.11em no-repeat`,
                      transition: `background-size ${item.done ? ".28s cubic-bezier(.4, 0, .2, 1) .24s" : ".18s"}`,
                    }}
                  >
                    {item.text}
                  </span>
                </span>
              </span>
            </button>
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              style={{ position: "absolute", left: LEFT, right: 0, bottom: "-0.34em", width: `calc(100% - ${LEFT})`, height: "1em", overflow: "visible", pointerEvents: "none" }}
            >
              <path d="M0 50Q50 50 100 50" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity={0.34} />
            </svg>
            {/* No WebGL2: a plain round checkbox. */}
            {plain && (
              <span
                aria-hidden="true"
                style={{
                  position: "absolute",
                  top: "50%",
                  left: `${WRAP_WIDTH / 2}em`,
                  display: "grid",
                  placeItems: "center",
                  width: "1.7em",
                  height: "1.7em",
                  border: "0.07em solid",
                  borderRadius: "50%",
                  transform: "translate(-50%, -50%)",
                  pointerEvents: "none",
                }}
              >
                {item.done && <span style={{ color }}>✓</span>}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
