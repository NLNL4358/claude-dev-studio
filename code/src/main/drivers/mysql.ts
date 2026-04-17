import type { IDbDriver, DbDriverConfig, QueryResult, Table, Column } from './base';

/**
 * MySQL / MariaDB 드라이버 어댑터.
 */
export class MysqlDriver implements IDbDriver {
  readonly type = 'mysql';
  private pool: import('mysql2/promise').Pool | null = null;

  async connect(config: DbDriverConfig): Promise<void> {
    const mysql = await import('mysql2/promise');
    this.pool = mysql.createPool({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: config.database,
      connectionLimit: 5,
      connectTimeout: 5000
    });
  }

  async testConnection(): Promise<{ ok: boolean; serverVersion?: string; latencyMs: number; error?: string }> {
    const start = Date.now();
    try {
      const conn = this.ensurePool();
      const [rows] = await conn.query('SELECT VERSION() AS ver');
      const version = (rows as { ver: string }[])[0]?.ver;
      return { ok: true, serverVersion: version, latencyMs: Date.now() - start };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - start, error: (err as Error).message };
    }
  }

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    const conn = this.ensurePool();
    const start = Date.now();
    const [rows, fields] = await conn.query(sql, params);
    const isSelect = Array.isArray(rows);
    return {
      rows: isSelect ? (rows as Record<string, unknown>[]) : [],
      fields: isSelect && Array.isArray(fields) ? fields.map((f) => f.name) : [],
      affectedRows: !isSelect ? (rows as { affectedRows?: number }).affectedRows : undefined,
      executionTimeMs: Date.now() - start
    };
  }

  async getTables(): Promise<Table[]> {
    const conn = this.ensurePool();
    const [rows] = await conn.query(
      "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME"
    );
    return (rows as { name: string }[]).map((r) => ({ name: r.name }));
  }

  async getColumns(tableName: string): Promise<Column[]> {
    const conn = this.ensurePool();
    const [rows] = await conn.query(
      `SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable,
              COLUMN_DEFAULT AS defaultValue, COLUMN_KEY AS columnKey
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
       ORDER BY ORDINAL_POSITION`,
      [tableName]
    );
    return (rows as { name: string; type: string; nullable: string; defaultValue: string | null; columnKey: string }[]).map((r) => ({
      name: r.name,
      type: r.type,
      nullable: r.nullable === 'YES',
      defaultValue: r.defaultValue,
      isPrimaryKey: r.columnKey === 'PRI'
    }));
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }

  private ensurePool(): import('mysql2/promise').Pool {
    if (!this.pool) throw new Error('MySQL driver not connected. Call connect() first.');
    return this.pool;
  }
}
