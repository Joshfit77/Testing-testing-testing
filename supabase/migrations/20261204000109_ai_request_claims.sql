-- Migration 109: one request id, one charge (Phase 5 limits audit, G2(b) and G2(c)).
--
-- A device gives each AI request an id (a uuid) and reuses it when it retries. The coach, Biblical AI questions and
-- study plans already return a saved answer to a retry instead of answering twice. Two cases still charged the member
-- twice for one request:
--
--   (b) A study plan sent twice at once (a double tap). Both passed the check for a saved study (neither had saved
--       one yet) and the two-at-a-time limit, so both were generated and both counted against the member's requests;
--       the second was then thrown away when the first saved the study.
--   (c) A server that died mid-answer (the coach; Biblical AI questions the same way). Its hold on the member's
--       allowance was later closed and counted at its estimate (reserve_ai_usage's stale cleanup), and the device's
--       retry with the same id, four minutes on, was answered and counted again.
--
-- Now the request id is written on the request's usage row ("claimed") after the hold is made and before the AI
-- provider is called, under the member's own lock and a unique index:
--
--   * Another attempt with the same id that is still running (younger than p_stale_seconds, which the server sets
--     longer than any AI request can run): 'in_progress'. The caller gives its own hold back uncharged and tells the
--     member the request is already being answered; the provider is never called a second time.
--   * An earlier attempt with the same id that is older than that, whose result was never saved (the caller looks for
--     a saved result first and returns it if there is one): it died. It is given back to the member as a billed
--     request is (migration 108): taken off their requests and money budget, its cost kept in the app's spend
--     figures, and kept a day in ai_returned_requests so the per-minute and photo limits still count it. Then this
--     attempt claims the id.
--
-- Every attempt whose server is still alive to see it end lets its claim go. Given back, release_ai_usage deletes the
-- row. Otherwise (answered and saved; charged without a result, such as a cancelled or declined Biblical request or a
-- study with no usable plan; or the result could not be saved) the server clears request_id, so the same id sent again
-- is a new request, charged again, as before. Only a request whose server died keeps its claim, so a charge is never
-- given back for an answer that was delivered (for example after the member deleted the conversation and sent the
-- same id again).
--
-- The column holds only the device's own random id for the request. As with the rest of the row, a member can read it
-- on their own rows (and in their data export) and only the server writes it.
--
-- Roll back:
--   drop function if exists public.claim_ai_request(uuid, uuid, uuid, integer);
--   drop index if exists public.ai_usage_events_user_request_idx;
--   alter table public.ai_usage_events drop column if exists request_id;

alter table public.ai_usage_events add column if not exists request_id uuid;
comment on column public.ai_usage_events.request_id is 'The device''s id for the request while it runs (claim_ai_request); cleared when it ends, so only a request whose server died keeps it. Written by the server only.';
create unique index if not exists ai_usage_events_user_request_idx on public.ai_usage_events (user_id, request_id) where request_id is not null;

-- One row with outcome 'claimed' or 'in_progress', plus any budget alert the give-back crossed (outcome 'alert', with
-- the same columns release_ai_usage returns), for the server to send on.
create or replace function public.claim_ai_request(p_usage_id uuid, p_user_id uuid, p_request_id uuid, p_stale_seconds integer)
returns table (outcome text, period text, threshold integer, spent_micros bigint, budget_micros bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.ai_usage_events%rowtype;
begin
  if p_usage_id is null or p_user_id is null or p_request_id is null or coalesce(p_stale_seconds, 0) < 60 then
    raise exception 'claim_ai_request: invalid arguments' using errcode = '22023';
  end if;
  -- The same lock reserve_ai_usage takes for this member, so claims, holds and give-backs for one member never interleave.
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || p_user_id::text, 0));

  -- This attempt's own hold: the member's, and still open.
  perform 1 from public.ai_usage_events e where e.id = p_usage_id and e.user_id = p_user_id and e.finalized_at is null;
  if not found then
    raise exception 'claim_ai_request: no open hold' using errcode = 'P0002';
  end if;

  select * into v_old from public.ai_usage_events e
    where e.user_id = p_user_id and e.request_id = p_request_id and e.id <> p_usage_id
    for update;
  if found then
    if v_old.created_at > now() - make_interval(secs => p_stale_seconds) then
      return query select 'in_progress'::text, null::text, null::integer, null::bigint, null::bigint;
      return;
    end if;
    if v_old.finalized_at is null then
      -- Still open (its server died before the stale cleanup closed it): given back, its cost counted at the estimate.
      return query select 'alert'::text, r.period, r.threshold, r.spent_micros, r.budget_micros
        from public.release_ai_usage(v_old.id, v_old.reserved_micros) r;
    else
      -- Closed by the stale cleanup, or recorded just before its server died: its cost is already in the app's spend.
      delete from public.ai_usage_events e where e.id = v_old.id;
      if coalesce(v_old.cost_micros, 0) > 0 then
        insert into public.ai_returned_requests (user_id, kind, charge_micros, created_at)
          values (v_old.user_id, v_old.kind, v_old.cost_micros, v_old.created_at);
      end if;
    end if;
  end if;

  update public.ai_usage_events e set request_id = p_request_id where e.id = p_usage_id;
  return query select 'claimed'::text, null::text, null::integer, null::bigint, null::bigint;
end;
$$;
revoke all on function public.claim_ai_request(uuid, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_ai_request(uuid, uuid, uuid, integer) to service_role;
