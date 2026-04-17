import type { DbType } from '@shared/types';
import type { IDbDriver } from './base';
import { MysqlDriver } from './mysql';
import { PostgresDriver } from './postgres';

/**
 * DB 종류에 맞는 드라이버 인스턴스 생성.
 */
export function createDriver(dbType: DbType): IDbDriver {
  switch (dbType) {
    case 'mysql':
    case 'mariadb':
      return new MysqlDriver();
    case 'postgresql':
      return new PostgresDriver();
    case 'oracle':
      throw new Error('Oracle 드라이버는 아직 지원되지 않습니다. (v0.2 예정)');
    default:
      throw new Error(`지원하지 않는 DB 종류: ${dbType}`);
  }
}
