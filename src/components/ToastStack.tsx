"use client";

import { useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CircleCheck, CircleX, Info, TriangleAlert, X, type LucideIcon } from "lucide-react";

/* ══ Toast stack ══════════════════════════════════════════
   MIT licensed — bencho.dev/licence

   Three toasts, always: the newest in front, the two before it
   tucked behind with a sliver of each showing above it, a step
   smaller each and a barely-there grey (the reference's tones). Point at the stack and it
   fans out into a list; move away and it gathers back up.

   ── ONE SPRING, THREE PLACES ────────────────────────────
   A toast's place is worked out from how far back it is and
   whether the stack is open, and Framer springs it there. Opening,
   closing, a toast leaving and the next arriving are all the same
   move — every toast heading for its new place on the same spring,
   a touch under critical so it settles with a hint of give.

   ── HOVER IS THE WHOLE FRAME ────────────────────────────
   The stack opens about its middle, so the front toast moves when
   it opens. Hovering the toasts themselves would let the list slide
   out from under the pointer and close again; the frame is the
   list's own size, so hovering it is hovering the list. Pointer
   over/out with a containment test rather than enter/leave, so the
   wall's demonstration — which dispatches its own pointer events,
   and leaves with no relatedTarget — opens and closes it too (the
   tilt card's note has the long version).

   ── IT NEVER RUNS OUT ───────────────────────────────────
   Dismiss one and it slides away; a new one rises in at the front
   from the pool, so there are always three. Retry on the failed
   payment turns that toast into the payment going through, in
   place. */

export type ToastKind = "success" | "info" | "error" | "warning";
export type ToastItem = {
  id: number;
  kind: ToastKind;
  title: string;
  body: string;
  action?: string;
  actionKey?: string;
};

const ICON: Record<ToastKind, LucideIcon> = {
  success: CircleCheck,
  info: Info,
  error: CircleX,
  warning: TriangleAlert,
};

const POOL: Omit<ToastItem, "id">[] = [
  { kind: "error", title: "Payment declined", body: "Try another card.", action: "Retry" },
  { kind: "info", title: "Kai joined your bench", body: "They can comment and copy." },
  { kind: "success", title: "brand-kit.zip uploaded", body: "Saved to Launch week." },
  { kind: "warning", title: "Storage is 92% full", body: "Exports pause at the limit." },
  { kind: "success", title: "Block saved", body: "Swipe deck is in Favourites." },
];

const H = 64;
const SHOWN = 3;
/* a touch under critical: it settles with a hint of give, no wobble */
const SPRING = { type: "spring", stiffness: 380, damping: 34, mass: 1 } as const;

type ToastStackProps = {
  peek?: number;
  gap?: number;
  items?: ToastItem[];
  onDismiss?: (id: number) => void;
  onAction?: (item: ToastItem) => void;
  className?: string;
};

export function ToastStack({
  peek = 14,
  gap = 10,
  items,
  onDismiss,
  onAction,
  className = "",
}: ToastStackProps) {
  /* front first; ids count up so a returning toast is a new element */
  const next = useRef(SHOWN);
  const [poolStack, setPoolStack] = useState<ToastItem[]>(() =>
    POOL.slice(0, SHOWN).map((t, i) => ({ ...t, id: i })),
  );
  const [leaving, setLeaving] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const controlled = items !== undefined;
  const visible = (controlled ? items : poolStack).slice(0, SHOWN);
  const count = visible.length;

  if (count === 0) return null;

  /* the frame is the open list's size; anchored at the top edge like a
     phone notch so the front toast stays put while tucked toasts fan downward */
  const place = (k: number) => {
    if (open) {
      /* the list: front at the top, the rest below it */
      return { y: k * (H + gap), scale: 1 };
    }
    /* the stack: front at the top, each one behind a peek lower
       and a step smaller, hanging beneath its bottom edge */
    const d = Math.min(k, count - 1);
    return { y: d * peek, scale: 1 - d * 0.05 };
  };

  const dismiss = (id: number) => {
    if (leaving !== null) return;
    setLeaving(id);
    window.setTimeout(() => {
      if (controlled) {
        onDismiss?.(id);
      } else {
        setPoolStack((s) => {
          const rest = s.filter((t) => t.id !== id);
          const n = next.current++;
          const fresh = { ...POOL[n % POOL.length], id: n };
          return [fresh, ...rest];
        });
      }
      setLeaving(null);
    }, prefersReducedMotion ? 10 : 220);
  };

  const handleAction = (item: ToastItem) => {
    if (controlled) {
      onAction?.(item);
      return;
    }
    setPoolStack((s) =>
      s.map((t) =>
        t.id === item.id
          ? {
              ...t,
              kind: "success",
              title: "Payment complete",
              body: "Your card was charged.",
              action: undefined,
            }
          : t,
      ),
    );
  };

  const motionTransition = (out: boolean) => {
    if (prefersReducedMotion) return { duration: 0.01 };
    return out ? { duration: 0.22, ease: [0.4, 0, 1, 1] as const } : SPRING;
  };

  return (
    <div
      ref={root}
      className={`tst ${className}`.trim()}
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      data-open={open || undefined}
      data-count={count}
      onPointerOver={() => setOpen(true)}
      onPointerOut={(e) => {
        const to = e.relatedTarget as Node | null;
        if (!to || !root.current?.contains(to)) setOpen(false);
      }}
      onFocus={() => setOpen(true)}
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      {visible.map((t, k) => {
        const Icon = ICON[t.kind];
        const out = leaving === t.id;
        const p = place(k);
        const front = k === 0;
        return (
          <motion.div
            key={t.id}
            className="tst-toast"
            data-kind={t.kind}
            data-front={front || undefined}
            data-slot={k}
            role={t.kind === "error" ? "alert" : "status"}
            /* a new one drops in from above the top notch */
            initial={{ y: -24, scale: 0.96, opacity: 0, x: 0 }}
            animate={
              out
                ? { y: p.y, scale: p.scale, opacity: 0, x: 60 }
                : { y: p.y, scale: p.scale, opacity: 1, x: 0 }
            }
            transition={motionTransition(out)}
            aria-hidden={!open && !front ? true : undefined}
          >
            <span className="tst-icon">
              <Icon size={18} strokeWidth={2} aria-hidden="true" />
            </span>
            <span className="tst-text">
              <b>{t.title}</b>
              <span title={t.body}>{t.body}</span>
            </span>
            {t.action && (
              <button
                type="button"
                className="tst-act"
                tabIndex={open || front ? 0 : -1}
                onClick={() => handleAction(t)}
              >
                {t.action}
              </button>
            )}
            <button
              type="button"
              className="tst-x"
              aria-label={`Dismiss ${t.title}`}
              tabIndex={open || front ? 0 : -1}
              onClick={() => dismiss(t.id)}
            >
              <X size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </motion.div>
        );
      })}
    </div>
  );
}
