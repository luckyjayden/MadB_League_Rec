-- 주장 제출서 RPC (정의서 3장 "제출 규칙", "제출서 작성")
-- 작성 기간: D-5(월) 00:00 ~ D-2(목) 24:00. 마감 후에는 관리자가 연 일정만 수정 가능. 관리자는 언제든 대리 제출.

-- 제출서 현재 상태를 JSON으로 (변경 이력 비교용)
create or replace function public.submission_snapshot(p_schedule_id uuid, p_team_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status', (select su.status from public.submissions su where su.schedule_id = p_schedule_id and su.team_id = p_team_id),
    'attendees', coalesce((
      select jsonb_agg(a.player_id order by a.player_id) from public.attendees a
      join public.submissions su on su.id = a.submission_id
      where su.schedule_id = p_schedule_id and su.team_id = p_team_id), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object('game_id', e.game_id, 'player_id', e.player_id, 'entry_no', e.entry_no) order by e.game_id, e.entry_no)
      from public.entries e join public.games g on g.id = e.game_id
      where g.schedule_id = p_schedule_id and e.team_id = p_team_id), '[]'::jsonb),
    'lineups', coalesce((
      select jsonb_agg(jsonb_build_object('game_id', q.game_id, 'quarter', q.quarter, 'player_id', q.player_id) order by q.game_id, q.quarter, q.player_id)
      from public.quarter_lineups q join public.games g on g.id = q.game_id
      where g.schedule_id = p_schedule_id and q.team_id = p_team_id), '[]'::jsonb),
    'record_assignments', coalesce((
      select jsonb_agg(jsonb_build_object('game_id', r.game_id, 'player_id', r.player_id, 'role', r.role) order by r.game_id, r.role, r.player_id)
      from public.record_assignments r join public.games g on g.id = r.game_id
      where g.schedule_id = p_schedule_id and r.team_id = p_team_id), '[]'::jsonb),
    'referee_assignments', coalesce((
      select jsonb_agg(jsonb_build_object('game_id', r.game_id, 'player_id', r.player_id) order by r.game_id, r.player_id)
      from public.referee_assignments r join public.games g on g.id = r.game_id
      where g.schedule_id = p_schedule_id and r.team_id = p_team_id), '[]'::jsonb)
  )
$$;

