-- 계산 뷰: 점수·승점·순위·개인 평균의 단일 기준 (정의서 3장 "승점과 순위")
-- 선수 득점 = 1점 + 2점×2 + 3점×3, 팀 득점 = 선수 득점 합. 합계는 stat_events에서 항상 재계산한다.

create or replace function public.stat_points(stat text) returns integer
language sql immutable set search_path = '' as $$
  select case stat when 'ft' then 1 when 'fg2' then 2 when 'fg3' then 3 else 0 end
$$;

-- 선수 경기 기록
create or replace view public.player_game_stats with (security_invoker = true) as
select
  e.game_id,
  e.team_id,
  e.player_id,
  coalesce(sum(e.delta) filter (where e.stat = 'fg2'), 0)::int as fg2,
  coalesce(sum(e.delta) filter (where e.stat = 'fg3'), 0)::int as fg3,
  coalesce(sum(e.delta) filter (where e.stat = 'ft'), 0)::int as ft,
  coalesce(sum(e.delta) filter (where e.stat = 'reb'), 0)::int as reb,
  coalesce(sum(e.delta) filter (where e.stat = 'ast'), 0)::int as ast,
  coalesce(sum(e.delta) filter (where e.stat = 'stl'), 0)::int as stl,
  coalesce(sum(e.delta) filter (where e.stat = 'blk'), 0)::int as blk,
  coalesce(sum(e.delta) filter (where e.stat = 'foul'), 0)::int as foul,
  coalesce(sum(e.delta * public.stat_points(e.stat)), 0)::int as points
from public.stat_events e
group by e.game_id, e.team_id, e.player_id;

-- 경기 점수(실시간 포함). 승부 자유투는 이벤트로 기록하지 않으므로 점수에 들어가지 않는다.
create or replace view public.game_scores with (security_invoker = true) as
select
  g.id as game_id,
  coalesce(sum(e.delta * public.stat_points(e.stat)) filter (where e.team_id = g.black_team_id), 0)::int as black_score,
  coalesce(sum(e.delta * public.stat_points(e.stat)) filter (where e.team_id = g.white_team_id), 0)::int as white_score
from public.games g
left join public.stat_events e on e.game_id = g.id
group by g.id;

-- 쿼터별 팀파울 (쿼터마다 0부터, 연장 쿼터 번호 = 정규 쿼터 수 + n)
create or replace view public.game_team_fouls with (security_invoker = true) as
select e.game_id, e.team_id, e.quarter, sum(e.delta)::int as fouls
from public.stat_events e
where e.stat = 'foul'
group by e.game_id, e.team_id, e.quarter;

-- 팀 경기 결과 (확정·몰수 경기만)
create or replace view public.team_game_results with (security_invoker = true) as
with base as (
  select
    g.id as game_id, sc.season_id, sc.id as schedule_id, sc.kind as schedule_kind, sc.game_date,
    g.game_no, g.kind as game_kind, g.quarters, g.status, g.overtime_count, g.shootout_winner_team_id,
    g.black_team_id, g.white_team_id, g.black_forfeit, g.white_forfeit,
    s.forfeit_points, s.forfeit_score, s.forfeit_conceded,
    gs.black_score, gs.white_score
  from public.games g
  join public.schedules sc on sc.id = g.schedule_id
  join public.seasons s on s.id = sc.season_id
  join public.game_scores gs on gs.game_id = g.id
  where g.status in ('finalized', 'forfeit')
    and g.black_team_id is not null and g.white_team_id is not null
),
sides as (
  select b.*, 'black'::text as side, b.black_team_id as team_id, b.white_team_id as opponent_team_id,
    b.black_score as score, b.white_score as opp_score, b.black_forfeit as forfeited, b.white_forfeit as opp_forfeited
  from base b
  union all
  select b.*, 'white'::text, b.white_team_id, b.black_team_id,
    b.white_score, b.black_score, b.white_forfeit, b.black_forfeit
  from base b
),
entry_counts as (
  select en.game_id, en.team_id, count(*)::int as n from public.entries en group by en.game_id, en.team_id
),
judged as (
  select s.*,
    coalesce(ec.n, 0) as entry_count,
    case
      when s.forfeited then 'L'
      when s.opp_forfeited then 'W'
      when s.score > s.opp_score then 'W'
      when s.score < s.opp_score then 'L'
      when s.shootout_winner_team_id = s.team_id then 'W'
      when s.shootout_winner_team_id = s.opponent_team_id then 'L'
      else 'D'
    end as result,
    case when s.quarters = 4 then 3 else 2 end as win_points,
    (not s.forfeited and not s.opp_forfeited and coalesce(ec.n, 0) >= 9) as double_points
  from sides s
  left join entry_counts ec on ec.game_id = s.game_id and ec.team_id = s.team_id
)
select
  j.game_id, j.season_id, j.schedule_id, j.schedule_kind, j.game_date, j.game_no, j.game_kind, j.quarters,
  j.side, j.team_id, j.opponent_team_id,
  j.score as raw_score, j.opp_score as raw_opp_score,
  case when j.forfeited then j.forfeit_score when j.opp_forfeited then 0 else j.score end::int as points_for,
  case when j.forfeited then j.forfeit_conceded when j.opp_forfeited then 0 else j.opp_score end::int as points_against,
  j.result,
  j.entry_count,
  (j.schedule_kind = 'regular' and j.double_points) as double_points,
  j.forfeited,
  j.opp_forfeited,
  j.overtime_count,
  case
    when j.schedule_kind <> 'regular' then 0
    when j.forfeited then j.forfeit_points
    when j.opp_forfeited then j.win_points
    when j.result = 'W' then j.win_points * (case when j.double_points then 2 else 1 end)
    when j.result = 'D' then 1 * (case when j.double_points then 2 else 1 end)
    else 0
  end::int as league_points
