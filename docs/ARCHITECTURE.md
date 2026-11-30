# Rock and Roll Schedule Architecture

Last reviewed: 2026-07-01

This document describes the architecture that exists in the current Rock and Roll Schedule codebase. It is intended to help a new engineer or future Codex session understand the system quickly without guessing.

## Product Overview

Rock and Roll Schedule is a venue scheduling and event operations platform for live events. It helps venue managers import or create events, decide which events need staffing, assign staff, collect availability, send staff emails, manage event briefs, and preserve reusable band/artist memory.

Primary users:

- Venue managers and admins
- Sound engineers
- Bar, door, and security staff
- Future production/operations users

Core workflows:

- Import or create events
- Mark which roles each event needs
- Assign staff to event roles
- Send assignment and reminder emails
- Let staff view assigned shifts and open shifts
- Let staff submit availability or request coverage
- Create and share event briefs
- Store reusable Artist Memory
- Review reminder queue and staffing activity

## System Architecture

### Frontend

The app uses Next.js 14 App Router with React.

Important UI areas:

- `src/app/events/page.tsx` - admin event operations workspace
- `src/app/schedule/page.tsx` - admin scheduling and staffing execution
- `src/app/standing-assignments/page.tsx` - recurring Bar/Door/Security staffing matrix
- `src/app/staff/page.tsx` - staff management
- `src/app/artist-memory/page.tsx` - artist memory library route
- `src/app/band-notes/page.tsx` - legacy compatibility export for the same artist memory workspace
- `src/app/my-shifts/page.tsx` - staff dashboard
- `src/app/settings/page.tsx` - venue settings
- `src/app/brief/[token]/page.tsx` - public event brief view
- `src/app/calendar/add/page.tsx` - add-to-calendar flow

The admin experience has been moving toward an app-shell pattern with persistent navigation, context lists, and workspaces.

### Backend

Backend logic is implemented with Next.js route handlers under `src/app/api`.

Major API groups include:

- `src/app/api/events/*`
- `src/app/api/assign-staff/*`
- `src/app/api/staff/*`
- `src/app/api/integrations/google/*`
- `src/app/api/reminders/*`
- `src/app/api/shift-requests/*`
- `src/app/api/coverage-requests/*`
- `src/app/api/event-workspace/*`
- `src/app/api/standing-assignments/*`

Shared backend helpers live in `src/lib`.

Important helpers:

- `src/lib/db.ts` - PostgreSQL connection pool
- `src/lib/auth.ts` - venue/admin access sessions and manager token helpers
- `src/lib/persistentSessions.ts` - database-backed refresh session helper
- `src/lib/sessionSecrets.ts` - password hashing and auth secrets
- `src/lib/staffInvite.ts` - staff invite, magic-link, and staff session helpers
- `src/lib/email.ts` - Resend email sending and templates
- `src/lib/googleCalendar.ts` - Google OAuth and Calendar import helpers
- `src/lib/googleChangeScanner.ts` - shared manual/automatic Google change detection
- `src/lib/googleChangeWorker.ts` - internal scheduled Google change worker
- `src/lib/reminders.ts` - reminder sending logic
- `src/lib/reminderWorker.ts` - in-process reminder worker
- `src/lib/eventWorkspace.ts` - activity, notes, announcements, and updates helpers
- `src/lib/eventStaffing.ts` - staffing role constants and normalization
- `src/lib/roles.ts` - client-safe staffing role constants and active-role filtering
- `src/lib/roleConfig.ts` - server-side active role lookup from venue settings
- `src/lib/standingAssignments.ts` - recurring staffing rule creation, skips, and bulk application
- `src/lib/entitlements.ts` - full-product entitlement compatibility helper
- `src/lib/appUrl.ts` - public app URL helpers
- `src/lib/secureTokens.ts` - token encryption/decryption helpers

### Database

The app uses PostgreSQL through the `pg` package.

Schema setup and incremental table changes currently live in:

- `scripts/migrate.js`

