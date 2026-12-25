-- Initial Help guides and FAQs. Content remains editable through Content Management.
-- Existing entries are preserved on repeat application, including archived entries.
with seed(kind, slug, title, body, audience, sort) as (values
  ('onboarding', 'starter-guide-planner', 'Event planner guide', 'Use MyAVSpace to find AV companies, request quotes and keep event information together.

1. Open [Find AV Services](/find-av) and describe your event, dates, location and AV needs.
2. Choose companies and send your request. Track responses in [Quote requests](/requests).
3. Open your event from the dashboard to review details and coordinate with the companies you work with.
4. Use [Messages](/messages) for conversations and [Notifications](/notifications) for updates.
5. Review past shows in [History](/history).', array['planner'], 10),
  ('onboarding', 'starter-guide-production', 'Production company guide', 'Manage incoming quote requests, staff and event work for your production company.

1. Open [Quote requests](/requests) to review planner requests and respond when available.
2. Use the dashboard and [Crew Schedule](/schedule?mode=crew) to review show assignments. Coordinate staffing with your labor provider when needed.
3. Review your staff in [Crew](/crew) and use [Team & invites](/team) if you have company admin access.
4. Use [Warehouse](/warehouse) if your role has access to manage inventory and kits.
5. Check [Messages](/messages) and [Notifications](/notifications) for updates.', array['production'], 10),
  ('onboarding', 'starter-guide-labor', 'Labor provider guide', 'Manage your crew roster, open gigs and staffing for production companies.

1. Review your roster in [Crew](/crew). Company admins can invite people from [Team & invites](/team).
2. Use [Gigs](/gigs) to review open spots or manage postings available to your company.
3. Review the [Crew Schedule](/schedule) for offers and assignments. Check for call changes that need a response.
4. Use [Find freelancers](/find) to discover findable technicians and [Messages](/messages) to follow up where available.', array['labor'], 10),
  ('onboarding', 'starter-guide-freelancer', 'Freelance technician guide', 'Build your technician profile, find gigs and manage your calls and invoices.

1. Complete your [Profile](/profile) with your skills, preferred position and certifications.
2. Browse [Gigs](/gigs) for open spots and check your applications.
3. Open your [Schedule](/schedule) to review offers, answer call changes and see your upcoming work.
4. Use [Invoices](/invoices) to bill approved hours where available.
5. Check [Messages](/messages) and [Notifications](/notifications) for updates.', array['freelancer'], 10),
  ('onboarding', 'starter-guide-internal', 'Internal staff and platform admins guide', 'Use your assigned access to support members and manage MyAVSpace content and operations.

1. Check [Help & support](/help) and [Notifications](/notifications) for member workflows.
2. If you have platform admin access, open [MAVS Admin](/admin) and complete the required security verification.
3. Content admins can use [Content Management](/admin/content) to draft, publish, unpublish or archive guides and FAQs.
4. Use the admin sections available to your permissions for support, accounts and other work.', array['internal'], 10),
  ('faq', 'starter-faq-planner-1', 'How do I request a quote?', 'Open [Find AV Services](/find-av), enter your event requirements and select companies to receive the request. Review sent requests in [Quote requests](/requests).', array['planner'], 20),
  ('faq', 'starter-faq-planner-2', 'Where can I see responses?', 'Open [Quote requests](/requests) and select the request. Check its status and any available replies.', array['planner'], 21),
  ('faq', 'starter-faq-planner-3', 'Can I invite coworkers?', 'If you are a company admin, use [Team & invites](/team) to invite people or review join requests.', array['planner'], 22),
  ('faq', 'starter-faq-planner-4', 'Where do I find a past event?', 'Open [History](/history) from your dashboard calendar area to review past shows. Access depends on your participation.', array['planner'], 23),
  ('faq', 'starter-faq-production-1', 'Where do incoming quote requests appear?', 'Open [Quote requests](/requests) to review requests sent to your company and respond using the available actions.', array['production'], 20),
  ('faq', 'starter-faq-production-2', 'How do I add staff?', 'A company admin can use [Team & invites](/team) to invite staff or review requests to join.', array['production'], 21),
  ('faq', 'starter-faq-production-3', 'How do I track equipment?', 'Open [Warehouse](/warehouse) to review inventory, kits and shortages. Editing depends on your role.', array['production'], 22),
  ('faq', 'starter-faq-production-4', 'How do I coordinate freelance crew?', 'Use the crew scheduling tools and route staffing needs to your labor provider. Your company can book its internal staff. Review assignments in [Crew Schedule](/schedule?mode=crew).', array['production'], 23),
  ('faq', 'starter-faq-labor-1', 'How do I invite a technician?', 'If you are a company admin, open [Team & invites](/team) to invite crew. Review your company roster in [Crew](/crew).', array['labor'], 20),
  ('faq', 'starter-faq-labor-2', 'Where can I see open spots?', 'Open [Gigs](/gigs) to review the spots and applications available to your labor company.', array['labor'], 21),
  ('faq', 'starter-faq-labor-3', 'Where are crew assignments?', 'Open [Crew Schedule](/schedule) to review offers and assignments. Available actions depend on your role.', array['labor'], 22),
  ('faq', 'starter-faq-labor-4', 'Can I find new freelancers?', 'Use [Find freelancers](/find) to browse technicians who chose to be findable.', array['labor'], 23),
  ('faq', 'starter-faq-freelancer-1', 'How do I update my skills?', 'Open [Profile](/profile) to update your skills, equipment specializations and certifications.', array['freelancer'], 20),
  ('faq', 'starter-faq-freelancer-2', 'How do I answer a booking offer?', 'Open [Schedule](/schedule) and review offers waiting on you. Check the call details before answering.', array['freelancer'], 21),
  ('faq', 'starter-faq-freelancer-3', 'Why can’t I invoice yet?', '[Invoices](/invoices) shows approved hours available to bill. If hours are missing, check with the company that approved the work or contact support.', array['freelancer'], 22),
  ('faq', 'starter-faq-freelancer-4', 'Where are my gig applications?', 'Open [Gigs](/gigs) and look for My applications. Your schedule shows offers and upcoming calls.', array['freelancer'], 23),
  ('faq', 'starter-faq-internal-1', 'Why can’t I open an admin section?', 'Admin sections require the corresponding permission and an active verified admin session. Sign in through the admin flow or contact your platform administrator.', array['internal'], 20),
  ('faq', 'starter-faq-internal-2', 'How do I update a help answer?', 'Open [Content Management](/admin/content), select the FAQ, save a new draft and publish it when ready. Unpublish or archive it to remove it from Help.', array['internal'], 21),
  ('faq', 'starter-faq-internal-3', 'How do I handle a member request?', 'Authorized support staff can open [Support & Moderation](/admin/support) to review tickets and reply.', array['internal'], 22),
  ('faq', 'starter-faq-common-1', 'How do I get help?', 'Open [Support](/support) to track requests or [Contact support](/support/new) to send a new one.', array[]::text[], 40),
  ('faq', 'starter-faq-common-2', 'How do I suggest a change?', 'Use [Suggest a Change](/suggest) when it is available to your account. You can share ideas and vote on existing suggestions.', array[]::text[], 41),
  ('faq', 'starter-faq-common-3', 'How do I change notification preferences?', 'Open [Settings](/settings) to review the email and notification preferences available to you.', array[]::text[], 42)
), inserted as (
  insert into public.content_items (kind, slug, title, audience, sort, status, version, published_version)
  select kind, slug, title, audience, sort, 'published', 1, 1 from seed
  on conflict (kind, slug) do nothing
  returning id, kind, slug
)
insert into public.content_versions (item_id, version, title, body, audience, published_at)
select i.id, 1, s.title, s.body, s.audience, now()
from inserted i join seed s on s.kind = i.kind and s.slug = i.slug;
