# Mad.B 농구 리그 기록 관리 시스템

시즌제 농구 리그의 경기 기록을 기록자가 휴대폰에서 실시간으로 입력하고, 결과가 스코어보드·팀 순위·개인 기록으로 바로 이어지는 PWA입니다. 요구사항 원본은 [`docs/PROJECT_DEFINITION.md`](docs/PROJECT_DEFINITION.md)입니다.

## 바로 실행해 보기 (외부 계정 불필요)

```bash
npm ci
npm run dev          # http://localhost:5173
```

Supabase 값이 없으면 **로컬 모드**로 실행됩니다. 브라우저 안 PostgreSQL(PGlite)에 실제 마이그레이션·RLS·RPC를 그대로 올리고, 예시 시즌(오늘 일정 4경기 기록 대기 포함)을 만듭니다.

- 메뉴 → **로그인**에서 개발용 사용자를 고릅니다(관리자 `리그 운영자`, 선수 40명).
- 기록자 2명 시험: 같은 브라우저 창에서 탭 2개를 열고 탭마다 다른 기록지 담당으로 로그인합니다. 담당자는 각 경기 룸 하단 "담당자"에 나옵니다.
- 메뉴 → **로컬 모드 도구**: 네트워크 끊김 흉내(오프라인 대기열 시험), 예시 데이터 다시 만들기.
- 로컬 모드는 개발·시연·E2E 전용입니다. 운영 빌드(Supabase 값 설정)에는 로컬 모드 코드가 포함되지 않습니다.

## 명령

| 명령                                                          | 내용                                                                             |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `npm run dev`                                                 | 개발 서버                                                                        |
| `npm run typecheck` / `npm run lint` / `npm run format:check` | 타입·린트·포맷 검사                                                              |
| `npm test`                                                    | 도메인·DB(실제 마이그레이션 + RLS 허용/거부)·기록 엔진 테스트 (Vitest)           |
| `npm run test:e2e`                                            | 전체 흐름 E2E (Playwright, 로컬 모드) — 처음엔 `npx playwright install chromium` |
| `npm run build`                                               | 프로덕션 빌드 (`dist/`)                                                          |
| `npm run verify`                                              | typecheck + lint + test + build                                                  |
| `npm run seed:sql`                                            | `supabase/seed.sql`(로컬 Supabase용 예시 데이터) 다시 만들기                     |

## 구조

```
src/
  domain/          점수·로테이션·대진 템플릿·제출 기간 등 순수 규칙 (UI·DB 무관)
  application/     조회 훅, 기록 엔진(낙관적 반영·오프라인 대기열·재전송), 타입
  infrastructure/  Backend 인터페이스 — supabase/(운영), local/(PGlite·개발용), offline/(IndexedDB 대기열)
  features/        화면: home, schedule, standings, game(경기 룸·기록지), submission, admin, auth
  components/      공통 UI, 레이아웃(헤더·전체 메뉴), PWA 설치·업데이트 안내
supabase/
  migrations/      스키마·RLS·계산 뷰·RPC·Realtime·예약 작업 (권한·점수 규칙의 단일 기준)
  seed.sql         로컬 Supabase 예시 데이터 (자동 생성)
tests/db/          PGlite에서 실제 마이그레이션으로 돌리는 권한·계산·기록 테스트
e2e/               Playwright 전체 흐름 테스트
docs/              정의서, 구현 계획, 결정, 사람 작업, 진행 상황, 배포·백업·기록자 안내
```

핵심 원칙: 권한은 화면이 아니라 DB(RLS + security definer RPC)에서 검증하고, 클라이언트의 테이블 직접 쓰기는 모두 회수했습니다. 점수·승점·순위·평균은 DB 뷰가 단일 기준입니다. 기록은 +1/−1 이벤트로만 쌓고, 실행 취소도 보상 이벤트로 남깁니다.

## 문서

- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) — Supabase·카카오·Vercel·GitHub 설정과 배포 체크리스트
- [`docs/HUMAN_TASKS.md`](docs/HUMAN_TASKS.md) — 계정 소유자가 해야 할 일
- [`docs/RECORDER_GUIDE.md`](docs/RECORDER_GUIDE.md) — 기록자용 한 장 안내
- [`docs/TRIAL_RUN.md`](docs/TRIAL_RUN.md) — 시범 운영(연습 경기) 수동 테스트 시나리오
- [`docs/BACKUP_RESTORE.md`](docs/BACKUP_RESTORE.md) — 백업·복구 절차
- [`docs/PROGRESS.md`](docs/PROGRESS.md) · [`docs/DECISIONS.md`](docs/DECISIONS.md) — 진행 상황과 결정 기록
