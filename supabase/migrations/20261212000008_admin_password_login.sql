-- 관리자 비밀번호 로그인 (D-037)
-- 비밀번호는 솔트+SHA-256 해시로만 DB에 둔다. 해시 표·시도 기록은 anon/authenticated가 읽을 수 없다.
-- 확인·권한 부여 함수는 service_role(서버의 Edge Function)만 실행할 수 있고, 시도 횟수를 제한한다.
-- 비밀번호 설정은 이미 관리자인 사람만 화면(admin_set_login_password)에서 한다. 저장소에는 비밀번호를 두지 않는다.

create table if not exists public.admin_login_secret (
  id smallint primary key default 1 check (id = 1),
  salt text not null,
  password_hash text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

create table if not exists public.admin_login_attempts (
  id bigint generated always as identity primary key,
  attempted_at timestamptz not null default now(),
  client text not null default '',
  ok boolean not null
);
create index if not exists admin_login_attempts_at on public.admin_login_attempts (attempted_at);

alter table public.admin_login_secret enable row level security;
alter table public.admin_login_attempts enable row level security;
revoke all on public.admin_login_secret, public.admin_login_attempts from public, anon, authenticated;

create or replace function public.admin_login_hash(p_salt text, p_password text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_salt || ':' || p_password, 'UTF8')), 'hex')
$$;
revoke execute on function public.admin_login_hash(text, text) from public, anon, authenticated;

-- 관리자만: 비밀번호 설정·변경 (4자 이상)
create or replace function public.admin_set_login_password(p_password text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_salt text := gen_random_uuid()::text;
begin
  if not public.is_admin() then
    raise exception '관리자만 할 수 있습니다' using errcode = '42501';
  end if;
  if p_password is null or length(p_password) < 4 then
    raise exception '비밀번호는 4자 이상이어야 합니다';
  end if;
  insert into public.admin_login_secret (id, salt, password_hash, updated_at, updated_by)
  values (1, v_salt, public.admin_login_hash(v_salt, p_password), now(), auth.uid())
  on conflict (id) do update
    set salt = excluded.salt, password_hash = excluded.password_hash,
        updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  -- 비밀번호를 바꾸면 이전 실패 기록에 따른 잠금도 푼다
  delete from public.admin_login_attempts where not ok;
  perform public.log_change('admin_login_secret', '1', 'set_password', null, null);
end $$;
revoke execute on function public.admin_set_login_password(text) from public, anon;
grant execute on function public.admin_set_login_password(text) to authenticated;

-- 관리자만: 비밀번호 설정 여부
create or replace function public.admin_login_password_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception '관리자만 할 수 있습니다' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('is_set', count(*) > 0, 'updated_at', max(updated_at))
    from public.admin_login_secret
  );
end $$;
revoke execute on function public.admin_login_password_status() from public, anon;
grant execute on function public.admin_login_password_status() to authenticated;

-- 서버 전용: 비밀번호 확인. 결과 'ok' | 'wrong' | 'locked' | 'not_set'
-- 실패도 기록해야 하므로 예외 대신 결과값을 돌려준다(예외면 기록이 롤백된다).
-- 제한: 같은 접속처 15분에 실패 5회, 전체 15분에 실패 20회면 잠금
create or replace function public.admin_password_verify(p_password text, p_client text default '')
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_secret public.admin_login_secret;
  v_client text := left(coalesce(p_client, ''), 100);
  v_since timestamptz := now() - interval '15 minutes';
  v_ok boolean;
begin
  select * into v_secret from public.admin_login_secret where id = 1;
  if not found then
    return 'not_set';
  end if;
  if (select count(*) from public.admin_login_attempts
      where not ok and attempted_at > v_since and client = v_client) >= 5
     or (select count(*) from public.admin_login_attempts
      where not ok and attempted_at > v_since) >= 20 then
    return 'locked';
  end if;
  v_ok := public.admin_login_hash(v_secret.salt, coalesce(p_password, '')) = v_secret.password_hash;
  insert into public.admin_login_attempts (client, ok) values (v_client, v_ok);
  delete from public.admin_login_attempts where attempted_at < now() - interval '30 days';
  return case when v_ok then 'ok' else 'wrong' end;
end $$;
revoke execute on function public.admin_password_verify(text, text) from public, anon, authenticated;
grant execute on function public.admin_password_verify(text, text) to service_role;

-- 서버 전용: 비밀번호 확인을 통과한 전용 관리자 계정에 관리자 권한 부여
create or replace function public.admin_password_grant(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles
     set is_admin = true, display_name = '관리자(비밀번호)'
   where id = p_user_id;
  if not found then
    raise exception '관리자 계정 프로필이 없습니다';
  end if;
end $$;
revoke execute on function public.admin_password_grant(uuid) from public, anon, authenticated;
grant execute on function public.admin_password_grant(uuid) to service_role;