-- p_payload:
-- {
--   "attendees": [player_id...],
--   "games": [{ "game_id": uuid, "entries": [player_id 순서대로], "lineups": [{ "quarter": 1, "player_ids": [...] }] }],
--   "record_assignments": [{ "game_id": uuid, "player_id": uuid, "role": "scoreboard"|"scoresheet" }],
--   "referee_assignments": [{ "game_id": uuid, "player_id": uuid }]
-- }
-- p_submit=false면 임시 저장(완결성 검사 생략). 한 번 제출한 제출서는 이후 저장도 제출로 취급해 완결성을 검사한다.
create or replace function public.save_submission(p_schedule_id uuid, p_team_id uuid, p_payload jsonb, p_submit boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_season uuid;
  v_submission uuid;
  v_existing_status text;
  v_submit boolean;
  v_before jsonb;
  v_is_admin boolean := public.is_admin();
  v_game jsonb;
  v_lineup jsonb;
  v_game_id uuid;
  v_quarters smallint;
  v_entries uuid[];
  v_players uuid[];
  v_attendees uuid[];
  v_bad text;
  v_cnt int;
  g record;
begin
  if auth.uid() is null then raise exception 'FORBIDDEN: 로그인이 필요합니다' using errcode = '42501'; end if;

  select sc.season_id into v_season from public.schedules sc
    join public.teams t on t.season_id = sc.season_id and t.id = p_team_id
    where sc.id = p_schedule_id;
  if v_season is null then raise exception 'NOT_FOUND: 일정 또는 팀을 찾을 수 없습니다'; end if;

  if not public.can_edit_submission(p_schedule_id, p_team_id) then
    if public.is_captain_of(p_team_id) then
      raise exception 'SUBMISSION_LOCKED: 제출 기간이 아닙니다. 마감 후 수정은 관리자에게 요청하세요' using errcode = '42501';
    end if;
    raise exception 'FORBIDDEN: 자기 팀의 제출서만 작성할 수 있습니다' using errcode = '42501';
  end if;

  select su.id, su.status into v_submission, v_existing_status
    from public.submissions su where su.schedule_id = p_schedule_id and su.team_id = p_team_id;
  v_submit := p_submit or v_existing_status = 'submitted';

  -- 참석자: 팀 소속 선수만
  select coalesce(array_agg(distinct x::uuid), '{}') into v_attendees
    from jsonb_array_elements_text(coalesce(p_payload -> 'attendees', '[]'::jsonb)) x;
  if exists (
    select 1 from unnest(v_attendees) a(pid)
    where not exists (select 1 from public.draft_picks dp where dp.team_id = p_team_id and dp.player_id = a.pid)
  ) then
    raise exception 'INVALID: 팀 소속이 아닌 참석자가 있습니다';
  end if;

  -- 진행 중이거나 끝난 경기의 명단은 주장이 바꿀 수 없다.
  if not v_is_admin and exists (
    select 1 from public.games gg
    where gg.schedule_id = p_schedule_id and gg.status <> 'scheduled'
      and p_team_id in (gg.black_team_id, gg.white_team_id, gg.record_team_id, gg.referee_team_id)
  ) then
    raise exception 'INVALID: 이미 시작한 경기가 있어 제출서를 수정할 수 없습니다';
  end if;

  v_before := public.submission_snapshot(p_schedule_id, p_team_id);

  if v_submission is null then
    insert into public.submissions (schedule_id, team_id, status) values (p_schedule_id, p_team_id, 'draft')
      returning id into v_submission;
  end if;

  delete from public.attendees where submission_id = v_submission;
  insert into public.attendees (submission_id, player_id) select v_submission, a from unnest(v_attendees) a;

  -- 이 팀이 관련된 경기의 기존 명단·배정 삭제 후 재작성
  delete from public.entries e using public.games gg
    where e.game_id = gg.id and gg.schedule_id = p_schedule_id and e.team_id = p_team_id;
  delete from public.quarter_lineups q using public.games gg
    where q.game_id = gg.id and gg.schedule_id = p_schedule_id and q.team_id = p_team_id;
  delete from public.record_assignments r using public.games gg
    where r.game_id = gg.id and gg.schedule_id = p_schedule_id and r.team_id = p_team_id;
  delete from public.referee_assignments r using public.games gg
    where r.game_id = gg.id and gg.schedule_id = p_schedule_id and r.team_id = p_team_id;

  -- 경기별 엔트리·쿼터별 출전 명단
  for v_game in select value from jsonb_array_elements(coalesce(p_payload -> 'games', '[]'::jsonb)) loop
    v_game_id := (v_game ->> 'game_id')::uuid;
    select gg.quarters into v_quarters from public.games gg
      where gg.id = v_game_id and gg.schedule_id = p_schedule_id and p_team_id in (gg.black_team_id, gg.white_team_id);
    if v_quarters is null then raise exception 'INVALID: 우리 팀이 뛰지 않는 경기의 엔트리입니다'; end if;

    select coalesce(array_agg(x::uuid order by o), '{}') into v_entries
      from jsonb_array_elements_text(coalesce(v_game -> 'entries', '[]'::jsonb)) with ordinality t(x, o);
    if cardinality(v_entries) <> (select count(distinct e) from unnest(v_entries) e) then
      raise exception 'INVALID: 엔트리에 같은 선수가 두 번 있습니다';
    end if;
    if not (v_entries <@ v_attendees) then raise exception 'INVALID: 엔트리는 참석자 중에서만 고를 수 있습니다'; end if;
    insert into public.entries (game_id, team_id, player_id, entry_no)
      select v_game_id, p_team_id, e, o::smallint from unnest(v_entries) with ordinality t(e, o);

    for v_lineup in select value from jsonb_array_elements(coalesce(v_game -> 'lineups', '[]'::jsonb)) loop
      if (v_lineup ->> 'quarter')::int not between 1 and v_quarters then
        raise exception 'INVALID: 경기 쿼터 범위를 벗어난 출전 명단입니다';
      end if;
      select coalesce(array_agg(distinct x::uuid), '{}') into v_players
        from jsonb_array_elements_text(coalesce(v_lineup -> 'player_ids', '[]'::jsonb)) x;
      if cardinality(v_players) > 5 then raise exception 'INVALID: 한 쿼터 출전은 5명까지입니다'; end if;
      if not (v_players <@ v_entries) then raise exception 'INVALID: 쿼터 출전 선수는 그 경기 엔트리에 있어야 합니다'; end if;
      insert into public.quarter_lineups (game_id, team_id, quarter, player_id)
        select v_game_id, p_team_id, (v_lineup ->> 'quarter')::smallint, pl from unnest(v_players) pl;
    end loop;
  end loop;

  -- 담당 배정은 이 일정의 경기에만
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_payload -> 'record_assignments', '[]'::jsonb)
      || coalesce(p_payload -> 'referee_assignments', '[]'::jsonb)) x
    where not exists (select 1 from public.games gg where gg.id = (x ->> 'game_id')::uuid and gg.schedule_id = p_schedule_id)
  ) then
    raise exception 'INVALID: 이 일정의 경기가 아닌 담당 배정이 있습니다';
  end if;

  -- 기록 담당(전광판 1, 기록지 2)
  insert into public.record_assignments (game_id, team_id, player_id, role)
  select (x ->> 'game_id')::uuid, p_team_id, (x ->> 'player_id')::uuid, x ->> 'role'
  from jsonb_array_elements(coalesce(p_payload -> 'record_assignments', '[]'::jsonb)) x;
  if exists (
    select 1 from public.record_assignments r join public.games gg on gg.id = r.game_id
    where r.team_id = p_team_id and gg.schedule_id = p_schedule_id
      and (gg.record_team_id is distinct from p_team_id or not (r.player_id = any (v_attendees)))
  ) or exists (
    select 1 from public.record_assignments r join public.games gg on gg.id = r.game_id
    where r.team_id = p_team_id and gg.schedule_id = p_schedule_id
    group by r.game_id, r.role
    having count(*) > case when r.role = 'scoreboard' then 1 else 2 end
  ) or exists (
    select 1 from public.record_assignments r join public.games gg on gg.id = r.game_id
    where r.team_id = p_team_id and gg.schedule_id = p_schedule_id
    group by r.game_id, r.player_id having count(*) > 1
  ) then
    raise exception 'INVALID: 기록 담당은 우리 팀이 기록을 맡은 경기에 참석자 중 전광판 1명, 기록지 2명(서로 다른 사람)입니다';
  end if;

  -- 심판 담당(3명)
  insert into public.referee_assignments (game_id, team_id, player_id)
  select (x ->> 'game_id')::uuid, p_team_id, (x ->> 'player_id')::uuid
  from jsonb_array_elements(coalesce(p_payload -> 'referee_assignments', '[]'::jsonb)) x;
  if exists (
    select 1 from public.referee_assignments r join public.games gg on gg.id = r.game_id
    where r.team_id = p_team_id and gg.schedule_id = p_schedule_id
      and (gg.referee_team_id is distinct from p_team_id or not (r.player_id = any (v_attendees)))
  ) or exists (
    select 1 from public.referee_assignments r join public.games gg on gg.id = r.game_id
    where r.team_id = p_team_id and gg.schedule_id = p_schedule_id
    group by r.game_id having count(*) > 3
  ) then
    raise exception 'INVALID: 심판 담당은 우리 팀이 심판을 맡은 경기에 참석자 중 3명입니다';
  end if;

  -- 제출 시 완결성 검사
  if v_submit then
    if cardinality(v_attendees) = 0 then raise exception 'INCOMPLETE: 참석자를 입력하세요'; end if;
    for g in
      select gg.id, gg.game_no, gg.quarters, gg.record_team_id, gg.referee_team_id, gg.black_team_id, gg.white_team_id
      from public.games gg where gg.schedule_id = p_schedule_id
        and p_team_id in (gg.black_team_id, gg.white_team_id, gg.record_team_id, gg.referee_team_id)
    loop
      if p_team_id in (g.black_team_id, g.white_team_id) then
        select count(*) into v_cnt from public.entries e where e.game_id = g.id and e.team_id = p_team_id;
        if v_cnt < 5 then raise exception 'INCOMPLETE: %경기 엔트리는 5명 이상이어야 합니다', g.game_no; end if;
        select string_agg(q::text, ', ') into v_bad from generate_series(1, g.quarters) q
          where (select count(*) from public.quarter_lineups ql where ql.game_id = g.id and ql.team_id = p_team_id and ql.quarter = q) <> 5;
        if v_bad is not null then raise exception 'INCOMPLETE: %경기 %쿼터 출전 명단이 5명이 아닙니다', g.game_no, v_bad; end if;
      end if;
      if g.record_team_id = p_team_id then
        if (select count(*) from public.record_assignments r where r.game_id = g.id and r.role = 'scoreboard') <> 1
          or (select count(*) from public.record_assignments r where r.game_id = g.id and r.role = 'scoresheet') <> 2 then
          raise exception 'INCOMPLETE: %경기 전광판 1명, 기록지 2명을 지정하세요', g.game_no;
        end if;
      end if;
      if g.referee_team_id = p_team_id then
        if (select count(*) from public.referee_assignments r where r.game_id = g.id) <> 3 then
          raise exception 'INCOMPLETE: %경기 심판 3명을 지정하세요', g.game_no;
        end if;
      end if;
    end loop;
  end if;

  update public.submissions set
    status = case when v_submit then 'submitted' else 'draft' end,
    submitted_by = case when v_submit then auth.uid() else submitted_by end,
    submitted_at = case when v_submit then public.app_now() else submitted_at end,
    updated_at = public.app_now()
  where id = v_submission;

  perform public.log_change('submissions', v_submission::text,
    case when v_is_admin and not public.is_captain_of(p_team_id) then 'admin_save' else 'save' end,
    v_before, public.submission_snapshot(p_schedule_id, p_team_id));
  return v_submission;
end $$;
