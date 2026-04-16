# DB 연결 관리 — 상세 기획

> 관련 요구사항: FR-2, FR-3, FR-8

---

## 1. 연결 정보의 저장 구조

### 1.1 SQLite (`db_connections` 테이블)
- 공개 가능한 정보: `id / project_id / alias / db_type / host / port / username / database_name / environment / access_mode / keytar_key`
- **비밀번호는 저장하지 않음** — `keytar_key`(예: `claude-dev-studio/conn-abc123`)만 저장

### 1.2 OS 키체인 (keytar)
- 서비스명: `claude-dev-studio`
- 계정명: `keytar_key` 값
- 저장 값: 평문 비밀번호

### 1.3 장점
- 앱 DB 파일이 탈취되어도 비밀번호는 안전
- Windows/macOS/Linux 모두 OS 표준 키체인 사용

---

## 2. 연결 생성 플로우

```
① 사용자: "정보" 뷰 → [+ DB 연결 추가]
   ↓
② 모달 폼 열림: 별칭, 종류, 호스트, 포트, 사용자, 비밀번호, DB명, 환경, 모드
   ↓
③ [연결 테스트] 클릭 → 실제 드라이버로 접속 시도 (5초 타임아웃)
   ↓
   - 성공: "✓ 연결 성공 (MySQL 8.0.33, 25ms)"
   - 실패: 원인 카테고리 + 해결책 (§5 참고)
   ↓
④ [저장] 클릭
   ↓
⑤ keytar에 비밀번호 저장 → SQLite에 메타데이터 저장
   ↓
⑥ .mcp.json/.env 자동 갱신 (§3)
   ↓
⑦ UI에 🟢 연결 카드 추가
```

---

## 3. MCP 자동화 파일 생성

### 3.1 생성 위치
- **프로젝트별**: `<code_path>/.mcp.json` 과 `<code_path>/.env`
- 만약 프론트/백엔드가 별개 폴더라면 **백엔드 폴더 우선**. 백엔드가 없으면 프론트.
  (API 개발이 주로 DB 접근이므로)

### 3.2 `.env` 생성 규칙
```dotenv
# claude-dev-studio 자동 생성 (수정 금지 — UI에서 관리)
# 생성일: 2026-04-16T14:32:05Z

# --- Connection: dev-mysql ---
DEV_MYSQL_HOST=dev.example.com
DEV_MYSQL_PORT=3306
DEV_MYSQL_USER=myuser
DEV_MYSQL_PASSWORD=<플레이스홀더: 런타임에 keytar에서 주입>
DEV_MYSQL_DATABASE=shop_dev
```

**중요**: 비밀번호 필드는 **플레이스홀더 주석**만 남기고, MCP 서버 실행 시점에 환경 변수로 주입하는 방식이 이상적. 하지만 이는 MCP 서버 실행 방식에 따라 다름 → **v0.1에서는 단순화하여 평문 기록** (대신 `.gitignore` 강제, OS 파일 권한 0600).

> **TODO (v0.2)**: MCP 서버 spawn 시 env 변수 주입 방식으로 전환

### 3.3 `.mcp.json` 생성 규칙
```json
{
  "mcpServers": {
    "mysql-dev-mysql": {
      "command": "npx",
      "args": ["-y", "@benborla29/mcp-server-mysql"],
      "env": {
        "MYSQL_HOST": "${DEV_MYSQL_HOST}",
        "MYSQL_PORT": "${DEV_MYSQL_PORT}",
        "MYSQL_USER": "${DEV_MYSQL_USER}",
        "MYSQL_PASS": "${DEV_MYSQL_PASSWORD}",
        "MYSQL_DB": "${DEV_MYSQL_DATABASE}",
        "ALLOW_INSERT_OPERATION": "false",
        "ALLOW_UPDATE_OPERATION": "false",
        "ALLOW_DELETE_OPERATION": "false"
      }
    }
  }
}
```

`ALLOW_*_OPERATION` 플래그는 **읽기전용 모드**일 때 `false`, 읽기+쓰기 모드일 때 `true`로 설정.

### 3.4 갱신 타이밍
- 연결 추가/수정/삭제 시
- 환경 변경 시
- 사용자가 "MCP 설정 재생성" 수동 실행 시
- 생성 전 기존 파일 백업(`.mcp.json.backup-{timestamp}`)

### 3.5 충돌 처리
- 기존 `.mcp.json`에 다른 MCP 서버 엔트리가 있으면 **병합**:
  - `mysql-*`, `postgres-*` 등 본 앱이 관리하는 prefix의 엔트리만 덮어씀
  - 사용자가 직접 추가한 다른 엔트리는 보존

---

## 4. 연결 테스트 상세

| 테스트 항목 | 방법 |
|------------|------|
| 네트워크 도달성 | TCP 연결 (net.Socket, 3초 타임아웃) |
| 인증 | 드라이버로 실제 로그인 |
| DB 선택 | `USE <dbname>` 또는 `SELECT current_database()` |
| 권한 | `SELECT 1` 실행 가능 여부 |
| 쓰기 권한 (모드 확인용) | `CREATE TEMPORARY TABLE` 시도 (바로 드롭) |

각 단계를 순차 실행하며 UI에 진행 상태 표시.

---

## 5. 오류 분류 및 메시지

| 에러 코드 | 원인 | 표시 메시지 | 해결 링크 |
|-----------|------|-------------|----------|
| `ECONNREFUSED` | 호스트/포트 오류 또는 DB 서버 중단 | "서버에 연결할 수 없습니다." | 호스트/포트 확인, 서버 상태 확인 |
| `ETIMEDOUT` | 네트워크 지연 또는 방화벽 | "연결 시간 초과 (5초)" | VPN, 방화벽 규칙 확인 |
| `ER_ACCESS_DENIED_ERROR` | 비밀번호 불일치 | "인증 실패 — 사용자/비밀번호 확인" | 재입력 |
| `ER_DBACCESS_DENIED_ERROR` | DB 접근 권한 없음 | "DB `{name}`에 접근 권한이 없습니다." | DBA에 권한 요청 |
| `ER_BAD_DB_ERROR` | DB명 오타 | "DB `{name}`이 존재하지 않습니다." | DB명 확인 |
| `ENOTFOUND` | DNS 오류 | "호스트 `{host}`를 찾을 수 없습니다." | DNS/hosts 확인 |
| `UNKNOWN` | 기타 | 원본 에러 메시지 + "자세한 내용: 로그 보기" | 로그 확인 |

각 메시지는 i18n 리소스로 관리.

---

## 6. 보안 체크리스트

- [ ] 비밀번호는 UI 폼에서 입력 후 즉시 keytar로 이동, React 상태에는 남기지 않음
- [ ] 로그에 비밀번호 문자열 마스킹 (`****`)
- [ ] `.env` 파일 권한 0600 (POSIX) / ACL (Windows)
- [ ] `.gitignore`에 `.env` 자동 추가 (앱이 관리하는 폴더에 `.gitignore`가 없으면 생성)
- [ ] 운영 DB 비밀번호는 세션별 재확인 옵션 (v0.2+)

---

## 7. 오픈 이슈

1. **Oracle MCP**: 공식 서버 부재 시 커뮤니티 패키지(`mcp-oracle`) 신뢰도 검증 필요
2. **비밀번호 없는 연결**: Windows 통합 인증 / Unix 소켓 등 케이스 처리
3. **SSH 터널**: 점프 호스트를 통한 연결은 v0.2 이후
4. **SSL/TLS 인증서**: 사설 인증서 업로드 UI 필요 (v0.2)
