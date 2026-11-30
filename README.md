# Rock & Roll Schedule

**Venue staffing for live music, built by the person who works the shows.**

Rock & Roll Schedule is a multi-venue web app that turns a month of shows into a fully staffed calendar: sound engineers, bartenders, door staff and security. It runs in production at a working live music venue, handling monthly scheduling, shift claims, and day-of reminder emails.

> This is a public portfolio copy. All venues, staff, bands and emails in the code, seed data and screenshots are fictional. The production deployment, its data and its credentials are not part of this repository.

![Monthly staffing overview](docs/screenshots/schedule-month.png)

---

## The problem

I'm an audio engineer. At a busy independent venue, staffing ran on group texts, a shared spreadsheet and memory:

- Every month someone hand-builds a schedule for 20+ shows across four roles.
- Open shifts sat unfilled until the week of the show, and nobody could see the gaps at a glance.
- Regulars worked the same nights every week, but someone still re-entered them by hand each month.
- Staff found out about shifts late, missed changes, and had no single place to see their own nights.
- Bands asked the same load-in, parking and green room questions before every show.

General-purpose scheduling tools didn't fit. They think in hourly retail shifts, not in shows with a lineup, a curfew and a sound engineer who needs to know the setup.

## The solution

One place where a manager plans the month, and every staff member and band gets what they need from it.

| For managers | For staff | For artists |
| --- | --- | --- |
| Month and week planners that surface which roles are short and which shows are at risk | A phone-first "My Shifts" page with their nights and open shifts to claim | A shareable event brief with set times, load-in, parking, green room and a contact |
| Recurring shifts that auto-fill regulars onto future shows | Email assignments and day-of reminders | A general venue brief link that isn't tied to one show |
| Copy last week, bulk assign, and "who's missing" views | Coverage requests when they can't make a shift | Add-to-calendar links |
| Google Calendar import with review-first change detection | Magic-link sign-in, no password juggling | |
| CSV exports (e.g. a monthly sound-engineer calendar) | | |

## Screenshots

All captured from a local instance running the included demo seed.

| | |
| --- | --- |
| ![Week planner](docs/screenshots/schedule-week.png) **Week planner.** Each show's roles, who's on, and one-click assign. | ![Recurring shifts](docs/screenshots/recurring-shifts.png) **Recurring shifts.** Regulars by weekday, auto-applied to future shows. |
| ![Staff workspace](docs/screenshots/staff.png) **Staff.** Roles, access, recurring shifts and upcoming assignments per person. | ![Event brief](docs/screenshots/event-brief.png) **Event brief.** A public, tokenized page a band can open without an account. |
| <img src="docs/screenshots/my-shifts.png" width="300" alt="Staff mobile view"> **My Shifts (mobile).** What a staff member sees on their phone. | ![Landing page](docs/screenshots/landing.png) **Landing page.** Self-serve signup with a 30-day trial. |

## Main features

- **Staffing planner.** Month and week views, fill-rate progress, "roles that need the most help", and a celebration state when a month is fully locked in.
- **Recurring shifts.** Weekday rules for bar, door and security that fill future shows, with pause/resume for time off. Sound stays per-show on purpose.
- **Regulars-first assignment.** The picker ranks people who usually work that night. "Apply regulars" and "Copy last week" fill a week in one click.
- **Self-service for staff.** Claim open shifts, request coverage, volunteer for someone else's shift, and see everything on mobile.
- **Notifications.** Assignment emails, batched schedule sends, and a background worker for day-of reminders. Failed sends stay queued and retry.
- **Google Calendar sync.** OAuth import on a rolling horizon, automatic classification of non-show entries, and a review queue for changes. Nothing is changed or deleted without a manager's approval.
- **Artist memory and briefs.** Per-artist notes and setups that carry across bookings. Public event and venue briefs use unguessable tokens.
- **Multi-venue SaaS.** Self-serve signup, a trial, and Stripe billing. Each venue's data is isolated, with a cross-tenant probe script to prove it (`scripts/isolation-check.mjs`).
- **Admin console** for managing venues across the platform.

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 14 (App Router), React 18, TypeScript |
| Database | PostgreSQL via `pg` with plain SQL, no ORM. Idempotent migrations in `scripts/migrate.js` |
| Auth | Custom cookie sessions with HMAC-signed access tokens, hashed refresh tokens and 30-day sliding sessions. bcrypt passwords and magic links |
| Email | Resend |
| Payments | Stripe Checkout and webhooks |
| Integrations | Google Calendar API (OAuth 2.0, encrypted token storage) |
| Testing | Vitest unit tests, plus a cross-tenant isolation probe |
| Deploy | Docker (Next.js standalone output) on Railway |

About 29k lines of TypeScript, ~70 API routes, and ~350 commits since March 2026.

## My role

**Product Owner, Designer, and Technical Producer**

As an audio engineer, I identified the operational problem firsthand and led the development of a solution using AI coding assistants (Claude Code and OpenAI Codex). I defined the product requirements, designed the user experience, directed implementation, tested functionality, and managed production releases.

- **Product owner: defined the requirements.** I drew on day-to-day venue operations to decide which roles matter, why sound stays per-show while bar and door recur weekly, and what a band actually needs before load-in. I wrote the specs and acceptance criteria for each phase.
- **Designer: shaped the user experience.** I designed the manager planner, the phone-first staff view and the public event briefs around how people actually work a show night, and kept a written set of design principles to hold the product consistent.
- **Technical producer: directed implementation.** I broke the work into phases, directed the AI assistants and reviewed every change. Written coding rules (no schema, auth or production-config changes without sign-off) kept AI-generated work small and reviewable.
- **Tested the functionality.** I verified each feature against real venue scenarios before release, backed by typecheck, unit tests, a production build gate and a cross-tenant isolation probe.
- **Managed production releases.** I handled deploys and post-release health checks, onboarded real staff, handled a DNS and email-domain migration when a hosting plan lapsed, and turned feedback from the floor into the next release.

The takeaway: domain expertise plus clear direction and tight review loops let one person ship and run a real multi-tenant product.

## Run it locally

Requirements: Node 20+ and PostgreSQL.

```bash
npm install
cp .env.example .env.local          # defaults are fine for local demo use
createdb rrs_demo
export DATABASE_URL=postgres://localhost/rrs_demo
npm run db:seed                     # migrate + fictional demo venue
npm run dev
```

Open http://localhost:3000/login:

- **Manager:** venue slug `velvet-hollow`
- **Staff:** `riley.park@example.com`
- **Password** for both: `demo-password`, or whatever you set in `DEMO_PASSWORD` before seeding

Email, Stripe and Google Calendar stay off until their keys are set in `.env.local` (see `.env.example`). The app runs fully without them.

```bash
npm run typecheck && npm test && npm run build
```

## Project structure

```
src/app/            Pages and API route handlers (App Router)
src/lib/            Auth, sessions, email, Google sync, staffing logic
src/components/     Shared UI (toasts, confirm dialog, staff forms)
scripts/            Migrations, demo seed, isolation probe
docs/               Architecture notes, design principles, screenshots
```

More detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Security notes

- No secrets live in this repository. Every credential is read from environment variables, and `.env.example` holds placeholders only.
- `SESSION_SECRET` and `PASSWORD_SALT` have fallbacks for local development only. With `NODE_ENV=production` the app throws if they are missing instead of using a default.
- API routes scope their queries to the signed-in venue, and the isolation probe checks that cross-tenant reads and writes are rejected.

## License

Shared for portfolio review. All rights reserved unless a license file is added.
