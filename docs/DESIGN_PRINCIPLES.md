# RR Schedule Design Principles

## Purpose

RR Schedule exists to help venues run great shows with the fewest possible decisions.

Every feature must answer one question:

Does this make running tonight's show easier?

If not, don't build it.

## Remove Before Adding

Every proposed feature should first ask:

Can we simplify the existing product instead?

## One Way

There should be one obvious way to complete every task.

Avoid multiple workflows.

## Automate

Never ask the manager to do work the software can do.

Detect.

Remember.

Suggest.

Fill.

Reuse.

## Respect Attention

Every field.

Every button.

Every setting.

Every tab.

Must earn its place.

## Don't Compete With Existing Tools

Google Calendar manages schedules.

Email manages communication.

RR Schedule manages venue operations.

## Knowledge Compounds

Every show should make the next show easier.

Remember artists.

Remember staffing.

Remember operational knowledge.

Never ask the venue to start over.

## Great Software Reduces Decisions

The best interface is the one that removes choices.

## Support Is A Design Failure

If users repeatedly ask the same question,

improve the product.

Don't write another help article.

## Default To Confidence

The manager should always know:

What happens next.

Where information belongs.

What action to take.

## Finish

A complete product is better than a larger product.

## The Test

Before shipping anything ask:

Does this make RR Schedule simpler?

If not...

Don't ship it.

## Current Applied Decisions

### Mockup Intake


Mockups are interaction and visual references, not files to paste wholesale into the app. Preserve app data flow, auth, API behavior, and shared components while matching the requested screen.

If a mockup conflicts with active app behavior documented in `CODEX.md` or `docs/ARCHITECTURE.md`, call out the conflict before coding unless the user clearly asks to replace the behavior.

### Recurring Staffing

Standing Assignments should reduce repeat staffing work without creating a second assignment system.

There is one shared recurring setup flow with multiple entry points:

- Schedule page when assigning someone from "Pick someone"
- Event Workspace when assigning someone from "Who's Working"
- Staff page after adding eligible staff
- Standing Assignments page for power users

All entry points must write to the same `standing_assignments` table.

Bar, Door, and Security can use recurring schedules.

Sound Engineers do not use Standing Assignments; sound stays per-event / claim-based.

Per-show overrides should never change the recurring rule.

### Role Visibility

Venue role toggles are global product choices, not just Settings display preferences.

If a role is disabled in Default Shift Roles, the role should not appear anywhere in the UI: no row, checkbox, chip, option, badge, batch section, or assignment flow entry point. Use shared role helpers instead of hardcoded role arrays.

When a manager turns off a role, provide clear feedback that the change applies across the whole platform.

### Escape Hatches

Full-screen flows must always include a visible way out. For assignment flows, keep the top-right close button available after the initial picker modal closes.

Avoid modal-inside-modal designs. If a workflow needs more than a small confirmation or picker, close the modal first and move into a full-screen flow or page-level state.
