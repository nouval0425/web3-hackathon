"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

type HeroSlot = {
  id: string;
  word: string;
  iconSrc: string;
  tintClass: string;
  stageLabel: string;
};

type NavMenuKey = "products" | "accounting" | "resources";

const HERO_SLOTS: HeroSlot[] = [
  {
    id: "approve",
    word: "Approve",
    iconSrc: "/icons/approve.webp",
    tintClass: "sg-tint-approve",
    stageLabel: "01/04 Approve",
  },
  {
    id: "verify",
    word: "Verify",
    iconSrc: "/icons/verify.webp",
    tintClass: "sg-tint-verify",
    stageLabel: "02/04 Verify",
  },
  {
    id: "transact",
    word: "Transact",
    iconSrc: "/icons/transact.webp",
    tintClass: "sg-tint-transact",
    stageLabel: "03/04 Transact",
  },
  {
    id: "audit",
    word: "Audit",
    iconSrc: "/icons/audit.webp",
    tintClass: "sg-tint-audit",
    stageLabel: "04/04 Audit",
  },
];

const NAV_MENUS: Record<
  NavMenuKey,
  { label: string; items: { label: string; detail: string; href: string; isInternalRoute?: boolean }[] }
> = {
  products: {
    label: "Products",
    items: [
      {
        label: "Pre-Execution Firewall",
        detail: "Layer 1 Rust + LiteSVM simulation and Layer 2 Anchor caps",
        href: "#firewall",
      },
      {
        label: "3-Zone Policy Engine",
        detail: "Auto-approve, CFO soft-block, and emergency kill-switch",
        href: "#zones",
      },
      {
        label: "Treasury Workspace",
        detail: "Run all five agent scenarios and approve vouchers live",
        href: "/workspace",
        isInternalRoute: true,
      },
    ],
  },
  accounting: {
    label: "Accounting",
    items: [
      {
        label: "Two-Stage General Ledger",
        detail: "Clearing tag 2010 commitments to balanced USDC journals",
        href: "#accounting",
      },
      {
        label: "Master Chart of Accounts",
        detail: "Seeded 1010-6199 accounts plus QuickBooks and Xero exports",
        href: "#exports",
      },
    ],
  },
  resources: {
    label: "Docs",
    items: [
      {
        label: "Solana Actions Manifest",
        detail: "Live /actions.json rules for CFO Blink approval endpoints",
        href: "/actions.json",
      },
      {
        label: "Gateway Health Endpoint",
        detail: "Inspect live /api/health status for the Next.js gateway",
        href: "/api/health",
      },
    ],
  },
};

const HERO_STATS = [
  { value: "2-of-2", label: "Dual-signature vault control" },
  { value: "3 Zones", label: "Auto, Soft-Block & Kill-Switch" },
  { value: "9 Accounts", label: "Seeded double-entry CoA" },
];

const SLOT_MS = 1750;
const CYCLE_MS = SLOT_MS * HERO_SLOTS.length;
const CLOCK_DURATION_MS = 3_600_000;
const FLASH_START_MS = SLOT_MS * 3 + 210;
const FLASH_DURATION_MS = 1260;

declare global {
  interface Window {
    __sgHeroClock?: Animation;
  }
}

function buildWordKeyframes(slotIndex: number): Keyframe[] {
  const start = slotIndex * SLOT_MS;
  const frames: Keyframe[] = [];
  const off = (ms: number) => Math.min(1, Math.max(0, ms / CYCLE_MS));

  if (start > 0) {
    frames.push({
      offset: 0,
      opacity: 0,
      transform: "translateY(0.32em) scale(0.96)",
      filter: "blur(10px)",
    });
  }

  frames.push({
    offset: off(start),
    opacity: 0,
    transform: "translateY(0.32em) scale(0.96)",
    filter: "blur(10px)",
    easing: "cubic-bezier(0.33, 1, 0.68, 1)",
  });
  frames.push({
    offset: off(start + 500),
    opacity: 1,
    transform: "translateY(0em) scale(1)",
    filter: "blur(0px)",
  });
  frames.push({
    offset: off(start + SLOT_MS - 420),
    opacity: 1,
    transform: "translateY(0em) scale(1)",
    filter: "blur(0px)",
    easing: "cubic-bezier(0.32, 0, 0.67, 0)",
  });
  frames.push({
    offset: off(start + SLOT_MS),
    opacity: 0,
    transform: "translateY(-0.16em) scale(1)",
    filter: "blur(8px)",
  });

  if (start + SLOT_MS < CYCLE_MS) {
    frames.push({
      offset: 1,
      opacity: 0,
      transform: "translateY(-0.16em) scale(1)",
      filter: "blur(8px)",
    });
  }

  return frames;
}

