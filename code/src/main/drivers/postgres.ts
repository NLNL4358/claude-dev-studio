import type { IDbDriver, DbDriverConfig, QueryResult, Table, Column } from './base';

/**
 * PostgreSQL 드라이버 어댑터.
 */
export class PostgresDriver implements IDbDriver {
  readonly type = 'postgresql';
  private pool: import('pg').Pool | null = null;

  async connect(config: DbDriverConfig): Promise<void> {
    const { Pool } = await import('pg');
    this.pool = new Pool({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: config.database,
      max: 5,
      connectionTimeoutMillis: 5000
    });
  }

  async testConnection(): Promise<{ ok: boolean; serverVersion?: string; latencyMs: number; error?: string }> {
    const start = Date.now();
    try {
      const pool = this.ensurePool();
      const res = await pool.query('SELECT version() AS ver');
      const version = res.rows[0]?.ver as string | undefined;
      return { ok: true, serverVersion: version, latencyMs: Date.now() - start };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - start, error: (err as Error).message };
    }
  }

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    const pool = this.ensurePool();
    const start = Date.now();
    const res = await pool.query(sql, params);
    return {
      rows: res.rows ?? [],
      fields: res.fields?.map((f) => f.name) ?? [],
      affectedRows: res.rowCount ?? undefined,
      executionTimeMs: Date.now() - start
    };
  }

  async getTables(): Promise<Table[]> {
    const pool = this.ensurePool();
    const res = await pool.query(
      "SELECT tablename AS name, schemaname AS schema FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    return res.rows.map((r: { name: string; schema: string }) => ({
      name: r.name,
      schema: r.schema
    }));
  }

  async getColumns(tableName: string): Promise<Column[]> {
    const pool = this.ensurePool();
    const res = await pool.query(
      `SELECT c.column_name AS name, c.data_type AS type,
              c.is_nullable AS nullable, c.column_default AS "defaultValue",
              CASE WHEN pk.column_name IS NOT NULL THEN true ELSE false END AS "isPrimaryKey"
       FROM information_schema.columns c
       LEFT JOIN (
         SELECT ku.column_name
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage ku ON tc.constraint_name = ku.constraint_name
         WHERE tc.table_name = $1 AND tc.constraint_type = 'PRIMARY KEY'
       ) pk ON c.column_name = pk.column_name
       WHERE c.table_name = $1 AND c.table_schema = 'public'
       ORDER BY c.ordinal_position`,
      [tableName]
    );
    return res.rows.map((r: { name: string; type: string; nullable: string; defaultValue: string | null; isPrimaryKey: boolean }) => ({
      name: r.name,
      type: r.type,
      nullable: r.nullable === 'YES',
      defaultValue: r.defaultValue,
      isPrimaryKey: r.isPrimaryKey
    }));
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }

  private ensurePool(): import('pg').Pool {
    if (!this.pool) throw new Error('PostgreSQL driver not connected. Call connect() first.');
    return this.pool;
  }
}