There is no ORM in the current codebase. Route handlers and library helpers use SQL directly.

The `auth_sessions` table powers 30-day sliding login persistence for venue/admin and staff users. It stores hashes of opaque refresh tokens rather than raw refresh tokens.

### Authentication

Authentication is custom and cookie-based.

Important files:

- `src/lib/auth.ts`
- `src/lib/persistentSessions.ts`
- `src/lib/sessionSecrets.ts`
- `src/lib/staffInvite.ts`
- `src/middleware.ts`

The app uses short-lived signed HTTP-only access cookies and longer-lived HTTP-only refresh cookies:

- Venue/admin access: `rrs_session`
- Venue/admin refresh: `rrs_refresh`
- Staff access: `rrs_staff_session`
- Staff refresh: `rrs_staff_refresh`

Refresh sessions are stored in the `auth_sessions` table with actor type, actor id, venue id, hashed token, expiration, last-used, and revoked timestamps. Access cookies expire quickly, while refresh cookies use a 30-day sliding expiration. When a route receives an expired or missing access cookie but a valid refresh cookie, the server renews the access cookie and extends the refresh session. Logout revokes the refresh session row and clears cookies.

Middleware remains intentionally lightweight: it checks for the presence of the relevant access or refresh cookie and leaves real validation to route handlers and auth helpers. This avoids moving database-backed auth into Next middleware.

Password hashing uses SHA-256 over the passcode plus `PASSWORD_SALT`.

Session tokens are HMAC-signed using `SESSION_SECRET`.

Supported auth/session flows currently include:

- Venue/admin login
- Staff login
- Staff magic-link access
- Staff invite activation
- Manager review magic tokens

Password/passcode changes revoke existing refresh sessions for the affected venue or staff member so old browsers must sign in again.

### External Integrations

Implemented integrations:

- Google Calendar read-only OAuth import
- Resend outbound email

Found foundations or placeholders:

- Trial/subscription fields and a full-product entitlement helper exist, but Stripe billing checkout is not implemented in the inspected code.
- Twilio is mentioned as future expansion in documentation, but no Twilio integration code was found.
- Analytics integration was not found.

## Core Features

### Event Management

Events are created manually, imported in bulk, or imported from Google Calendar.

Events contain scheduling information, operational defaults/overrides, staffing roles, event brief fields, prep notes, and Google import metadata.

The admin Events screen is month-focused through `month=YYYY-MM` URL state. Importing or reviewing July keeps the event list focused on July, while earlier months remain saved for operational history and reuse.

The Events list exposes staffing needs as inline on/off role chips. Managers can toggle Sound, Bar, Security, and Door directly from the month list; the existing event PATCH route persists `staffing_roles` and removes assignments or shift requests for roles that were turned off.

The Events page "Staff this event" action opens the Event Workspace "Who's Working" modal directly for the selected event. It does not navigate to Schedule; saving or canceling returns the manager to the Events list and preserves context.

Events and Assignments API reads are intentionally uncached so the Schedule page reflects role-chip changes immediately when managers switch pages or refocus the app.

Main files:

- `src/app/events/page.tsx`
- `src/app/api/events/route.ts`
- `src/app/api/events/[eventId]/*`

### Active Venue Roles

Venue-level role toggles are stored in `venues.default_shift_roles`. Despite earlier product language referencing `venue_role_config`, there is no separate role-config table in the current schema. The app treats `default_shift_roles` as the active-role source of truth.

Shared helpers:

- `src/lib/roles.ts`
  - `STAFFING_ROLE_OPTIONS`
  - `STAFFING_ROLE_VALUES`
  - `normalizeRoleList`
  - `activeRoleOptions`
  - `filterActiveRoles`
  - `isActiveRole`
- `src/lib/roleConfig.ts`
  - `getActiveRoles(venueId)`
  - `allRoleValues()`

Surfaces that render role options should filter through these helpers instead of hardcoding Sound, Bar, Door, or Security:

