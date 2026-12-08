# 배포 가이드와 체크리스트

순서: ① Supabase 프로젝트 → ② 마이그레이션 적용 → ③ 카카오 로그인 → ④ Vercel 배포 → ⑤ 첫 관리자 지정 → ⑥ GitHub Actions 시크릿 → ⑦ 점검.
비밀값(DB 비밀번호, service role key, 카카오 secret)은 채팅·문서·Git에 넣지 않고 각 서비스의 비밀 입력란에만 넣습니다.

## ① Supabase 프로젝트

1. https://supabase.com → New project. 리전은 `Northeast Asia (Seoul)` 권장. DB 비밀번호는 비밀 저장소에 보관.
2. Project Settings → API에서 **Project URL**과 **anon(또는 publishable) key**를 확인합니다. 이 두 값만 브라우저에 들어갑니다.
3. service role key는 어디에도 넣지 않습니다(이 앱은 쓰지 않음).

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
4. 카카오 로그인 → 동의항목: **닉네임(profile_nickname)** 필수 동의. 이메일은 비즈 앱에서만 쓸 수 있으므로 사용하지 않습니다.
5. 앱 키의 **REST API 키**, 카카오 로그인 → 보안의 **Client Secret**(코드 생성 후 활성화)를 확인.
6. Supabase → Authentication → Sign In / Providers → **Kakao**: Enabled, Client ID = REST API 키, Client Secret = 위 값, **Allow users without an email** 켜기.
7. Supabase → Authentication → URL Configuration:
   - Site URL: 배포 주소 (예: `https://madb-league.vercel.app`)
   - Redirect URLs: `https://madb-league.vercel.app/auth/callback`, `http://localhost:5173/auth/callback` (Vercel 미리보기 도메인을 쓰면 `https://*-<팀>.vercel.app/auth/callback` 형태로 추가)

로그인 시 KOE205(동의 항목 오류)가 나오면 카카오 동의항목에서 요청한 범위가 설정돼 있는지, Supabase에서 "Allow users without an email"이 켜져 있는지 확인합니다.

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
- [ ] 선수 등록 → 리그 생성(팀·주장 → 드래프트 → 일정 10개) → 대진·담당 팀이 템플릿과 일치
- [ ] 계정·권한에서 주장·기록자 계정을 선수와 연결
- [ ] 휴대폰에서 홈 화면에 추가 → 주소창 없이 열림(iOS Safari, Android Chrome)
- [ ] 휴대폰 2대로 같은 경기 기록 → 상대 화면 반영, 비행기 모드 후 복구 시 값 일치 ([`TRIAL_RUN.md`](TRIAL_RUN.md))
- [ ] GitHub Actions: `Supabase 일시 정지 방지` 수동 실행 성공, `DB 백업` 수동 실행 후 보관 파일 생성
- [ ] 백업 파일로 복원 연습 1회 ([`BACKUP_RESTORE.md`](BACKUP_RESTORE.md))

## 로컬에서 실제 Supabase로 개발하기 (선택)

`.env.local`에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`를 넣고 `npm run dev`. 로컬 Supabase(Docker 필요)를 쓰려면 `npx supabase start` 후 `npx supabase db reset`(예시 데이터 포함)을 실행하고 출력된 URL·anon key를 넣습니다.
