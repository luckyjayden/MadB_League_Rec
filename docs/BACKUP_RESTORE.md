# 백업·복구 절차

## 자동 백업

`.github/workflows/backup.yml`이 매일 03:30(KST)에 조건을 확인해 **월요일** 또는 **전날이 경기 일정**이면 DB를 내보냅니다.

- 대상: `public`(리그 데이터) + `auth`(로그인 계정) 스키마, `pg_dump` 사용자 지정 형식(`.dump`)
- `BACKUP_PASSPHRASE` 시크릿이 있으면 gpg 대칭 암호화(`.dump.gpg`)
- GitHub Actions 보관 파일 `db-backup-YYYYMMDD-HHMM`로 저장, **최근 8회분만** 남기고 나머지는 지움
- 수동 실행: Actions → DB 백업 → Run workflow

> 무료 Supabase는 자동 백업이 없으므로 이 작업이 유일한 백업입니다. 실패 알림(Actions 이메일)을 켜 두세요.

## 복구 연습 (분기 1회 권장, 시범 운영 전 1회 필수)

운영 DB가 아닌 **새 Supabase 프로젝트** 또는 로컬 PostgreSQL에서 연습합니다.

1. Actions → 해당 실행 → Artifacts에서 `db-backup-…` 내려받아 압축 해제.
2. 암호화했다면 복호화:
   ```bash
   gpg --batch --pinentry-mode loopback --passphrase '<BACKUP_PASSPHRASE>' -o madb.dump -d madb-YYYYMMDD-HHMM.dump.gpg
   ```
3. 복원 대상 준비: 새 Supabase 프로젝트를 만들고 `npx supabase link` 후 `npx supabase db push`로 **스키마(마이그레이션)를 먼저** 적용합니다.
4. 데이터만 복원(스키마는 이미 있음):
   ```bash
   pg_restore --data-only --disable-triggers --no-owner -d "<복원 대상 DB URL>" madb.dump
   ```
   - `--disable-triggers`는 외래 키 순서 문제를 피하기 위한 것이며 슈퍼유저 권한이 필요할 수 있습니다. 권한 오류가 나면 `--schema=public`로 리그 데이터만 먼저 복원하고, 계정은 사용자들이 다시 카카오 로그인한 뒤 관리자가 선수와 재연결합니다.
5. 확인:
   ```sql
   select count(*) from public.players;
   select count(*) from public.stat_events;
   select * from public.standings order by season_id, rank;
   ```
   백업 시점의 순위·개인 기록과 화면 값이 일치하면 성공입니다.
6. 연습 결과(날짜, 백업 파일, 걸린 시간, 문제)를 `docs/PROGRESS.md` 작업 로그에 남깁니다.

## 실제 장애 시 운영 DB 복구

1. 관리자 공지: 기록 입력 중단. 기록자 휴대폰의 미전송 기록은 기기 안 대기열(IndexedDB)에 남아 있으므로 **앱을 지우거나 브라우저 데이터를 삭제하지 않도록** 안내합니다.
2. 최신 백업으로 위 4단계를 운영 DB에 수행(필요하면 Supabase 지원의 Point-in-time 기능 검토 — 유료).
3. 복구 후 기록자 기기를 다시 온라인으로: 남아 있던 대기열이 자동 재전송되고, 서버가 기기 순번으로 중복을 거릅니다.
4. 종이 기록지와 대조해 누락 경기를 관리자 정정(경기 룸 → 기록 정정)으로 보완합니다.

## 기록 정정 이력

확정 후 관리자 정정, 제출서 수정, 대진·설정 변경은 `public.change_log`에 변경자·시각·전후 값으로 남습니다(관리자만 조회 가능).

```sql
select changed_at, target_table, action, changed_by from public.change_log order by changed_at desc limit 50;
```
