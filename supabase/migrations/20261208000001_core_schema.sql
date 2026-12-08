-- Mad.B 농구 리그: 핵심 스키마 (정의서 8장 데이터 모델)
-- 모든 데이터는 시즌 → 일정 → 경기로 묶인다. 기록 원본은 stat_events(+1/-1)이다.


-- ── 선수단 / 사용자 ─────────────────────────────────────────────
create table public.players (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  jersey_number text,
  position text,
  created_at timestamptz not null default now(),
  constraint players_name_not_blank check (length(btrim(name)) > 0)
);
-- 이름 중복 불가(공백 차이 무시). 동명이인은 관리자가 구분 표시를 붙인다.
create unique index players_name_unique on public.players (btrim(name));

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  phone text,
  is_admin boolean not null default false,
  player_id uuid unique references public.players (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ── 시즌 / 팀 / 드래프트 ────────────────────────────────────────
create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_date date,
  end_date date,
  rounds smallint not null default 3 check (rounds between 1 and 6),
  games_per_team smallint not null default 18 check (games_per_team > 0),
  status text not null default 'setup' check (status in ('setup', 'active', 'completed')),
  champion_team_id uuid,
  forfeit_points smallint not null default 0,
  forfeit_score smallint not null default 0,
  forfeit_conceded smallint not null default 100,
  timezone text not null default 'Asia/Seoul',
  created_at timestamptz not null default now()
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  slot char(1) not null check (slot in ('A', 'B', 'C', 'D')),
  name text not null,
  captain_player_id uuid references public.players (id),
  unique (season_id, slot),
  unique (season_id, name),
  unique (id, season_id)
);

alter table public.seasons
  add constraint seasons_champion_fk foreign key (champion_team_id) references public.teams (id) on delete set null;

create table public.draft_picks (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  team_id uuid not null,
  pick_order smallint not null,
  player_id uuid not null references public.players (id),
  foreign key (team_id, season_id) references public.teams (id, season_id) on delete cascade,
  unique (season_id, player_id),
  unique (team_id, pick_order)
);

-- ── 일정 / 경기 ────────────────────────────────────────────────
create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  kind text not null default 'regular' check (kind in ('regular', 'playoff')),
  round smallint check (round between 1 and 6),
  day_index smallint check (day_index between 1 and 3),
  seq smallint not null,
  game_date date not null,
  venue text,
  submission_opens_at timestamptz not null,
  submission_deadline_at timestamptz not null,
  edit_unlocked boolean not null default false,
  created_at timestamptz not null default now(),
  unique (season_id, seq),
  constraint schedules_round_kind check ((kind = 'regular') = (round is not null))
);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  game_no smallint not null check (game_no between 1 and 4),
  kind text not null default 'regular' check (kind in ('regular', 'semifinal', 'final')),
  quarters smallint not null check (quarters in (2, 4)),
  black_team_id uuid references public.teams (id),
  white_team_id uuid references public.teams (id),
  record_team_id uuid references public.teams (id),
  referee_team_id uuid references public.teams (id),
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'finalized', 'forfeit')),
  overtime_count smallint not null default 0 check (overtime_count >= 0),
  shootout_winner_team_id uuid references public.teams (id),
  black_forfeit boolean not null default false,
  white_forfeit boolean not null default false,
  started_at timestamptz,
  finalized_at timestamptz,
  unique (schedule_id, game_no),
  constraint games_distinct_teams check (black_team_id is null or white_team_id is null or black_team_id <> white_team_id),
  constraint games_duty_not_playing check (
    (record_team_id is null or (record_team_id is distinct from black_team_id and record_team_id is distinct from white_team_id))
    and (referee_team_id is null or (referee_team_id is distinct from black_team_id and referee_team_id is distinct from white_team_id))
    and (record_team_id is null or record_team_id is distinct from referee_team_id)
  ),
  constraint games_forfeit_status check ((black_forfeit or white_forfeit) = (status = 'forfeit'))
);

