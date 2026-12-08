-- 기록지 RPC (정의서 4장 기록지, 5장 실시간 동기화)
-- 기록 원본은 +1/-1 이벤트. (device_id, device_seq)로 멱등 처리한다. 실행 취소는 보상 이벤트(undo_of)로 남긴다.

create or replace function public.side_team_id(p_game public.games, p_side text) returns uuid
language sql immutable set search_path = '' as $$
  select case p_side when 'black' then p_game.black_team_id when 'white' then p_game.white_team_id end
$$;

-- 경기 룸 [기록 시작하기]: 배정된 기록지 담당만, 경기 당일에, 아직 다른 기록자가 맡지 않은 편을 점유
create or replace function public.claim_side(p_game_id uuid, p_side text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_game public.games;
  v_date date;
  v_tz text;
  v_uid uuid := auth.uid();
  v_existing public.game_sides;
  v_team uuid;
  v_on_court uuid[];
begin
  if v_uid is null then raise exception 'FORBIDDEN: 로그인이 필요합니다' using errcode = '42501'; end if;
  if p_side not in ('black', 'white') then raise exception 'INVALID: 편은 black 또는 white입니다'; end if;

  select g.* into v_game from public.games g where g.id = p_game_id for update;
  if v_game.id is null then raise exception 'NOT_FOUND: 경기를 찾을 수 없습니다'; end if;
  select sc.game_date, s.timezone into v_date, v_tz
    from public.schedules sc join public.seasons s on s.id = sc.season_id where sc.id = v_game.schedule_id;

  if v_game.status in ('finalized', 'forfeit') then raise exception 'GAME_CLOSED: 이미 확정된 경기입니다'; end if;
  if v_game.black_team_id is null or v_game.white_team_id is null then raise exception 'INVALID: 대진이 정해지지 않은 경기입니다'; end if;

  if not public.is_admin() then
    if not exists (
      select 1 from public.record_assignments r
      where r.game_id = p_game_id and r.role = 'scoresheet' and r.player_id = public.my_player_id()
    ) then
      raise exception 'FORBIDDEN: 이 경기의 기록지 담당만 기록을 시작할 수 있습니다' using errcode = '42501';
    end if;
    if public.app_today(v_tz) <> v_date then
      raise exception 'NOT_GAME_DAY: 경기 당일에만 기록을 시작할 수 있습니다';
    end if;
  end if;

  select * into v_existing from public.game_sides gs where gs.game_id = p_game_id and gs.side = p_side;
  if v_existing.game_id is not null then
    if v_existing.recorder_user_id = v_uid then
      return to_jsonb(v_existing);
    end if;
    raise exception 'SIDE_TAKEN: 다른 기록자가 이미 이 편을 기록 중입니다';
  end if;
  if exists (select 1 from public.game_sides gs where gs.game_id = p_game_id and gs.recorder_user_id = v_uid) then
    raise exception 'ALREADY_RECORDING: 이미 다른 편을 기록 중입니다. 한 사람은 한 편만 기록합니다';
  end if;

  v_team := public.side_team_id(v_game, p_side);
  select coalesce(array_agg(ql.player_id order by e.entry_no), '{}') into v_on_court
    from public.quarter_lineups ql
    left join public.entries e on e.game_id = ql.game_id and e.player_id = ql.player_id
    where ql.game_id = p_game_id and ql.team_id = v_team and ql.quarter = 1;

  insert into public.game_sides (game_id, side, recorder_user_id, recorder_player_id, current_quarter, on_court)
    values (p_game_id, p_side, v_uid, public.my_player_id(), 1, v_on_court)
    returning * into v_existing;

  if v_game.status = 'scheduled' then
    update public.games set status = 'live', started_at = public.app_now() where id = p_game_id;
  end if;
  return to_jsonb(v_existing);
end $$;

-- 호출자가 이 경기의 해당 팀(편)을 기록할 수 있는지
create or replace function public.can_record_team(p_game public.games, p_team_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select
    p_team_id in (p_game.black_team_id, p_game.white_team_id)
    and (
      public.is_admin()
      or (
        p_game.status = 'live'
        and exists (
          select 1 from public.game_sides gs
          where gs.game_id = p_game.id and gs.recorder_user_id = auth.uid()
            and gs.finished_at is null
            and public.side_team_id(p_game, gs.side) = p_team_id
        )
      )
    )
$$;

-- stat.add / stat.undo 일괄 적용. 결과: [{ id, status: applied|duplicate|rejected, reason? }]
-- 이벤트 형식: { id, game_id, team_id, player_id, stat, delta, quarter, device_id, device_seq, client_created_at, undo_of? }
-- undo_of가 있으면 해당 이벤트를 되돌리는 보상 이벤트이며 player/stat/delta/quarter는 서버가 원본에서 채운다.
create or replace function public.apply_stat_events(p_events jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ev jsonb;
  v_result jsonb := '[]'::jsonb;
  v_id uuid;
  v_game public.games;
  v_locked uuid[] := '{}';
  v_team uuid;
  v_player uuid;
  v_stat text;
  v_delta smallint;
  v_quarter smallint;
  v_undo_of uuid;
  v_target public.stat_events;
  v_current int;
  v_reason text;
  v_season uuid;
  v_row public.stat_events;
begin
  if auth.uid() is null then raise exception 'FORBIDDEN: 로그인이 필요합니다' using errcode = '42501'; end if;
  if jsonb_typeof(p_events) <> 'array' then raise exception 'INVALID: 이벤트 배열이 필요합니다'; end if;

  for v_ev in select value from jsonb_array_elements(p_events) loop
    v_reason := null;
    v_id := (v_ev ->> 'id')::uuid;

    -- 중복 수신: 같은 이벤트 ID 또는 같은 기기 순번이면 한 번만 반영
    if exists (
      select 1 from public.stat_events e
      where e.id = v_id or (e.device_id = v_ev ->> 'device_id' and e.device_seq = (v_ev ->> 'device_seq')::int)
    ) then
      v_result := v_result || jsonb_build_object('id', v_id, 'status', 'duplicate');
      continue;
    end if;

    select g.* into v_game from public.games g where g.id = (v_ev ->> 'game_id')::uuid;
    if v_game.id is null then
      v_result := v_result || jsonb_build_object('id', v_id, 'status', 'rejected', 'reason', 'GAME_NOT_FOUND');
      continue;
    end if;
    if not (v_game.id = any (v_locked)) then
      perform pg_advisory_xact_lock(hashtext('game:' || v_game.id::text));
      v_locked := array_append(v_locked, v_game.id);
    end if;

    v_undo_of := nullif(v_ev ->> 'undo_of', '')::uuid;
    if v_undo_of is not null then
      select e.* into v_target from public.stat_events e where e.id = v_undo_of;
      if v_target.id is null or v_target.game_id <> v_game.id then
        v_reason := 'UNDO_TARGET_NOT_FOUND';
      elsif v_target.undo_of is not null then
        v_reason := 'CANNOT_UNDO_UNDO';
      elsif exists (select 1 from public.stat_events e where e.undo_of = v_undo_of) then
        v_reason := 'ALREADY_UNDONE';
      else
        v_team := v_target.team_id; v_player := v_target.player_id; v_stat := v_target.stat;
        v_delta := -v_target.delta; v_quarter := v_target.quarter;
      end if;
    else
      v_team := (v_ev ->> 'team_id')::uuid;
      v_player := (v_ev ->> 'player_id')::uuid;
      v_stat := v_ev ->> 'stat';
      v_delta := (v_ev ->> 'delta')::smallint;
      v_quarter := (v_ev ->> 'quarter')::smallint;
      if v_stat is null or v_stat not in ('fg2', 'fg3', 'ft', 'reb', 'ast', 'stl', 'blk', 'foul') then
        v_reason := 'INVALID_STAT';
      elsif v_delta is null or v_delta not in (-1, 1) then
        v_reason := 'INVALID_DELTA';
      elsif v_quarter is null or v_quarter < 1 or v_quarter > v_game.quarters + v_game.overtime_count then
        v_reason := 'INVALID_QUARTER';
      end if;
    end if;

    if v_reason is null and not public.can_record_team(v_game, v_team) then
      v_reason := 'FORBIDDEN';
    end if;
    if v_reason is null then
      select sc.season_id into v_season from public.schedules sc where sc.id = v_game.schedule_id;
      if not exists (select 1 from public.draft_picks dp where dp.team_id = v_team and dp.player_id = v_player and dp.season_id = v_season) then
        v_reason := 'PLAYER_NOT_IN_TEAM';
      end if;
    end if;
    if v_reason is null and v_delta = -1 then
      select coalesce(sum(e.delta), 0) into v_current from public.stat_events e
        where e.game_id = v_game.id and e.team_id = v_team and e.player_id = v_player and e.stat = v_stat;
      if v_current <= 0 then v_reason := 'BELOW_ZERO'; end if;
    end if;

    if v_reason is not null then
      v_result := v_result || jsonb_build_object('id', v_id, 'status', 'rejected', 'reason', v_reason);
      continue;
    end if;

    insert into public.stat_events (id, game_id, team_id, player_id, stat, delta, quarter, recorder_user_id,
      device_id, device_seq, client_created_at, undo_of)
    values (v_id, v_game.id, v_team, v_player, v_stat, v_delta, v_quarter, auth.uid(),
      v_ev ->> 'device_id', (v_ev ->> 'device_seq')::int, nullif(v_ev ->> 'client_created_at', '')::timestamptz, v_undo_of)
    returning * into v_row;

    if v_game.status = 'finalized' then
      perform public.log_change('stat_events', v_id::text, 'admin_correction', null, to_jsonb(v_row));
    end if;
    v_result := v_result || jsonb_build_object('id', v_id, 'status', 'applied');
  end loop;
  return v_result;
end $$;

-- quarter.change / lineup.change: 현재 쿼터와 코트 위 5명
create or replace function public.set_side_state(p_game_id uuid, p_side text, p_quarter smallint, p_on_court uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_game public.games;
  v_team uuid;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if v_game.id is null then raise exception 'NOT_FOUND: 경기를 찾을 수 없습니다'; end if;
  v_team := public.side_team_id(v_game, p_side);
  if v_team is null or not public.can_record_team(v_game, v_team) then
    raise exception 'FORBIDDEN: 이 편의 기록자만 바꿀 수 있습니다' using errcode = '42501';
  end if;
  if p_quarter < 1 or p_quarter > v_game.quarters + v_game.overtime_count then
    raise exception 'INVALID: 쿼터 범위를 벗어났습니다';
  end if;
  if cardinality(coalesce(p_on_court, '{}')) > 5
    or cardinality(coalesce(p_on_court, '{}')) <> (select count(distinct x) from unnest(coalesce(p_on_court, '{}')) x) then
    raise exception 'INVALID: 코트 위 선수는 서로 다른 5명까지입니다';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_on_court, '{}')) x(pid)
    join public.schedules sc on sc.id = v_game.schedule_id
    where not exists (select 1 from public.draft_picks dp where dp.team_id = v_team and dp.player_id = x.pid and dp.season_id = sc.season_id)
  ) then
    raise exception 'INVALID: 팀 소속 선수만 출전할 수 있습니다';
  end if;
  update public.game_sides set current_quarter = p_quarter, on_court = coalesce(p_on_court, '{}')
    where game_id = p_game_id and side = p_side;
  if not found and not public.is_admin() then raise exception 'NOT_FOUND: 기록 중인 편이 아닙니다'; end if;
end $$;

-- 연장 추가: 마지막 쿼터(또는 연장)가 동점일 때. 정규 경기는 연장 1회, 플레이오프는 재연장 가능.
-- p_expected_count: 호출자가 알고 있는 현재 연장 수. 이미 상대가 추가했다면 그대로 반환(멱등).
create or replace function public.add_overtime(p_game_id uuid, p_expected_count smallint)
returns smallint language plpgsql security definer set search_path = '' as $$
declare
  v_game public.games;
  v_black int; v_white int;
begin
  select g.* into v_game from public.games g where g.id = p_game_id for update;
  if v_game.id is null then raise exception 'NOT_FOUND: 경기를 찾을 수 없습니다'; end if;
  if not public.is_admin() and not exists (
    select 1 from public.game_sides gs where gs.game_id = p_game_id and gs.recorder_user_id = auth.uid()
  ) then
    raise exception 'FORBIDDEN: 이 경기의 기록자만 연장을 추가할 수 있습니다' using errcode = '42501';
  end if;
  if v_game.overtime_count <> p_expected_count then
    return v_game.overtime_count;
  end if;
  if v_game.status <> 'live' then raise exception 'INVALID: 진행 중인 경기만 연장을 추가할 수 있습니다'; end if;
  select gs.black_score, gs.white_score into v_black, v_white from public.game_scores gs where gs.game_id = p_game_id;
  if v_black <> v_white then raise exception 'NOT_TIED: 동점일 때만 연장을 추가할 수 있습니다'; end if;
  if v_game.kind = 'regular' and v_game.overtime_count >= 1 then
    raise exception 'INVALID: 정규 경기는 연장 1회까지입니다. 연장까지 동점이면 무승부입니다';
  end if;
  update public.games set overtime_count = overtime_count + 1 where id = p_game_id;
  update public.game_sides set finished_at = null, current_quarter = v_game.quarters + v_game.overtime_count + 1, on_court = '{}'
    where game_id = p_game_id;
  return v_game.overtime_count + 1;
end $$;

-- 플레이오프 승부 자유투 승자 입력 (점수에는 넣지 않음)
create or replace function public.set_shootout_winner(p_game_id uuid, p_team_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_game public.games;
  v_black int; v_white int;
begin
  select g.* into v_game from public.games g where g.id = p_game_id for update;
  if v_game.id is null then raise exception 'NOT_FOUND: 경기를 찾을 수 없습니다'; end if;
  if not public.is_admin() and not exists (
    select 1 from public.game_sides gs where gs.game_id = p_game_id and gs.recorder_user_id = auth.uid()
  ) then
    raise exception 'FORBIDDEN: 이 경기의 기록자만 입력할 수 있습니다' using errcode = '42501';
  end if;
  if v_game.kind = 'regular' then raise exception 'INVALID: 승부 자유투는 플레이오프에서만 입력합니다'; end if;
  if v_game.overtime_count < 1 then raise exception 'INVALID: 연장 후에도 동점일 때 승부 자유투를 입력합니다'; end if;
  if p_team_id is not null and p_team_id not in (v_game.black_team_id, v_game.white_team_id) then
    raise exception 'INVALID: 이 경기의 팀이 아닙니다';
  end if;
  select gs.black_score, gs.white_score into v_black, v_white from public.game_scores gs where gs.game_id = p_game_id;
  if p_team_id is not null and v_black <> v_white then raise exception 'NOT_TIED: 동점이 아닙니다'; end if;
  update public.games set shootout_winner_team_id = p_team_id where id = p_game_id;
end $$;

-- 확정 처리(내부): 동점 규칙 검증 후 확정, 플레이오프 진행·우승 반영
create or replace function public.finalize_game_internal(p_game_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_game public.games;
  v_black int; v_white int;
  v_season uuid;
  v_winner uuid;
begin
  select g.* into v_game from public.games g where g.id = p_game_id for update;
  select gs.black_score, gs.white_score into v_black, v_white from public.game_scores gs where gs.game_id = p_game_id;
  if v_black = v_white then
    if v_game.overtime_count = 0 then
      raise exception 'TIE_NEEDS_OVERTIME: 동점입니다. 연장을 추가하세요';
    end if;
    if v_game.kind <> 'regular' and v_game.shootout_winner_team_id is null then
      raise exception 'TIE_NEEDS_SHOOTOUT: 동점입니다. 재연장을 하거나 승부 자유투 승자를 입력하세요';
    end if;
  elsif v_game.shootout_winner_team_id is not null then
    update public.games set shootout_winner_team_id = null where id = p_game_id;
  end if;

  update public.games set status = 'finalized', finalized_at = public.app_now() where id = p_game_id;

  if v_game.kind = 'semifinal' then
    perform public.resolve_playoff_final(v_game.schedule_id);
  elsif v_game.kind = 'final' then
    select sc.season_id into v_season from public.schedules sc where sc.id = v_game.schedule_id;
    select r.team_id into v_winner from public.team_game_results r where r.game_id = p_game_id and r.result = 'W';
    update public.seasons set champion_team_id = v_winner, status = 'completed' where id = v_season;
  end if;
end $$;
revoke execute on function public.finalize_game_internal(uuid) from public, anon, authenticated;

-- 기록 종료: 양 팀 기록자가 모두 종료하면 확정
create or replace function public.finish_side(p_game_id uuid, p_side text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_game public.games;
  v_open int;
begin
  select g.* into v_game from public.games g where g.id = p_game_id for update;
  if v_game.id is null then raise exception 'NOT_FOUND: 경기를 찾을 수 없습니다'; end if;
  if v_game.status = 'finalized' then return 'finalized'; end if;
  if v_game.status <> 'live' then raise exception 'INVALID: 진행 중인 경기가 아닙니다'; end if;
  update public.game_sides set finished_at = coalesce(finished_at, public.app_now())
    where game_id = p_game_id and side = p_side and (recorder_user_id = auth.uid() or public.is_admin());
  if not found then raise exception 'FORBIDDEN: 자기 편의 기록만 종료할 수 있습니다' using errcode = '42501'; end if;

  select 2 - count(*) filter (where gs.finished_at is not null) into v_open
    from public.game_sides gs where gs.game_id = p_game_id;
  if v_open = 0 then
    perform public.finalize_game_internal(p_game_id);
    return 'finalized';
  end if;
  return 'waiting';
end $$;

-- 기록 종료 취소(확정 전)
create or replace function public.reopen_side(p_game_id uuid, p_side text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.games g where g.id = p_game_id and g.status = 'finalized') then
    raise exception 'GAME_CLOSED: 이미 확정된 경기입니다. 관리자만 수정할 수 있습니다';
  end if;
  update public.game_sides set finished_at = null
    where game_id = p_game_id and side = p_side and (recorder_user_id = auth.uid() or public.is_admin());
  if not found then raise exception 'FORBIDDEN: 자기 편만 다시 열 수 있습니다' using errcode = '42501'; end if;
end $$;

-- 관리자: 강제 확정 / 확정 해제
create or replace function public.admin_finalize_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  if not exists (select 1 from public.games g where g.id = p_game_id and g.status in ('scheduled', 'live')) then
    raise exception 'INVALID: 예정 또는 진행 중인 경기만 확정할 수 있습니다';
  end if;
  perform public.finalize_game_internal(p_game_id);
  perform public.log_change('games', p_game_id::text, 'admin_finalize', null, null);
end $$;

create or replace function public.admin_reopen_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_game public.games;
begin
  perform public.require_admin();
  select g.* into v_game from public.games g where g.id = p_game_id for update;
  if v_game.status <> 'finalized' then raise exception 'INVALID: 확정된 경기만 다시 열 수 있습니다'; end if;
  update public.games set status = 'live', finalized_at = null where id = p_game_id;
  update public.game_sides set finished_at = null where game_id = p_game_id;
  if v_game.kind = 'final' then
    update public.seasons s set champion_team_id = null, status = 'active'
      from public.schedules sc where sc.id = v_game.schedule_id and s.id = sc.season_id;
  end if;
  perform public.log_change('games', p_game_id::text, 'admin_reopen', to_jsonb(v_game), null);
end $$;

-- 스냅샷: 새 연결은 현재 경기 상태 전체를 먼저 받는다
create or replace function public.get_game_snapshot(p_game_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'game', (select to_jsonb(g) from public.games g where g.id = p_game_id),
    'sides', coalesce((select jsonb_agg(to_jsonb(gs)) from public.game_sides gs where gs.game_id = p_game_id), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'game_id', e.game_id, 'team_id', e.team_id, 'player_id', e.player_id, 'stat', e.stat,
        'delta', e.delta, 'quarter', e.quarter, 'device_id', e.device_id, 'device_seq', e.device_seq,
        'undo_of', e.undo_of, 'created_at', e.created_at, 'recorder_user_id', e.recorder_user_id
      ) order by e.created_at, e.device_seq)
      from public.stat_events e where e.game_id = p_game_id), '[]'::jsonb),
    'server_time', public.app_now()
  )
$$;
