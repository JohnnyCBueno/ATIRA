# ATIRA Design System — Atmosphere × Data (Opal × Bevel)

> **Design North Star:** A deliberate fusion of **Atmosphere** (*Opal*: living dark/luminous space, physical glass materiality, slow grounded motion, one signature 3D object owned everywhere) and **Data** (*Bevel*: one hero number per card, strict semantic color discipline, watch-dial gauges, scrubbable precision curves, plain-English coaching paired with every score).

---

## 1. Anti-Patterns (Strictly Banned in ATIRA)
- **Zero generic "vibe-coded" tropes:** No random purple/blue gradient banners, no cute emojis in UI chrome, no 3-column generic stat boxes with equal visual weight, no flat opaque rectangles stacked with heavy borders.
- **Zero competing numbers:** Every card has **ONE** hero figure (or instrument) + **ONE** calm plain-English takeaway line. Secondary metadata stays whisper-quiet.
- **Zero decorative color:** Every hue in the UI maps strictly to a semantic domain or physiological state.

---

## 2. Physical Materiality (Dual Atmospheric Modes)

ATIRA ships with two equally crafted physical worlds — never a lazy color inversion:

### A. Obsidian Glass (Dark Mode — Default)
- **World Canvas:** Deep volcanic obsidian (`#05070B`) with a slow-breathing 60fps ambient light mesh behind the glass (`radial` aurora clouds in deep emerald, nocturnal indigo, and warm bio-amber at 6–14% luminance).
- **Glass Surfaces:** Translucent smoked glass (`rgba(16, 22, 31, 0.62)`) with `backdrop-filter: blur(28px) saturate(165%)`, a crisp **directional top-edge specular bevel** (`rgba(255, 255, 255, 0.14)` top border, `rgba(255, 255, 255, 0.05)` perimeter), subtle inner top sheen (`inset 0 1px 0 rgba(255,255,255,0.10)`), and deep ambient drop shadows (`0 20px 50px rgba(0, 0, 0, 0.45)`).
- **Interactive Hover / Pointer Response:** A gentle specular radial glow follows the pointer across glass surfaces; presses settle smoothly (`scale: 0.992`).

### B. Alabaster Ceramic (Light Mode)
- **World Canvas:** Warm sunlit alabaster (`#F3EFE7`) with soft drifting pearlescent & warm-sage ambient light clouds behind the layout.
- **Ceramic Glass Surfaces:** Frosted pearl ceramic (`rgba(255, 255, 255, 0.72)`) with `backdrop-filter: blur(24px) saturate(140%)`, crisp bright top rim (`rgba(255, 255, 255, 0.95)`), whisper-thin warm stone perimeter (`rgba(21, 32, 29, 0.08)`), and realistic soft studio contact shadows (`0 12px 32px rgba(24, 34, 30, 0.07)`).

---

## 3. Strict Semantic Color Discipline

| Domain / Meaning | Obsidian Dark | Alabaster Light | Strict Usage |
|---|---|---|---|
| **Movement / Places / Restorative** | `#3AE0AE` (Luminous Jade) | `#0F7661` (Deep Botanical) | Map trails, place auras, optimal recovery, confirmed patterns |
| **Body / Exertion / Elevated HR** | `#FF735A` (Bio-Coral) | `#D9563B` (Terracotta Coral) | Heart-rate peaks, workouts, exertion zones, HR spikes |
| **Digital Attention / Clarity** | `#5BB6FF` (Electric Ice) | `#2364AA` (Cobalt Ink) | Focus rings, screen-time curves, active hands-on attention |
| **Sleep / Nocturnal Recovery** | `#8D86FF` (Twilight Violet) | `#5349B8` (Deep Indigo) | Sleep hypnogram, Deep/REM stages, evening wind-down |
| **Drift / Caution / Review** | `#F6B756` (Warm Amber) | `#B9781A` (Ochre Amber) | Recording review flags, high drift, caution states |

---

## 4. Signature 3D Object — The ATIRA Living Prism (`LivingPrismOrb`)
Every iconic Atmospheric app owns **one unforgettable physical object** (Opal’s gem). ATIRA’s signature object is the **Living Prism**:
- A 3D-lit translucent glass sphere rendered on high-DPI Canvas (`devicePixelRatio` scaled) containing four gently orbiting internal light filaments representing your day’s observed pillars (Places, Body, Attention, Sleep).
- Real Fresnel glass rim lighting, caustic specular highlights, subtle depth-of-field inner core, and smooth pointer-reactive 3D parallax tilt.
- Breathes at a calm 6-second physiological coherence rhythm (~0.16 Hz) — physically grounding the user the instant they open ATIRA.

---

## 5. Typography & Spacing Scale
- **Font Family:** System geometric sans (`Inter`, `-apple-system`, `SF Pro Display`, `Segoe UI`), with strict `font-variant-numeric: tabular-nums` on every metric, timestamp, BPM, duration, and rolling score.
- **Hierarchy:**
  - *Hero Figure:* `38–48px`, weight `700`, letter-spacing `-1.4px`
  - *Screen Title:* `30px`, weight `700`, letter-spacing `-0.9px`
  - *Card Hero Metric:* `26–32px`, weight `700`, letter-spacing `-0.8px`
  - *Plain-English Coaching Line:* `13px`, weight `500`, soft ink, max 1–2 concise lines
  - *Micro-Kicker:* `10px`, weight `800`, uppercase, letter-spacing `1.3px`
- **Spacing Grid:** Strict 8px rhythm (`8 / 12 / 16 / 20 / 24 / 32px`), generous breathing room between major bands.
- **Corner Radius Hierarchy:** Outer hero cards `24px`, standard glass cards `20px`, inner inset wells `14px`, pills `999px`.

---

## 6. Motion & Edge States
- **Settling Physics:** Physically damped spring / cubic-out easing (`320–500ms`), never linear robotic snaps.
- **Sliding Segmented Pills:** Active tab/overlay capsules glide smoothly across tracks rather than blinking on/off.
- **Rolling Scores:** Hero metrics roll smoothly into value on mount or day switch.
- **Serene Edge States:** Unconnected sources (e.g. awaiting iPhone HealthKit or Location) never look broken — they display soft atmospheric ghost previews with calm 1-line invitation copy.
