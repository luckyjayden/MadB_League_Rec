# 사람의 작업이 필요한 항목

Claude Code는 이 파일을 갱신하고, 계정 소유자만 할 수 있는 작업을 제외한 개발을 계속한다.
비밀 키·토큰은 이 파일이나 Git에 붙여넣지 않는다. 로컬 `.env.local` 또는 배포 플랫폼의 환경변수 입력란에만 등록한다.
자세한 메뉴 경로와 확인 SQL은 [`DEPLOYMENT.md`](DEPLOYMENT.md)에 있다.

## 지금 바로 필요한 결정

없음. 아래 외부 설정만 끝나면 배포할 수 있다. (해석이 필요했던 규칙은 `DECISIONS.md`의 `ASSUMPTION`으로 진행했으며, 다르게 원하면 알려 주면 된다 — 특히 D-012 몰수당한 팀의 개인 평균 경기 수, D-014 길게 누르기 판정 구간, D-017 동점 처리.)

## 외부 서비스 설정

### H-001 — Supabase 프로젝트 생성 및 마이그레이션 적용

- 목적: Postgres, Auth, RLS, Realtime, 예약 작업(pg_cron)
- 사람의 작업:
  1. supabase.com에서 프로젝트 생성(리전 Seoul 권장), DB 비밀번호는 비밀 저장소에 보관
  2. `npx supabase login` → `npx supabase link --project-ref <ref>` → `npx supabase db push` (또는 SQL Editor에 `supabase/migrations/*`를 파일명 순서대로 실행)
  3. DEPLOYMENT.md ②의 확인 SQL 3개 실행(RLS 0행, Realtime 3개 테이블, cron 작업 1개). cron이 비어 있으면 Extensions에서 pg_cron을 켜고 안내된 `cron.schedule` 실행
  4. Project URL과 anon(또는 publishable) key 확인 → 로컬 개발 시 `.env.local`의 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- Claude가 한 일: 스키마·RLS·계산 뷰·RPC·Realtime·cron 마이그레이션, PGlite로 재현 테스트, client adapter, `supabase/config.toml`, 예시 `seed.sql`(로컬 전용)
- 완료 확인: 배포 주소(또는 `.env.local` 설정 후 로컬)에서 비로그인으로 홈이 열리고 "아직 리그가 없습니다"가 보임
- 상태: DONE — 2026-12-12 확인: `supabase migration list --remote`에서 0001~0008 모두 적용, anon의 관리자 함수 호출 거부(42501) 확인

### H-002 — 카카오 디벨로퍼스 앱 및 로그인 설정

- 목적: 운영 카카오 로그인(이메일 없이)
- 사람의 작업: DEPLOYMENT.md ③ 1~7
  - 플랫폼 Web 도메인: `http://localhost:5173`, 배포 주소
  - 플랫폼 Web 도메인 실제 값: `https://madb-jet.vercel.app`, `http://localhost:5173`
  - 카카오 Redirect URI: `https://eztyzlallpfxxccgaieg.supabase.co/auth/v1/callback`
  - 개인 개발자 비즈 앱 전환(무료·본인인증) 후 동의항목: 닉네임 필수, 프로필 사진 선택, 이메일 선택 (D-040 — Supabase가 세 항목을 항상 요청)
  - Supabase Kakao provider: REST API 키, Client Secret, **Allow users without an email** 켜기
  - Supabase Site URL: `https://madb-jet.vercel.app`, Redirect URLs: `https://madb-jet.vercel.app/auth/callback`, `http://localhost:5173/auth/callback`
- Claude가 한 일: 카카오 로그인 진입/콜백(PKCE)/세션 유지/로그아웃, 오류 표시, 첫 로그인 시 프로필 자동 생성 트리거
- 완료 확인: 실제 카카오 계정으로 로그인 → 새로고침 후 유지 → 로그아웃
- 상태: DONE — 2026-12-27 사용자가 콘솔 설정 완료(비즈 앱 전환 방식, D-040). 운영 카카오 공급자 켜짐 확인, 배포 주소에서 실제 카카오 계정 로그인 성공(사용자 확인), 운영 DB에 카카오 프로필 1건 자동 생성 확인. 설정 중 KOE006(Redirect URI 미등록)이 났으며 REST API 키의 카카오 로그인 리다이렉트 URI 등록으로 해결

### H-003 — Vercel 프로젝트 연결 및 환경변수 등록

