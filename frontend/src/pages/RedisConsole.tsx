import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button, Empty, Input, Select, Space, Spin, Tag, Tooltip, Drawer, App as AntdApp,
} from 'antd'
import {
  SendOutlined, ReloadOutlined, DeleteOutlined, KeyOutlined, ClockCircleOutlined,
  DatabaseOutlined, SearchOutlined,
} from '@ant-design/icons'
import { api, type DatasourceView, type RedisResult } from '../api'
import PageHeader from '../components/PageHeader'

interface HistoryLine {
  id: number
  command: string
  result: RedisResult
  prompt: string
}

let lineId = 0

export default function RedisConsole() {
  const { message } = AntdApp.useApp()
  const [datasources, setDatasources] = useState<DatasourceView[]>([])
  const [dsId, setDsId] = useState<number | undefined>()
  const [dbList, setDbList] = useState<{ db: number; size: number }[]>([])
  const [currentDb, setCurrentDb] = useState<number>(0)
  const [pattern, setPattern] = useState('*')
  const [cursor, setCursor] = useState('0')
  const [keys, setKeys] = useState<{ name: string; type: string; ttl: number }[]>([])
  const [scanFinished, setScanFinished] = useState(true)
  const [keyLoading, setKeyLoading] = useState(false)
  const [dbSize, setDbSize] = useState<number>(0)

  const [input, setInput] = useState('')
  const [history, setHistory] = useState<HistoryLine[]>([])
  const [running, setRunning] = useState(false)

  const [keyDetail, setKeyDetail] = useState<{
    key: string; type: string; ttl: number; size?: number; truncated?: boolean;
    notFound?: boolean; data: unknown;
  } | null>(null)

  // 命令历史回溯（↑↓）
  const cmdHistory = useRef<string[]>([])
  const historyIdx = useRef<number>(-1)
  const inputRef = useRef<any>(null)
  const consoleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api.listDatasources().then((list) => {
      const redisDs = list.filter((d) => d.dbType === 'REDIS')
      setDatasources(redisDs)
      if (redisDs.length > 0 && !dsId) setDsId(redisDs[0].id)
    })
  }, [])

  useEffect(() => {
    if (!dsId) return
    // 后端返回结构变了：{ clusterMode, dbs }
    api.redisListDbs(dsId)
      .then((res: any) => {
        if (Array.isArray(res)) {
          // 兼容旧版直接返回数组
          setDbList(res)
        } else {
          setDbList(res.dbs || [])
        }
      })
      .catch(() => setDbList([]))
  }, [dsId])

  useEffect(() => {
    if (!dsId) return
    setKeys([])
    setCursor('0')
    setScanFinished(true)
    void scan('0')
  }, [dsId, currentDb])

  async function scan(fromCursor: string) {
    if (!dsId) return
    setKeyLoading(true)
    try {
      const r = await api.redisScanKeys(dsId, currentDb, pattern || '*', fromCursor, 100)
      setKeys((prev) => fromCursor === '0' ? r.keys : [...prev, ...r.keys])
      setCursor(r.cursor)
      setScanFinished(r.finished)
      setDbSize(r.dbSize)
    } finally {
      setKeyLoading(false)
    }
  }

  async function runCommand(cmd?: string) {
    const command = (cmd ?? input).trim()
    if (!command) return
    if (!dsId) { message.warning('请先选择 Redis 数据源'); return }
    setRunning(true)
    try {
      const result = await api.redisExecute(dsId, currentDb, command)
      const line: HistoryLine = {
        id: ++lineId,
        command,
        result,
        prompt: promptString(),
      }
      setHistory((prev) => [...prev, line])
      cmdHistory.current.push(command)
      historyIdx.current = cmdHistory.current.length
      setInput('')
      // 命令产生数据变化时刷新 key 列表
      const upper = command.toUpperCase()
      if (upper.startsWith('SET') || upper.startsWith('DEL') || upper.startsWith('UNLINK') ||
          upper.startsWith('HSET') || upper.startsWith('HDEL') ||
          upper.startsWith('LPUSH') || upper.startsWith('RPUSH') || upper.startsWith('RPOP') || upper.startsWith('LPOP') ||
          upper.startsWith('SADD') || upper.startsWith('SREM') || upper.startsWith('ZADD') || upper.startsWith('ZREM') ||
          upper.startsWith('EXPIRE') || upper.startsWith('PERSIST') || upper.startsWith('RENAME')) {
        scan('0')
      }
      setTimeout(() => {
        if (consoleRef.current) consoleRef.current.scrollTop = consoleRef.current.scrollHeight
      }, 30)
    } finally {
      setRunning(false)
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      runCommand()
    } else if (e.key === 'ArrowUp') {
      if (cmdHistory.current.length === 0) return
      historyIdx.current = Math.max(0, historyIdx.current - 1)
      setInput(cmdHistory.current[historyIdx.current] || '')
    } else if (e.key === 'ArrowDown') {
      if (cmdHistory.current.length === 0) return
      historyIdx.current = Math.min(cmdHistory.current.length, historyIdx.current + 1)
      setInput(cmdHistory.current[historyIdx.current] || '')
    } else if (e.ctrlKey && e.key === 'l') {
      e.preventDefault()
      setHistory([])
    }
  }

  function promptString() {
    const ds = datasources.find((d) => d.id === dsId)
    if (!ds) return '> '
    return `${ds.host}:${ds.port}[${currentDb}]>`
  }

  async function viewKey(name: string) {
    if (!dsId) return
    const detail = await api.redisKeyDetail(dsId, currentDb, name)
    setKeyDetail(detail)
  }

  async function deleteKey(name: string) {
    await runCommand(`DEL ${name}`)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0 }}>
      <div style={{ padding: '16px 24px 8px' }}>
        <PageHeader
          title="Redis 控制台"
          subtitle="redis-cli 风格 · 危险命令拦截 · SCAN 安全浏览"
          extra={
            <Space wrap>
              <Select
                placeholder="选择 Redis 数据源"
                style={{ minWidth: 220 }}
                value={dsId}
                onChange={setDsId}
                options={datasources.map((d) => ({
                  value: d.id,
                  label: (
                    <span>
                      {d.name}
                      <Tag style={{ marginLeft: 6 }}>{d.host}:{d.port}</Tag>
                      {d.clusterMode && <Tag color="purple">CLUSTER</Tag>}
                    </span>
                  ),
                }))}
              />
              <Select
                style={{ width: 130 }}
                value={currentDb}
                onChange={setCurrentDb}
                disabled={!!datasources.find((d) => d.id === dsId)?.clusterMode}
                options={dbList.map((d) => ({
                  value: d.db,
                  label: <span>db{d.db} <Tag color="default">{d.size}</Tag></span>,
                }))}
              />
              {datasources.find((d) => d.id === dsId)?.clusterMode && (
                <Tag color="purple" style={{ marginLeft: 4 }}>集群模式 · 仅 db 0</Tag>
              )}
              <Button icon={<ReloadOutlined />} onClick={() => {
                scan('0')
                if (dsId) {
                  api.redisListDbs(dsId)
                    .then((res: any) => setDbList(Array.isArray(res) ? res : (res?.dbs || [])))
                    .catch(() => {})
                }
              }}>
                刷新
              </Button>
            </Space>
          }
        />
      </div>

      {datasources.length === 0 ? (
        <Empty
          style={{ marginTop: 60 }}
          description={<span>还没有 Redis 类型的数据源 · 请先去「数据源管理」新建一个</span>}
        />
      ) : (
        <div style={{ display: 'flex', flex: 1, padding: '0 24px 24px', gap: 16, minHeight: 0 }}>
          {/* 左侧 Key 浏览器 */}
          <div className="dl-card" style={{
            width: 320, padding: 0, display: 'flex', flexDirection: 'column', minWidth: 0,
          }}>
            <div style={{ padding: 12, borderBottom: '1px solid #e6e8ec' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>
                  <DatabaseOutlined style={{ color: '#5d83ff', marginRight: 6 }} />
                  Keys @ db{currentDb}
                </span>
                <Tag>{dbSize} keys</Tag>
              </div>
              <Input.Search
                size="small"
                placeholder="pattern 如 user:*"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                onSearch={() => scan('0')}
                enterButton={<SearchOutlined />}
              />
            </div>
            <div style={{ flex: 1, overflow: 'auto', padding: 8 }}>
              {keyLoading && keys.length === 0 ? <Spin style={{ display: 'block', marginTop: 20 }} /> :
                keys.length === 0 ? <Empty description="无 key" style={{ marginTop: 20 }} /> :
                keys.map((k) => (
                  <div
                    key={k.name}
                    style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      padding: '6px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 12.5,
                      transition: 'background 120ms ease',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = '#f4f5f7')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    onClick={() => viewKey(k.name)}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                      <Tag color={typeColor(k.type)} style={{ fontSize: 9, lineHeight: '14px', margin: 0, padding: '0 4px' }}>
                        {k.type}
                      </Tag>
                      <span className="dl-mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {k.name}
                      </span>
                    </span>
                    {k.ttl > 0 && (
                      <Tooltip title={`TTL ${k.ttl}s`}>
                        <ClockCircleOutlined style={{ color: '#f59e0b', fontSize: 11 }} />
                      </Tooltip>
                    )}
                    <Tooltip title="删除">
                      <DeleteOutlined
                        style={{ color: '#bbb', fontSize: 12, marginLeft: 6, cursor: 'pointer' }}
                        onClick={(e) => { e.stopPropagation(); deleteKey(k.name) }}
                      />
                    </Tooltip>
                  </div>
                ))
              }
              {!scanFinished && (
                <Button block size="small" loading={keyLoading} onClick={() => scan(cursor)}
                        style={{ marginTop: 8 }}>
                  加载更多（cursor={cursor}）
                </Button>
              )}
            </div>
          </div>

          {/* 中间命令终端 */}
          <div style={{
            flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0,
            background: '#0d0e10', borderRadius: 14, overflow: 'hidden',
            border: '1px solid #1f2024',
            fontFamily: '"JetBrains Mono", "SF Mono", ui-monospace, Menlo, monospace',
          }}>
            <div ref={consoleRef} style={{
              flex: 1, overflow: 'auto', padding: '14px 18px',
              color: '#e5e7eb', fontSize: 12.5, lineHeight: 1.7,
            }}>
              <div style={{ color: '#6b7280', marginBottom: 8 }}>
                # Welcome to DataLink Redis Console · 输入命令后回车执行 · ↑↓ 翻历史 · Ctrl+L 清屏
              </div>
              {history.map((h) => (
                <div key={h.id} style={{ marginBottom: 14 }}>
                  <div style={{ color: '#5d83ff' }}>
                    <span style={{ color: '#16a34a' }}>{h.prompt}</span> {h.command}
                  </div>
                  <RenderResult result={h.result} />
                </div>
              ))}
              {running && (
                <div style={{ color: '#9ca3af' }}>
                  <Spin size="small" /> 执行中...
                </div>
              )}
            </div>
            <div style={{ borderTop: '1px solid #1f2024', display: 'flex', alignItems: 'center', padding: '8px 18px', gap: 10 }}>
              <span style={{ color: '#16a34a', fontFamily: 'inherit', fontSize: 12.5 }}>
                {promptString()}
              </span>
              <Input
                ref={inputRef}
                bordered={false}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="如：SET mykey hello   或   HGETALL user:1"
                style={{
                  background: 'transparent', color: '#e5e7eb',
                  fontFamily: 'inherit', fontSize: 12.5, padding: 0,
                }}
                disabled={running}
                autoFocus
              />
              <Button type="primary" icon={<SendOutlined />} loading={running} onClick={() => runCommand()} size="small">
                执行
              </Button>
            </div>
          </div>
        </div>
      )}

      <Drawer
        title={keyDetail ? `Key 详情：${keyDetail.key}` : 'Key'}
        placement="right" width={620}
        open={!!keyDetail}
        onClose={() => setKeyDetail(null)}
      >
        {keyDetail && (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr', rowGap: 10, fontSize: 13, marginBottom: 16 }}>
              <span style={{ color: '#5b6171' }}>Key</span>
              <span className="dl-mono">{keyDetail.key}</span>
              <span style={{ color: '#5b6171' }}>类型</span>
              <span><Tag color={typeColor(keyDetail.type)}>{keyDetail.type}</Tag></span>
              <span style={{ color: '#5b6171' }}>TTL</span>
              <span>{keyDetail.ttl < 0 ? '永久（无 TTL）' : `${keyDetail.ttl} 秒`}</span>
              <span style={{ color: '#5b6171' }}>大小</span>
              <span>{keyDetail.size ?? '-'}{keyDetail.truncated ? ' （结果已截断）' : ''}</span>
            </div>
            <div style={{ marginBottom: 8, fontWeight: 500 }}>内容</div>
            <pre className="dl-mono" style={{
              background: '#0f1115', color: '#e5e7eb', padding: 14,
              borderRadius: 10, fontSize: 12, lineHeight: 1.6,
              whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0,
              maxHeight: 480, overflow: 'auto',
            }}>{formatData(keyDetail.type, keyDetail.data)}</pre>
            {keyDetail.notFound && <div style={{ marginTop: 12, color: '#ef4444' }}>Key 不存在</div>}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function typeColor(type: string) {
  return ({
    string: 'blue', hash: 'purple', list: 'orange',
    set: 'green', zset: 'gold', stream: 'red', none: 'default',
  } as Record<string, string>)[type] || 'default'
}

function formatData(type: string, data: unknown): string {
  if (data == null) return '(nil)'
  if (typeof data === 'string') return `"${data}"`
  if (typeof data === 'number') return String(data)
  if (Array.isArray(data)) {
    return data.map((v, i) => `${i + 1}) ${typeof v === 'string' ? `"${v}"` : JSON.stringify(v)}`).join('\n')
  }
  if (typeof data === 'object') {
    if (type === 'hash') {
      return Object.entries(data as Record<string, unknown>)
        .map(([k, v]) => `  "${k}" => ${typeof v === 'string' ? `"${v}"` : JSON.stringify(v)}`).join('\n')
    }
    return JSON.stringify(data, null, 2)
  }
  return String(data)
}

function RenderResult({ result }: { result: RedisResult }) {
  if (!result.success) {
    return (
      <div style={{ color: '#ef4444', whiteSpace: 'pre-wrap' }}>
        {result.blocked ? '⛔ ' : '✗ '}(error) {result.error}
      </div>
    )
  }
  const data = result.data
  switch (result.responseType) {
    case 'NULL':
      return <div style={{ color: '#6b7280' }}>(nil)</div>
    case 'INTEGER':
      return <div style={{ color: '#fbbf24' }}>(integer) {String(data)}</div>
    case 'BOOLEAN':
      return <div style={{ color: '#fbbf24' }}>(integer) {data ? 1 : 0}</div>
    case 'STRING':
      return <div style={{ color: '#86efac', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
        {typeof data === 'string' ? `"${data}"` : String(data)}
      </div>
    case 'LIST': {
      const arr = (data as unknown[]) || []
      if (arr.length === 0) return <div style={{ color: '#6b7280' }}>(empty array)</div>
      return (
        <div style={{ color: '#e5e7eb' }}>
          {arr.map((v, i) => (
            <div key={i}>
              <span style={{ color: '#6b7280' }}>{i + 1})</span>{' '}
              {typeof v === 'string' ? <span style={{ color: '#86efac' }}>"{v}"</span>
                : v && typeof v === 'object' && 'score' in (v as object)
                ? <span><span style={{ color: '#fbbf24' }}>{(v as any).score}</span> "{(v as any).value}"</span>
                : <span>{JSON.stringify(v)}</span>}
            </div>
          ))}
        </div>
      )
    }
    case 'MAP': {
      const m = data as Record<string, unknown>
      const entries = Object.entries(m || {})
      if (entries.length === 0) return <div style={{ color: '#6b7280' }}>(empty hash)</div>
      return (
        <div>
          {entries.map(([k, v], i) => (
            <div key={i}>
              <span style={{ color: '#6b7280' }}>{i + 1})</span>{' '}
              <span style={{ color: '#a5b4fc' }}>"{k}"</span>{' '}
              <span style={{ color: '#6b7280' }}>=&gt;</span>{' '}
              <span style={{ color: '#86efac' }}>"{String(v)}"</span>
            </div>
          ))}
        </div>
      )
    }
    default:
      return <div style={{ color: '#e5e7eb' }}>{JSON.stringify(data)}</div>
  }
}
