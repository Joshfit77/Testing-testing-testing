-- Migration 127: list the updated in-app privacy draft as a published legal version.
--
-- The in-app privacy page (src/app/legal/privacy/page.tsx, still marked a draft for counsel) was brought up to date
-- with what the app does, so it has a new version and fingerprint (src/lib/legal/versions.ts). The database records
-- an acceptance only for a listed version (legal_document_versions, migration 048). The server lists the current
-- versions itself when it can (registerLegalVersions); this lists the new one too, so sign-up on a fresh database
-- records the privacy acceptance even before that has happened (sign-up skips an unlisted version).
--
-- Members who accepted the earlier draft keep their records and are not asked again: re-acceptance stays off
-- (LEGAL_REACCEPT_REQUIRED) until final, counsel-reviewed texts are published. The earlier version stays listed.
--
-- Idempotent (on conflict do nothing). Rollback (only if no acceptance names this version):
--   delete from public.legal_document_versions
--    where document = 'privacy' and version = '2026-12-13-placeholder'
--      and not exists (select 1 from public.legal_acceptances a where a.document = 'privacy' and a.version = '2026-12-13-placeholder');

insert into public.legal_document_versions (document, version, document_sha256) values
  ('privacy', '2026-12-13-placeholder', '4a449da5488d07291525d706525f1c5dcefd2c7097ddc097d5d7e9ae8ac8ce6c')
on conflict do nothing;
