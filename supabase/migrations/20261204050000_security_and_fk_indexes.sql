-- Security advisor fixes (Dec 4, 2026).
-- 1. Functions that signed-out visitors could call through the API.
--    Trigger functions are only run by their triggers, so nobody needs to call them directly.
revoke execute on function
  public.trg_change_rev_notify(), public.trg_changes_notify(), public.trg_hours_notify(),
  public.trg_invoices_notify(), public.trg_leads_notify(), public.trg_offers_notify(),
  public.trg_quotes_notify(), public.trg_staffing_notify(), public.user_positions_check()
  from public, anon, authenticated;
--    Helper checks used by signed-in pages and row rules stay available to signed-in users only.
revoke execute on function public.can_review_person(uuid), public.meets_position_requirements(uuid, uuid) from public, anon;
grant execute on function public.can_review_person(uuid), public.meets_position_requirements(uuid, uuid) to authenticated;

-- 2. Indexes for foreign keys that had none (performance advisor), so joins and deletes stay fast as data grows.
create index if not exists activity_actor_idx on public.activity (actor);
create index if not exists attendance_event_id_idx on public.attendance (event_id);
create index if not exists attendance_in_by_idx on public.attendance (in_by);
create index if not exists attendance_out_by_idx on public.attendance (out_by);
create index if not exists attendance_log_by_user_idx on public.attendance_log (by_user);
create index if not exists attendance_log_event_id_idx on public.attendance_log (event_id);
create index if not exists attendance_log_offer_id_idx on public.attendance_log (offer_id);
create index if not exists av_position_certifications_certification_id_idx on public.av_position_certifications (certification_id);
create index if not exists av_position_skills_skill_id_idx on public.av_position_skills (skill_id);
create index if not exists briefs_awarded_event_idx on public.briefs (awarded_event);
create index if not exists briefs_created_by_idx on public.briefs (created_by);
create index if not exists briefs_planner_org_idx on public.briefs (planner_org);
create index if not exists call_changes_changed_by_idx on public.call_changes (changed_by);
create index if not exists call_changes_event_id_idx on public.call_changes (event_id);
create index if not exists change_notes_event_id_idx on public.change_notes (event_id);
create index if not exists change_requests_decided_by_idx on public.change_requests (decided_by);
create index if not exists change_requests_event_id_idx on public.change_requests (event_id);
create index if not exists change_requests_requested_by_idx on public.change_requests (requested_by);
create index if not exists change_revisions_created_by_idx on public.change_revisions (created_by);
create index if not exists change_revisions_event_id_idx on public.change_revisions (event_id);
create index if not exists class_registrations_user_id_idx on public.class_registrations (user_id);
create index if not exists classes_created_by_idx on public.classes (created_by);
create index if not exists classes_org_id_idx on public.classes (org_id);
create index if not exists crew_invoice_items_invoice_id_idx on public.crew_invoice_items (invoice_id);
create index if not exists crew_invoices_labor_org_idx on public.crew_invoices (labor_org);
create index if not exists crew_invoices_user_id_idx on public.crew_invoices (user_id);
create index if not exists event_files_sheet_scope_idx on public.event_files (sheet_scope);
create index if not exists event_files_uploaded_by_idx on public.event_files (uploaded_by);
create index if not exists events_labor_org_idx on public.events (labor_org);
create index if not exists events_planner_org_idx on public.events (planner_org);
create index if not exists events_production_org_idx on public.events (production_org);
create index if not exists gig_applications_user_id_idx on public.gig_applications (user_id);
create index if not exists gigs_created_by_idx on public.gigs (created_by);
create index if not exists gigs_event_id_idx on public.gigs (event_id);
create index if not exists gigs_labor_org_idx on public.gigs (labor_org);
create index if not exists invoices_created_by_idx on public.invoices (created_by);
create index if not exists invoices_event_id_idx on public.invoices (event_id);
create index if not exists job_applications_user_id_idx on public.job_applications (user_id);
create index if not exists jobs_created_by_idx on public.jobs (created_by);
create index if not exists jobs_org_id_idx on public.jobs (org_id);
create index if not exists jobs_position_id_idx on public.jobs (position_id);
create index if not exists notifications_event_id_idx on public.notifications (event_id);
create index if not exists offers_replaces_idx on public.offers (replaces);
create index if not exists offers_sent_by_idx on public.offers (sent_by);
create index if not exists pilot_invites_freelancer_of_idx on public.pilot_invites (freelancer_of);
create index if not exists pilot_invites_invited_by_idx on public.pilot_invites (invited_by);
create index if not exists pilot_invites_org_id_idx on public.pilot_invites (org_id);
create index if not exists posts_author_idx on public.posts (author);
create index if not exists posts_event_id_idx on public.posts (event_id);
create index if not exists quote_requests_production_org_idx on public.quote_requests (production_org);
create index if not exists quote_revisions_created_by_idx on public.quote_revisions (created_by);
create index if not exists quote_revisions_event_id_idx on public.quote_revisions (event_id);
create index if not exists quotes_approved_by_idx on public.quotes (approved_by);
create index if not exists quotes_created_by_idx on public.quotes (created_by);
create index if not exists sandbox_plans_changed_by_idx on public.sandbox_plans (changed_by);
create index if not exists show_leads_assigned_by_idx on public.show_leads (assigned_by);
create index if not exists show_leads_lead_user_idx on public.show_leads (lead_user);
create index if not exists show_leads_scope_org_idx on public.show_leads (scope_org);
create index if not exists show_notes_author_idx on public.show_notes (author);
create index if not exists show_notes_share_org_idx on public.show_notes (share_org);
create index if not exists staffing_requests_change_id_idx on public.staffing_requests (change_id);
create index if not exists staffing_requests_labor_org_idx on public.staffing_requests (labor_org);
create index if not exists staffing_requests_position_id_idx on public.staffing_requests (position_id);
create index if not exists staffing_requests_routed_by_idx on public.staffing_requests (routed_by);
create index if not exists suggestion_votes_user_id_idx on public.suggestion_votes (user_id);
create index if not exists suggestions_author_idx on public.suggestions (author);
create index if not exists suggestions_org_id_idx on public.suggestions (org_id);
create index if not exists suggestions_owner_user_idx on public.suggestions (owner_user);
create index if not exists tasks_created_by_idx on public.tasks (created_by);
create index if not exists tasks_event_id_idx on public.tasks (event_id);
create index if not exists tasks_org_id_idx on public.tasks (org_id);
create index if not exists tasks_owner_idx on public.tasks (owner);
create index if not exists user_certifications_certification_id_idx on public.user_certifications (certification_id);
create index if not exists user_certifications_verified_by_idx on public.user_certifications (verified_by);
create index if not exists user_positions_position_id_idx on public.user_positions (position_id);
create index if not exists user_skills_skill_id_idx on public.user_skills (skill_id);
create index if not exists worked_hours_event_id_idx on public.worked_hours (event_id);
create index if not exists worked_hours_reviewed_by_idx on public.worked_hours (reviewed_by);