-- ── 제출서 ─────────────────────────────────────────────────────
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'submitted')),
  submitted_by uuid references public.profiles (id) on delete set null,
  submitted_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (schedule_id, team_id)
);

create table public.attendees (
  submission_id uuid not null references public.submissions (id) on delete cascade,
  player_id uuid not null references public.players (id),
  primary key (submission_id, player_id)
);

create table public.entries (
  game_id uuid not null references public.games (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  player_id uuid not null references public.players (id),
  entry_no smallint not null check (entry_no >= 1),
  primary key (game_id, player_id),
  unique (game_id, team_id, entry_no)
);

create table public.quarter_lineups (
  game_id uuid not null references public.games (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  quarter smallint not null check (quarter between 1 and 4),
  player_id uuid not null references public.players (id),
  primary key (game_id, team_id, quarter, player_id)
);

create table public.record_assignments (
  game_id uuid not null references public.games (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  player_id uuid not null references public.players (id),
  role text not null check (role in ('scoreboard', 'scoresheet')),
  primary key (game_id, player_id, role)
);

create table public.referee_assignments (
  game_id uuid not null references public.games (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  player_id uuid not null references public.players (id),
  primary key (game_id, player_id)
);

-- ── 기록 ──────────────────────────────────────────────────────
-- 기록지 담당의 편(블랙/화이트) 점유와 현재 쿼터·코트 위 5명.
create table public.game_sides (
  game_id uuid not null references public.games (id) on delete cascade,
  side text not null check (side in ('black', 'white')),
  recorder_user_id uuid not null references public.profiles (id),
  recorder_player_id uuid references public.players (id),
  current_quarter smallint not null default 1 check (current_quarter >= 1),
  on_court uuid[] not null default '{}',
  claimed_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (game_id, side),
  unique (game_id, recorder_user_id)
);

create table public.stat_events (
  id uuid primary key,
  game_id uuid not null references public.games (id) on delete cascade,
  team_id uuid not null references public.teams (id),
  player_id uuid not null references public.players (id),
  stat text not null check (stat in ('fg2', 'fg3', 'ft', 'reb', 'ast', 'stl', 'blk', 'foul')),
  delta smallint not null check (delta in (-1, 1)),
  quarter smallint not null check (quarter >= 1),
  recorder_user_id uuid references public.profiles (id),
  device_id text not null,
  device_seq integer not null check (device_seq >= 0),
  client_created_at timestamptz,
  created_at timestamptz not null default now(),
  undo_of uuid references public.stat_events (id),
  unique (device_id, device_seq)
);
create unique index stat_events_undo_once on public.stat_events (undo_of) where undo_of is not null;
create index stat_events_game_idx on public.stat_events (game_id, created_at);

-- ── 2차 기능용 (데이터 모델만, MVP 화면 없음) ───────────────────
create table public.mvp_candidates (
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  player_id uuid not null references public.players (id),
  method text not null check (method in ('admin', 'auto')),
  created_at timestamptz not null default now(),
  primary key (schedule_id, player_id)
);

create table public.votes (
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  voter_player_id uuid not null references public.players (id),
  candidate_player_id uuid not null references public.players (id),
  created_at timestamptz not null default now(),
  primary key (schedule_id, voter_player_id)
);

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  kind text not null check (kind in ('submission_open', 'missing_submission')),
  message text not null,
  shared_at timestamptz,
  created_at timestamptz not null default now()
);

-- ── 변경 이력 ─────────────────────────────────────────────────
create table public.change_log (
  id bigint generated always as identity primary key,
  target_table text not null,
  target_id text not null,
  action text not null,
  before_data jsonb,
  after_data jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index change_log_target_idx on public.change_log (target_table, target_id);

create index games_schedule_idx on public.games (schedule_id);
create index schedules_season_idx on public.schedules (season_id, game_date);
create index entries_team_idx on public.entries (team_id);
