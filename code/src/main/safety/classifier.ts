/**
 * SQL 위험도 분류기.
 * 04-기능상세/안전장치.md §2~3 참고.
 */

export type RiskLevel = 'critical' | 'high' | 'medium' | 'low' | 'safe';

export interface ClassifyResult {
  level: RiskLevel;
  reason: string;
  /** 드라이런 가능 여부 */
  canDryRun: boolean;
  /** 드라이런 쿼리 (있다면) */
  dryRunSql?: string;
}

/**
 * 주석 및 문자열 리터럴 제거 (간소화).
 */
function stripComments(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/'(?:[^'\\]|\\.)*'/g, "'?'")
    .replace(/"(?:[^"\\]|\\.)*"/g, '"?"');
}

/**
 * SQL 문을 위험도별로 분류.
 */
export function classifySql(sql: string): ClassifyResult {
  const cleaned = stripComments(sql).trim().toUpperCase();

  // Critical: DROP, TRUNCATE
  if (/\b(DROP\s+TABLE|DROP\s+DATABASE|TRUNCATE)\b/.test(cleaned)) {
    const tableName = extractTableName(cleaned, /(?:DROP\s+TABLE|TRUNCATE)\s+(?:IF\s+EXISTS\s+)?(\S+)/i);
    return {
      level: 'critical',
      reason: 'DROP 또는 TRUNCATE — 데이터 영구 삭제',
      canDryRun: !!tableName,
      dryRunSql: tableName ? `SELECT COUNT(*) AS cnt FROM ${tableName}` : undefined
    };
  }

  // High: DELETE
  if (/\bDELETE\s+FROM\b/.test(cleaned)) {
    const hasWhere = /\bWHERE\b/.test(cleaned);
    const tablePart = sql.match(/DELETE\s+FROM\s+(\S+)/i)?.[1] ?? '?';
    const wherePart = hasWhere ? sql.replace(/^.*?\bWHERE\b/is, 'WHERE') : '';

    if (!hasWhere) {
      return {
        level: 'high',
        reason: 'DELETE without WHERE — 전체 행 삭제',
        canDryRun: true,
        dryRunSql: `SELECT COUNT(*) AS cnt FROM ${tablePart}`
      };
    }
    return {
      level: 'high',
      reason: 'DELETE — 행 삭제',
      canDryRun: true,
      dryRunSql: `SELECT COUNT(*) AS cnt FROM ${tablePart} ${wherePart}`
    };
  }

  // High: UPDATE without WHERE
  if (/\bUPDATE\b/.test(cleaned)) {
    const hasWhere = /\bWHERE\b/.test(cleaned);
    if (!hasWhere) {
      const tablePart = sql.match(/UPDATE\s+(\S+)/i)?.[1] ?? '?';
      return {
        level: 'high',
        reason: 'UPDATE without WHERE — 전체 행 수정',
        canDryRun: true,
        dryRunSql: `SELECT COUNT(*) AS cnt FROM ${tablePart}`
      };
    }
    return {
      level: 'low',
      reason: 'UPDATE with WHERE',
      canDryRun: false
    };
  }

  // Medium: ALTER, CREATE INDEX, RENAME
  if (/\b(ALTER\s+TABLE|CREATE\s+INDEX|RENAME\s+TABLE)\b/.test(cleaned)) {
    return {
      level: 'medium',
      reason: '구조 변경 (ALTER/CREATE INDEX/RENAME)',
      canDryRun: false
    };
  }

  // Low: INSERT, CREATE TABLE
  if (/\b(INSERT\s+INTO|CREATE\s+TABLE)\b/.test(cleaned)) {
    return {
      level: 'low',
      reason: '데이터 추가 또는 테이블 생성',
      canDryRun: false
    };
  }

  // Safe: SELECT, SHOW, DESCRIBE, EXPLAIN 등
  return {
    level: 'safe',
    reason: '조회 쿼리',
    canDryRun: false
  };
}

function extractTableName(sql: string, pattern: RegExp): string | null {
  const match = sql.match(pattern);
  return match?.[1]?.replace(/`|"/g, '') ?? null;
}

/**
 * 환경이 운영(prod)인 경우 위험도를 한 단계 올린다.
 */
export function adjustForProd(result: ClassifyResult): ClassifyResult {
  const escalation: Record<RiskLevel, RiskLevel> = {
    safe: 'safe',
    low: 'medium',
    medium: 'high',
    high: 'critical',
    critical: 'critical'
  };
  return {
    ...result,
    level: escalation[result.level],
    reason: result.reason + ' [운영 DB — 등급 상향]'
  };
}