- Settings -> Default Shift Roles
- Events role chips and "Who's Working" modal
- Schedule role cards, focus mode rows, and Pick Someone
- Bar/Door `RoleAssignFlow`
- Sound `SoundAssignModal`
- Standing Assignments matrix
- Batch notification modal and API

Server routes also enforce active roles. Assignment, bulk assignment, shift-request, event, and standing-assignment routes reject or filter inactive roles so hidden roles do not survive through API calls.

When a role is turned off in Settings, the Settings page shows a toast confirming that the role is now off across the whole platform.

### Google Calendar Sync

Google Calendar sync uses read-only OAuth.

Implemented behavior:

- Connect Google Calendar
- Store encrypted OAuth tokens
- Select calendar
- Recover expired or revoked Google authorization from the Events Google Calendar panel
- Sync/import a chosen month/window
- Check a chosen month/window for changes to already imported Google events
- Automatically check current and next month for connected active venues
- Queue imported events for review or quick import events immediately
- Prevent duplicate imports by Google event metadata
- Queue Google cancellations, date/time changes, title changes, and description changes for manager review
- Send management a review email when automatic checks first queue new pending changes
- Let managers apply Google changes locally, apply and notify assigned staff, or ignore
- Classify imported events with lightweight heuristics

Main files:

- `src/lib/googleCalendar.ts`
- `src/lib/googleChanges.ts`
- `src/lib/googleChangeReviews.ts`
- `src/lib/googleChangeScanner.ts`
- `src/lib/googleChangeWorker.ts`
- `src/app/api/integrations/google/*`

Automatic change detection is review-first. It does not auto-delete local events, auto-apply Google changes, or notify assigned staff. Staff notification stays behind the manager-approved apply-and-notify action. The internal worker runs in the app process every six hours after startup and uses a Postgres advisory lock to avoid concurrent runs across multiple app instances. The protected `/api/integrations/google/changes/auto-check` endpoint can trigger the same scanner using `Authorization: Bearer $REMINDER_SECRET`, which leaves room for an external Railway cron later.

The Events Google Calendar panel reports two separate freshness signals. `last_synced_at` is derived from imported Google event rows and means "Last event import." `google_calendar_connections.last_change_checked_at`, `last_change_check_status`, and `last_change_check_message` are updated by manual and automatic Google change checks and drive the "Calendar status" indicator.

Google Calendar setup is separated from daily operations. First-time setup connects Google, chooses a calendar when needed, and stores `google_calendar_connections.import_mode` as either `quick` for venue-only calendars or `review` for mixed/personal calendars. If Google is connected but either the selected calendar or import mode is missing, Event Operations opens a one-time onboarding modal; after both values exist, onboarding is complete and those questions do not appear on the daily page. Settings → Calendar Integration owns ongoing configuration such as changing calendars, changing import mode, reconnecting, or disconnecting. Event Operations uses the saved preference to sync a selected month and otherwise focuses on whether Google is up to date or has review items.

### Staff Scheduling

Scheduling is based on events, required staffing roles, staff records, and assignments.

The Schedule screen also honors `month=YYYY-MM` URL state. Event handoffs from Events to Schedule carry the active month, so managers can sync a month and staff that same month without older saved events cluttering the workflow.

On a normal first load without an event handoff, the Schedule screen chooses the first upcoming event month from loaded event data. This keeps managers on the active scheduling month, while manual month navigation remains respected after the page has loaded.

When the selected role filter has no rows but the month contains other staffable events, Schedule falls back to showing all staffable roles instead of an empty page. If the month has imported events but no staffing roles enabled, Schedule shows a setup-oriented event list with links back to Event Operations so managers can turn on the needed role chips.

Supported workflows:

- Create staff profiles as inactive records
- Activate staff by explicitly chosen admin-set passcode or secure invite link
- Mark event roles needed
- Assign staff by role
- Bulk assign staff
- Send assignment emails
- Review upcoming and recently sent reminder emails
- Preview the current reminder email rendering for recently sent reminders
- Export sound CSV
- Review open and assigned shifts
- Track recent staffing activity

