import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, Button, Drawer, Empty, Input, InputNumber, Select, Space, Spin, Switch, Table, Tabs, Tag, Tooltip, App as AntdApp,
  Descriptions, Badge,
} from 'antd'
import {
  PlayCircleOutlined,
  ThunderboltOutlined,
  ApartmentOutlined,
  HistoryOutlined,
  DownloadOutlined,
  ReloadOutlined,
  TableOutlined,
  KeyOutlined,
  SearchOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  RightOutlined,
  DownOutlined,
  EyeOutlined,
  EyeInvisibleOutlined,
  DatabaseOutlined,
  FieldStringOutlined,
  FieldNumberOutlined,
  FieldBinaryOutlined,
  CalendarOutlined,
  FileTextOutlined,
  CopyOutlined,
  BarsOutlined,
  LineChartOutlined,
} from '@ant-design/icons'
import Editor from '@monaco-editor/react'
import { api, type DatasourceView, type ExecuteResult, type CheckResult, type TableDetail, type AuditLog, type PreviewResult } from '../api'
import { palette } from '../theme/tokens'
import ResultChart from '../components/ResultChart'

interface QueryTab {
  id: string
  title: string
  sql: string
  result?: ExecuteResult | null
  checkResult?: CheckResult | null
  preview?: PreviewResult | null
  previewLoading?: boolean
  loading?: boolean
}

interface DatabaseInfo {
  name: string
  system: boolean
}

let tabCounter = 1

function colIcon(type: string) {
  const t = (type || '').toLowerCase()
  if (/int|decimal|float|double|numeric|bit/.test(t)) return <FieldNumberOutlined style={{ color: '#0ea5e9' }} />
  if (/char|text|enum/.test(t)) return <FieldStringOutlined style={{ color: '#16a34a' }} />
  if (/date|time/.test(t)) return <CalendarOutlined style={{ color: '#a855f7' }} />
  if (/blob|binary/.test(t)) return <FieldBinaryOutlined style={{ color: '#f59e0b' }} />
  if (/json/.test(t)) return <FileTextOutlined style={{ color: '#ec4899' }} />
  return <FieldStringOutlined style={{ color: '#8b91a0' }} />
}

