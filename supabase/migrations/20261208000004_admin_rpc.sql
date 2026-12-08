-- 관리자 RPC: 선수단, 리그 생성(시즌·팀·주장), 드래프트, 일정·대진, 설정, 몰수, 플레이오프, 계정 연결
-- 모든 함수는 security definer이며 내부에서 관리자 여부를 검증한다.

create or replace function public.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN: 관리자만 할 수 있습니다' using errcode = '42501';
  end if;
end $$;

-- ── 선수단 ────────────────────────────────────────────────────
create or replace function public.admin_add_players(p_names text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
  v_added text[] := '{}';
  v_dup text[] := '{}';
begin
  perform public.require_admin();
  foreach v_name in array coalesce(p_names, '{}') loop
    v_name := btrim(v_name);
    continue when v_name = '';
    if v_name = any (v_added) or exists (select 1 from public.players p where btrim(p.name) = v_name) then
      v_dup := array_append(v_dup, v_name);
    else
      insert into public.players (name) values (v_name);
      v_added := array_append(v_added, v_name);
    end if;
  end loop;
  return jsonb_build_object('added', to_jsonb(v_added), 'duplicates', to_jsonb(v_dup));
end $$;

create or replace function public.admin_update_player(p_player_id uuid, p_name text, p_jersey text, p_position text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_before jsonb;
begin
  perform public.require_admin();
  select to_jsonb(p) into v_before from public.players p where p.id = p_player_id;
  if v_before is null then raise exception 'NOT_FOUND: 선수를 찾을 수 없습니다'; end if;
  if exists (select 1 from public.players p where btrim(p.name) = btrim(p_name) and p.id <> p_player_id) then
    raise exception 'DUPLICATE_NAME: 같은 이름의 선수가 이미 있습니다. 이름 뒤에 구분 표시를 붙여 주세요';
  end if;
  update public.players
    set name = btrim(p_name), jersey_number = nullif(btrim(p_jersey), ''), position = nullif(btrim(p_position), '')
    where id = p_player_id;
  perform public.log_change('players', p_player_id::text, 'update', v_before,
    (select to_jsonb(p) from public.players p where p.id = p_player_id));
end $$;

-- ── 리그 생성 1단계: 리그 이름, 팀명, 주장 4명 ─────────────────
create or replace function public.admin_create_season(p_name text, p_team_names text[], p_captain_ids uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_season uuid;
  v_team uuid;
  v_slots char(1)[] := array['A', 'B', 'C', 'D'];
  i int;
begin
  perform public.require_admin();
  if coalesce(btrim(p_name), '') = '' then raise exception 'INVALID: 리그 이름을 입력하세요'; end if;
  if coalesce(array_length(p_team_names, 1), 0) <> 4 or coalesce(array_length(p_captain_ids, 1), 0) <> 4 then
    raise exception 'INVALID: 팀 4개와 주장 4명이 필요합니다';
  end if;
  if (select count(distinct btrim(n)) from unnest(p_team_names) n where btrim(n) <> '') <> 4 then
    raise exception 'INVALID: 팀명은 서로 달라야 합니다';
  end if;
  if (select count(distinct c) from unnest(p_captain_ids) c where c is not null) <> 4 then
    raise exception 'INVALID: 주장 4명은 서로 다른 선수여야 합니다';
  end if;

  insert into public.seasons (name) values (btrim(p_name)) returning id into v_season;
  for i in 1..4 loop
    insert into public.teams (season_id, slot, name, captain_player_id)
      values (v_season, v_slots[i], btrim(p_team_names[i]), p_captain_ids[i])
      returning id into v_team;
    -- 주장은 자기 팀의 첫 번째 픽(0번)으로 소속된다.
    insert into public.draft_picks (season_id, team_id, pick_order, player_id)
      values (v_season, v_team, 0, p_captain_ids[i]);
  end loop;
  perform public.log_change('seasons', v_season::text, 'create', null, jsonb_build_object('name', p_name));
  return v_season;
end $$;

create or replace function public.admin_update_team(p_team_id uuid, p_name text, p_captain_player_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_before jsonb;
begin
  perform public.require_admin();
  select to_jsonb(t) into v_before from public.teams t where t.id = p_team_id;
  if v_before is null then raise exception 'NOT_FOUND: 팀을 찾을 수 없습니다'; end if;
  if p_captain_player_id is not null and not exists (
    select 1 from public.draft_picks dp where dp.team_id = p_team_id and dp.player_id = p_captain_player_id
  ) then
    raise exception 'INVALID: 주장은 그 팀 소속 선수여야 합니다';
  end if;
  update public.teams set name = btrim(p_name), captain_player_id = p_captain_player_id where id = p_team_id;
  perform public.log_change('teams', p_team_id::text, 'update', v_before,
    (select to_jsonb(t) from public.teams t where t.id = p_team_id));
end $$;

-- ── 리그 생성 2단계: 팀 드래프트 ───────────────────────────────
-- p_picks: [{ "team_id": uuid, "player_id": uuid }, ...] 팀별 배열 순서가 픽 순서다.
create or replace function public.admin_save_draft(p_season_id uuid, p_picks jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb;
  v_missing text;
begin
  perform public.require_admin();
  if not exists (select 1 from public.seasons s where s.id = p_season_id) then
    raise exception 'NOT_FOUND: 리그를 찾을 수 없습니다';
  end if;

  drop table if exists pg_temp._picks;
  create temp table _picks on commit drop as
  select (x.value ->> 'team_id')::uuid as team_id, (x.value ->> 'player_id')::uuid as player_id, x.ordinality as ord
  from jsonb_array_elements(coalesce(p_picks, '[]'::jsonb)) with ordinality x;

  if exists (select 1 from _picks p left join public.teams t on t.id = p.team_id and t.season_id = p_season_id where t.id is null) then
    raise exception 'INVALID: 이 리그의 팀이 아닌 픽이 있습니다';
  end if;
  if exists (select player_id from _picks group by player_id having count(*) > 1) then
    raise exception 'DUPLICATE_PICK: 한 선수를 두 번 뽑을 수 없습니다';
  end if;
  select string_agg(t.name, ', ') into v_missing
  from public.teams t
  where t.season_id = p_season_id and t.captain_player_id is not null
    and not exists (select 1 from _picks p where p.team_id = t.id and p.player_id = t.captain_player_id);
  if v_missing is not null then
    raise exception 'INVALID: 주장이 자기 팀에 포함되어야 합니다 (%)', v_missing;
  end if;
  -- 이미 기록이 있는 선수의 소속을 바꾸면 기록이 어긋나므로 막는다.
  if exists (
    select 1 from public.stat_events e
    join public.games g on g.id = e.game_id
    join public.schedules sc on sc.id = g.schedule_id
    where sc.season_id = p_season_id
      and not exists (select 1 from _picks p where p.team_id = e.team_id and p.player_id = e.player_id)
  ) then
    raise exception 'INVALID: 이미 기록이 있는 선수의 팀 소속은 바꿀 수 없습니다';
  end if;

  select coalesce(jsonb_agg(to_jsonb(dp)), '[]'::jsonb) into v_before from public.draft_picks dp where dp.season_id = p_season_id;
  delete from public.draft_picks where season_id = p_season_id;
  insert into public.draft_picks (season_id, team_id, pick_order, player_id)
  select p_season_id, p.team_id,
    (row_number() over (partition by p.team_id order by
      case when p.player_id = t.captain_player_id then 0 else 1 end, p.ord) - 1)::smallint,
    p.player_id
  from _picks p join public.teams t on t.id = p.team_id;
  perform public.log_change('draft_picks', p_season_id::text, 'replace', v_before, p_picks);
end $$;

-- ── 리그 생성 3단계: 일정·대진 ─────────────────────────────────
-- p_items: [{ seq, kind, round, day_index, game_date, venue,
--             games: [{ game_no, kind, quarters, black, white, record, referee }] }]
-- black/white/record/referee 값은 팀 슬롯(A~D) 또는 null(플레이오프 미정)이다.
create or replace function public.admin_create_schedules(p_season_id uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_tz text;
  v_item jsonb;
  v_game jsonb;
  v_schedule uuid;
  v_date date;
begin
  perform public.require_admin();
  select s.timezone into v_tz from public.seasons s where s.id = p_season_id;
  if v_tz is null then raise exception 'NOT_FOUND: 리그를 찾을 수 없습니다'; end if;
  if exists (
    select 1 from public.games g join public.schedules sc on sc.id = g.schedule_id
    where sc.season_id = p_season_id and g.status <> 'scheduled'
  ) or exists (
    select 1 from public.submissions su join public.schedules sc on sc.id = su.schedule_id where sc.season_id = p_season_id
  ) then
    raise exception 'INVALID: 이미 제출서나 경기 기록이 있어 일정을 다시 만들 수 없습니다. 일정별로 수정하세요';
  end if;

  delete from public.schedules where season_id = p_season_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_date := (v_item ->> 'game_date')::date;
    insert into public.schedules (season_id, kind, round, day_index, seq, game_date, venue, submission_opens_at, submission_deadline_at)
    values (
      p_season_id,
      coalesce(v_item ->> 'kind', 'regular'),
      (v_item ->> 'round')::smallint,
      (v_item ->> 'day_index')::smallint,
      (v_item ->> 'seq')::smallint,
      v_date,
      nullif(v_item ->> 'venue', ''),
      public.submission_opens(v_date, v_tz),
      public.submission_deadline(v_date, v_tz)
    ) returning id into v_schedule;

    for v_game in select value from jsonb_array_elements(v_item -> 'games') loop
      insert into public.games (schedule_id, game_no, kind, quarters, black_team_id, white_team_id, record_team_id, referee_team_id)
      values (
        v_schedule,
        (v_game ->> 'game_no')::smallint,
        coalesce(v_game ->> 'kind', 'regular'),
        (v_game ->> 'quarters')::smallint,
        (select t.id from public.teams t where t.season_id = p_season_id and t.slot = v_game ->> 'black'),
        (select t.id from public.teams t where t.season_id = p_season_id and t.slot = v_game ->> 'white'),
        (select t.id from public.teams t where t.season_id = p_season_id and t.slot = v_game ->> 'record'),
        (select t.id from public.teams t where t.season_id = p_season_id and t.slot = v_game ->> 'referee')
      );
    end loop;
  end loop;

  update public.seasons s set
    status = 'active',
    start_date = (select min(sc.game_date) from public.schedules sc where sc.season_id = p_season_id),
    end_date = (select max(sc.game_date) from public.schedules sc where sc.season_id = p_season_id)
  where s.id = p_season_id;
  perform public.log_change('schedules', p_season_id::text, 'create_all', null, p_items);
end $$;

create or replace function public.admin_update_schedule(p_schedule_id uuid, p_game_date date, p_venue text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_before jsonb; v_tz text; v_season uuid;
begin
  perform public.require_admin();
  select to_jsonb(sc), s.timezone, s.id into v_before, v_tz, v_season
  from public.schedules sc join public.seasons s on s.id = sc.season_id where sc.id = p_schedule_id;
  if v_before is null then raise exception 'NOT_FOUND: 일정을 찾을 수 없습니다'; end if;
  if exists (select 1 from public.games g where g.schedule_id = p_schedule_id and g.status in ('live', 'finalized')) then
    raise exception 'INVALID: 이미 시작한 경기가 있는 일정은 날짜를 바꿀 수 없습니다';
  end if;
  update public.schedules set
    game_date = p_game_date,
    venue = nullif(btrim(p_venue), ''),
    submission_opens_at = public.submission_opens(p_game_date, v_tz),
    submission_deadline_at = public.submission_deadline(p_game_date, v_tz)
  where id = p_schedule_id;
  update public.seasons s set
    start_date = (select min(sc.game_date) from public.schedules sc where sc.season_id = v_season),
    end_date = (select max(sc.game_date) from public.schedules sc where sc.season_id = v_season)
  where s.id = v_season;
  perform public.log_change('schedules', p_schedule_id::text, 'update', v_before,
    (select to_jsonb(sc) from public.schedules sc where sc.id = p_schedule_id));
end $$;

-- 경기 매치업·담당 팀 수정
create or replace function public.admin_update_game(
  p_game_id uuid, p_black uuid, p_white uuid, p_record uuid, p_referee uuid, p_quarters smallint
) returns void language plpgsql security definer set search_path = '' as $$
declare v_before jsonb; v_season uuid;
begin
  perform public.require_admin();
  select to_jsonb(g), sc.season_id into v_before, v_season
  from public.games g join public.schedules sc on sc.id = g.schedule_id where g.id = p_game_id;
  if v_before is null then raise exception 'NOT_FOUND: 경기를 찾을 수 없습니다'; end if;
  if v_before ->> 'status' <> 'scheduled' then
    raise exception 'INVALID: 예정 상태의 경기만 대진을 바꿀 수 있습니다';
  end if;
  if exists (
    select 1 from unnest(array[p_black, p_white, p_record, p_referee]) x(team_id)
    where x.team_id is not null
      and not exists (select 1 from public.teams t where t.id = x.team_id and t.season_id = v_season)
  ) then
    raise exception 'INVALID: 이 리그의 팀만 지정할 수 있습니다';
  end if;
  update public.games set
    black_team_id = p_black, white_team_id = p_white, record_team_id = p_record, referee_team_id = p_referee,
    quarters = coalesce(p_quarters, quarters)
  where id = p_game_id;
  perform public.log_change('games', p_game_id::text, 'update', v_before,
    (select to_jsonb(g) from public.games g where g.id = p_game_id));
end $$;

-- 마감 후 수정 권한(일정 단위)
create or replace function public.admin_set_schedule_unlock(p_schedule_id uuid, p_unlocked boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  update public.schedules set edit_unlocked = p_unlocked where id = p_schedule_id;
  if not found then raise exception 'NOT_FOUND: 일정을 찾을 수 없습니다'; end if;
  perform public.log_change('schedules', p_schedule_id::text, 'edit_unlocked', null,
    jsonb_build_object('edit_unlocked', p_unlocked));
end $$;

-- 설정: 몰수 처리 값
create or replace function public.admin_update_forfeit_settings(
  p_season_id uuid, p_points smallint, p_score smallint, p_conceded smallint
) returns void language plpgsql security definer set search_path = '' as $$
declare v_before jsonb;
begin
  perform public.require_admin();
  if p_points < 0 or p_score < 0 or p_conceded < 0 then raise exception 'INVALID: 0 이상의 값을 입력하세요'; end if;
  select jsonb_build_object('forfeit_points', forfeit_points, 'forfeit_score', forfeit_score, 'forfeit_conceded', forfeit_conceded)
    into v_before from public.seasons where id = p_season_id;
  if v_before is null then raise exception 'NOT_FOUND: 리그를 찾을 수 없습니다'; end if;
  update public.seasons set forfeit_points = p_points, forfeit_score = p_score, forfeit_conceded = p_conceded
    where id = p_season_id;
  perform public.log_change('seasons', p_season_id::text, 'forfeit_settings', v_before,
    jsonb_build_object('forfeit_points', p_points, 'forfeit_score', p_score, 'forfeit_conceded', p_conceded));
end $$;

-- ── 몰수 ─────────────────────────────────────────────────────
create or replace function public.admin_set_game_forfeit(p_game_id uuid, p_black boolean, p_white boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_game public.games;
begin
  perform public.require_admin();
  select * into v_game from public.games where id = p_game_id for update;
  if v_game.id is null then raise exception 'NOT_FOUND: 경기를 찾을 수 없습니다'; end if;
  if v_game.status = 'finalized' or exists (select 1 from public.stat_events e where e.game_id = p_game_id) then
    raise exception 'INVALID: 기록이 있거나 확정된 경기는 몰수로 바꿀 수 없습니다';
  end if;
  update public.games set
    black_forfeit = coalesce(p_black, false),
    white_forfeit = coalesce(p_white, false),
    status = case when coalesce(p_black, false) or coalesce(p_white, false) then 'forfeit' else 'scheduled' end,
    finalized_at = case when coalesce(p_black, false) or coalesce(p_white, false) then public.app_now() else null end
  where id = p_game_id;
  delete from public.game_sides where game_id = p_game_id;
  perform public.log_change('games', p_game_id::text, 'forfeit', to_jsonb(v_game),
    jsonb_build_object('black_forfeit', p_black, 'white_forfeit', p_white));
end $$;

-- 경기 당일까지 제출서를 내지 않은 팀의 당일 경기를 몰수 처리 (예약 작업 및 관리자 수동 실행)
-- ASSUMPTION(D-013): 정규 일정에만 적용한다.
create or replace function public.process_forfeits(p_date date default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count int := 0;
  r record;
begin
  for r in
    select g.id as game_id,
      not exists (select 1 from public.submissions su where su.schedule_id = sc.id and su.team_id = g.black_team_id and su.status = 'submitted') as black_missing,
      not exists (select 1 from public.submissions su where su.schedule_id = sc.id and su.team_id = g.white_team_id and su.status = 'submitted') as white_missing
    from public.games g
    join public.schedules sc on sc.id = g.schedule_id
    join public.seasons s on s.id = sc.season_id
    where sc.kind = 'regular'
      and s.status = 'active'
      and sc.game_date = coalesce(p_date, public.app_today(s.timezone))
      and g.status = 'scheduled'
      and g.black_team_id is not null and g.white_team_id is not null
  loop
    if r.black_missing or r.white_missing then
      update public.games set
        black_forfeit = r.black_missing, white_forfeit = r.white_missing,
        status = 'forfeit', finalized_at = public.app_now()
      where id = r.game_id;
      insert into public.change_log (target_table, target_id, action, after_data)
        values ('games', r.game_id::text, 'auto_forfeit',
          jsonb_build_object('black_forfeit', r.black_missing, 'white_forfeit', r.white_missing));
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;
revoke execute on function public.process_forfeits(date) from public, anon, authenticated;

create or replace function public.admin_process_forfeits(p_date date default null)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return public.process_forfeits(p_date);
end $$;

-- ── 플레이오프 ────────────────────────────────────────────────
-- 정규 순위(승점 → 득실차)로 4강 대진을 채운다: 4강1 = 1위 vs 4위, 4강2 = 3위 vs 2위.
-- 담당 팀 기본값: 4강1 기록 3위·심판 2위, 4강2 기록 4위·심판 1위 (관리자가 수정 가능).
create or replace function public.admin_fill_playoffs(p_season_id uuid, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_ranked uuid[];
  v_schedule uuid;
  v_tied boolean;
begin
  perform public.require_admin();
  if not p_force and exists (
    select 1 from public.games g join public.schedules sc on sc.id = g.schedule_id
    where sc.season_id = p_season_id and sc.kind = 'regular' and g.status not in ('finalized', 'forfeit')
  ) then
    raise exception 'INVALID: 정규 경기가 모두 끝나야 플레이오프 대진을 만들 수 있습니다';
  end if;
  select sc.id into v_schedule from public.schedules sc where sc.season_id = p_season_id and sc.kind = 'playoff';
  if v_schedule is null then raise exception 'NOT_FOUND: 플레이오프 일정이 없습니다'; end if;
  if exists (select 1 from public.games g where g.schedule_id = v_schedule and g.status <> 'scheduled') then
    raise exception 'INVALID: 이미 시작한 플레이오프는 다시 채울 수 없습니다';
  end if;

  select array_agg(st.team_id order by st.points desc, st.point_diff desc, st.slot) into v_ranked
  from public.standings st where st.season_id = p_season_id;
  select exists (
    select 1 from public.standings st where st.season_id = p_season_id group by st.rank having count(*) > 1
  ) into v_tied;

  update public.games set black_team_id = v_ranked[1], white_team_id = v_ranked[4], record_team_id = v_ranked[3], referee_team_id = v_ranked[2]
    where schedule_id = v_schedule and game_no = 1;
  update public.games set black_team_id = v_ranked[3], white_team_id = v_ranked[2], record_team_id = v_ranked[4], referee_team_id = v_ranked[1]
    where schedule_id = v_schedule and game_no = 2;
  update public.games set black_team_id = null, white_team_id = null, record_team_id = null, referee_team_id = null
    where schedule_id = v_schedule and game_no = 3;
  perform public.log_change('schedules', v_schedule::text, 'fill_playoffs', null, to_jsonb(v_ranked));
  return jsonb_build_object('ranked', to_jsonb(v_ranked), 'tied_rank', v_tied);
end $$;

-- 4강 두 경기가 확정되면 결승(블랙 = 4강1 승자, 화이트 = 4강2 승자)과 담당 팀(4강 패자)을 채운다.
create or replace function public.resolve_playoff_final(p_schedule_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  w1 uuid; l1 uuid; w2 uuid; l2 uuid;
begin
  select r.team_id into w1 from public.team_game_results r join public.games g on g.id = r.game_id
    where g.schedule_id = p_schedule_id and g.game_no = 1 and r.result = 'W';
  select r.team_id into l1 from public.team_game_results r join public.games g on g.id = r.game_id
    where g.schedule_id = p_schedule_id and g.game_no = 1 and r.result = 'L';
  select r.team_id into w2 from public.team_game_results r join public.games g on g.id = r.game_id
    where g.schedule_id = p_schedule_id and g.game_no = 2 and r.result = 'W';
  select r.team_id into l2 from public.team_game_results r join public.games g on g.id = r.game_id
    where g.schedule_id = p_schedule_id and g.game_no = 2 and r.result = 'L';
  if w1 is not null and w2 is not null then
    update public.games set black_team_id = w1, white_team_id = w2, record_team_id = l1, referee_team_id = l2
      where schedule_id = p_schedule_id and game_no = 3 and status = 'scheduled';
  end if;
end $$;
revoke execute on function public.resolve_playoff_final(uuid) from public, anon, authenticated;

-- ── 계정 ─────────────────────────────────────────────────────
create or replace function public.admin_link_profile(p_profile_id uuid, p_player_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  if p_player_id is not null and exists (select 1 from public.profiles p where p.player_id = p_player_id and p.id <> p_profile_id) then
    raise exception 'INVALID: 이 선수는 이미 다른 계정에 연결되어 있습니다';
  end if;
  update public.profiles set player_id = p_player_id where id = p_profile_id;
  if not found then raise exception 'NOT_FOUND: 계정을 찾을 수 없습니다'; end if;
  perform public.log_change('profiles', p_profile_id::text, 'link_player', null, jsonb_build_object('player_id', p_player_id));
end $$;

create or replace function public.admin_set_admin(p_profile_id uuid, p_is_admin boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  if not p_is_admin and p_profile_id = auth.uid() then
    raise exception 'INVALID: 자기 자신의 관리자 권한은 해제할 수 없습니다';
  end if;
  update public.profiles set is_admin = p_is_admin where id = p_profile_id;
  if not found then raise exception 'NOT_FOUND: 계정을 찾을 수 없습니다'; end if;
  perform public.log_change('profiles', p_profile_id::text, 'set_admin', null, jsonb_build_object('is_admin', p_is_admin));
end $$;

-- 본인 프로필 이름 수정 (연락처는 선택)
create or replace function public.update_my_profile(p_display_name text, p_phone text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'FORBIDDEN: 로그인이 필요합니다' using errcode = '42501'; end if;
  update public.profiles set display_name = nullif(btrim(p_display_name), ''), phone = nullif(btrim(p_phone), '')
    where id = auth.uid();
end $$;
