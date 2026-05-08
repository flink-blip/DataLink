import client from './client'

export interface DatasourceView {
  id: number
  name: string
  dbType: string
  host: string
  port: number
  username: string
  defaultDb?: string
  permissionLevel: string
  sslEnabled?: boolean
  clusterMode?: boolean
  envGroup: string
  remark?: string
  createdBy?: string
  createdAt?: string
}

export interface SqlIssue {
  ruleCode: string
  ruleName: string
  level: 'ERROR' | 'WARNING' | 'SUGGESTION'
  message: string
}

export interface CheckResult {
  issues: SqlIssue[]
  hasError: boolean
  parseError?: string
}

export interface ColumnMeta {
  name: string
  type: string
}

export interface ExecuteResult {
  success: boolean
  statementType?: string
  columns?: ColumnMeta[]
  rows?: unknown[][]
  affectedRows?: number
  executionTimeMs?: number
  truncated?: boolean
  truncationReason?: string
  bytesSize?: number
  errorMessage?: string
  checkResult?: CheckResult
}

export interface AuditLog {
  id: number
  username: string
  clientIp?: string
  datasourceId?: number
  datasourceName?: string
  actionType: string
  sqlText?: string
  affectedRows?: number
  executionTimeMs?: number
  status: string
  errorMessage?: string
  createdAt: string
}

export interface TableDetail {
  name: string
  database: string
  columns: {
    name: string
    type: string
    size: number
    nullable: boolean
    default: string | null
    comment: string | null
    primaryKey: boolean
  }[]
  indexes: { name: string; unique: boolean; columns: string[] }[]
}

export interface PreviewResult {
  checkResult: CheckResult
  statementType: string
  estimatedRows: number | null
  /** exact / estimate / unknown / na */
  rowsConfidence: string
  estimatedTimeMs: number | null
  warnings: string[]
  canExecute: boolean
  cached?: boolean
  degraded?: boolean
}

export interface UserView {
  id: number
  username: string
  role: string
  email?: string
  status: string
  lastLoginAt?: string
  createdAt?: string
  updatedAt?: string
}

export interface DashboardSummary {
  kpi: {
    executionsToday: number
    blockedToday: number
    failedToday: number
    activeUsers: number
    datasourceCount: number
    totalLogs: number
  }
  trend: { date: string; total: number; blocked: number }[]
  statusDistribution: { name: string; value: number }[]
  topUsers: { name: string; value: number }[]
  recentBlocked: AuditLog[]
}

type Promised<T> = Promise<T>
const p = <T>(x: unknown) => x as Promised<T>

export const api = {
  login: (username: string, password: string) =>
    p<{ token: string; username: string; role: string }>(client.post('/auth/login', { username, password })),
  me: () => p<{ username: string; role: string }>(client.get('/auth/me')),

  listDatasources: () => p<DatasourceView[]>(client.get('/datasource')),
  createDatasource: (data: Partial<DatasourceView> & { password: string }) =>
    p<DatasourceView>(client.post('/datasource', data)),
  updateDatasource: (id: number, data: Partial<DatasourceView> & { password?: string }) =>
    p<DatasourceView>(client.put(`/datasource/${id}`, data)),
  deleteDatasource: (id: number) => client.delete(`/datasource/${id}`),
  testNewDatasource: (data: Partial<DatasourceView> & { password: string }) =>
    p<{ success: boolean; latencyMs: number; message: string }>(client.post('/datasource/test', data)),
  testExistingDatasource: (id: number) =>
    p<{ success: boolean; latencyMs: number; message: string }>(client.post(`/datasource/${id}/test`)),

  checkSql: (sql: string) => p<CheckResult>(client.post('/sql/check', { sql })),
  previewSql: (datasourceId: number, sql: string) =>
    p<PreviewResult>(client.post('/sql/preview', { datasourceId, sql })),
  executeSql: (datasourceId: number, sql: string, maxRows?: number) =>
    p<ExecuteResult>(client.post('/sql/execute', { datasourceId, sql, maxRows })),
  explainSql: (datasourceId: number, sql: string) =>
    p<ExecuteResult>(client.post('/sql/explain', { datasourceId, sql })),
  listDatabases: (datasourceId: number) =>
    p<{ databases: { name: string; system: boolean }[]; default: string }>(
      client.get(`/sql/metadata/${datasourceId}/databases`),
    ),
  getMetadata: (datasourceId: number, database?: string) =>
    p<{ database: string; tables: { name: string; type: string; comment?: string }[] }>(
      client.get(`/sql/metadata/${datasourceId}`, { params: database ? { database } : {} }),
    ),
  getTableDetail: (datasourceId: number, tableName: string, database?: string) =>
    p<TableDetail>(
      client.get(`/sql/metadata/${datasourceId}/table/${tableName}`, { params: database ? { database } : {} }),
    ),

  searchAudit: (params: Record<string, string | number | undefined>) =>
    p<{ items: AuditLog[]; total: number; page: number; size: number }>(client.get('/audit/logs', { params })),

  dashboardSummary: () => p<DashboardSummary>(client.get('/dashboard/summary')),

  // ===== 用户管理 =====
  listUsers: () => p<UserView[]>(client.get('/user')),
  createUser: (data: { username: string; password: string; role: string; email?: string }) =>
    p<UserView>(client.post('/user', data)),
  updateUser: (id: number, data: { role?: string; email?: string; status?: string }) =>
    p<UserView>(client.put(`/user/${id}`, data)),
  deleteUser: (id: number) => client.delete(`/user/${id}`),
  resetUserPassword: (id: number, newPassword: string) =>
    p<void>(client.put(`/user/${id}/password`, { newPassword })),
  changeOwnPassword: (oldPassword: string, newPassword: string) =>
    p<void>(client.put('/user/me/password', { oldPassword, newPassword })),

  // ===== Redis =====
  redisExecute: (datasourceId: number, db: number, command: string) =>
    p<RedisResult>(client.post('/redis/execute', { datasourceId, db, command })),
  redisListDbs: (datasourceId: number) =>
    p<{ clusterMode: boolean; dbs: { db: number; size: number }[] }>(
      client.get(`/redis/${datasourceId}/dbs`),
    ),
  redisScanKeys: (datasourceId: number, db: number, pattern: string, cursor: string, count: number) =>
    p<{ cursor: string; finished: boolean; keys: { name: string; type: string; ttl: number }[]; dbSize: number }>(
      client.get(`/redis/${datasourceId}/keys`, { params: { db, pattern, cursor, count } }),
    ),
  redisKeyDetail: (datasourceId: number, db: number, key: string) =>
    p<{
      key: string; type: string; ttl: number; size?: number; truncated?: boolean;
      notFound?: boolean; data: unknown;
    }>(client.get(`/redis/${datasourceId}/key`, { params: { db, key } })),
}

export interface RedisResult {
  success: boolean
  responseType: 'STRING' | 'INTEGER' | 'BOOLEAN' | 'LIST' | 'MAP' | 'NULL' | 'ERROR'
  data: unknown
  error: string | null
  elapsedMs: number
  command: string
  blocked: boolean
}
