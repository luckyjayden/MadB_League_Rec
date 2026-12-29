-- D-044: 팀 이름 뒤에 화면에서 "팀"을 자동으로 붙이지 않는다.
-- 슬롯 글자(A·B·C·D) 그대로인 기본 이름만 "A팀" 형태로 바꾼다. 직접 지은 이름은 건드리지 않는다.
update public.teams t
set name = t.slot || '팀'
where t.name = t.slot::text
  and not exists (
    select 1 from public.teams o
    where o.season_id = t.season_id and o.name = t.slot || '팀'
  );