Main files:

- `src/app/staff/page.tsx`
- `src/app/api/staff/*`
- `src/app/api/staff-invite/route.ts`
- `src/app/schedule/page.tsx`
- `src/app/api/reminders/preview/*`
- `src/app/api/assign-staff/route.ts`
- `src/lib/eventStaffing.ts`
- `src/lib/eventWorkspace.ts`

### Standing Assignments / Recurring Staffing

Standing Assignments are an additive recurring-staffing layer for predictable weekly Bar, Door, and Security coverage. They do not replace per-event assignments; they prefill normal assignment rows when a rule matches an event.

Sound Engineers are intentionally excluded from Standing Assignments. Sound remains per-event / claim-based and should not be added to this system without a product decision.

Data model:

- Table: `standing_assignments`
- One row = one venue, one staff member, one role, one day of week
- Supported roles: `bar_staff`, `door_staff`, `security`
- Optional `shift_start_time` and `shift_end_time`
- Optional `active_from` and `active_until`
- Staff prompt state lives on `staff.skip_standing_prompt` and `staff.standing_prompted_roles`

Behavior:

- Manual event creation, reviewed Google imports, and quick Google sync call the shared standing-assignment application helper after creating an event.
- Completing the recurring setup flow calls `/api/standing-assignments/apply` immediately, so upcoming matching open roles are filled in the current session.
- If a matching staff member is unavailable for an event date, the role stays open and the event receives a skip message instead of silently assigning someone unavailable.
- Per-event assignment changes never modify the recurring rule.
- Bulk application logs one summary activity entry instead of flooding Recent Changes with one entry per event.

Primary UI:

- `src/components/RecurringSetupFlow.tsx` - shared full-screen recurring setup flow
- `src/components/RoleAssignFlow.tsx` - Bar/Door staff picker plus full-screen day/show/success assignment flow
- `src/components/SoundAssignModal.tsx` - Sound multi-show assignment flow
- `src/app/standing-assignments/page.tsx` - week matrix overview by role and day
- `src/app/staff/page.tsx` - per-staff Standing Assignments section and post-add prompt
- `src/app/schedule/page.tsx` - "Pick someone" modal nudge and post-assignment recurring prompt
- `src/app/events/page.tsx` - "Who's Working" modal post-assignment recurring prompt

API and helper files:

- `src/app/api/standing-assignments/route.ts`
- `src/app/api/standing-assignments/[id]/route.ts`
- `src/app/api/standing-assignments/apply/route.ts`
- `src/app/api/standing-assignments/matrix/route.ts`
- `src/lib/standingAssignments.ts`

The Standing Assignments matrix joins recurring rules, that week's events, existing assignments, and unavailable shift requests. It shows Bar Staff, Door Staff, and Security rows only. Cell states are normal filled, adjusted to event time, and skipped because the staff member is unavailable.

`RoleAssignFlow` is the current Bar/Door bulk assignment flow. It begins with a small staff picker modal, then closes the modal and uses full-screen screens for "When do they work?", show selection, and success. The full-screen layer includes a top-right close button that returns to the caller through `onClose`.

`SoundAssignModal` remains separate. Sound Engineers never use Standing Assignments and should not use the Bar/Door full-screen flow.

### Availability Collection

Staff can view open shifts for their role and submit availability/request shifts.

Managers can approve or decline shift requests. Approval creates an assignment and sends confirmation email.

The staff `my-shifts` view sanitizes optional imported text fields before rendering so empty or placeholder values such as `0` do not appear as event notes.

The staff dashboard is a centered staff portal with a top identity bar, greeting/venue hero, month controls, "Your Shifts", "Available Shifts", and a compact Team Schedule accordion. Assigned shift cards keep everyday actions simple: "Add to Calendar" opens Google Calendar on mobile and desktop, while exception workflows such as requesting coverage live inside the Requests drawer. Staff do not have a global Artist Memory navigation path; they only see event-specific prep notes and linked artist memory inside the relevant shift details.

