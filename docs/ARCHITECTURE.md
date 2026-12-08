# 아키텍처 가이드

## 기본 구조 원칙

- UI → application/use-case → domain → infrastructure 순서로 의존한다.
- 도메인 규칙은 React 컴포넌트, Supabase 쿼리, 화면 상태에 종속되지 않게 한다.
- Supabase 접근은 repository/adapter에 집중한다.
- 개발용 mock과 운영 Supabase 구현은 동일한 interface를 구현한다.
- 외부 서비스 미설정이 도메인 로직 개발을 막지 않도록 한다.

## 권장 모듈 경계

실제 디렉터리 이름은 기존 저장소 구조를 먼저 조사한 뒤 정한다.

- `domain/`: 점수 계산, 승점, 순위, 로테이션, 몰수, 경기 상태, 권한 정책
- `application/`: 리그 생성, 제출, 기록 시작/종료, 기록 이벤트 적용/취소
- `infrastructure/`: Supabase client/repository, IndexedDB queue, Realtime adapter, OAuth provider
- `features/`: 화면 및 사용자 흐름 단위
- `components/`: 공통 UI
- `tests/`: 도메인·통합·E2E 테스트
- `supabase/migrations/`: DB schema, functions, triggers, RLS
- `supabase/seed.sql`: 재현 가능한 예시 데이터

## 기록 이벤트 설계 원칙

기록의 원본은 다음 정보를 포함하는 이벤트다.

- event id (UUID)
- game id, team id, player id
- stat type
- delta (+1 또는 -1)
- quarter
- recorder/user id
- device id 및 device sequence
- created_at
- undo/cancellation reference 또는 취소 상태

동일 기기 이벤트는 `(device_id, device_sequence)` 조합으로 중복 수신을 방지한다. 서버는 유효한 기록자·팀·쿼터·선수인지 검증한 뒤 적용한다. 합계는 원본 이벤트를 기준으로 재계산 가능해야 한다.

## 오프라인 동작

1. 사용자의 입력을 UI에 낙관적으로 반영한다.
2. 이벤트를 IndexedDB transaction으로 영속 저장한다.
3. 온라인이면 순서대로 서버 전송한다.
4. 서버 ACK를 받은 이벤트만 대기열에서 제거한다.
5. 실패/오프라인이면 큐에 남기고 재시도한다.
6. 재연결 시 서버 스냅샷과 로컬 미전송 이벤트를 조정한다.
7. 재전송은 멱등성을 보장한다.

## 실시간 동작

- 경기별 채널을 사용한다.
- 서버에서 권한 검증된 이벤트만 broadcast/DB 반영한다.
- 새 구독자는 현재 스냅샷을 먼저 받고 이후 이벤트를 구독한다.
- Realtime은 화면 갱신 수단이지 권한 검증 수단이 아니다.
- RLS 및 서버 검증 없이 클라이언트 broadcast만으로 기록을 확정하지 않는다.

## 보안 경계

- 브라우저에 service role key 금지.
- 쓰기 작업은 RLS 및 필요한 DB function에서 검증.
- 역할은 사용자 프로필의 임의 문자열만 믿지 않고 시즌·팀·경기 배정 관계로 검증.
- 주장 권한은 시즌 기간과 자기 팀에 한정.
- 기록자는 배정된 경기와 선택한 편에 한정.
- 방문자는 공개 데이터 SELECT만 가능.
- 마감 시각은 DB에서도 계산/검증해 클라이언트 시계를 신뢰하지 않는다.

## 계산 규칙 단일화

다음 계산은 테스트 가능한 순수 함수 또는 DB 함수/뷰로 단일화한다.

- 선수 득점 = 1점 성공 + 2×2점 성공 + 3×3점 성공
- 팀 득점 = 선수 득점 합
- 승점, 승점 2배, 무승부, 몰수
- 팀 순위: 승점 내림차순 → 득실차 내림차순
- 개인 평균: 항목 합계 ÷ 해당 선수 소속 팀의 정규 경기 수 (몰수 상대 경기 및 플레이오프 제외)
- 쿼터 출전 로테이션: 두 번째 경기까지 연속 순번, 연장 제외

## 실시간·데이터 일관성

- 양 팀 기록자 입력이 독립적이므로 서로 다른 팀의 기록은 병렬 처리 가능.
- 같은 기기 순번의 중복 이벤트는 한 번만 적용.
- 실행 취소는 원본 이벤트를 삭제하지 않고 취소 이력으로 남긴다.
- 경기 확정은 양 팀 기록 종료 상태가 모두 확인된 경우에만 수행한다.
