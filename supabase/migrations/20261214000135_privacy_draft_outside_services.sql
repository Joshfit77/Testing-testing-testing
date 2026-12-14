-- Migration 135: list the updated in-app privacy draft as a published legal version.
--
-- The in-app privacy page (src/app/legal/privacy/page.tsx, still marked a draft for counsel) now names every outside
-- service a member's device contacts (Cloudflare Turnstile, YouTube and Vimeo, Open Food Facts product photos, exercise
-- pictures linked from other sites, the map providers named from their settings), the email delivery provider, and
-- that a journal entry can be sent to Biblical AI with a question. It therefore has a new version and fingerprint
-- (src/lib/legal/versions.ts). The database records an acceptance only for a listed version (legal_document_versions,
-- migration 048); the server lists the current versions itself when it can (registerLegalVersions), and this lists the
-- new one too, so sign-up on a fresh database records the privacy acceptance even before that has happened.
--
-- Members who accepted an earlier draft keep their records and are not asked again: re-acceptance stays off
-- (LEGAL_REACCEPT_REQUIRED) until final, counsel-reviewed texts are published. The earlier versions stay listed.
--
-- Idempotent (on conflict do nothing). Rollback (only if no acceptance names this version):
--   delete from public.legal_document_versions
--    where document = 'privacy' and version = '2026-12-14-placeholder'
--      and not exists (select 1 from public.legal_acceptances a where a.document = 'privacy' and a.version = '2026-12-14-placeholder');

insert into public.legal_document_versions (document, version, document_sha256) values
  ('privacy', '2026-12-14-placeholder', 'a8ceaef965a7ee619a0c99ab9d58985836a53b08c6a6eecd6132923dea4e3577')
on conflict do nothing;