On initial load, the staff dashboard chooses the active month from the loaded shift data: upcoming assigned shifts first, then upcoming available shifts for the staff member's role, then the current calendar month. This initial choice does not override manual month navigation after the page has loaded.

The staff dashboard hero status is dynamic per selected month: it shows available shift count when shifts are open, scheduled-shift copy when the staff member already has assignments and no open shifts, or "No shifts available right now" when neither exists. The Available Shifts section is hidden when there are no available shifts to request.

Main files:

- `src/app/my-shifts/page.tsx`
- `src/app/api/shift-requests/route.ts`
- `src/app/api/shift-requests/[requestId]/*`

### Event Briefs

Event briefs are external-facing operational details for bands and artist contacts. They are separate from staff scheduling emails and internal show prep.

Supported behavior:

- Brief token/link
- Public brief page
- Copy/open brief links
- Send brief email through Resend
- Event-specific operational overrides
- Artist-facing fields

Main files:

- `src/app/brief/[token]/page.tsx`
- `src/app/api/events/[eventId]/brief/*`
- `src/lib/email.ts`

### Artist Memory

Artist Memory stores reusable artist setup and history.

Supported data includes:

- Artists
- Event-artist links
- Event prep notes
- Artist notes
- Usual setup memory
- Past event context

Main files:

- `src/app/artist-memory/page.tsx`
- `src/app/band-notes/page.tsx` (legacy compatibility route)
- `src/lib/types.ts`
- `scripts/migrate.js`

### Team Communication

The Event Workspace supports lightweight event communication primitives.

Implemented tables/features include:

- Event activity
- Event notes
- Event announcements
- Role-targeted event updates

Role-targeted updates can optionally notify assigned staff for matching roles. Google Calendar change approvals reuse this staff update email path when a manager chooses to notify assigned staff.

Main files:

- `src/lib/eventWorkspace.ts`
- `src/app/api/event-workspace/*`
- `src/lib/email.ts`

### Reporting

Current reporting/export features found:

- General CSV export
- Sound schedule CSV export
- ICS export/add-to-calendar links
- Reminder queue and recent reminder activity
- Recent staffing activity

No dedicated analytics provider was found.

## Data Model

The schema is managed in `scripts/migrate.js`.

### Users

There is no single generic `users` table in the inspected schema. User-like records are represented by role-specific tables:

- `venues` for venue/admin accounts
- `staff` for staff users

### Organizations / Venues

Table: `venues`

Important fields include:

- `id`
- `name`
- `slug`
- `password_hash`
- `contact_email`
- `status`
- `plan`
- `stripe_customer_id`
- email notification settings
- default shift roles
- branding fields
- venue operations fields

Venue operations fields include address, map URL, parking, load-in notes, Wi-Fi, green room, venue contact, and accessibility notes.

### Events

Table: `events`

Important fields include:

- `id`
- `venue_id`
- `name`
- `date`
- `time`
- `notes`
- operational override fields
- `brief_token`
- brief recipient and band contact fields
- event schedule and public description
- ticket and hospitality fields
- Google Calendar source fields
- staffing roles
- prep notes and confidence fields

### Assignments

Table: `assignments`

Important fields include:

- `id`
- `event_id`
- `staff_id`
- `venue_id`
- `role`
- `notification_sent`
- `reminder_sent_at`
- timestamps

Constraints found:

- Unique assignment per `event_id + role`
- Unique staff/event/role index when `staff_id` is not null

Standing-assignment auto-fills create normal assignment rows and inherit these constraints.

### Standing Assignments

Table: `standing_assignments`

Important fields include:

- `id`
- `venue_id`
- `staff_id`
- `role`
- `day_of_week`
- `shift_start_time`
- `shift_end_time`
- `active_from`
- `active_until`
- `created_by`
- `created_at`

Rules are intentionally one staff member, one role, one day. Multi-day UI selection creates multiple rows.

### Availability / Requests

Table: `shift_requests`

Important fields include:

