-- Migration 122: coach conversations and messages are written only by the server.
--
-- A coach turn saves the conversation and the member's question only after it has checked the member's plan, the AI
-- release, consent and the monthly allowance. Those two rows were saved with the member's own session, so the member
-- held INSERT on ai_conversations and ai_messages: a request made outside the app could add any number of them
-- (thousands per request), on any plan, whether or not the coach is open to them. The app now saves both rows with the
-- service role inside the coach turn (replies were already saved that way), so members no longer need to insert.
--
-- Members keep everything else they use: reading their own rows, renaming a conversation and switching its memory off
-- (UPDATE on ai_conversations), dismissing or applying a proposal (UPDATE of proposal_status only), and deleting.
-- The Biblical AI and the older Bible helper tables already work this way (migrations 053 and 100).
--
-- Rollback:
--   grant insert on public.ai_conversations, public.ai_messages to authenticated;
--   create policy ai_conversations_insert_own on public.ai_conversations for insert to authenticated
--     with check (user_id = (select auth.uid()));
--   create policy ai_messages_insert_own on public.ai_messages for insert to authenticated with check (
--     user_id = (select auth.uid()) and role = 'user' and proposal is null and proposal_status is null
--     and exists (select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = (select auth.uid())));
--   (An app version older than this one saves the question with the member's session and needs the rollback.)

revoke insert on table public.ai_conversations, public.ai_messages from anon, authenticated;
drop policy if exists ai_conversations_insert_own on public.ai_conversations;
drop policy if exists ai_messages_insert_own on public.ai_messages;
