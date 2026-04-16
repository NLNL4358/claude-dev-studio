# ADR-0003: 로컬 저장소로 SQLite (better-sqlite3) 선택

- **상태**: 수락됨
- **일자**: 2026-04-16
- **관련 섹션**: 02-기술_아키텍처.md §2, §4

## 맥락

프로젝트/DB연결/세션/히스토리 등 구조적 데이터를 로컬에 저장해야 한다.
대안: JSON 파일, electron-store, LowDB, SQLite, IndexedDB.

## 고려한 대안

### JSON 파일 (fs 직접)
- 장점: 단순
- 단점: 동시성/무결성 보장 어려움, 쿼리 불가

### electron-store
- 장점: Electron 특화, 간단
- 단점: key-value만, 관계형 쿼리 불가

### LowDB
- 장점: JSON 기반 문서 DB 같은 API
- 단점: 메모리 전체 로드, 대용량 취약

### SQLite (better-sqlite3)
- 장점: 관계형 쿼리, 트랜잭션, ACID, 매우 빠름 (동기 API), 단일 파일
- 단점: 네이티브 모듈 빌드 필요 (Electron rebuild)

### IndexedDB (Renderer 측)
- 장점: 브라우저 내장
- 단점: Main/Renderer 구조상 Main 접근 불가, 관리 번거로움

## 결정

**SQLite with `better-sqlite3`**.

결정 근거:
1. **관계형 모델이 필요**: 프로젝트 ↔ DB 연결 ↔ 세션 ↔ 쿼리 히스토리 (다대다/1대다 관계 존재)
2. **쿼리 히스토리 필터링**: 날짜/상태/테이블로 검색 필요 → 쿼리 언어 필수
3. **트랜잭션**: 연결 생성 시 SQLite + keytar + 파일 생성이 원자적이어야 함
4. **성능**: better-sqlite3는 동기 API로 Node.js에서 매우 빠름 (수만 TPS)
5. **단일 파일**: 백업/이전 용이

## 주의점

- 네이티브 모듈이므로 Electron 빌드 시 `electron-rebuild` 또는 `postinstall` 설정 필요
- 스키마 변경은 마이그레이션 체계로 관리 (버전별 `migrations/NNN-name.sql`)
- 장시간 쓰기 작업은 Worker Thread 사용 (UI 블록 방지)

## 영향(Consequences)

- `package.json`에 native build 설정 추가
- CI 빌드에서 Windows 네이티브 컴파일러 필요 (electron-builder가 처리)
- 스키마 마이그레이션 자동화 코드 필요

## 폐기 조건

- 데이터가 1GB 이상으로 커지거나 동시 접근이 필요해질 경우 클라이언트-서버 DB 고려