- `shift_id`
- `staff_id`
- `status`
- `created_at`
- `updated_at`

Coverage workflow tables:

- `coverage_requests`
- `coverage_volunteers`

### Artist Memories

Tables:

- `artists`
- `event_artists`
- `event_prep_notes`
- `artist_notes`

These support reusable artist memory, event-level prep notes, and artist/event relationships.

### Event Briefs

Event brief data currently lives mostly on `events`, including:

- brief token
- brief recipient email
- band contact email
- event schedule
- public description
- ticket details
- hospitality notes
- venue rules
- operational overrides


### Relationships

```mermaid
erDiagram
  VENUES ||--o{ EVENTS : owns
  VENUES ||--o{ STAFF : has
  VENUES ||--o{ STANDING_ASSIGNMENTS : has
  EVENTS ||--o{ ASSIGNMENTS : has
  STAFF ||--o{ ASSIGNMENTS : receives
  STAFF ||--o{ STANDING_ASSIGNMENTS : has
  STAFF ||--o{ SHIFT_REQUESTS : submits
  EVENTS ||--o{ SHIFT_REQUESTS : receives
  EVENTS ||--o{ COVERAGE_REQUESTS : has
  COVERAGE_REQUESTS ||--o{ COVERAGE_VOLUNTEERS : has
  STAFF ||--o{ COVERAGE_VOLUNTEERS : volunteers
  EVENTS ||--o{ EVENT_ACTIVITY : logs
  EVENTS ||--o{ EVENT_NOTES : has
  EVENTS ||--o{ EVENT_ANNOUNCEMENTS : has
  EVENTS ||--o{ EVENT_UPDATES : has
  EVENTS ||--o{ EVENT_ARTISTS : links
  ARTISTS ||--o{ EVENT_ARTISTS : links
  ARTISTS ||--o{ ARTIST_NOTES : has
  EVENTS ||--o{ EVENT_PREP_NOTES : has
```

## Integrations

### Google Calendar

Status: implemented.

Direction: one-way import from Google Calendar into Rock and Roll Schedule.

OAuth scope:

- `https://www.googleapis.com/auth/calendar.readonly`

Main behavior:

- OAuth connect/callback
- Calendar list fetch
- Calendar selection
- Event import for selected window/month
- Duplicate prevention using Google event metadata
- Lightweight imported-event classification

Tokens are encrypted before storage using `src/lib/secureTokens.ts`.

