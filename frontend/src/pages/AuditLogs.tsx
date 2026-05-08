import { useEffect, useMemo, useState } from 'react'
import { Button, DatePicker, Drawer, Empty, Input, Select, Space, Table, Tabs, Tag, Tooltip, App as AntdApp } from 'antd'
import { ReloadOutlined, SearchOutlined, ThunderboltOutlined } from '@ant-design/icons'
import ReactECharts from 'echarts-for-react'
import { api, type AuditLog } from '../api'
import dayjs, { type Dayjs } from 'dayjs'
import PageHeader from '../components/PageHeader'
import { palette } from '../theme/tokens'
import { baseChartOption } from '../theme/charts'
import { useNavigate } from 'react-router-dom'

export default function AuditLogs() {
  const { message } = AntdApp.useApp()
  const navigate = useNavigate()
  const [data, setData] = useState<AuditLog[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [size] = useState(20)
  const [loading, setLoading] = useState(false)
  const [drawerLog, setDrawerLog] = useState<AuditLog | null>(null)
  const [queryVersion, setQueryVersion] = useState(0)   // 搜索按钮 + 重置 → bump，强制 effect 触发
  const [filters, setFilters] = useState<{
    username?: string; actionType?: string; status?: string; keyword?: string;
    range?: [Dayjs, Dayjs] | null;
  }>({})

  async function load() {
    setLoading(true)
    try {
      const params: Record<string, string | number | undefined> = {
        page, size,
        username: filters.username,
        actionType: filters.actionType,
        status: filters.status,
        keyword: filters.keyword,
        from: filters.range?.[0]?.toISOString(),
        to: filters.range?.[1]?.toISOString(),
      }
      const res = await api.searchAudit(params)
      setData(res.items)
      setTotal(res.total)
    } finally { setLoading(false) }
  }

  // 单触发：page 或 queryVersion 任一变化都 reload；search() 把 page 设为 0 + bump version
  useEffect(() => { load() }, [page, queryVersion])

  function search() {
    if (page !== 0) setPage(0)
    setQueryVersion((v) => v + 1)
  }

  const distribution = useMemo(() => {
    const buckets: Record<string, { ok: number; blocked: number; failed: number }> = {}
    for (const log of data) {
      const day = (log.createdAt || '').slice(0, 10)
      if (!day) continue
      const b = buckets[day] || (buckets[day] = { ok: 0, blocked: 0, failed: 0 })
      if (log.status === 'SUCCESS') b.ok++
      else if (log.status === 'BLOCKED') b.blocked++
      else b.failed++
    }
    const days = Object.keys(buckets).sort()
    return {
      days,
      ok: days.map((d) => buckets[d].ok),
      blocked: days.map((d) => buckets[d].blocked),
      failed: days.map((d) => buckets[d].failed),
    }
  }, [data])

  const stackOption = {
    ...baseChartOption(),
    legend: { data: ['SUCCESS', 'BLOCKED', 'FAILED'], top: 0, right: 0,
      icon: 'roundRect', itemWidth: 12, itemHeight: 8,
      textStyle: { fontSize: 11, color: palette.surface.textSecondary } },
    xAxis: { type: 'category', data: distribution.days,
             axisLine: { show: false }, axisTick: { show: false },
             axisLabel: { color: palette.surface.textTertiary, fontSize: 11 } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: '#eef0f4', type: 'dashed' } },
             axisLabel: { color: palette.surface.textTertiary, fontSize: 11 } },
    series: [
      { name: 'SUCCESS', type: 'bar', stack: 's', barWidth: 14, data: distribution.ok,
        itemStyle: { color: palette.success, borderRadius: [0, 0, 0, 0] } },
      { name: 'BLOCKED', type: 'bar', stack: 's', barWidth: 14, data: distribution.blocked,
        itemStyle: { color: palette.warning } },
      { name: 'FAILED', type: 'bar', stack: 's', barWidth: 14, data: distribution.failed,
        itemStyle: { color: palette.danger, borderRadius: [4, 4, 0, 0] } },
    ],
  }

  const statusCounts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const it of data) m[it.status] = (m[it.status] || 0) + 1
    return Object.entries(m).map(([k, v]) => ({ name: k, value: v }))
  }, [data])

  const pieOption = {
    ...baseChartOption(),
    grid: undefined,
    legend: { orient: 'vertical', right: 0, top: 'middle',
              icon: 'roundRect', itemWidth: 10, itemHeight: 6,
              textStyle: { fontSize: 11, color: palette.surface.textSecondary } },
    series: [{
      type: 'pie', radius: ['56%', '78%'], center: ['38%', '50%'], avoidLabelOverlap: true,
      label: { show: false }, labelLine: { show: false },
      itemStyle: { borderColor: '#fff', borderWidth: 3 },
      data: statusCounts,
      color: statusCounts.map((s) => {
        const m: Record<string, string> = {
          SUCCESS: palette.success, BLOCKED: palette.warning,
          FAILED: palette.danger, TIMEOUT: '#a855f7',
        }
        return m[s.name] || palette.info
      }),
    }],
  }

  function replaySql(log: AuditLog) {
    if (!log.sqlText) { message.warning('该日志没有 SQL 文本'); return }
    sessionStorage.setItem('datalink-replay-sql', log.sqlText)
    navigate('/sql')
    message.success('已在编辑器中打开「复现」Tab')
  }

  return (
    <div className="dl-page">
      <PageHeader
        title="审计日志"
        subtitle={`共 ${total} 条记录 · 当前页 ${data.length} 条`}
        extra={<Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>}
      />

      <div className="dl-grid dl-grid-charts">
        <div className="dl-card" style={{ gridColumn: 'span 2', minWidth: 0 }}>
          <div className="dl-card-title">
            <span>当前结果集分布</span>
            <span style={{ fontSize: 12, color: palette.surface.textTertiary, fontWeight: 400 }}>按状态堆叠</span>
          </div>
          {distribution.days.length === 0
            ? <Empty />
            : <div className="dl-chart-wrap"><ReactECharts option={stackOption} style={{ height: 220, width: '100%' }} /></div>}
        </div>
        <div className="dl-card" style={{ minWidth: 0 }}>
          <div className="dl-card-title"><span>状态分布</span></div>
          {statusCounts.length === 0
            ? <Empty />
            : <div className="dl-chart-wrap"><ReactECharts option={pieOption} style={{ height: 200, width: '100%' }} /></div>}
        </div>
      </div>

      <div className="dl-card">
        <Space style={{ marginBottom: 16, flexWrap: 'wrap' }}>
          <Input placeholder="用户名" allowClear style={{ width: 130 }}
                 value={filters.username} onChange={(e) => setFilters({ ...filters, username: e.target.value || undefined })} />
          <Select placeholder="操作类型" allowClear style={{ width: 140 }}
                  value={filters.actionType} onChange={(v) => setFilters({ ...filters, actionType: v })}
                  options={['LOGIN', 'EXECUTE', 'CONNECT_TEST', 'EXPORT'].map((v) => ({ value: v, label: v }))} />
          <Select placeholder="状态" allowClear style={{ width: 130 }}
                  value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
                  options={['SUCCESS', 'FAILED', 'BLOCKED', 'TIMEOUT'].map((v) => ({ value: v, label: v }))} />
          <Input placeholder="SQL 关键词" allowClear style={{ width: 200 }}
                 value={filters.keyword} onChange={(e) => setFilters({ ...filters, keyword: e.target.value || undefined })} />
          <DatePicker.RangePicker showTime
                                  onChange={(v) => setFilters({ ...filters, range: v as [Dayjs, Dayjs] | null })} />
          <Button type="primary" icon={<SearchOutlined />} onClick={search}>搜索</Button>
          <Button icon={<ReloadOutlined />} onClick={() => { setFilters({}); search() }}>重置</Button>
        </Space>
        <Table
          rowKey="id"
          loading={loading}
          dataSource={data}
          pagination={{
            current: page + 1, pageSize: size, total,
            onChange: (p) => setPage(p - 1),
            showSizeChanger: false,
          }}
          scroll={{ x: 1300 }}
          onRow={(r) => ({ onClick: () => setDrawerLog(r), style: { cursor: 'pointer' } })}
          columns={[
            { title: 'ID', dataIndex: 'id', width: 70 },
            { title: '时间', dataIndex: 'createdAt', width: 160,
              render: (v) => v ? <span style={{ fontSize: 12 }}>{dayjs(v).format('YYYY-MM-DD HH:mm:ss')}</span> : '' },
            { title: '用户', dataIndex: 'username', width: 90, render: (v) => <b>{v}</b> },
            { title: '动作', dataIndex: 'actionType', width: 120, render: (v) => <Tag>{v}</Tag> },
            { title: '状态', dataIndex: 'status', width: 100, render: (v) =>
                <Tag color={v === 'SUCCESS' ? 'green' : v === 'BLOCKED' ? 'orange' : 'red'}>{v}</Tag> },
            { title: '数据源', dataIndex: 'datasourceName', width: 130, render: (v) => v || '-' },
            { title: 'SQL', dataIndex: 'sqlText', ellipsis: true,
              render: (v) => v ? (
                <span className="dl-mono" style={{ color: palette.surface.text }}>
                  {v.length > 80 ? v.slice(0, 80) + '…' : v}
                </span>
              ) : '-' },
            { title: '影响', dataIndex: 'affectedRows', width: 70, align: 'right' },
            { title: '耗时', dataIndex: 'executionTimeMs', width: 70, align: 'right',
              render: (v) => v != null ? `${v}ms` : '' },
          ]}
        />
      </div>

      <Drawer
        title="日志详情"
        placement="right" width={680}
        open={!!drawerLog}
        onClose={() => setDrawerLog(null)}
        extra={
          drawerLog?.sqlText && (
            <Button type="primary" icon={<ThunderboltOutlined />} onClick={() => replaySql(drawerLog!)}>
              在编辑器中复现
            </Button>
          )
        }
      >
        {drawerLog && (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', rowGap: 12, fontSize: 13 }}>
              <span style={{ color: palette.surface.textSecondary }}>ID</span><span>{drawerLog.id}</span>
              <span style={{ color: palette.surface.textSecondary }}>时间</span>
              <span>{drawerLog.createdAt && dayjs(drawerLog.createdAt).format('YYYY-MM-DD HH:mm:ss.SSS')}</span>
              <span style={{ color: palette.surface.textSecondary }}>用户</span><span><b>{drawerLog.username}</b></span>
              <span style={{ color: palette.surface.textSecondary }}>IP</span><span>{drawerLog.clientIp || '-'}</span>
              <span style={{ color: palette.surface.textSecondary }}>动作</span><span><Tag>{drawerLog.actionType}</Tag></span>
              <span style={{ color: palette.surface.textSecondary }}>状态</span>
              <span>
                <Tag color={drawerLog.status === 'SUCCESS' ? 'green' : drawerLog.status === 'BLOCKED' ? 'orange' : 'red'}>
                  {drawerLog.status}
                </Tag>
              </span>
              <span style={{ color: palette.surface.textSecondary }}>数据源</span>
              <span>{drawerLog.datasourceName || '-'}</span>
              <span style={{ color: palette.surface.textSecondary }}>影响行数</span><span>{drawerLog.affectedRows ?? '-'}</span>
              <span style={{ color: palette.surface.textSecondary }}>耗时</span>
              <span>{drawerLog.executionTimeMs != null ? `${drawerLog.executionTimeMs} ms` : '-'}</span>
            </div>
            {drawerLog.sqlText && (
              <>
                <div style={{ marginTop: 18, marginBottom: 6, fontWeight: 500 }}>SQL</div>
                <pre className="dl-mono" style={{
                  background: '#0f1115', color: '#e5e7eb', padding: 14,
                  borderRadius: 10, fontSize: 12.5, lineHeight: 1.6,
                  whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0,
                }}>{drawerLog.sqlText}</pre>
              </>
            )}
            {drawerLog.errorMessage && (
              <>
                <div style={{ marginTop: 18, marginBottom: 6, fontWeight: 500 }}>错误信息</div>
                <pre style={{
                  background: '#fff1f0', color: '#5c0011', padding: 12,
                  borderRadius: 10, fontSize: 12.5, lineHeight: 1.5,
                  whiteSpace: 'pre-wrap', margin: 0, border: '1px solid #ffccc7',
                }}>{drawerLog.errorMessage}</pre>
              </>
            )}
          </div>
        )}
      </Drawer>
    </div>
  )
}
