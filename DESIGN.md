# Boomerang · Landing page

A single-screen marketing page for Boomerang, a conversational AI platform for regulated financial institutions. The reading order is brand → promise → borrower-lifecycle summary → demo CTA → product capabilities.

## Visual system

| Role | Value |
| --- | --- |
| Canvas | Pure white `#FFFFFF` |
| Type and chrome | `#191919`; supporting text at 70%, micro-label at 50% |
| Feature rows | `#F4F3F3`, hover `#EAEAEA` |
| Information panel | White at 90%, small backdrop blur, gray-200 hairlines, no bottom border or radius |
| Display | P22 Mackinac W01 Book, Georgia, serif |
| UI | Inter (300, 400, 500, 600), sans-serif |
| Symbols | Supplied 24px Boomerang SVG; Lucide `ArrowRight` only |

Both font stylesheet URLs are declared in `index.html`. Font stacks and neutral color tokens are defined in `src/styles.css`. The Mackinac CDN returned HTTP 403 during local verification; the page uses Georgia when that stylesheet is unavailable.

## Composition

- **Navigation:** Fixed and transparent. Brand left, four links centered from `md`, dark demo CTA right. No borders or backdrop treatment.
- **Hero:** Centered, two-line `Build lasting / relationships.` headline; sizes 36, 48, 72 and 96px across the base, `sm`, `md` and `lg` breakpoints. Supporting copy stays in a narrow centered column. The background sits behind all content, scaled 1.15× from the top.
- **Bottom panel:** Centered in a `max-w-5xl` wrapper and flush with the bottom edge. The intro is two columns from `md`; the three features become columns at `sm`. The panel and CTA never overlap: compact-height layouts reduce vertical spacing, and unusually short viewports can scroll rather than clip content.
- **States:** Link and CTA color transitions run for 200ms. Feature backgrounds and arrows transition for 200ms; arrows move 2px to the right. Keyboard focus has a visible outline. There are no entrance animations.

## Background playback

`src/BoomerangVideoBg.tsx` plays the supplied muted, inline CloudFront MP4 once with anonymous CORS. The live video is visible while `requestVideoFrameCallback` (or `requestAnimationFrame`) captures distinct timestamps into offscreen canvases. Frame width is capped at 960px, with proportional height. When playback ends, the display canvas takes over at the final frame, reverses, then advances again with a 30fps clock and no duplicated endpoint frames. Capture and playback callbacks are canceled on teardown. Video and canvas share `object-cover object-top`; if autoplay is blocked or capture is unavailable, the component leaves the live video element visible instead of swapping to a blank canvas.

## Running and wiring

```sh
npm install
npm run dev
npm run build
```

Both CTAs use `VITE_DEMO_URL` when set (see `.env.example`); otherwise they open a booking-unavailable dialog. `#product` and `#solutions` target the visible information panel. `#pricing` and `#company` retain the specified links but have no corresponding content in the single-screen brief. Feature links target their visible rows; no separate detail pages are implied.
