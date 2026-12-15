---
name: "hemoLink Design System"
description: "Clinical-precision crimson and soft rose design system for the hemoLink centralized blood donation and emergency response platform."
---

## Overview

hemoLink is a centralized healthcare startup platform connecting blood donors, hospitals, blood banks, and patients in urgent need. The visual language balances clinical trust and life-saving urgency with human warmth: deep crimson red (`#93000B` / `#B91C1C`), crisp white cards, and soft rose-pink surfaces (`#FFF8F7` / `#FFF0EE`).

The aesthetic blends **Modern Clinical Minimalism** with subtle **Glassmorphism** on floating navigation bars, hero overlays, and modal sheets. Generous whitespace, tabular numerals for live blood inventory counts, and clear semantic status indicators (green for available, orange for low stock, crimson for critical shortage) ensure rapid scannability during emergencies. Both **Light** and **Dark** modes are first-class citizens.

## Colors

Deep crimson anchors all primary actions and emergency SOS triggers, while soft rose-tinted neutrals keep surfaces calm and approachable rather than sterile. Semantic status hues are strictly reserved for inventory availability and clinical states.

```yaml
colors:
  success: "#15803D"
  on-success: "#FFFFFF"
  warning: "#C2410C"
  on-warning: "#FFFFFF"
  critical: "#B91C1C"
  on-critical: "#FFFFFF"
  rose-tint: "#FFE9E6"
  light:
    primary: "#93000B"
    on-primary: "#FFFFFF"
    primary-container: "#B91C1C"
    on-primary-container: "#FFFFFF"
    secondary: "#9F3F37"
    on-secondary: "#FFFFFF"
    secondary-container: "#FFDAD6"
    on-secondary-container: "#410002"
    tertiary: "#00497F"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#D2E4FF"
    on-tertiary-container: "#001C37"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#410002"
    background: "#FFF8F7"
    on-background: "#271816"
    surface: "#FFF8F7"
    surface-dim: "#F1D3D0"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#FFF0EE"
    surface-container: "#FFE9E6"
    surface-container-high: "#FFE2DE"
    surface-container-highest: "#F9DCD8"
    on-surface: "#271816"
    surface-variant: "#FFDAD6"
    on-surface-variant: "#5B403D"
    outline: "#8F6F6C"
    outline-variant: "#E4BEB9"
    inverse-surface: "#3E2C2A"
    inverse-on-surface: "#FFEDEA"
    inverse-primary: "#FFB4AB"
  dark:
    primary: "#FFB4AB"
    on-primary: "#690005"
    primary-container: "#B91C1C"
    on-primary-container: "#FFFFFF"
    secondary: "#FFB4AB"
    on-secondary: "#61110F"
    secondary-container: "#802822"
    on-secondary-container: "#FFDAD6"
    tertiary: "#A0CAFF"
    on-tertiary: "#003259"
    tertiary-container: "#0061A6"
    on-tertiary-container: "#D2E4FF"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#1E100E"
    on-background: "#F9DCD8"
    surface: "#1E100E"
    surface-dim: "#180A09"
    surface-bright: "#473532"
    surface-container-lowest: "#180A09"
    surface-container-low: "#271816"
    surface-container: "#2C1C1A"
    surface-container-high: "#372624"
    surface-container-highest: "#43302E"
    on-surface: "#F9DCD8"
    surface-variant: "#5B403D"
    on-surface-variant: "#E4BEB9"
    outline: "#AB8985"
    outline-variant: "#5B403D"
    inverse-surface: "#F9DCD8"
    inverse-on-surface: "#3E2C2A"
    inverse-primary: "#B91C1C"
```

## Typography

**Alata** brings geometric clarity and authority to headlines and blood group badges, paired with **Instrument Sans** for crisp, high-legibility body copy and **Spline Sans Mono** for tabular blood unit counts, PIN codes, and donor IDs.

```yaml
typography:
  display-lg:
    fontFamily: "Alata"
    fontSize: 48px
    fontWeight: 400
    lineHeight: 56px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Alata"
    fontSize: 32px
    fontWeight: 400
    lineHeight: 40px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Alata"
    fontSize: 32px
    fontWeight: 400
    lineHeight: 40px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Alata"
    fontSize: 24px
    fontWeight: 400
    lineHeight: 32px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Instrument Sans"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0.1px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop views use a 12-column max-width container (`1280px`) with `24px` gutters and `32px` page margins. Dashboards use a collapsible `256px` left sidebar and fluid main content grid. Mobile viewports (`390px`) collapse multi-column grids to single-column stacks with `16px` page margins and drawer navigation.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 64px
  page-margin: 24px
```

## Elevation & Depth

Cards sit on `surface-container-lowest` (`#FFFFFF` in light mode, `#180A09` in dark mode) with subtle `1px` `outline-variant` borders and soft crimson-tinted ambient shadows (`0 8px 30px rgba(147, 0, 11, 0.06)`). Sticky headers and floating overlays use frosted glassmorphism (`backdrop-blur-md` with 85% surface opacity).

## Shapes

Generous, friendly rounded corners reinforce healthcare warmth while keeping data tables and form controls crisp.

```yaml
rounded:
  sm: 6px
  DEFAULT: 10px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is purposeful and calm: hover lifts and button presses respond in `150ms`, while modals and drawers enter in `250ms` with ease-out deceleration. Only subtle blood-drop and heartbeat indicators animate gently, respecting `prefers-reduced-motion`.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 250ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Calm, urgent when needed, empathetic, and medically responsible. Never sensationalist or alarmist.
- **Capitalisation:** Sentence case for headings and body copy; concise verb-first labels for actions (`Find Blood Now`, `Become a Donor`, `Send Request`).
- **Clinical honesty:** Never fabricate donor counts, hospital partnerships, or inventory units. Show clear empty states ("Connect backend to view live units") and include a medical disclaimer on blood compatibility information.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