function buildIconKeyframes(slotIndex: number): Keyframe[] {
  const start = slotIndex * SLOT_MS;
  const frames: Keyframe[] = [];
  const off = (ms: number) => Math.min(1, Math.max(0, ms / CYCLE_MS));

  if (start > 0) {
    frames.push({
      offset: 0,
      opacity: 0,
      transform: "translateY(0.32em) scale(0.7) rotate(-14deg)",
      filter: "blur(10px)",
    });
  }

  frames.push({
    offset: off(start),
    opacity: 0,
    transform: "translateY(0.32em) scale(0.7) rotate(-14deg)",
    filter: "blur(10px)",
  });
  frames.push({
    offset: off(start + 60),
    opacity: 0,
    transform: "translateY(0.32em) scale(0.7) rotate(-14deg)",
    filter: "blur(10px)",
    easing: "cubic-bezier(0.33, 1, 0.68, 1)",
  });
  frames.push({
    offset: off(start + 560),
    opacity: 1,
    transform: "translateY(0em) scale(1) rotate(0deg)",
    filter: "blur(0px)",
    easing: "ease-in-out",
  });
  frames.push({
    offset: off(start + 945),
    opacity: 1,
    transform: "translateY(-0.028em) scale(1) rotate(3deg)",
    filter: "blur(0px)",
    easing: "ease-in-out",
  });
  frames.push({
    offset: off(start + SLOT_MS - 420),
    opacity: 1,
    transform: "translateY(0.022em) scale(1) rotate(-2.5deg)",
    filter: "blur(0px)",
    easing: "cubic-bezier(0.32, 0, 0.67, 0)",
  });
  frames.push({
    offset: off(start + SLOT_MS),
    opacity: 0,
    transform: "translateY(-0.16em) scale(0.95) rotate(2deg)",
    filter: "blur(8px)",
  });

  if (start + SLOT_MS < CYCLE_MS) {
    frames.push({
      offset: 1,
      opacity: 0,
      transform: "translateY(-0.16em) scale(0.95) rotate(2deg)",
      filter: "blur(8px)",
    });
  }

  return frames;
}

