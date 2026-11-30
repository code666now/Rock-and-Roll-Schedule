import type { Plan } from './entitlements'

export interface Event {
  id: number
  name: string
  date: string
  time: string | null
  notes: string | null
  venue_address?: string | null
  maps_url?: string | null
  parking_instructions?: string | null
  load_in_notes?: string | null
  wifi_info?: string | null
  green_room_notes?: string | null
  venue_contact_name?: string | null
  venue_contact_phone?: string | null
  venue_contact_email?: string | null
  accessibility_notes?: string | null
  brief_token?: string | null
  promoter_email?: string | null
  band_contact_email?: string | null
  event_schedule?: string | null
  public_event_description?: string | null
  ticket_url?: string | null
  ticket_price_note?: string | null
  hospitality_notes?: string | null
  venue_rules?: string | null
  source?: string
  google_calendar_id?: string | null
  google_event_id?: string | null
  google_event_etag?: string | null
  google_sync_status?: string | null
  google_sync_status_updated_at?: string | null
  hidden_from_staffing?: boolean
  staffing_roles?: string[] | null
  bar_notes?: string | null
  door_notes?: string | null
  assistant_prep_notes?: string | null
  engineer_notes?: string | null
  estimated_setup?: string | null
  prep_confidence?: 'low' | 'medium' | 'high' | null
  linked_artists?: Artist[]
  standing_assignment_skips?: StandingAssignmentSkip[]
  created_at: string
}

export interface StandingAssignmentSkip {
  role: string
  staff_name: string
  message: string
}

export interface StandingAssignment {
  id: number
  venue_id: number
  staff_id: number
  role: 'bar_staff' | 'door_staff' | 'security'
  day_of_week: number
  shift_start_time: string | null
  shift_end_time: string | null
  active_from: string | null
  active_until: string | null
  created_by: number | null
  created_at: string
  staff_name?: string
  staff_email?: string
  staff_role?: string
}

export interface Artist {
  id: number
  name: string
  aliases?: string[]
  instagram_handle?: string | null
  tiktok_url?: string | null
  spotify_url?: string | null
  bandcamp_url?: string | null
  website_url?: string | null
  usual_setup?: string | null
  last_seen_date?: string | null
  note_count?: number
  past_event_count?: number
}

export interface EventPrepNote {
  id: number
  event_id: number
  note_type: 'assistant' | 'engineer' | 'admin'
  body: string
  confidence?: string | null
  created_by?: string | null
  created_at: string
}

export interface Staff {
  id: number
  venue_id?: number
  name: string
  email: string | null
  role: string
  sub_role?: string | null
  status?: 'not_activated' | 'invited' | 'active' | 'invite_expired'
  invite_expires_at?: string | null
  skip_standing_prompt?: boolean | null
  standing_prompted_roles?: string[] | null
  created_at: string
}

export interface Venue {
  id: number
  name: string
  slug: string
  city?: string | null
  status: string
  plan: Plan
  trial_started_at?: string | null
  trial_ends_at?: string | null
  subscription_status?: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired' | null
  subscribed_at?: string | null
}

export interface Assignment {
  id: number
  event_id: number
  staff_id: number
  role: string
  sub_role?: string | null
  notification_sent: boolean
  notification_sent_at?: string | null
  notification_status?: 'sent' | 'failed' | null
  created_at: string
  // joined fields
  staff_name?: string
  staff_email?: string
  event_name?: string
  event_date?: string
  event_time?: string | null
  event_notes?: string | null
  standing_assignment_id?: number | null
  standing_shift_start_time?: string | null
  standing_shift_end_time?: string | null
}

export interface EventActivity {
  id: number
  event_id: number
  venue_id: number
  actor_type: 'admin' | 'staff' | 'system'
  actor_id: number | null
  activity_type: string
  message: string
  metadata?: Record<string, unknown> | null
  created_at: string
}

export interface EventNote {
  id: number
  event_id: number
  venue_id: number
  author_type: 'admin' | 'staff' | 'system'
  author_id: number | null
  body: string
  visibility: 'internal' | 'shared'
  created_at: string
  updated_at: string
}

export interface EventAnnouncement {
  id: number
  event_id: number
  venue_id: number
  author_type: 'admin' | 'staff' | 'system'
  author_id: number | null
  title: string | null
  body: string
  audience: 'internal' | 'staff' | 'all'
  email_sent_at: string | null
  created_at: string
}

export interface EventUpdate {
  id: number
  event_id: number
  venue_id: number
  author_type: 'admin' | 'staff' | 'system'
  author_id: number | null
  category: 'venue_ops' | 'bar' | 'production' | 'door' | 'hospitality' | 'artist' | 'guest_list'
  message: string
  target_scope: 'roles' | 'all_staff' | 'managers'
  target_roles: string[]
  notify: boolean
  notified_at: string | null
  created_at: string
  updated_at: string
}
