#!/usr/bin/env node
/**
 * Multi-venue isolation probe.
 *
 * Creates two throwaway venues via /api/signup, seeds an event + staff +
 * assignment in each, then fires cross-tenant probes with venue A's session
 * against venue B's IDs. Every probe must come back 4xx or a no-op.
 *
 * Usage:
 *   node scripts/isolation-check.mjs http://localhost:3000
 *
 * Cleanup: delete the two "ISO TEST ..." venues in God Mode afterwards.
 * Note: /api/signup is rate limited (5/hour/IP) — run at most twice an hour.
 */

const BASE = process.argv[2] || 'http://localhost:3000'
const results = []

function record(name, pass, evidence) {
  results.push({ name, pass, evidence })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : `  << ${evidence}`}`)
}

function cookiesFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  return raw.map(c => c.split(';')[0]).join('; ')
}

async function api(cookies, method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      ...(cookies ? { Cookie: cookies } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  let json = null
  try { json = await res.clone().json() } catch {}
  return { status: res.status, json, res }
}

async function makeVenue(label) {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`
  const res = await fetch(`${BASE}/api/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      venue_name: `ISO TEST ${label} ${stamp}`,
      email: `iso-test-${label.toLowerCase()}-${stamp}@example.com`,
      password: `iso-test-pass-${stamp}`,
    }),
  })
  if (res.status !== 201) throw new Error(`signup ${label} failed: ${res.status} ${await res.text()}`)
  const cookies = cookiesFrom(res)
  const data = await res.json()

  const event = await api(cookies, 'POST', '/api/events', {
    name: `ISO Show ${label}`, date: '2030-06-07', time: '20:00', staffing_roles: ['sound_engineer', 'door_staff'],
  })
  if (event.status >= 400) throw new Error(`event create ${label} failed: ${event.status}`)
  const staff = await api(cookies, 'POST', '/api/staff', {
    name: `ISO Staff ${label}`, email: `iso-staff-${label.toLowerCase()}-${stamp}@example.com`, role: 'door_staff',
  })
  if (staff.status >= 400) throw new Error(`staff create ${label} failed: ${staff.status}`)
  const assignment = await api(cookies, 'POST', '/api/assignments', {
    event_id: event.json.id, staff_id: staff.json.id, role: 'door_staff', notify: false,
  })
  const rule = await api(cookies, 'POST', '/api/standing-assignments', {
    staff_id: staff.json.id, role: 'door_staff', day_of_week: 5,
    shift_start_time: '19:00', shift_end_time: '02:00',
  })
  return {
    slug: data.slug, cookies,
    eventId: event.json.id, staffId: staff.json.id,
    assignmentId: assignment.json?.id ?? null, ruleId: rule.json?.id ?? null,
  }
}

const okBlocked = (status, json) =>
  status === 401 || status === 403 || status === 404 || status === 400 || Boolean(json?.error)

async function main() {
  console.log(`Target: ${BASE}\n— creating venue A and venue B…`)
  const A = await makeVenue('A')
  const B = await makeVenue('B')
  console.log(`A=${A.slug} event=${A.eventId} staff=${A.staffId} · B=${B.slug} event=${B.eventId} staff=${B.staffId}\n`)

  // --- A's manager session probing B's objects ---
  let r = await api(A.cookies, 'GET', `/api/events/${B.eventId}`)
  record('GET B event as A', okBlocked(r.status, r.json) || r.json?.id !== B.eventId, `status=${r.status}`)

  r = await api(A.cookies, 'PATCH', `/api/events/${B.eventId}`, { name: 'HACKED' })
  record('PATCH B event as A', okBlocked(r.status, r.json), `status=${r.status} body=${JSON.stringify(r.json)}`)

  r = await api(A.cookies, 'DELETE', `/api/events/${B.eventId}`)
  const bEventStill = await api(B.cookies, 'GET', '/api/events')
  const survives = Array.isArray(bEventStill.json) && bEventStill.json.some(e => e.id === B.eventId)
  record('DELETE B event as A (B event survives)', survives, `status=${r.status} survives=${survives}`)

  r = await api(A.cookies, 'PATCH', `/api/staff/${B.staffId}`, { name: 'HACKED' })
  record('PATCH B staff as A', okBlocked(r.status, r.json), `status=${r.status}`)

  if (B.assignmentId) {
    r = await api(A.cookies, 'DELETE', `/api/assignments/${B.assignmentId}`)
    const bAssigns = await api(B.cookies, 'GET', '/api/assignments')
    const still = Array.isArray(bAssigns.json) && bAssigns.json.some(a => a.id === B.assignmentId)
    record('DELETE B assignment as A (survives)', still, `status=${r.status} survives=${still}`)
  }

  if (B.ruleId) {
    r = await api(A.cookies, 'POST', `/api/standing-assignments/${B.ruleId}/pause`, { until: '2031-01-01' })
    record('Pause B standing rule as A', okBlocked(r.status, r.json), `status=${r.status}`)
  }

  r = await api(A.cookies, 'POST', '/api/assignments/bulk', {
    event_ids: [A.eventId, B.eventId], staff_id: A.staffId, role: 'door_staff', notify: false,
  })
  const bAssignsAfterBulk = await api(B.cookies, 'GET', '/api/assignments')
  const leaked = Array.isArray(bAssignsAfterBulk.json)
    && bAssignsAfterBulk.json.some(a => a.event_id === B.eventId && a.staff_id === A.staffId)
  record('Bulk assign with mixed A+B event ids (B untouched)', !leaked, `status=${r.status} leaked=${leaked}`)

  r = await api(A.cookies, 'GET', '/api/artists?q=')
  const artistLeak = Array.isArray(r.json) && r.json.some(a => String(a.name).includes('ISO') && !String(a.name).includes('A'))
  record('Artist search as A shows no B artists', !artistLeak, JSON.stringify(r.json)?.slice(0, 80))

  r = await api(A.cookies, 'GET', `/api/events/${B.eventId}/prep-notes`)
  record('GET B prep-notes as A', okBlocked(r.status, r.json) || (Array.isArray(r.json) && r.json.length === 0), `status=${r.status}`)

  // random brief token
  r = await fetch(`${BASE}/brief/definitely-not-a-real-token-123`, { redirect: 'manual' })
  record('Random brief token rejected', r.status === 404 || r.status >= 300, `status=${r.status}`)

  const failed = results.filter(item => !item.pass)
  console.log(`\n${results.length - failed.length}/${results.length} probes passed.`)
  console.log(`\nCleanup: delete venues "${A.slug}" and "${B.slug}" in God Mode.`)
  process.exit(failed.length ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(1) })