export function LandingHero({ children }: { children?: ReactNode }) {
  const [openMenu, setOpenMenu] = useState<NavMenuKey | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navRef = useRef<HTMLElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const triggerRefs = useRef<Partial<Record<NavMenuKey, HTMLButtonElement | null>>>({});

  const clockHostRef = useRef<HTMLDivElement>(null);
  const layerRefs = useRef<(HTMLDivElement | null)[]>([]);
  const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const iconRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const primaryCtaRef = useRef<HTMLAnchorElement>(null);

  const masterClockRef = useRef<Animation | null>(null);

  // Close open navigation menus on outside click or Escape and restore trigger focus.
  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (openMenu) {
        const trigger = triggerRefs.current[openMenu];
        setOpenMenu(null);
        trigger?.focus();
      } else if (mobileMenuOpen) {
        setMobileMenuOpen(false);
        mobileToggleRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu, mobileMenuOpen]);

  // Synchronize all hero layers, headline slots, 3D icons, and CTA flash to one Web Animation clock.
  useEffect(() => {
    const host = clockHostRef.current;
    if (!host || typeof host.animate !== "function") return;

    const masterClock = host.animate([{ opacity: 1 }, { opacity: 1 }], {
      duration: CLOCK_DURATION_MS,
      iterations: Infinity,
      fill: "both",
    });
    masterClockRef.current = masterClock;
    window.__sgHeroClock = masterClock;

    const pauseOpts: KeyframeAnimationOptions = { duration: CYCLE_MS, iterations: 1, fill: "both" };

    const layer1Anim = layerRefs.current[1]?.animate(
      [
        { offset: 0, opacity: 0 },
        { offset: 0.195, opacity: 0, easing: "ease-in-out" },
        { offset: 0.305, opacity: 1 },
        { offset: 0.815, opacity: 1 },
        { offset: 0.816, opacity: 0 },
        { offset: 1, opacity: 0 },
      ],
      pauseOpts,
    );
    layer1Anim?.pause();

    const layer2Anim = layerRefs.current[2]?.animate(
      [
        { offset: 0, opacity: 0 },
        { offset: 0.445, opacity: 0, easing: "ease-in-out" },
        { offset: 0.555, opacity: 1 },
        { offset: 0.815, opacity: 1 },
        { offset: 0.816, opacity: 0 },
        { offset: 1, opacity: 0 },
      ],
      pauseOpts,
    );
    layer2Anim?.pause();

    const layer3Anim = layerRefs.current[3]?.animate(
      [
        { offset: 0, opacity: 0.5, easing: "ease-out" },
        { offset: 0.055, opacity: 0 },
        { offset: 0.695, opacity: 0, easing: "ease-in-out" },
        { offset: 0.805, opacity: 1 },
        { offset: 0.945, opacity: 1, easing: "ease-in" },
        { offset: 1, opacity: 0.5 },
      ],
      pauseOpts,
    );
    layer3Anim?.pause();

    const driftAnims = layerRefs.current.map((el) => {
      if (!el) return null;
      const anim = el.animate(
        [
          { transform: "translate3d(-2.2%, -1.6%, 0) scale(1.08)", easing: "ease-in-out" },
          { transform: "translate3d(2.2%, 1.2%, 0) scale(1.08)", easing: "ease-in-out", offset: 0.35 },
          { transform: "translate3d(-1.4%, 1.6%, 0) scale(1.08)", easing: "ease-in-out", offset: 0.7 },
          { transform: "translate3d(-2.2%, -1.6%, 0) scale(1.08)" },
        ],
        { duration: 14_000, iterations: 1, fill: "both" },
      );
      anim.pause();
      return anim;
    });

    const wordAnims = HERO_SLOTS.map((_, idx) => {
      const el = wordRefs.current[idx];
      if (!el) return null;
      const anim = el.animate(buildWordKeyframes(idx), pauseOpts);
      anim.pause();
      return anim;
    });

    const iconAnims = HERO_SLOTS.map((_, idx) => {
      const el = iconRefs.current[idx];
      if (!el) return null;
      const anim = el.animate(buildIconKeyframes(idx), pauseOpts);
      anim.pause();
      return anim;
    });

    // Flash primary hero button black during Audit hold without overriding hover outside the window.
    const ctaFlashAnim = primaryCtaRef.current?.animate(
      [
        { offset: 0, backgroundColor: "rgba(13, 13, 12, 0)", color: "#0D0D0C", easing: "ease-in-out" },
        { offset: 0.2, backgroundColor: "#0D0D0C", color: "#FBF6EF" },
        { offset: 0.8, backgroundColor: "#0D0D0C", color: "#FBF6EF", easing: "ease-in-out" },
        { offset: 1, backgroundColor: "rgba(13, 13, 12, 0)", color: "#0D0D0C" },
      ],
      { duration: FLASH_DURATION_MS, iterations: 1, fill: "none" },
    );
    ctaFlashAnim?.pause();

    let rafId = 0;

    const syncFrame = () => {
      const raw = typeof masterClock.currentTime === "number" ? masterClock.currentTime : 0;
      const t = Math.max(0, raw);
      const tMod = t % CYCLE_MS;

      if (layer1Anim) layer1Anim.currentTime = tMod;
      if (layer2Anim) layer2Anim.currentTime = tMod;
      if (layer3Anim) {
        layer3Anim.currentTime = t < 385 ? 385 : tMod;
      }

      driftAnims.forEach((anim, idx) => {
        if (!anim) return;
        anim.currentTime = (t + idx * 2100) % 14_000;
      });

      wordAnims.forEach((anim) => {
        if (anim) anim.currentTime = tMod;
      });
      iconAnims.forEach((anim) => {
        if (anim) anim.currentTime = tMod;
      });

      if (ctaFlashAnim) {
        if (tMod >= FLASH_START_MS && tMod <= FLASH_START_MS + FLASH_DURATION_MS) {
          ctaFlashAnim.currentTime = tMod - FLASH_START_MS;
        } else {
          ctaFlashAnim.currentTime = 0;
        }
      }

      rafId = window.requestAnimationFrame(syncFrame);
    };

    syncFrame();

    const onVisibilityChange = () => {
      if (document.hidden) {
        masterClock.pause();
      } else {
        masterClock.play();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      masterClock.cancel();
      layer1Anim?.cancel();
      layer2Anim?.cancel();
      layer3Anim?.cancel();
      driftAnims.forEach((anim) => anim?.cancel());
      wordAnims.forEach((anim) => anim?.cancel());
      iconAnims.forEach((anim) => anim?.cancel());
      ctaFlashAnim?.cancel();
      if (window.__sgHeroClock === masterClock) {
        delete window.__sgHeroClock;
      }
    };
  }, []);

  return (
    <div className="relative">
      <div ref={clockHostRef} className="sr-only" aria-hidden="true" />

      <header className="sg-hero-nav-wrap">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-[#0D0D0C] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-[#FBF6EF]"
        >
          Skip to main content
        </a>

        <nav ref={navRef} aria-label="Primary navigation" className="sg-hero-nav">
          <Link href="/" className="sg-brand-link" aria-label="SpendGuard home">
            <img
              src="/logo-spendguard.png?v=2"
              alt="SpendGuard"
              width={874}
              height={144}
              className="sg-brand-logo"
            />
          </Link>

          <div className="sg-nav-desktop">
            {(Object.keys(NAV_MENUS) as NavMenuKey[]).map((key) => {
              const menu = NAV_MENUS[key];
              const isOpen = openMenu === key;
              return (
                <div key={key} className="relative">
                  <button
                    ref={(node) => {
                      triggerRefs.current[key] = node;
                    }}
                    type="button"
                    className="sg-nav-trigger"
                    aria-expanded={isOpen}
                    aria-controls={`nav-menu-${key}`}
                    onClick={() => setOpenMenu(isOpen ? null : key)}
                  >
                    <span>{menu.label}</span>
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 14 14"
                      fill="none"
                      aria-hidden="true"
                      className={`transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`}
                    >
                      <path
                        d="M3.25 5.25L7 9L10.75 5.25"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>

                  {isOpen && (
                    <div id={`nav-menu-${key}`} className="sg-nav-dropdown">
                      {menu.items.map((item) =>
                        item.isInternalRoute ? (
                          <Link
                            key={item.label}
                            href={item.href}
                            className="sg-nav-dropdown-link"
                            onClick={() => setOpenMenu(null)}
                          >
                            <span className="text-[15px] font-medium leading-tight">{item.label}</span>
                            <span className="text-[13px] leading-snug text-[#504E4C]">{item.detail}</span>
                          </Link>
                        ) : (
                          <a
                            key={item.label}
                            href={item.href}
                            className="sg-nav-dropdown-link"
                            onClick={() => setOpenMenu(null)}
                          >
                            <span className="text-[15px] font-medium leading-tight">{item.label}</span>
                            <span className="text-[13px] leading-snug text-[#504E4C]">{item.detail}</span>
                          </a>
                        ),
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            <Link href="/workspace" className="sg-nav-cta">
              Open Workspace
            </Link>
          </div>

          <button
            ref={mobileToggleRef}
            type="button"
            className="sg-nav-mobile-toggle sg-nav-cta"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
          >
            {mobileMenuOpen ? "Close" : "Menu"}
          </button>
        </nav>

        {mobileMenuOpen && (
          <div id="mobile-nav-drawer" className="sg-nav-mobile-drawer">
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              <li>
                <a
                  href="#firewall"
                  className="flex min-h-[44px] items-center rounded-md px-2 text-base font-medium text-[#0D0D0C] no-underline hover:bg-[#F5EFE5]"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Pre-Execution Firewall
                </a>
              </li>
              <li>
                <a
                  href="#zones"
                  className="flex min-h-[44px] items-center rounded-md px-2 text-base font-medium text-[#0D0D0C] no-underline hover:bg-[#F5EFE5]"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  3-Zone Policy Engine
                </a>
              </li>
              <li>
                <a
                  href="#accounting"
                  className="flex min-h-[44px] items-center rounded-md px-2 text-base font-medium text-[#0D0D0C] no-underline hover:bg-[#F5EFE5]"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Two-Stage General Ledger
                </a>
              </li>
              <li>
                <a
                  href="#exports"
                  className="flex min-h-[44px] items-center rounded-md px-2 text-base font-medium text-[#0D0D0C] no-underline hover:bg-[#F5EFE5]"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Master Chart of Accounts
                </a>
              </li>
              <li className="pt-2">
                <Link
                  href="/workspace"
                  className="sg-nav-cta w-full"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Open Workspace
                </Link>
              </li>
            </ul>
          </div>
        )}
      </header>

      <main id="main-content">
        <div className="sg-hero-stage">
          <div className="sg-hero-panel">
            <div className="sg-hero-bg-clip" aria-hidden="true">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  ref={(node) => {
                    layerRefs.current[idx] = node;
                  }}
                  className={`sg-hero-layer sg-hero-layer-${idx}`}
                />
              ))}
              <div className="sg-hero-grain" />
            </div>

            <div className="sg-hero-frame">
              <h1 className="sg-hero-headline">
                <span className="sr-only">Approve, verify, transact, and audit </span>
                <span className="sg-headline-line1" aria-hidden="true">
                  {HERO_SLOTS.map((slot, idx) => (
                    <span key={slot.id} className="sg-slot-item" data-slot={idx}>
                      <span
                        ref={(node) => {
                          iconRefs.current[idx] = node;
                        }}
                        className="sg-hero-icon-wrap"
                      >
                        <img
                          src={slot.iconSrc}
                          width={320}
                          height={320}
                          alt=""
                          loading="eager"
                          fetchPriority="high"
                          decoding="sync"
                          className="sg-hero-icon-img"
                        />
                        <span className={`sg-hero-icon-tint ${slot.tintClass}`} />
                      </span>
                      <span
                        ref={(node) => {
                          wordRefs.current[idx] = node;
                        }}
                        className="sg-slot-word"
                      >
                        {slot.word}
                      </span>
                    </span>
                  ))}
                </span>
                <span className="sg-headline-line2">by your rules</span>
              </h1>

              <div className="sg-hero-row">
                <div className="sg-hero-actions">
                  <Link ref={primaryCtaRef} href="/workspace" className="sg-hero-btn">
                    <svg width="19" height="19" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path
                        d="M10 2.5L16.5 5.25V9.85C16.5 13.7 13.75 16.95 10 18C6.25 16.95 3.5 13.7 3.5 9.85V5.25L10 2.5Z"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M7.25 10.1L9.15 12L12.9 8.25"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span>Open Workspace</span>
                  </Link>

                  <a href="#firewall" className="sg-hero-btn">
                    <svg width="19" height="19" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path
                        d="M4 6.5H16M4 10H16M4 13.5H11.5"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                      <circle cx="14.5" cy="13.5" r="2" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                    <span>Inspect Firewall</span>
                  </a>
                </div>

                <p className="sg-hero-caption">
                  SpendGuard is a pre-execution firewall, smart-wallet policy guard,
                  <br className="hidden lg:inline" /> and double-entry accounting layer for AI agents on Solana.
                </p>
              </div>
            </div>

            <div className="sg-notch-wrap" aria-hidden="true">
              <svg className="sg-notch-svg" viewBox="0 0 1440 62" preserveAspectRatio="none">
                <path
                  d="M0 62 H1062 C1092 62 1098 54 1116 34 C1138 9 1146 1 1178 1 H1440 V62 Z"
                  fill="#FBF6EF"
                />
              </svg>
            </div>
          </div>

          <section className="sg-stats-strip" aria-label="Core SpendGuard controls">
            <div className="sg-stats-frame">
              <p className="sg-stats-lead">
                Autonomous agents
                <br />
                need real guardrails
              </p>

              <ul className="sg-stats-list">
                {HERO_STATS.map((stat) => (
                  <li key={stat.label}>
                    <span className="sg-stat-value">{stat.value}</span>
                    <span className="sg-stat-label">{stat.label}</span>
                  </li>
                ))}
              </ul>

              <svg
                className="sg-sprout-svg"
                viewBox="0 0 48 56"
                fill="none"
                aria-hidden="true"
                data-reduced="false"
              >
                <path d="M24 48V24" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                <path
                  d="M24 28C24 18 15 12 7 14C7 23 14 29 24 28Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <path
                  d="M24 23C24 13 33 7 41 9C41 18 34 24 24 23Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <path d="M11 49H37" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </div>
          </section>
        </div>

        {children}
      </main>
    </div>
  );
}