Environment variables:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_TOKEN_SECRET`

### Twilio

Status: not implemented in inspected code.

Twilio is mentioned in README as future expansion only.

### Stripe

Status: billing integration not implemented in inspected code.

Found foundations:

- `venues.plan`
- `venues.stripe_customer_id`
- `venues.trial_started_at`
- `venues.trial_ends_at`
- `venues.subscription_status`
- `venues.subscribed_at`
- `src/lib/entitlements.ts`

The current product model is one full-access product: 30-day trial, then $99/month. No Stripe SDK, webhook route, checkout route, or billing enforcement flow was found.

### Email Provider

Status: implemented with Resend.

Main file:

- `src/lib/email.ts`

Supported email categories include:

- Assignment email
- Bulk assignment email
- Shift reminder email
- Coverage request email
- Coverage resolved email
- Shift confirmed email
- Event brief email
- Role-targeted event update email

Environment variables:

- `RESEND_API_KEY`
- `RESEND_FROM`

### Analytics

Status: no analytics integration was found in the inspected codebase.

## Environment Variables

Variables found in code, docs, Docker, or scripts:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. Required for database access. |
| `RESEND_API_KEY` | Resend API key for outbound email. |
| `RESEND_FROM` | Sender identity for Resend emails. Defaults to a Resend onboarding address if unset. |
| `REMINDER_SECRET` | Secret used for reminder API calls. |
| `SESSION_SECRET` | HMAC secret for signed session cookies and tokens. Required in production. |
| `PASSWORD_SALT` | Salt used for passcode hashing. Required in production. |
| `ADMIN_PASSWORD` | Seed/default admin password used by setup scripts. |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID. |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret. |
| `GOOGLE_TOKEN_SECRET` | Encryption secret for stored Google OAuth tokens. Falls back to session secret if missing. |
| `NEXT_PUBLIC_APP_URL` | Public application URL used for canonical links. |
| `MANAGER_NOTIFICATION_EMAIL` | Optional manager notification destination for shift request emails. |
| `DISABLE_INTERNAL_REMINDER_WORKER` | Disables the in-process reminder worker when set to `true`. |
| `NODE_ENV` | Used to determine production behavior such as database SSL and auth strictness. |
| `NEXT_RUNTIME` | Used by Next instrumentation to start the reminder worker in Node runtime. |
| `PORT` | Container/app port. Set in Dockerfile to `3000`. Railway may provide its own value. |
| `HOSTNAME` | Host binding for Next standalone server. Set to `0.0.0.0` in Dockerfile. |

Do not log or expose secret values.

## Deployment

### Hosting Provider

Production deployment is configured for Railway.

Files:

- `Dockerfile`
- `railway.json`

### Build Process

The Dockerfile uses a multi-stage Node 20 Alpine build.

Build flow:

1. Install dependencies with `npm install`
2. Run `npm run build`
3. Copy Next standalone output
4. Run `node server.js`

Next.js is configured for standalone output.

### Production Environment

Production runs the Next.js standalone server through Docker/Railway.

Important deployment details:

- Docker exposes port `3000`
- `HOSTNAME` is set to `0.0.0.0`
- `railway.json` start command is `node server.js`
- PostgreSQL is accessed through `DATABASE_URL`
- Resend and Google Calendar require environment variables in Railway
- Production migrations should run from inside the Railway service with `railway ssh npm run db:migrate`; local `railway run npm run db:migrate` can fail when `DATABASE_URL` uses Railway's private `postgres.railway.internal` host.
- After schema-changing deploys, check `/api/health`. It reports `schema: "missing_migrations"` and the missing columns when production is behind the app code.

Recommended production deploy order for schema-changing work:

1. Push the code.
2. Run `railway ssh npm run db:migrate`.
3. Deploy or redeploy the app.
4. Check `/api/health` and recent Railway logs.

### Staging Environment

No separate staging configuration was found in the inspected codebase.

## Known Technical Debt

Known issues and improvement areas found during code inspection:

- Database migrations are concentrated in `scripts/migrate.js`; no migration history/versioning system was found.
- SQL is written directly in route handlers and library helpers; no ORM or query builder is used.
- The reminder worker and Google change worker run in the app process. Both use Postgres advisory locks, but multiple replicas still add operational complexity compared with a single dedicated cron/worker process.
- Google Calendar sync has had production reliability issues around event fetching. The sync path should continue to log request context safely and return clear UI errors without exposing tokens.
- Plan entitlements exist centrally, but not every feature gate has been fully audited end to end.
- `@emailjs/browser` is installed, but the inspected email architecture uses Resend.
- No automated test script was found in `package.json`.
- Dockerfile uses `npm install`; reproducible production builds would usually prefer `npm ci` when a lockfile is present.
- No dedicated staging environment was found.

## Current Roadmap

Current and planned work reflected by the codebase and recent product direction:

- Keep Google Calendar import/change detection reliable for selected venue calendars and month-based sync.
- Continue refining the app-shell workspace architecture.
- Improve Schedule page as the operational home for open shifts, assigned shifts, reminders, and staffing activity.
- Improve mobile UX for staff My Shifts and add-to-calendar flows.
- Expand Event Workspace without breaking existing scheduling and reminder behavior.
- Continue Artist Memory as reusable venue knowledge.
- Add richer artist memory later, including input lists and stage plot/attachment support.
- Add Stripe checkout/webhooks and trial-expired operational lock later for the one full-product subscription.
- Keep pricing simple: one 30-day full-access trial, then $99/month with all features included.
- Improve reminder observability and activity logging.
