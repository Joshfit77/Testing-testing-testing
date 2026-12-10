-- Phase 3: what the exercise media table needs so professionally filmed videos can replace or supplement the 2D
-- animations later, without rebuilding anything.
--
-- Until now a media row held only its type, where the file is, a licence line and an attribution. That is not enough
-- to tell a filmed, coach-reviewed video from a link somebody pasted, to replace a clip with a re-shoot, or to stop
-- showing a clip whose licence has run out. This adds, to the same table and the same rows:
--
--   * what it is       source (filmed / rendered / illustration / external), angle
--   * where it goes    placement (primary replaces the animation as the main demonstration; supplement sits beside it)
--   * versions         version, supersedes_id, is_published, retired_at
--   * licence          license_url, rights_holder, license_expires_on   (license and attribution already exist)
--   * the file         poster_path, captions_path, duration_ms, width, height
--   * review           review_status, reviewed_by, reviewer_credential, reviewed_at
--
-- Every column is optional or has a default that reproduces today's behaviour, so existing rows keep showing exactly
-- as they do now: published, version 1, not reviewed. Nothing is marked reviewed by this migration or by code; a row
-- can only become "reviewed" with the reviewer's name, credential and date recorded.
--
-- Exercises are still identified by exercises.id and exercises.slug, which do not change. Workout history, programs
-- and instructions are not touched. All of these columns are readable by anyone who can read the table (it is public
-- catalog data), so nothing private belongs in them.
--
-- Rollback: drop the constraint, index, trigger and the columns added here; the app reads rows without them.

alter table public.exercise_media
  add column if not exists source text,
  add column if not exists angle text,
  add column if not exists placement text,
  add column if not exists version integer not null default 1,
  add column if not exists supersedes_id uuid references public.exercise_media (id) on delete set null,
  add column if not exists is_published boolean not null default true,
  add column if not exists retired_at timestamptz,
  add column if not exists poster_path text,
  add column if not exists captions_path text,
  add column if not exists duration_ms integer,
  add column if not exists width integer,
  add column if not exists height integer,
  add column if not exists license_url text,
  add column if not exists rights_holder text,
  add column if not exists license_expires_on date,
  add column if not exists review_status text not null default 'unreviewed',
  add column if not exists reviewed_by text,
  add column if not exists reviewer_credential text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'exercise_media_source_check') then
    alter table public.exercise_media
      add constraint exercise_media_source_check check (source is null or source in ('filmed', 'rendered', 'illustration', 'external')),
      add constraint exercise_media_angle_check check (angle is null or angle in ('side', 'front', 'rear', 'three_quarter', 'overhead')),
      add constraint exercise_media_placement_check check (placement is null or placement in ('primary', 'supplement')),
      add constraint exercise_media_version_check check (version >= 1),
      add constraint exercise_media_supersedes_check check (supersedes_id is null or supersedes_id <> id),
      add constraint exercise_media_size_check check ((duration_ms is null or duration_ms > 0) and (width is null or width > 0) and (height is null or height > 0)),
      add constraint exercise_media_license_url_check check (license_url is null or license_url ~ '^https://'),
      add constraint exercise_media_text_lengths_check check (
        (rights_holder is null or char_length(rights_holder) <= 200)
        and (reviewed_by is null or char_length(reviewed_by) between 2 and 120)
        and (reviewer_credential is null or char_length(reviewer_credential) between 2 and 200)
        and (poster_path is null or char_length(poster_path) <= 300)
        and (captions_path is null or char_length(captions_path) <= 300)
      ),
      add constraint exercise_media_review_status_check check (review_status in ('unreviewed', 'in_review', 'reviewed')),
      -- "Reviewed" always says who reviewed it, with what qualification, and when.
      add constraint exercise_media_review_complete_check check (
        review_status <> 'reviewed' or (reviewed_by is not null and reviewer_credential is not null and reviewed_at is not null)
      );
  end if;
end $$;

comment on column public.exercise_media.source is 'What the media is: filmed (a real person on camera), rendered (computer render), illustration, or external (another creator''s video, embedded). Null on rows from before migration 106.';
comment on column public.exercise_media.placement is 'primary replaces the 2D animation as the main demonstration; supplement sits beside it. Null keeps the older rule: a video is primary, an image is a supplement.';
comment on column public.exercise_media.version is 'Bumped when a clip is re-shot or re-rendered. The app shows the highest published version of each source and angle.';
comment on column public.exercise_media.license_expires_on is 'Last day the licence allows use. The app stops showing the media after it.';
comment on column public.exercise_media.review_status is 'unreviewed, in_review or reviewed. Never set by code; reviewed requires reviewed_by, reviewer_credential and reviewed_at.';

create index if not exists exercise_media_current_idx on public.exercise_media (exercise_id, is_published, version desc);

drop trigger if exists exercise_media_updated_at on public.exercise_media;
create trigger exercise_media_updated_at before update on public.exercise_media
  for each row execute function public.set_updated_at();