export default function SqlEditor() {
  const { message } = AntdApp.useApp()
  const [datasources, setDatasources] = useState<DatasourceView[]>([])
  const [dsId, setDsId] = useState<number | undefined>()
  const [maxRows, setMaxRows] = useState<number>(1000)

  const [databases, setDatabases] = useState<DatabaseInfo[]>([])
  const [currentDb, setCurrentDb] = useState<string | undefined>()
  const [showSystemDbs, setShowSystemDbs] = useState(false)
  const [dbsLoading, setDbsLoading] = useState(false)

  const [tables, setTables] = useState<{ name: string; type: string; comment?: string }[]>([])
  const [tablesLoading, setTablesLoading] = useState(false)
  const [tableFilter, setTableFilter] = useState('')

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [columnsCache, setColumnsCache] = useState<Record<string, TableDetail['columns']>>({})
  const [columnsLoading, setColumnsLoading] = useState<Set<string>>(new Set())

  // 从 localStorage 恢复 Tabs（按用户隔离）
  const tabsStorageKey = (() => {
    const u = JSON.parse(localStorage.getItem('datalink-user') || '{}')
    return `datalink-sql-tabs:${u.username || 'anon'}`
  })()
  const [tabs, setTabs] = useState<QueryTab[]>(() => {
    try {
      const raw = localStorage.getItem(tabsStorageKey)
      if (raw) {
        const parsed = JSON.parse(raw) as QueryTab[]
        if (Array.isArray(parsed) && parsed.length > 0) {
          // 只恢复 id/title/sql；result/checkResult/preview 不持久化
          return parsed.map((t) => ({ id: t.id, title: t.title, sql: t.sql || '' }))
        }
      }
    } catch {}
    return [{
      id: 't1', title: '查询 1',
      sql: 'SELECT id, username, email, status, created_at\nFROM users\nORDER BY id DESC\nLIMIT 50;',
    }]
  })
  const [activeTabId, setActiveTabId] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(tabsStorageKey + ':active')
      if (raw) return raw
    } catch {}
    return 't1'
  })

  // 自动持久化：tabs 变化 → 500ms 后写入 localStorage
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const slim = tabs.map(({ id, title, sql }) => ({ id, title, sql }))
        localStorage.setItem(tabsStorageKey, JSON.stringify(slim))
      } catch {}
    }, 500)
    return () => clearTimeout(t)
  }, [tabs, tabsStorageKey])

  useEffect(() => {
    try { localStorage.setItem(tabsStorageKey + ':active', activeTabId) } catch {}
  }, [activeTabId, tabsStorageKey])

  // 从 AuditLogs「在编辑器中复现」过来的 SQL：自动开新 Tab 装入
  useEffect(() => {
    try {
      const replay = sessionStorage.getItem('datalink-replay-sql')
      if (replay) {
        sessionStorage.removeItem('datalink-replay-sql')
        tabCounter += 1
        const id = `replay-${Date.now()}`
        setTabs((prev) => [...prev, { id, title: `复现 ${tabCounter}`, sql: replay }])
        setActiveTabId(id)
      }
    } catch {}
  }, [])

  const [tableDetailOpen, setTableDetailOpen] = useState(false)
  const [tableDetail, setTableDetail] = useState<TableDetail | null>(null)
  const [tableDetailLoading, setTableDetailLoading] = useState(false)

  const [historyOpen, setHistoryOpen] = useState(false)
  const [history, setHistory] = useState<AuditLog[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyKeyword, setHistoryKeyword] = useState('')
  const [historyStatus, setHistoryStatus] = useState<string | undefined>()
  const [historyOnlyMine, setHistoryOnlyMine] = useState(true)
  const [schemaCollapsed, setSchemaCollapsed] = useState(() => window.innerWidth < 900)

  const editorRef = useRef<any>(null)
  const monacoRef = useRef<any>(null)

  // 加载数据源列表（仅 SQL 类型，Redis 走 Redis 控制台）
  useEffect(() => {
    api.listDatasources().then((list) => {
      const sqlOnly = list.filter((d) => d.dbType === 'MYSQL' || d.dbType === 'POSTGRESQL')
      setDatasources(sqlOnly)
      if (sqlOnly.length > 0 && !dsId) setDsId(sqlOnly[0].id)
    })
  }, [])

  // 数据源切换 → 拉数据库列表
  useEffect(() => {
    if (!dsId) return
    setDbsLoading(true)
    setExpanded(new Set())
    setColumnsCache({})
    api.listDatabases(dsId)
      .then((res) => {
        setDatabases(res.databases)
        setCurrentDb(res.default || res.databases[0]?.name)
      })
      .catch(() => { setDatabases([]); setCurrentDb(undefined) })
      .finally(() => setDbsLoading(false))
  }, [dsId])

  // 数据库切换 → 拉表列表
  useEffect(() => {
    if (!dsId || !currentDb) return
    setTablesLoading(true)
    setExpanded(new Set())
    setColumnsCache({})
    api.getMetadata(dsId, currentDb)
      .then((m) => setTables(m.tables))
      .catch(() => setTables([]))
      .finally(() => setTablesLoading(false))
  }, [dsId, currentDb])

  // 窗口尺寸
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 768 && !schemaCollapsed) setSchemaCollapsed(true)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [schemaCollapsed])

  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event('resize')), 220)
    return () => clearTimeout(t)
  }, [schemaCollapsed])

  const activeTab = tabs.find((t) => t.id === activeTabId)!

  function updateTab(patch: Partial<QueryTab>) {
    setTabs((prev) => prev.map((t) => (t.id === activeTabId ? { ...t, ...patch } : t)))
  }

  function newTab() {
    tabCounter += 1
    const id = `t${tabCounter}-${Date.now()}`
    setTabs((prev) => [...prev, { id, title: `查询 ${tabCounter}`, sql: '' }])
    setActiveTabId(id)
  }

  function closeTab(id: string) {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id)
      if (next.length === 0) {
        const fresh = { id: 't1', title: '查询 1', sql: '' }
        setActiveTabId('t1')
        return [fresh]
      }
      if (id === activeTabId) setActiveTabId(next[0].id)
      return next
    })
  }

  async function execute() {
    if (!dsId) { message.warning('请先选择数据源'); return }
    if (!activeTab.sql.trim()) { message.warning('请输入 SQL'); return }
    updateTab({ loading: true, preview: null })
    try {
      const r = await api.executeSql(dsId, activeTab.sql, maxRows)
      updateTab({ result: r, checkResult: r.checkResult || null, loading: false })
      if (r.success) message.success(`执行成功 · ${r.executionTimeMs}ms`)
      else message.error(r.errorMessage || '执行失败')
    } catch {
      // 网络/权限异常时清空旧结果，避免显示残留数据让用户误以为新执行成功
      updateTab({ loading: false, result: null })
    }
  }

  async function preview() {
    if (!dsId) { message.warning('请先选择数据源'); return }
    if (!activeTab.sql.trim()) { message.warning('请输入 SQL'); return }
    updateTab({ previewLoading: true })
    try {
      const p = await api.previewSql(dsId, activeTab.sql)
      updateTab({ preview: p, checkResult: p.checkResult, previewLoading: false, result: null })
      if (p.checkResult.parseError) message.error(p.checkResult.parseError)
      else if (!p.canExecute) message.error('预检未通过，请修正后再执行')
      else message.success('预检通过，可点击「确认执行」')
    } catch {
      updateTab({ previewLoading: false })
    }
  }

  async function executeAfterPreview() {
    if (!dsId) return
    updateTab({ loading: true })
    try {
      const r = await api.executeSql(dsId, activeTab.sql, maxRows)
      updateTab({ result: r, checkResult: r.checkResult || null, loading: false, preview: null })
      if (r.success) message.success(`执行成功 · ${r.executionTimeMs}ms`)
      else message.error(r.errorMessage || '执行失败')
    } catch {
      updateTab({ loading: false })
    }
  }

  async function explain() {
    if (!dsId) { message.warning('请先选择数据源'); return }
    if (!activeTab.sql.trim()) return
    updateTab({ loading: true })
    try {
      const r = await api.explainSql(dsId, activeTab.sql)
      updateTab({ result: r, loading: false })
      if (!r.success) message.error(r.errorMessage || 'EXPLAIN 失败')
    } catch {
      updateTab({ loading: false })
    }
  }

  async function showTableDetail(name: string) {
    if (!dsId) return
    setTableDetailOpen(true)
    setTableDetailLoading(true)
    try {
      setTableDetail(await api.getTableDetail(dsId, name, currentDb))
    } finally {
      setTableDetailLoading(false)
    }
  }

  async function toggleExpandTable(name: string) {
    if (!dsId) return
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
    if (!columnsCache[name] && !columnsLoading.has(name)) {
      setColumnsLoading((prev) => new Set(prev).add(name))
      try {
        const detail = await api.getTableDetail(dsId, name, currentDb)
        setColumnsCache((prev) => ({ ...prev, [name]: detail.columns }))
      } catch {
        // ignore
      } finally {
        setColumnsLoading((prev) => {
          const next = new Set(prev)
          next.delete(name)
          return next
        })
      }
    }
  }

  function insertAtCursor(text: string) {
    const editor = editorRef.current
    const monaco = monacoRef.current
    if (!editor || !monaco) {
      updateTab({ sql: (activeTab.sql ? activeTab.sql + ' ' : '') + text })
      return
    }
    const position = editor.getPosition()
    if (!position) return
    const range = new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column)
    editor.executeEdits('insert', [{ range, text, forceMoveMarkers: true }])
    editor.focus()
  }

  function insertSelectFromTable(name: string) {
    const cur = activeTab.sql
    const next = cur.trim() ? `${cur.replace(/;\s*$/, '')};\n\n` : ''
    updateTab({ sql: next + `SELECT * FROM ${name} LIMIT 100;` })
    setTimeout(() => editorRef.current?.focus(), 50)
  }

  async function loadHistory() {
    setHistoryLoading(true)
    try {
      const me = JSON.parse(localStorage.getItem('datalink-user') || '{}')
      const r = await api.searchAudit({
        actionType: 'EXECUTE',
        size: 100,
        page: 0,
        keyword: historyKeyword || undefined,
        status: historyStatus,
        username: historyOnlyMine ? me.username : undefined,
      })
      setHistory(r.items)
    } finally {
      setHistoryLoading(false)
    }
  }

  // 输入关键词时 debounce 重新查询
  useEffect(() => {
    if (!historyOpen) return
    const t = setTimeout(() => loadHistory(), 300)
    return () => clearTimeout(t)
  }, [historyKeyword, historyStatus, historyOnlyMine, historyOpen])

  function exportCsv() {
    const r = activeTab.result
    if (!r?.columns || !r.rows) return
    const header = r.columns.map((c) => `"${c.name.replace(/"/g, '""')}"`).join(',')
    const lines = r.rows.map((row) =>
      row.map((v) => v == null ? '' : `"${String(v).replace(/"/g, '""')}"`).join(',')
    )
    const blob = new Blob(['﻿' + [header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `datalink-${Date.now()}.csv`
    a.click()
  }

  const visibleDatabases = useMemo(
    () => databases.filter((d) => showSystemDbs || !d.system),
    [databases, showSystemDbs],
  )

  const filteredTables = useMemo(() => {
    if (!tableFilter) return tables
    const k = tableFilter.toLowerCase()
    return tables.filter((t) =>
      t.name.toLowerCase().includes(k) ||
      (columnsCache[t.name] || []).some((c) => c.name.toLowerCase().includes(k))
    )
  }, [tables, tableFilter, columnsCache])

  const totalColumns = useMemo(() => {
    return Object.values(columnsCache).reduce((acc, cols) => acc + cols.length, 0)
  }, [columnsCache])

  const tableColumns = useMemo(() => {
    const r = activeTab.result
    if (!r?.columns) return []
    return r.columns.map((c, idx) => ({
      title: (
        <span>
          <b style={{ color: palette.surface.text }}>{c.name}</b>
          <Tag style={{ marginLeft: 6, fontSize: 10, transform: 'scale(0.85)', transformOrigin: 'left' }}>{c.type}</Tag>
        </span>
      ),
      dataIndex: idx,
      key: c.name,
      width: 160,
      ellipsis: true,
      render: (v: unknown) => v === null
        ? <span style={{ color: '#bbb', fontStyle: 'italic' }}>NULL</span>
        : <span className="dl-mono">{String(v)}</span>,
    }))
  }, [activeTab.result])

  const tableData = useMemo(() => {
    const r = activeTab.result
    if (!r?.rows) return []
    return r.rows.map((row, i) => {
      const o: Record<string, unknown> = { _key: i }
      row.forEach((v, j) => { o[j] = v })
      return o
    })
  }, [activeTab.result])

  const ds = datasources.find((d) => d.id === dsId)

  return (
    <div style={{ display: 'flex', height: '100%', minWidth: 0 }}>
      {/* Left: schema explorer */}
      <div className={`dl-schema-panel ${schemaCollapsed ? 'collapsed' : ''}`}>
        {/* 数据源 */}
        <div style={{ padding: 12, borderBottom: '1px solid #e6e8ec' }}>
          <div className="dl-schema-label">数据源</div>
          <Select
            placeholder="选择数据源"
            style={{ width: '100%' }}
            value={dsId}
            onChange={setDsId}
            size="middle"
            options={datasources.map((d) => ({
              value: d.id,
              label: (
                <span>
                  {d.name}
                  <Tag color={d.envGroup === 'prod' ? 'red' : d.envGroup === 'test' ? 'orange' : 'green'}
                       style={{ marginLeft: 6, transform: 'scale(0.82)', transformOrigin: 'left' }}>
                    {d.envGroup}
                  </Tag>
                </span>
              ),
            }))}
          />
          {ds && (
            <div style={{ marginTop: 6, fontSize: 11, color: palette.surface.textTertiary, fontFamily: 'monospace' }}>
              {ds.host}:{ds.port}
            </div>
          )}
        </div>

        {/* 数据库 */}
        <div style={{ padding: 12, borderBottom: '1px solid #e6e8ec' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <div className="dl-schema-label" style={{ marginBottom: 0 }}>
              数据库 <Badge count={visibleDatabases.length} showZero size="small" style={{ marginLeft: 4, backgroundColor: '#e6e8ec', color: '#5b6171', fontWeight: 500 }} />
            </div>
            <Tooltip title={showSystemDbs ? '隐藏系统库' : '显示系统库'}>
              <Button
                type="text" size="small"
                icon={showSystemDbs ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                onClick={() => setShowSystemDbs((v) => !v)}
                style={{ color: showSystemDbs ? palette.brand[500] : palette.surface.textTertiary, height: 22 }}
              />
            </Tooltip>
          </div>
          <Select
            loading={dbsLoading}
            placeholder="选择数据库"
            style={{ width: '100%' }}
            value={currentDb}
            onChange={setCurrentDb}
            size="middle"
            suffixIcon={<DatabaseOutlined style={{ color: palette.brand[500] }} />}
            options={visibleDatabases.map((d) => ({
              value: d.name,
              label: (
                <span>
                  {d.name}
                  {d.system && <Tag style={{ marginLeft: 6, fontSize: 10, transform: 'scale(0.85)', transformOrigin: 'left' }}>系统</Tag>}
                </span>
              ),
            }))}
          />
        </div>

        {/* 表搜索 */}
        <div style={{ padding: 10, borderBottom: '1px solid #e6e8ec' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <div className="dl-schema-label" style={{ marginBottom: 0 }}>
              表 <Badge count={filteredTables.length} showZero size="small"
                       style={{ marginLeft: 4, backgroundColor: '#e6e8ec', color: '#5b6171', fontWeight: 500 }} />
              {totalColumns > 0 && <span style={{ marginLeft: 6, color: palette.surface.textTertiary, fontWeight: 400 }}>· {totalColumns} 字段</span>}
            </div>
            <Tooltip title="刷新表列表">
              <Button type="text" size="small" icon={<ReloadOutlined />}
                      onClick={() => { if (dsId && currentDb) { setTablesLoading(true); api.getMetadata(dsId, currentDb).then((m) => setTables(m.tables)).finally(() => setTablesLoading(false)) } }}
                      style={{ height: 22, color: palette.surface.textTertiary }} />
            </Tooltip>
          </div>
          <Input
            prefix={<SearchOutlined style={{ color: '#8b91a0' }} />}
            placeholder="搜索表 / 字段"
            allowClear
            value={tableFilter}
            onChange={(e) => setTableFilter(e.target.value)}
            size="small"
          />
        </div>

        {/* 表列表（树状） */}
        <div style={{ flex: 1, overflow: 'auto', padding: '6px 4px' }}>
          {tablesLoading ? <Spin style={{ display: 'block', marginTop: 30 }} /> : filteredTables.length === 0 ? (
            <Empty description={tableFilter ? '无匹配' : '无表'} style={{ marginTop: 30 }} />
          ) : (
            filteredTables.map((t) => {
              const isExpanded = expanded.has(t.name)
              const cols = columnsCache[t.name]
              const isLoadingCols = columnsLoading.has(t.name)
              return (
                <div key={t.name}>
                  <div
                    className="dl-tree-row"
                    onClick={() => toggleExpandTable(t.name)}
                    onDoubleClick={() => insertSelectFromTable(t.name)}
                  >
                    <span className="dl-tree-caret">
                      {isExpanded ? <DownOutlined style={{ fontSize: 9 }} /> : <RightOutlined style={{ fontSize: 9 }} />}
                    </span>
                    <TableOutlined style={{ color: palette.brand[500], fontSize: 13, flexShrink: 0 }} />
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.name}
                    </span>
                    {t.type === 'VIEW' && <Tag style={{ fontSize: 9, padding: '0 4px', lineHeight: '14px', margin: 0 }}>VIEW</Tag>}
                    <span className="dl-tree-actions">
                      <Tooltip title="表详情">
                        <Button type="text" size="small" icon={<KeyOutlined />}
                                onClick={(e) => { e.stopPropagation(); showTableDetail(t.name) }} />
                      </Tooltip>
                      <Tooltip title="生成 SELECT">
                        <Button type="text" size="small" icon={<CopyOutlined />}
                                onClick={(e) => { e.stopPropagation(); insertSelectFromTable(t.name) }} />
                      </Tooltip>
                    </span>
                  </div>
                  {isExpanded && (
                    <div className="dl-tree-children">
                      {isLoadingCols && <Spin size="small" style={{ display: 'block', textAlign: 'center', padding: 8 }} />}
                      {!isLoadingCols && cols && cols.length === 0 && (
                        <div style={{ padding: '4px 32px', color: palette.surface.textTertiary, fontSize: 12 }}>无字段</div>
                      )}
                      {!isLoadingCols && cols && cols.map((c) => (
                        <div key={c.name}
                             className="dl-tree-row dl-col-row"
                             title={`${c.type}${c.size ? `(${c.size})` : ''}${c.nullable ? '' : ' NOT NULL'}${c.comment ? ' · ' + c.comment : ''}`}
                             onDoubleClick={() => insertAtCursor(c.name)}>
                          <span className="dl-tree-caret" />
                          {colIcon(c.type)}
                          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {c.name}
                          </span>
                          <span style={{ fontSize: 10, color: palette.surface.textTertiary, fontFamily: 'monospace' }}>
                            {c.type.toLowerCase()}
                          </span>
                          {c.primaryKey && (
                            <Tag color="gold" style={{ fontSize: 9, padding: '0 3px', lineHeight: '14px', margin: 0 }}>PK</Tag>
                          )}
                          {!c.nullable && !c.primaryKey && (
                            <span style={{ fontSize: 9, color: '#ef4444', fontWeight: 600 }}>!</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>

        <div style={{ padding: '8px 12px', borderTop: '1px solid #e6e8ec', fontSize: 11, color: palette.surface.textTertiary }}>
          双击表 → SELECT · 双击字段 → 插入字段名
        </div>
      </div>

      {/* Right: editor + result */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <div className="dl-toolbar">
          <Space wrap>
            <Button
              size="small"
              icon={schemaCollapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => setSchemaCollapsed((v) => !v)}
              title={schemaCollapsed ? '展开 Schema' : '收起 Schema'}
            />
            <Button type="primary" icon={<ThunderboltOutlined />} onClick={preview} loading={activeTab.previewLoading}>
              预检
            </Button>
            <Button icon={<PlayCircleOutlined />} onClick={execute} loading={activeTab.loading}>
              直接执行 <span style={{ opacity: 0.6, marginLeft: 4 }}>⌘↵</span>
            </Button>
            <Button icon={<ApartmentOutlined />} onClick={explain}>EXPLAIN</Button>
            {currentDb && (
              <span style={{ marginLeft: 4, fontSize: 12, color: palette.surface.textSecondary }}>
                <DatabaseOutlined style={{ color: palette.brand[500], marginRight: 4 }} />
                <b>{currentDb}</b>
              </span>
            )}
          </Space>
          <Space wrap size={6}>
            <span style={{ color: palette.surface.textTertiary, fontSize: 12 }}>最大行数</span>
            <InputNumber value={maxRows} onChange={(v) => setMaxRows(v || 1000)} min={1} max={100000} size="small" style={{ width: 90 }} />
            <Button size="small" icon={<DownloadOutlined />} disabled={!activeTab.result?.rows?.length} onClick={exportCsv}>
              导出
            </Button>
            <Button size="small" icon={<HistoryOutlined />} onClick={() => { setHistoryOpen(true); loadHistory() }}>
              历史
            </Button>
          </Space>
        </div>

        <Tabs
          type="editable-card"
          hideAdd={false}
          activeKey={activeTabId}
          onChange={setActiveTabId}
          onEdit={(key, action) => {
            if (action === 'add') newTab()
            else if (action === 'remove') closeTab(String(key))
          }}
          style={{ background: '#fff', padding: '0 8px', borderBottom: '1px solid #e6e8ec' }}
          items={tabs.map((t) => ({ key: t.id, label: t.title, closable: tabs.length > 1 }))}
        />

        <div style={{ height: 280, borderBottom: '1px solid #e6e8ec', background: '#fff' }}>
          <Editor
            height="100%"
            language="sql"
            value={activeTab.sql}
            theme="vs"
            onChange={(v) => updateTab({ sql: v || '' })}
            onMount={(editor, monaco) => {
              editorRef.current = editor
              monacoRef.current = monaco
              editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, execute)
            }}
            options={{
              minimap: { enabled: false }, fontSize: 13.5, lineNumbers: 'on',
              automaticLayout: true, padding: { top: 12, bottom: 12 },
              renderLineHighlight: 'gutter', scrollBeyondLastLine: false,
            }}
          />
        </div>

        <div style={{ flex: 1, overflow: 'auto', background: '#f8f9fb', padding: 16 }}>
          {activeTab.preview && (
            <PreviewCard
              preview={activeTab.preview}
              loading={!!activeTab.loading}
              onExecute={executeAfterPreview}
              onCancel={() => updateTab({ preview: null, checkResult: null })}
            />
          )}

          {!activeTab.preview && activeTab.checkResult && activeTab.checkResult.issues.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              {activeTab.checkResult.parseError && (
                <Alert type="error" showIcon message={`SQL 解析错误：${activeTab.checkResult.parseError}`} style={{ marginBottom: 8 }} />
              )}
              {activeTab.checkResult.issues.map((i, idx) => (
                <div key={idx} className={`dl-issue ${i.level.toLowerCase()}`}>
                  <Tag color={i.level === 'ERROR' ? 'red' : i.level === 'WARNING' ? 'orange' : 'blue'}
                       style={{ margin: 0, fontWeight: 500 }}>
                    {i.ruleCode}
                  </Tag>
                  <div>
                    <div style={{ fontWeight: 500 }}>{i.ruleName}</div>
                    <div>{i.message}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!activeTab.preview && !activeTab.result && !activeTab.checkResult && (
            <div style={{ textAlign: 'center', padding: 60, color: palette.surface.textTertiary }}>
              <Empty description={
                <span>
                  写完 SQL 后建议先点 <b>预检</b> 看影响范围 · 也可直接 <kbd>⌘+Enter</kbd>
                </span>
              } />
            </div>
          )}

          {activeTab.result && activeTab.result.success && activeTab.result.statementType === 'QUERY' && (
            <div className="dl-card">
              <div className="dl-card-title">
                <span>查询结果</span>
                <Space size={8}>
                  <Tag color="default">{activeTab.result.rows?.length ?? 0} 行</Tag>
                  <Tag color="default">耗时 {activeTab.result.executionTimeMs}ms</Tag>
                  {activeTab.result.bytesSize != null && activeTab.result.bytesSize > 0 && (
                    <Tag color="default">
                      {activeTab.result.bytesSize < 1024
                        ? `${activeTab.result.bytesSize} B`
                        : activeTab.result.bytesSize < 1024 * 1024
                        ? `${(activeTab.result.bytesSize / 1024).toFixed(1)} KB`
                        : `${(activeTab.result.bytesSize / 1024 / 1024).toFixed(1)} MB`}
                    </Tag>
                  )}
                  {activeTab.result.truncated && (
                    <Tooltip title={activeTab.result.truncationReason || '结果已截断'}>
                      <Tag color="orange">已截断</Tag>
                    </Tooltip>
                  )}
                </Space>
              </div>
              {activeTab.result.truncated && activeTab.result.truncationReason && (
                <Alert type="warning" showIcon style={{ marginBottom: 12 }}
                       message={activeTab.result.truncationReason} />
              )}
              <Tabs
                size="small"
                items={[
                  {
                    key: 'data', label: <span><BarsOutlined /> 数据</span>, children: (
                      <Table
                        size="small"
                        scroll={{ x: 'max-content', y: 360 }}
                        columns={tableColumns}
                        dataSource={tableData}
                        rowKey="_key"
                        pagination={false}
                        bordered
                      />
                    )
                  },
                  {
                    key: 'chart', label: <span><LineChartOutlined /> 图表</span>, children: (
                      <ResultChart
                        columns={activeTab.result.columns || []}
                        rows={activeTab.result.rows || []}
                      />
                    )
                  },
                ]}
              />
            </div>
          )}

          {activeTab.result && activeTab.result.success && activeTab.result.statementType !== 'QUERY' && (
            <Alert type="success" showIcon
                   message={`执行成功 · 影响 ${activeTab.result.affectedRows ?? 0} 行 · 耗时 ${activeTab.result.executionTimeMs}ms`} />
          )}

          {activeTab.result && !activeTab.result.success && (
            <Alert type="error" showIcon message="执行失败" description={activeTab.result.errorMessage || '检测拦截'} />
          )}
        </div>
      </div>

      <Drawer
        title={tableDetail ? `表详情：${tableDetail.name}` : '表详情'}
        placement="right" width={620}
        open={tableDetailOpen}
        onClose={() => setTableDetailOpen(false)}
      >
        {tableDetailLoading ? <Spin /> : tableDetail ? (
          <>
            <Descriptions column={2} size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="数据库">{tableDetail.database}</Descriptions.Item>
              <Descriptions.Item label="表名">{tableDetail.name}</Descriptions.Item>
              <Descriptions.Item label="字段数">{tableDetail.columns.length}</Descriptions.Item>
              <Descriptions.Item label="索引数">{tableDetail.indexes.length}</Descriptions.Item>
            </Descriptions>
            <div style={{ marginBottom: 8, fontWeight: 500, color: palette.surface.text }}>字段</div>
            <Table size="small" pagination={false} dataSource={tableDetail.columns} rowKey="name"
                   columns={[
                     { title: '字段', dataIndex: 'name', render: (v, r) =>
                         <span><b>{v}</b>{r.primaryKey && <Tag color="gold" style={{ marginLeft: 6, fontSize: 10 }}>PK</Tag>}</span> },
                     { title: '类型', dataIndex: 'type', width: 110, render: (v, r) => `${v}${r.size ? `(${r.size})` : ''}` },
                     { title: '可空', dataIndex: 'nullable', width: 60, render: (v) => v ? '是' : '否' },
                     { title: '默认', dataIndex: 'default', width: 90, render: (v) => v ?? '-' },
                     { title: '注释', dataIndex: 'comment', render: (v) => v || '' },
                   ]}
            />
            <div style={{ margin: '16px 0 8px', fontWeight: 500, color: palette.surface.text }}>索引</div>
            <Table size="small" pagination={false} dataSource={tableDetail.indexes} rowKey="name"
                   columns={[
                     { title: '索引名', dataIndex: 'name' },
                     { title: '唯一', dataIndex: 'unique', width: 60, render: (v) => v ? '是' : '否' },
                     { title: '字段', dataIndex: 'columns', render: (v) => (v as string[]).join(', ') },
                   ]}
            />
            <Space style={{ marginTop: 16 }}>
              <Button onClick={() => insertSelectFromTable(tableDetail.name)}>插入 SELECT</Button>
              <Button onClick={() => {
                const cols = tableDetail.columns.filter((c) => !c.primaryKey).map((c) => c.name)
                insertAtCursor(`INSERT INTO ${tableDetail.name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')});`)
              }}>
                插入 INSERT
              </Button>
            </Space>
          </>
        ) : <Empty />}
      </Drawer>

      <Drawer
        title="SQL 历史"
        placement="right" width={760}
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        extra={<Button icon={<ReloadOutlined />} onClick={loadHistory}>刷新</Button>}
      >
        <Space wrap style={{ marginBottom: 12, width: '100%' }}>
          <Input
            allowClear
            placeholder="搜索 SQL 关键词，如 users / UPDATE"
            prefix={<SearchOutlined style={{ color: '#8b91a0' }} />}
            value={historyKeyword}
            onChange={(e) => setHistoryKeyword(e.target.value)}
            style={{ width: 280 }}
          />
          <Select
            placeholder="状态"
            allowClear
            style={{ width: 120 }}
            value={historyStatus}
            onChange={setHistoryStatus}
            options={[
              { value: 'SUCCESS', label: '成功' },
              { value: 'BLOCKED', label: '已拦截' },
              { value: 'FAILED', label: '失败' },
              { value: 'TIMEOUT', label: '超时' },
            ]}
          />
          <span style={{ fontSize: 12, color: '#5b6171' }}>仅看自己</span>
          <Switch checked={historyOnlyMine} onChange={setHistoryOnlyMine} size="small" />
        </Space>
        {historyLoading ? <Spin /> : history.length === 0 ? (
          <Empty description={historyKeyword ? '无匹配记录' : '暂无 SQL 历史'} />
        ) : (
          <Table size="small" pagination={{ pageSize: 15 }} rowKey="id" dataSource={history}
                 columns={[
                   { title: '时间', dataIndex: 'createdAt', width: 150, render: (v) => v?.replace('T', ' ').slice(0, 19) },
                   { title: '用户', dataIndex: 'username', width: 80,
                     render: (v) => <span style={{ fontSize: 12 }}>{v}</span> },
                   { title: '状态', dataIndex: 'status', width: 90, render: (v) =>
                       <Tag color={v === 'SUCCESS' ? 'green' : v === 'BLOCKED' ? 'orange' : 'red'}>{v}</Tag> },
                   { title: '耗时', dataIndex: 'executionTimeMs', width: 70, align: 'right',
                     render: (v) => v != null ? <span style={{ fontSize: 12 }}>{v}ms</span> : '-' },
                   { title: 'SQL', dataIndex: 'sqlText', render: (v) =>
                       <Tooltip title={<pre style={{ maxWidth: 480, whiteSpace: 'pre-wrap' }}>{v}</pre>}>
                         <span className="dl-mono" style={{ fontSize: 12 }}>
                           {highlightKeyword((v || '').slice(0, 70), historyKeyword)}
                           {v && v.length > 70 ? '…' : ''}
                         </span>
                       </Tooltip> },
                   { title: '', width: 70, render: (_, r) => (
                       <Button size="small" type="link" onClick={() => {
                         updateTab({ sql: r.sqlText || '' })
                         setHistoryOpen(false)
                       }}>载入</Button>
                     ),
                   },
                 ]}
          />
        )}
      </Drawer>
    </div>
  )
}

function highlightKeyword(text: string, keyword: string): React.ReactNode {
  if (!keyword || !keyword.trim()) return text
  const safe = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`(${safe})`, 'ig')
  const parts = text.split(re)
  return parts.map((p, i) =>
    p.toLowerCase() === keyword.toLowerCase()
      ? <mark key={i} style={{ background: '#fff7a8', padding: 0, color: '#5d4500' }}>{p}</mark>
      : p
  )
}

interface PreviewCardProps {
  preview: PreviewResult
  loading: boolean
  onExecute: () => void
  onCancel: () => void
}

function PreviewCard({ preview, loading, onExecute, onCancel }: PreviewCardProps) {
  const { checkResult, statementType, estimatedRows, rowsConfidence, estimatedTimeMs, warnings, canExecute } = preview

  const typeColor: Record<string, string> = {
    SELECT: '#16a34a', UPDATE: '#f59e0b', DELETE: '#ef4444',
    INSERT: '#0ea5e9', DDL: '#a855f7', UNKNOWN: '#8b91a0', OTHER: '#8b91a0',
  }
  const typeBg: Record<string, string> = {
    SELECT: 'rgba(22,163,74,0.1)', UPDATE: 'rgba(245,158,11,0.1)', DELETE: 'rgba(239,68,68,0.1)',
    INSERT: 'rgba(14,165,233,0.1)', DDL: 'rgba(168,85,247,0.1)',
    UNKNOWN: 'rgba(139,145,160,0.1)', OTHER: 'rgba(139,145,160,0.1)',
  }
  const dangerous = ['UPDATE', 'DELETE', 'DDL'].includes(statementType)
  // 两级阈值：10w 偏多提示 / 100w 强警告 + 分批指南
  const SOFT_THRESHOLD = 100_000      // 10 万
  const HARD_THRESHOLD = 1_000_000    // 100 万
  const writeRows = ['UPDATE', 'DELETE'].includes(statementType) ? (estimatedRows ?? 0) : 0
  const isMassiveWrite = writeRows >= HARD_THRESHOLD
  const isLargeWrite = writeRows >= SOFT_THRESHOLD && writeRows < HARD_THRESHOLD
  const headlineColor =
    !canExecute || isMassiveWrite ? '#ef4444'
      : isLargeWrite || dangerous ? '#f59e0b'
      : '#16a34a'
  const headlineBg =
    !canExecute || isMassiveWrite ? '#fff1f0'
      : isLargeWrite || dangerous ? '#fffbe6'
      : '#f0fdf4'
  const headlineBorder =
    !canExecute || isMassiveWrite ? '#ffccc7'
      : isLargeWrite || dangerous ? '#ffe58f'
      : '#bbf7d0'

  function formatRows(n: number | null) {
    if (n == null) return '—'
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M'
    if (n >= 1_000) return (n / 1_000).toFixed(1) + 'k'
    return String(n)
  }
  function formatTime(ms: number | null) {
    if (ms == null) return '—'
    if (ms < 1000) return `${ms} ms`
    return `${(ms / 1000).toFixed(1)} s`
  }

  return (
    <div className="dl-card" style={{
      padding: 0, overflow: 'hidden', marginBottom: 12,
      borderColor: headlineBorder,
    }}>
      <div style={{
        background: headlineBg, padding: '12px 18px',
        borderBottom: `1px solid ${headlineBorder}`,
        display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
      }}>
        <span style={{
          padding: '3px 10px', borderRadius: 6,
          background: typeBg[statementType] || '#f4f5f7',
          color: typeColor[statementType] || '#5b6171',
          fontWeight: 600, fontSize: 12, letterSpacing: 0.4,
        }}>
          {statementType}
        </span>
        <span style={{ fontWeight: 600, color: headlineColor, fontSize: 14 }}>
          {!canExecute
            ? '✗ 预检未通过 · 存在错误级别问题'
            : isMassiveWrite
            ? `🔥 大批量${statementType === 'UPDATE' ? '更新' : '删除'} · 强烈建议分批执行`
            : isLargeWrite
            ? `⚡ 数据量偏大 · 注意耗时与锁等待`
            : dangerous
            ? '⚠ 预检通过 · 写操作请确认影响范围'
            : '✓ 预检通过 · 可安全执行'}
        </span>
        {preview.cached && (
          <Tag color="default" style={{ marginLeft: 'auto' }}>30s 缓存命中</Tag>
        )}
        {preview.degraded && (
          <Tag color="orange" style={{ marginLeft: preview.cached ? 0 : 'auto' }}>已降级</Tag>
        )}
      </div>

      <div style={{ padding: 18, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16 }}>
        <PreviewMetric
          label="影响行数"
          value={formatRows(estimatedRows)}
          hint={
            rowsConfidence === 'exact' ? '精确（COUNT 实测）'
              : rowsConfidence === 'estimate' ? '估算（优化器）'
              : rowsConfidence === 'unknown' ? '无法测算'
              : 'N/A'
          }
          color={
            estimatedRows == null ? palette.surface.textTertiary
              : estimatedRows > 10_000 ? palette.danger
              : estimatedRows > 1_000 ? palette.warning
              : palette.success
          }
        />
        <PreviewMetric
          label="预计耗时"
          value={formatTime(estimatedTimeMs)}
          hint="基于行数 + 操作类型估算"
          color={
            estimatedTimeMs == null ? palette.surface.textTertiary
              : estimatedTimeMs > 1000 ? palette.warning
              : palette.success
          }
        />
        <PreviewMetric
          label="语法检测"
          value={
            checkResult.issues.length === 0 && !checkResult.parseError ? '✓ 通过'
              : `${checkResult.issues.length} 项`
          }
          hint={
            checkResult.parseError ? '解析失败'
              : checkResult.hasError ? '存在错误'
              : checkResult.issues.length > 0 ? '存在警告 / 建议' : '无问题'
          }
          color={
            checkResult.parseError || checkResult.hasError ? palette.danger
              : checkResult.issues.length > 0 ? palette.warning
              : palette.success
          }
        />
        <PreviewMetric
          label="额外提示"
          value={String(warnings.length)}
          hint="EXPLAIN / 数据范围警告"
          color={warnings.length > 0 ? palette.warning : palette.success}
        />
      </div>

      {isLargeWrite && (
        <div style={{
          margin: '0 18px 14px', padding: '10px 14px',
          background: '#fffbe6', border: '1px solid #ffe58f', borderRadius: 10,
          display: 'flex', gap: 10, alignItems: 'flex-start',
          fontSize: 12.5, color: '#614700',
        }}>
          <span style={{ fontSize: 16, lineHeight: 1 }}>⚡</span>
          <div>
            <b>影响 {formatRows(estimatedRows)} 行 · 属于偏大数据量</b>
            <div style={{ marginTop: 2 }}>
              建议关注：执行耗时、相同条件上的并发业务请求会经历短时锁等待。可在低峰期执行。
            </div>
          </div>
        </div>
      )}

      {isMassiveWrite && (
        <div style={{
          margin: '0 18px 14px', padding: '14px 16px',
          background: 'linear-gradient(135deg, #fff1f0 0%, #fffbeb 100%)',
          border: '1px solid #ffccc7', borderRadius: 10,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span style={{ fontSize: 18 }}>⚠️</span>
            <b style={{ color: '#5c0011', fontSize: 13.5 }}>
              此操作将影响约 {formatRows(estimatedRows)} 行，属于大批量写入
            </b>
          </div>
          <div style={{ fontSize: 12.5, color: '#5c0011', lineHeight: 1.7 }}>
            <div style={{ marginBottom: 4 }}>一次性执行可能引发：</div>
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              <li>InnoDB 大事务，undo log 膨胀（可能 GB 级）</li>
              <li>命中相同条件的业务请求被锁等待，可能持续几分钟</li>
              <li>主从复制延迟拉到几十分钟到几小时</li>
              <li>执行可能超过 30s 超时被中断，事务回滚比写入更慢</li>
            </ul>
            <div style={{ marginTop: 10, padding: '8px 10px', background: 'rgba(255,255,255,0.6)', borderRadius: 6, fontFamily: 'monospace', fontSize: 12 }}>
              💡 建议改写为 <b>分批循环</b>，例如：
              <pre style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap', color: '#0f1115' }}>
{statementType === 'DELETE'
  ? `DELETE FROM <table>\n  WHERE <condition>\n  LIMIT 1000;\n-- 循环执行直到 ROW_COUNT() = 0，每批之间 sleep 50ms`
  : `UPDATE <table> SET ...\n  WHERE <condition> AND <pk_column> > :last_pk\n  ORDER BY <pk_column>\n  LIMIT 1000;\n-- 按主键分页循环，避免长事务`}
              </pre>
            </div>
            <div style={{ marginTop: 8, color: '#8c4a00' }}>
              如必须一次性执行，建议联系 DBA 在低峰期通过工单走线下变更（如 pt-archiver / gh-ost）。
            </div>
          </div>
        </div>
      )}

      {(checkResult.issues.length > 0 || warnings.length > 0 || checkResult.parseError) && (
        <div style={{ padding: '0 18px 14px' }}>
          {checkResult.parseError && (
            <Alert type="error" showIcon message={`SQL 解析错误：${checkResult.parseError}`} style={{ marginBottom: 8 }} />
          )}
          {checkResult.issues.map((i, idx) => (
            <div key={`r-${idx}`} className={`dl-issue ${i.level.toLowerCase()}`}>
              <Tag color={i.level === 'ERROR' ? 'red' : i.level === 'WARNING' ? 'orange' : 'blue'}
                   style={{ margin: 0, fontWeight: 500 }}>
                {i.ruleCode}
              </Tag>
              <div>
                <div style={{ fontWeight: 500 }}>{i.ruleName}</div>
                <div>{i.message}</div>
              </div>
            </div>
          ))}
          {warnings.map((w, idx) => (
            <div key={`w-${idx}`} className="dl-issue warning">
              <Tag color="orange" style={{ margin: 0, fontWeight: 500 }}>EXPLAIN</Tag>
              <div>{w}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{
        background: '#fafbfd', padding: '12px 18px',
        borderTop: '1px solid #e6e8ec',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap',
      }}>
        <span style={{ fontSize: 12, color: palette.surface.textSecondary }}>
          {!canExecute
            ? '请修正错误级别问题后重新预检'
            : isMassiveWrite
            ? '⚠ 大批量操作风险高，建议改写为分批后再执行'
            : isLargeWrite
            ? '建议确认低峰期再执行'
            : '确认无误后点击右侧「确认执行」即可在数据源上执行此 SQL'}
        </span>
        <Space>
          <Button onClick={onCancel}>取消</Button>
          <Button
            type="primary"
            danger={dangerous || isMassiveWrite || isLargeWrite}
            icon={<PlayCircleOutlined />}
            disabled={!canExecute}
            loading={loading}
            onClick={onExecute}
            style={canExecute && !dangerous && !isMassiveWrite && !isLargeWrite
              ? { background: '#16a34a', borderColor: '#16a34a' }
              : undefined}
          >
            {isMassiveWrite
              ? `仍要执行 · 影响 ${formatRows(estimatedRows)} 行`
              : isLargeWrite
              ? `确认执行 · ${formatRows(estimatedRows)} 行`
              : dangerous ? `确认执行 · ${statementType}` : '确认执行'}
          </Button>
        </Space>
      </div>
    </div>
  )
}

function PreviewMetric({ label, value, hint, color }: { label: string; value: string; hint: string; color: string }) {
  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.4, color: '#8b91a0', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 600, color, marginTop: 4, fontVariantNumeric: 'tabular-nums', letterSpacing: -0.3 }}>
        {value}
      </div>
      <div style={{ fontSize: 11, color: '#8b91a0', marginTop: 2 }}>{hint}</div>
    </div>
  )
}
