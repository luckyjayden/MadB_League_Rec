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

-- 경기 당일 00:05(Asia/Seoul) = 전날 15:05 UTC 에 미제출 팀 몰수 처리.
-- pg_cron을 만들 수 없는 환경이면 마이그레이션을 실패시키지 않고 안내만 남긴다(docs/DEPLOYMENT.md 참고).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.schedule('madb-process-forfeits', '5 15 * * *', 'select public.process_forfeits()');
    exception when others then
      raise notice 'pg_cron 예약 작업을 만들지 못했습니다: %. 대시보드에서 pg_cron을 켠 뒤 docs/DEPLOYMENT.md의 SQL을 실행하세요', sqlerrm;
    end;
  end if;
end $$;
