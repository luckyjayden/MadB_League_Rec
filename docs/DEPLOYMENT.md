# 배포 가이드와 체크리스트

순서: ① Supabase 프로젝트 → ② 마이그레이션 적용 → ③ 카카오 로그인 → ④ Vercel 배포 → ⑤ 첫 관리자 지정 → ⑥ GitHub Actions 시크릿 → ⑦ 점검.
비밀값(DB 비밀번호, service role key, 카카오 secret)은 채팅·문서·Git에 넣지 않고 각 서비스의 비밀 입력란에만 넣습니다.

## ① Supabase 프로젝트

1. https://supabase.com → New project. 리전은 `Northeast Asia (Seoul)` 권장. DB 비밀번호는 비밀 저장소에 보관.
2. Project Settings → API에서 **Project URL**과 **anon(또는 publishable) key**를 확인합니다. 이 두 값만 브라우저에 들어갑니다.
3. service role key는 브라우저·Vercel·문서 어디에도 넣지 않습니다. 관리자 비밀번호 로그인 Edge Function만 쓰며, Supabase가 함수 실행 환경에 자동으로 넣어 줍니다(직접 입력 불필요).

## ② 마이그레이션 적용

방법 A — Supabase CLI(권장):

```bash
npx supabase login
npx supabase link --project-ref <프로젝트 ref>
npx supabase db push          # supabase/migrations/* 를 순서대로 적용
```

방법 B — 대시보드 SQL Editor에서 `supabase/migrations/` 파일을 **파일명 순서대로** 하나씩 붙여 넣어 실행합니다.

운영 DB에는 `supabase/seed.sql`(예시 데이터)을 적용하지 않습니다.

적용 후 확인(SQL Editor):

```sql
-- 테이블 RLS가 모두 켜져 있어야 한다 (결과 0행)
select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

-- Realtime 게시 대상
select tablename from pg_publication_tables where pubname = 'supabase_realtime';  -- stat_events, game_sides, games

-- 경기 당일 미제출 몰수 예약 작업 (00:05 KST)
select jobname, schedule, command from cron.job;
```

`cron.job`이 비어 있으면 Database → Extensions에서 **pg_cron**을 켠 뒤 실행합니다:

```sql
select cron.schedule('madb-process-forfeits', '5 15 * * *', 'select public.process_forfeits()');
```

Realtime 게시 대상이 비어 있으면:

```sql
alter publication supabase_realtime add table public.stat_events, public.game_sides, public.games;
```

## ③ 카카오 로그인

1. https://developers.kakao.com → 내 애플리케이션 → 애플리케이션 추가.
2. 앱 설정 → 플랫폼 → Web: 사이트 도메인에 `http://localhost:5173`과 배포 주소(예: `https://madb-league.vercel.app`)를 등록.
3. 제품 설정 → 카카오 로그인: **활성화 ON**. Redirect URI에 `https://<프로젝트 ref>.supabase.co/auth/v1/callback` 등록.
4. 카카오 로그인 → 동의항목 (D-040): Supabase의 카카오 연동은 닉네임·프로필 사진·이메일 세 항목을 항상 함께 요청하므로 셋 다 설정해야 합니다(하나라도 빠지면 KOE205).
   - **닉네임(profile_nickname)**: 필수 동의
   - **프로필 사진(profile_image)**: 선택 동의
   - **카카오계정(이메일)(account_email)**: 선택 동의 — 비즈 앱에서만 설정할 수 있으므로 먼저 앱의 비즈니스 정보 메뉴에서 **개인 개발자 비즈 앱 전환**(무료, 앱 아이콘 등록·본인인증 필요, 사업자 번호 불필요)을 합니다.
