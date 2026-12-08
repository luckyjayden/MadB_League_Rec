-- Realtime 게시와 예약 작업. Supabase 환경에만 있는 객체이므로 존재할 때만 적용한다(로컬 테스트 DB 호환).

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.stat_events, public.game_sides, public.games;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- 경기 당일 00:05(Asia/Seoul) = 전날 15:05 UTC 에 미제출 팀 몰수 처리
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('madb-process-forfeits', '5 15 * * *', 'select public.process_forfeits()');
  end if;
end $$;
