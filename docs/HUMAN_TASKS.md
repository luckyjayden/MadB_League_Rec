# 사람의 작업이 필요한 항목

Claude Code는 이 파일을 갱신하고, 계정 소유자만 할 수 있는 작업을 제외한 개발을 계속한다.
비밀 키·토큰은 이 파일이나 Git에 붙여넣지 않는다. 로컬 `.env.local` 또는 배포 플랫폼의 환경변수 입력란에만 등록한다.

## 외부 서비스 설정

### H-001 — Supabase 프로젝트 생성 및 연결

- 목적: Postgres, Auth, RLS, Realtime 사용
- 사람의 작업:
  1. Supabase에서 프로젝트 생성
  2. Project URL과 anon/publishable key 확인
  3. 로컬 `.env.local`에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` 입력
  4. 운영용 DB 비밀번호와 service role key는 안전한 비밀 저장소에만 보관
- Claude가 할 일: 스키마, migration, seed, RLS, client adapter, 연결 확인 스크립트 준비
- 완료 확인: 로컬 앱에서 Supabase health/query 확인, migration 적용 성공
- 상태: NOT_STARTED

### H-002 — 카카오 디벨로퍼스 앱 및 로그인 설정

- 목적: 운영 카카오 로그인
- 사람의 작업:
  1. Kakao Developers 앱 생성
  2. 플랫폼에 로컬 개발 주소와 최종 배포 도메인 등록
  3. 카카오 로그인 활성화 및 필요한 redirect URI 등록
  4. 이메일 동의 없이 사용자 허용하는 구성 확인
  5. Supabase Auth의 Kakao provider에 REST API 키/Client secret 등 대시보드가 요구하는 값 등록
- Claude가 할 일: OAuth 진입/콜백/세션 처리, 오류 상태, 설정 문서 및 redirect URI 목록 제공
- 완료 확인: 실제 카카오 계정으로 로그인/로그아웃/새로고침 세션 유지 확인
- 상태: NOT_STARTED

### H-003 — Vercel 프로젝트 연결 및 환경변수 등록

- 목적: 웹 배포
- 사람의 작업:
  1. GitHub 저장소를 Vercel에 연결
  2. Preview/Production 환경변수 등록
  3. 배포 도메인 확정
- Claude가 할 일: Vite 빌드/배포 설정, SPA rewrite, PWA 설정, CI 확인
- 완료 확인: 배포 URL에서 공개 화면 접속 및 로그인 callback 도달
- 상태: NOT_STARTED

### H-004 — 카카오 JavaScript SDK 도메인 등록

- 목적: 카카오 공유 SDK를 추후 사용할 때 도메인 제한 충족
- MVP: 카카오톡 알럿/공유는 2차 기능이므로 MVP 출시 차단 항목은 아님
- 사람의 작업: 실제 도메인을 확정한 뒤 Kakao Developers 플랫폼 Web 도메인에 등록
- Claude가 할 일: 2차 기능 구현 시 SDK adapter와 설정 가이드 작성
- 상태: DEFERRED_POST_MVP

### H-005 — GitHub Actions 백업 저장 위치 및 권한

- 목적: 주간 및 일정 다음 날 DB 백업, 최근 8회분 유지
- 사람의 작업: 비공개 저장소/Actions artifact 등 저장 위치 선택 및 필요한 repository secrets 권한 설정
- Claude가 할 일: 백업 workflow와 retention 로직 준비, 복구 절차 문서화
- 상태: NEEDS_SETUP

## 실제 사용자 검증

### H-006 — 실기기·실제 경기 시범 운영

- 사람의 작업:
  - iOS Safari 및 Android Chrome 휴대폰 2대 이상으로 기록자 동시 입력
  - 네트워크 끊김/복구, 앱 백그라운드/복귀, 가로 화면 확인
  - 종이 기록지와 점수·개인 기록 대조
  - 백업 파일 복구 연습
- Claude가 할 일: 테스트 시나리오, 결과 기록 템플릿, 발견된 오류 수정
- 상태: NOT_STARTED

## 상태값

- `NOT_STARTED`: 아직 시작하지 않음
- `IN_PROGRESS`: 사람이 진행 중
- `BLOCKED`: 사람 작업 전에는 해당 통합 테스트 불가
- `DONE`: 완료 확인됨
- `DEFERRED_POST_MVP`: MVP 이후로 미룸

## Claude가 사용자에게 요청할 때

요청은 다음 형식으로 간결하게 한다.

1. 왜 필요한가
2. 어느 서비스의 어느 메뉴에서 무엇을 해야 하는가
3. 어떤 URL/값을 등록해야 하는가 (비밀값은 채팅에 보내지 말고 환경변수로 직접 입력)
4. 완료 후 어떤 동작으로 확인하는가
5. 이 작업이 막는 범위와, 그동안 계속 진행할 수 있는 범위
