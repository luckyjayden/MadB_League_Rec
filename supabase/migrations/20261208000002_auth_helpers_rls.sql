-- 권한 헬퍼, RLS, 권한 부여
-- 원칙: 클라이언트(anon/authenticated)는 테이블을 직접 쓰지 못한다(쓰기 권한 회수).
-- 모든 쓰기는 권한을 검증하는 security definer RPC로만 수행한다. 읽기는 RLS로 제한한다.

-- ── 시간 ──────────────────────────────────────────────────────
-- app.now 설정은 테스트에서 시각을 고정하기 위한 용도이며, 클라이언트 API로는 설정할 수 없다.
create or replace function public.app_now() returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('app.now', true), '')::timestamptz, now())
$$;

create or replace function public.app_today(tz text default 'Asia/Seoul') returns date
language sql stable set search_path = '' as $$
  select (public.app_now() at time zone tz)::date
$$;

-- 제출 시작: D-5 00:00(월), 마감: D-2 24:00(목) = D-1 00:00, 리그 시간대 기준
create or replace function public.submission_opens(d date, tz text default 'Asia/Seoul') returns timestamptz
language sql immutable set search_path = '' as $$
  select ((d - 5)::timestamp) at time zone tz
$$;

create or replace function public.submission_deadline(d date, tz text default 'Asia/Seoul') returns timestamptz
language sql immutable set search_path = '' as $$
  select ((d - 1)::timestamp) at time zone tz
$$;

-- ── 사용자 ────────────────────────────────────────────────────
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false)
$$;

create or replace function public.my_player_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.player_id from public.profiles p where p.id = auth.uid()
$$;

-- 주장: 해당 시즌이 진행 중(active)이고 종료일 전이며, 자기 팀의 주장일 때만 유효
create or replace function public.is_captain_of(p_team_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.teams t
    join public.seasons s on s.id = t.season_id
    where t.id = p_team_id
      and t.captain_player_id is not null
      and t.captain_player_id = public.my_player_id()
      and s.status = 'active'
      and (s.end_date is null or public.app_today(s.timezone) <= s.end_date)
  )
$$;

-- 제출서 편집 가능 여부: 관리자는 항상, 주장은 작성 기간 중 또는 관리자가 연 일정
create or replace function public.can_edit_submission(p_schedule_id uuid, p_team_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or (
    public.is_captain_of(p_team_id)
    and exists (
      select 1 from public.schedules sc
      join public.teams t on t.id = p_team_id and t.season_id = sc.season_id
      where sc.id = p_schedule_id
        and (
          sc.edit_unlocked
          or (public.app_now() >= sc.submission_opens_at and public.app_now() < sc.submission_deadline_at)
        )
    )
  )
$$;

-- 새 Auth 사용자 → 프로필 자동 생성 (카카오 메타데이터의 이름 사용, 이메일 불필요)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'name',
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'nickname',
      new.raw_user_meta_data ->> 'preferred_username',
      '이름 없음'
    )
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── 변경 이력 헬퍼 ────────────────────────────────────────────
create or replace function public.log_change(p_table text, p_id text, p_action text, p_before jsonb, p_after jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.change_log (target_table, target_id, action, before_data, after_data, changed_by)
  values (p_table, p_id, p_action, p_before, p_after, auth.uid())
$$;

-- ── RLS ───────────────────────────────────────────────────────
alter table public.players enable row level security;
alter table public.profiles enable row level security;
alter table public.seasons enable row level security;
alter table public.teams enable row level security;
alter table public.draft_picks enable row level security;
alter table public.schedules enable row level security;
alter table public.games enable row level security;
alter table public.submissions enable row level security;
alter table public.attendees enable row level security;
alter table public.entries enable row level security;
alter table public.quarter_lineups enable row level security;
alter table public.record_assignments enable row level security;
alter table public.referee_assignments enable row level security;
alter table public.game_sides enable row level security;
alter table public.stat_events enable row level security;
alter table public.mvp_candidates enable row level security;
alter table public.votes enable row level security;
alter table public.alerts enable row level security;
alter table public.change_log enable row level security;

-- 공개 조회 데이터 (방문자 포함)
create policy players_read on public.players for select using (true);
create policy seasons_read on public.seasons for select using (true);
create policy teams_read on public.teams for select using (true);
create policy draft_picks_read on public.draft_picks for select using (true);
create policy schedules_read on public.schedules for select using (true);
create policy games_read on public.games for select using (true);
create policy game_sides_read on public.game_sides for select using (true);
create policy stat_events_read on public.stat_events for select using (true);
create policy mvp_candidates_read on public.mvp_candidates for select using (true);
-- 제출서 상태와 참석자·엔트리·출전 명단·담당자는 당일 경기 카드에 공개된다.
create policy submissions_read on public.submissions for select using (true);
create policy attendees_read on public.attendees for select using (true);
create policy entries_read on public.entries for select using (true);
create policy quarter_lineups_read on public.quarter_lineups for select using (true);
create policy record_assignments_read on public.record_assignments for select using (true);
create policy referee_assignments_read on public.referee_assignments for select using (true);

-- 비공개 데이터
create policy profiles_read_self_or_admin on public.profiles for select
  using (id = auth.uid() or public.is_admin());
create policy votes_read_self_or_admin on public.votes for select
  using (voter_player_id = public.my_player_id() or public.is_admin());
create policy alerts_read_admin on public.alerts for select using (public.is_admin());
create policy change_log_read_admin on public.change_log for select using (public.is_admin());

-- ── 권한 부여 ─────────────────────────────────────────────────
-- 읽기만 허용하고 직접 쓰기는 모두 회수한다(쓰기는 RPC 경유).
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;

-- 내부 헬퍼는 외부에서 직접 호출하지 못하게 한다.
revoke execute on function public.log_change(text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
