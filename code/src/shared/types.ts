/**
 * Main ↔ Renderer 간 공유 타입 정의.
 * Phase 5 이후 Project, DbConnection 등 확장 예정.
 */

export type AppChannel = 'app:get-version';

export interface AppInfo {
  version: string;
}