5. 앱 키의 **REST API 키**, 카카오 로그인 → 보안의 **Client Secret**(코드 생성 후 활성화)를 확인.
6. Supabase → Authentication → Sign In / Providers → **Kakao**: Enabled, Client ID = REST API 키, Client Secret = 위 값, **Allow users without an email** 켜기.
7. Supabase → Authentication → URL Configuration:
   - Site URL: 배포 주소 (예: `https://madb-league.vercel.app`)
   - Redirect URLs: `https://madb-league.vercel.app/auth/callback`, `http://localhost:5173/auth/callback` (Vercel 미리보기 도메인을 쓰면 `https://*-<팀>.vercel.app/auth/callback` 형태로 추가)

로그인 시 KOE205(동의 항목 오류)가 나오면 카카오 동의항목에 닉네임·프로필 사진·이메일 세 항목이 모두 설정돼 있는지 확인합니다. 사용자가 이메일 선택 동의를 하지 않아도 로그인되도록 Supabase의 "Allow users without an email"은 켜 둡니다. 카카오 콘솔 메뉴 이름은 개편으로 조금 다를 수 있습니다(Redirect URI·Client Secret이 앱 → 플랫폼 키 → REST API 키 안에 있는 경우가 있음).

## ④ Vercel 배포

1. https://vercel.com → Add New → Project → 이 GitHub 저장소 Import. Framework는 Vite로 자동 인식(`vercel.json` 포함).
2. Settings → Environment Variables (Production·Preview 모두):
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_ANON_KEY` = anon/publishable key
   - (선택) `VITE_APP_NAME` = `Mad.B 리그`
3. Deploy. 이후 `main`에 올리면 자동 배포됩니다. 빌드 시 Supabase 값이 있으면 로컬 모드 코드는 번들에서 제외됩니다.
4. 무료 Hobby 플랜은 비상업적 용도에 한정됩니다(회비 결제 등 수익 기능을 붙이면 Pro 검토).

## ⑤ 첫 관리자 지정

배포 주소에서 운영자가 카카오로 한 번 로그인한 뒤 SQL Editor에서:

```sql
select id, display_name, created_at from public.profiles order by created_at;   -- 내 계정 찾기
update public.profiles set is_admin = true where id = '<내 프로필 id>';
```

이후 관리자 화면(메뉴 → 계정·권한)에서 다른 계정을 선수와 연결하고 관리자를 지정할 수 있습니다.
선수는 카카오로 처음 로그인한 뒤 관리자가 **선수와 연결**해야 주장·기록자 권한이 생깁니다.

## ⑤-1 관리자 비밀번호 로그인 (Edge Function, D-037)

로그인 화면의 "관리자 비밀번호로 로그인"은 Edge Function `admin-login`이 비밀번호를 확인하고 공용 관리자 계정(`관리자(비밀번호)`)으로 로그인시킵니다. 메일은 보내지 않습니다.

1. 함수 배포(로그인 전 사용자가 부르므로 JWT 확인을 끕니다. `supabase/config.toml`에도 `verify_jwt = false`):

   ```bash
   npx supabase functions deploy admin-login --no-verify-jwt
   ```

2. Authentication → Sign In / Providers에서 **Email** 공급자가 켜져 있어야 합니다(기본값). 1회용 로그인 토큰을 만드는 데만 쓰며, 이메일 가입 화면은 앱에 없습니다.
3. (선택) 공용 관리자 계정 주소를 바꾸려면 Edge Functions → Secrets에 `ADMIN_LOGIN_EMAIL`을 넣습니다. 기본값 `password-admin@madb-league.invalid`(실제로 받지 않는 주소). 계정 생성이 이메일 형식 오류로 실패할 때만 바꾸세요.
4. 비밀번호 설정(최소 4자지만 짧은 숫자는 잠금이 있어도 며칠이면 뚫릴 수 있으니 **8자 이상 문구** 권장) — 둘 중 하나:
   - 카카오로 로그인한 관리자가 **관리자 홈 → 관리자 비밀번호 로그인** 카드에서 설정(권장)
   - 카카오 설정 전이라면 SQL Editor에서 직접(실행 기록에 비밀번호가 남으니 첫 로그인 후 화면에서 바로 바꾸세요):

     ```sql
     insert into public.admin_login_secret (id, salt, password_hash)
     select 1, s, public.admin_login_hash(s, '<비밀번호>') from (select gen_random_uuid()::text as s) x
     on conflict (id) do update
       set salt = excluded.salt, password_hash = excluded.password_hash, updated_at = now();
     ```

5. 확인: 로그아웃 상태에서 로그인 화면 → "관리자 비밀번호로 로그인" → 틀린 비밀번호는 "비밀번호가 맞지 않습니다", 맞으면 홈으로 이동하고 메뉴에 관리자 항목이 보임.

주의: 같은 접속처에서 15분 안에 5번, 전체 20번 틀리면 15분 동안 잠깁니다(비밀번호를 바꾸면 즉시 풀림). 비밀번호를 바꿔도 이미 로그인된 공용 관리자 세션은 유지되므로, 유출이 의심되면 비밀번호를 바꾸고 계정·권한 화면에서 `관리자(비밀번호)`의 관리자 권한을 해제하세요(다음 비밀번호 로그인 때 다시 부여됩니다).

## ⑥ GitHub Actions 시크릿

Settings → Secrets and variables → Actions:

| 이름                | 용도                          | 값                                                                                   |
| ------------------- | ----------------------------- | ------------------------------------------------------------------------------------ |
| `SUPABASE_URL`      | 일시 정지 방지·백업 일정 확인 | Project URL                                                                          |
| `SUPABASE_ANON_KEY` | 〃                            | anon key                                                                             |
| `SUPABASE_DB_URL`   | DB 백업(pg_dump)              | Project Settings → Database → Connection string (Session pooler, URI). 비밀번호 포함 |
| `BACKUP_PASSPHRASE` | (선택) 백업 파일 암호화       | 충분히 긴 문구 — 분실하면 복구 불가                                                  |

저장소는 **비공개**로 유지합니다(백업 보관 파일에 선수 이름 등이 들어갑니다).

## ⑦ 배포 체크리스트

- [ ] `npm run verify`와 `npm run test:e2e` 통과(또는 GitHub Actions CI 녹색)
- [ ] 마이그레이션 적용 확인 SQL 3개 결과 정상(RLS 0행, Realtime 3개 테이블, cron 작업 1개)
- [ ] 배포 주소에서 비로그인으로 홈·일정·순위·경기 룸이 열림
- [ ] 카카오 로그인 → 새로고침 후에도 로그인 유지 → 로그아웃
- [ ] 첫 관리자 지정 후 메뉴에 관리자 항목이 보임
- [x] `admin-login` 함수 배포, 관리자 비밀번호 설정 → 비밀번호 확인 성공·틀린 비밀번호 거부(2026-12-13, 함수 직접 호출로 확인. 화면 로그인은 배포 주소에서 한 번 더 확인)
- [ ] 선수 등록 → 리그 생성(팀·주장 → 드래프트 → 일정 10개) → 대진·담당 팀이 템플릿과 일치
- [ ] 계정·권한에서 주장·기록자 계정을 선수와 연결
- [ ] 휴대폰에서 홈 화면에 추가 → 주소창 없이 열림(iOS Safari, Android Chrome)
- [ ] 휴대폰 2대로 같은 경기 기록 → 상대 화면 반영, 비행기 모드 후 복구 시 값 일치 ([`TRIAL_RUN.md`](TRIAL_RUN.md))
- [ ] GitHub Actions: `Supabase 일시 정지 방지` 수동 실행 성공, `DB 백업` 수동 실행 후 보관 파일 생성
- [ ] 백업 파일로 복원 연습 1회 ([`BACKUP_RESTORE.md`](BACKUP_RESTORE.md))

## 로컬에서 실제 Supabase로 개발하기 (선택)

`.env.local`에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`를 넣고 `npm run dev`. 로컬 Supabase(Docker 필요)를 쓰려면 `npx supabase start` 후 `npx supabase db reset`(예시 데이터 포함)을 실행하고 출력된 URL·anon key를 넣습니다.
