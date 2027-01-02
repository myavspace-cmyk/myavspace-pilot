# AI moderator for message groups

Checks each group message and photo before the group sees it. Clean ones post at once. Questionable ones wait for the
creator or a sub admin under **Manage**/**messages need your review**. It never removes anyone.

- **Basic (free):** OpenAI `omni-moderation-latest`. Text: harassment, hate, sexual content, violence, self-harm, illegal
  activity. Photos: sexual content, violence and self-harm only.
- **Plus (paid, off):** a small model looks for spam, scams and off-topic posts in the text.
- **Possible child safety issues** are blocked for everyone in the group and open an urgent support ticket.
- **If the checker is down,** messages wait for a group admin. They never post unchecked.

## Going live (each step needs owner approval)
1. Done 2027-01-01 (ET): `20270102041920_message_group_moderator.sql` applied, switched off. Merge to show the screens.
2. The owner adds `OPENAI_API_KEY` in Supabase → Edge Functions → Secrets. Never in chat, the repo or Vercel.
3. Done 2027-01-01 (ET): `supabase/functions/moderate-group-message` deployed with JWT verification on.
4. Update the Privacy Policy: group messages and photos are sent to OpenAI to be checked.
5. Super Admin → Message Groups → **Use the AI moderator in groups**. Send a test message; "Last check" should update.

To stop: untick the same box. Messages already waiting stay in the review list.