from judged j;

-- 팀 순위: 1차 승점, 2차 득실차 (정규 경기만)
create or replace view public.standings with (security_invoker = true) as
with agg as (
  select
    t.season_id, t.id as team_id, t.slot, t.name,
    count(r.game_id)::int as games_played,
    count(*) filter (where r.result = 'W')::int as wins,
    count(*) filter (where r.result = 'D')::int as draws,
    count(*) filter (where r.result = 'L')::int as losses,
    coalesce(sum(r.league_points), 0)::int as points,
    coalesce(sum(r.points_for), 0)::int as points_for,
    coalesce(sum(r.points_against), 0)::int as points_against
  from public.teams t
  left join public.team_game_results r on r.team_id = t.id and r.schedule_kind = 'regular'
  group by t.season_id, t.id, t.slot, t.name
)
select a.*,
  (a.points_for - a.points_against) as point_diff,
  rank() over (partition by a.season_id order by a.points desc, (a.points_for - a.points_against) desc)::int as rank
from agg a;

-- 개인 기록: 항목 합계 ÷ 소속 팀 정규 경기 수 (엔트리 미포함 경기 포함, 몰수 상대 경기·플레이오프 제외)
create or replace view public.player_season_stats with (security_invoker = true) as
with team_games as (
  select r.season_id, r.team_id, count(*) filter (where not r.opp_forfeited)::int as games
  from public.team_game_results r
  where r.schedule_kind = 'regular'
  group by r.season_id, r.team_id
),
totals as (
  select sc.season_id, pgs.team_id, pgs.player_id,
    sum(pgs.points)::int as points, sum(pgs.fg2)::int as fg2, sum(pgs.fg3)::int as fg3, sum(pgs.ft)::int as ft,
    sum(pgs.reb)::int as reb, sum(pgs.ast)::int as ast, sum(pgs.stl)::int as stl,
    sum(pgs.blk)::int as blk, sum(pgs.foul)::int as foul
  from public.player_game_stats pgs
  join public.games g on g.id = pgs.game_id
  join public.schedules sc on sc.id = g.schedule_id
  where sc.kind = 'regular' and g.status = 'finalized'
  group by sc.season_id, pgs.team_id, pgs.player_id
)
select
  dp.season_id, dp.team_id, dp.player_id, p.name as player_name, t.name as team_name,
  coalesce(tg.games, 0) as games,
  coalesce(tt.points, 0) as points, coalesce(tt.fg2, 0) as fg2, coalesce(tt.fg3, 0) as fg3, coalesce(tt.ft, 0) as ft,
  coalesce(tt.reb, 0) as reb, coalesce(tt.ast, 0) as ast, coalesce(tt.stl, 0) as stl,
  coalesce(tt.blk, 0) as blk, coalesce(tt.foul, 0) as foul,
  round(coalesce(tt.points, 0)::numeric / nullif(tg.games, 0), 2) as points_avg,
  round(coalesce(tt.reb, 0)::numeric / nullif(tg.games, 0), 2) as reb_avg,
  round(coalesce(tt.ast, 0)::numeric / nullif(tg.games, 0), 2) as ast_avg,
  round(coalesce(tt.fg3, 0)::numeric / nullif(tg.games, 0), 2) as fg3_avg,
  round(coalesce(tt.stl, 0)::numeric / nullif(tg.games, 0), 2) as stl_avg,
  round(coalesce(tt.blk, 0)::numeric / nullif(tg.games, 0), 2) as blk_avg
from public.draft_picks dp
join public.players p on p.id = dp.player_id
join public.teams t on t.id = dp.team_id
left join team_games tg on tg.season_id = dp.season_id and tg.team_id = dp.team_id
left join totals tt on tt.season_id = dp.season_id and tt.team_id = dp.team_id and tt.player_id = dp.player_id;

grant select on public.player_game_stats, public.game_scores, public.game_team_fouls,
  public.team_game_results, public.standings, public.player_season_stats to anon, authenticated;
