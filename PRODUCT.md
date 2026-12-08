# Product

> Written from the owner's brief in the project thread (Dec 2026). Lines marked *(inferred)* were not confirmed in an interview and should be checked.

## Platform

web

## Stack

React 18 + Vite 5, framer-motion, lenis, three.js (landing only), recharts available; FastAPI backend with MongoDB (mongomock fallback) and JWT auth.

## Users

- **Candidates** preparing for technical job interviews: students and early-career engineers practising aptitude, role MCQs, open answers, voice and coding rounds.
- **Admins** who run the platform: they watch usage and drop-off, manage users and the question bank, monitor coding runs and AI health, and tune timers and thresholds.

## Product Purpose

An AI mock-interview platform. A candidate uploads a resume, sits a timed multi-round interview (aptitude, role MCQ, adaptive follow-ups, voice, coding), and gets scored feedback plus a study roadmap.

## Positioning

Feels like a precision instrument, not a quiz app: the landing page is built around a chronograph that assembles on scroll. Black and silver throughout.

## Operating Context

Candidates check their dashboard between practice sessions, usually on a laptop at a desk, sometimes on a phone. Admins work on a laptop and scan numbers quickly. *(inferred)*

## Capabilities and Constraints

- Role comes from the user record (`role: "admin"`) or the `ADMIN_EMAILS` env list.
- Interview timers, Monaco editor, recording and the interview flow must not be disturbed by visual work.
- Animations must hold the display's refresh rate (120Hz screens included).

## Brand Commitments

- Monochrome silver on true black. Green and coral only as state colours (pass/fail, up/down).
- Geist for UI, JetBrains Mono for code and tabular measurement only.
- Dashboard style reference: the owner's Instagram reel of a framed dark analytics dashboard (pill icon sidebar, greeting header, KPI cards with delta chips, bar chart with a hatched highlight bar, donut, segmented bars).

## Evidence on Hand

- Reference reel frames (captured during the dashboard round).
- Real platform data via `/api/dashboard/insights` and `/api/admin/*`.

## Product Principles

1. Every number links to what it is made of (a history row opens its results, a weak topic starts practice).
2. Scanability first on dashboards: restrained motion, short transitions, data never moves for decoration.
3. Real states: empty, loading, error and suspended accounts are designed, not defaulted.

## Accessibility & Inclusion

- Respect `prefers-reduced-motion` and the in-app motion toggle.
- Body text contrast at least 4.5:1 on black; charts carry text values, not colour alone.
- Full keyboard access with visible focus.