- 목적: 웹 배포
- 사람의 작업:
  1. ~~main 병합~~ — 2026-12-13까지 main에 병합·push, Vercel 자동 배포(https://madb-jet.vercel.app)
  2. ~~Vercel에서 저장소 Import~~ — 완료
  3. ~~Production 환경변수 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`~~ — 배포 번들이 운영 Supabase를 가리킴을 확인(Preview 환경변수는 Vercel에서 확인 필요)
  4. 배포 도메인 확정(현재 https://madb-jet.vercel.app) → H-002의 카카오·Supabase 주소에 반영
- Claude가 한 일: Vite 빌드·SPA rewrite·캐시/보안 헤더(`vercel.json`), PWA, 운영 빌드에서 로컬 모드 제거 확인, CI
- 완료 확인: 배포 URL에서 공개 화면 접속, 카카오 로그인 후 `/auth/callback`을 거쳐 홈으로 돌아옴
- 상태: IN_PROGRESS — 배포·운영 환경변수 완료(2026-12-13 확인). 남은 일: 카카오 로그인 확인(H-002 이후)

### H-004 — 첫 관리자 지정

- 목적: 운영자 계정에 관리자 권한 부여(최초 1회, 이후는 화면에서)
- 사람의 작업: 배포 주소에서 카카오 로그인 1회 → SQL Editor에서
  `update public.profiles set is_admin = true where id = '<내 프로필 id>';` (DEPLOYMENT.md ⑤)
- 완료 확인: 메뉴에 관리자 항목이 보이고 선수단 관리가 열림
- 상태: IN_PROGRESS — 2026-12-27 사용자 요청으로 첫 카카오 계정(김태훈)을 운영 DB에서 관리자로 지정. 사용자가 함께 지정을 요청한 김영선·정유준·김민수·임구빈은 아직 카카오 로그인 기록(프로필)이 없어 지정하지 못함 — 각자 배포 주소에서 카카오 로그인 1회 후 메뉴 → 계정·권한에서 관리자 지정

### H-008 — 관리자 비밀번호 로그인 함수 배포 및 비밀번호 설정

- 목적: 카카오 외에 운영자 공용 비밀번호로 관리자 로그인 (D-037)
- 사람의 작업 (DEPLOYMENT.md ⑤-1):
  1. H-001 마이그레이션 적용 시 `20261212000008_admin_password_login.sql`까지 적용됐는지 확인
  2. `npx supabase functions deploy admin-login --no-verify-jwt`
  3. Authentication → Sign In / Providers에서 Email 공급자 켜짐 확인(기본값)
  4. 관리자 홈 → "관리자 비밀번호 로그인" 카드에서 비밀번호 설정(8자 이상 문구 권장). 카카오 설정 전이면 DEPLOYMENT.md의 SQL로 설정 후 화면에서 바로 변경
- Claude가 한 일: 해시 저장·시도 제한 마이그레이션, Edge Function(`supabase/functions/admin-login`), 로그인 화면·설정 카드, 로컬 모드 동작, DB·함수·E2E 테스트
- 완료 확인: 로그아웃 상태에서 "관리자 비밀번호로 로그인" → 틀리면 거부, 맞으면 메뉴에 관리자 항목
- 상태: DONE — 2026-12-13 사용자 요청으로 운영 DB에 4자리 비밀번호 설정(값은 문서에 남기지 않음). 함수 확인: 맞는 비밀번호 → token_hash 발급, 틀린 비밀번호 → wrong. 남은 권장: 배포 주소에서 화면 로그인 확인, 시범 운영 전 8자 이상 문구로 변경(D-037 보충)

### H-005 — GitHub Actions 시크릿(일시 정지 방지·백업)

- 목적: 매일 Supabase 조회(7일 비활성 정지 방지), 매주·일정 다음 날 DB 백업(최근 8회분)
- 사람의 작업: 저장소를 **비공개**로 유지하고 Settings → Secrets → Actions에 `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_DB_URL`(Session pooler URI), 선택 `BACKUP_PASSPHRASE` 등록
- Claude가 한 일: `.github/workflows/keepalive.yml`, `backup.yml`(조건 확인·pg_dump·선택 암호화·8회분 유지), `ci.yml`, 복구 절차 문서
- 완료 확인: Actions에서 두 워크플로를 수동 실행해 성공, 백업 보관 파일 생성
- 상태: NOT_STARTED

### H-006 — 카카오 JavaScript SDK 도메인 등록

- 목적: 카카오 공유 SDK를 추후 사용할 때 도메인 제한 충족
- MVP: 카카오톡 알럿/공유는 2차 기능이므로 MVP 출시 차단 항목은 아님
- 사람의 작업: 실제 도메인을 확정한 뒤 Kakao Developers 플랫폼 Web 도메인에 등록(H-002와 같은 메뉴)
- 상태: DEFERRED_POST_MVP

## 실제 사용자 검증

### H-007 — 실기기·실제 경기 시범 운영

- 사람의 작업: [`TRIAL_RUN.md`](TRIAL_RUN.md)의 준비 P1~P6, 경기 당일 T1~T14, 경기 후 C1~C4
  - iOS Safari·Android Chrome 휴대폰 2대 이상 동시 기록, 비행기 모드 끊김/복구, 백그라운드/복귀, 가로 화면
  - 종이 기록지와 점수·개인 기록 대조
  - 백업 파일 복원 연습 1회
- Claude가 한 일: 시나리오·결과 기록 표, 기록자 한 장 안내(`RECORDER_GUIDE.md`), 자동 E2E(기록자 2명 실시간·오프라인 재전송 포함)
- 완료 확인: C4 "기록자 2명이 도움 없이 기록 완료" → MVP 출시
- 상태: NOT_STARTED (H-001~H-004 이후)

## 상태값

- `NOT_STARTED`: 아직 시작하지 않음
- `IN_PROGRESS`: 사람이 진행 중
- `BLOCKED`: 사람 작업 전에는 해당 통합 테스트 불가
- `DONE`: 완료 확인됨
- `DEFERRED_POST_MVP`: MVP 이후로 미룸
