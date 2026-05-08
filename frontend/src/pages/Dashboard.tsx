import { useEffect, useState } from 'react'
import { Empty, Spin, Tag, Tooltip } from 'antd'
import {
  ThunderboltOutlined,
  StopOutlined,
  TeamOutlined,
  DatabaseOutlined,
  WarningOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import ReactECharts from 'echarts-for-react'
import { api, type DashboardSummary } from '../api'
import StatCard from '../components/StatCard'
import PageHeader from '../components/PageHeader'
import { palette } from '../theme/tokens'
import { baseChartOption } from '../theme/charts'
import { Button } from 'antd'
import dayjs from 'dayjs'

export default function Dashboard() {
  const [data, setData] = useState<DashboardSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function load() {
    setLoading(true)
    setError(null)
    api.dashboardSummary()
      .then(setData)
      .catch((e: any) => {
        // 403 等错误也要清掉 loading，否则 spinner 永转
        setError(e?.response?.data?.message || e?.message || '加载失败')
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [])

  if (!data) {
    if (error) {
      return (
        <div className="dl-page">
          <Empty
            description={
              <>
                <div style={{ marginBottom: 8 }}>{error}</div>
                <div style={{ fontSize: 12, color: '#8b91a0' }}>
                  Dashboard 仅 ADMIN / DBA / AUDITOR 角色可访问
                </div>
              </>
            }
            style={{ marginTop: 60 }}
          />
        </div>
      )
    }
    return <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}><Spin size="large" /></div>
  }

  const trendOption = {
    ...baseChartOption(),
    legend: {
      data: ['执行总数', '高危拦截'], top: 0, right: 0,
      icon: 'roundRect', itemWidth: 12, itemHeight: 8,
      textStyle: { color: palette.surface.textSecondary, fontSize: 12 },
    },
    xAxis: {
      type: 'category',
      data: data.trend.map((p) => dayjs(p.date).format('MM-DD')),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: palette.surface.textTertiary, fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: '#eef0f4', type: 'dashed' } },
      axisLabel: { color: palette.surface.textTertiary, fontSize: 11 },
    },
    series: [
      {
        name: '执行总数', type: 'line', smooth: true, symbol: 'circle', symbolSize: 6,
        data: data.trend.map((p) => p.total),
        lineStyle: { width: 2.5, color: palette.brand[500] },
        itemStyle: { color: palette.brand[500] },
        areaStyle: {
          color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [{ offset: 0, color: 'rgba(93,131,255,0.18)' }, { offset: 1, color: 'rgba(93,131,255,0)' }] },
        },
      },
      {
        name: '高危拦截', type: 'line', smooth: true, symbol: 'circle', symbolSize: 6,
        data: data.trend.map((p) => p.blocked),
        lineStyle: { width: 2.5, color: palette.danger },
        itemStyle: { color: palette.danger },
      },
    ],
  }

  const statusOption = {
    ...baseChartOption(),
    grid: undefined,
    legend: {
      orient: 'vertical', right: 0, top: 'middle',
      icon: 'roundRect', itemWidth: 10, itemHeight: 6,
      textStyle: { color: palette.surface.textSecondary, fontSize: 12 },
    },
    series: [{
      type: 'pie',
      radius: ['58%', '78%'],
      center: ['38%', '50%'],
      avoidLabelOverlap: true,
      label: { show: false },
      labelLine: { show: false },
      data: data.statusDistribution,
      itemStyle: { borderColor: '#fff', borderWidth: 3 },
      color: data.statusDistribution.map((s) => {
        const m: Record<string, string> = {
          SUCCESS: palette.success, BLOCKED: palette.warning,
          FAILED: palette.danger, TIMEOUT: '#a855f7',
        }
        return m[s.name] || palette.info
      }),
    }],
  }

  const usersOption = {
    ...baseChartOption(),
    grid: { left: 70, right: 24, top: 10, bottom: 10 },
    xAxis: { type: 'value', show: false },
    yAxis: {
      type: 'category',
      data: data.topUsers.slice().reverse().map((u) => u.name),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: palette.surface.text, fontSize: 12 },
    },
    series: [{
      type: 'bar',
      data: data.topUsers.slice().reverse().map((u) => u.value),
      barWidth: 14,
      itemStyle: {
        borderRadius: [0, 6, 6, 0],
        color: { type: 'linear', x: 0, y: 0, x2: 1, y2: 0,
          colorStops: [{ offset: 0, color: '#5d83ff' }, { offset: 1, color: '#8b5cf6' }] },
      },
      label: {
        show: true, position: 'right', color: palette.surface.textSecondary, fontSize: 11,
      },
    }],
  }

  return (
    <div className="dl-page">
      <PageHeader
        title="概览"
        subtitle="平台核心指标 · 近 7 天"
        extra={<Button icon={<ReloadOutlined />} onClick={load} loading={loading}>刷新</Button>}
      />

      <div className="dl-grid dl-grid-stat">
        <StatCard label="今日执行" value={data.kpi.executionsToday} icon={<ThunderboltOutlined />} accent="brand"
                  hint="包含 SELECT / DML / DDL 全部 EXECUTE" />
        <StatCard label="高危拦截" value={data.kpi.blockedToday} icon={<StopOutlined />} accent="warning"
                  hint="检测规则触发拦截次数" />
        <StatCard label="执行失败" value={data.kpi.failedToday} icon={<WarningOutlined />} accent="danger"
                  hint="语法错误 / 超时 / 网络异常" />
        <StatCard label="活跃用户" value={data.kpi.activeUsers} icon={<TeamOutlined />} accent="info"
                  hint={`累计登记 ${data.kpi.totalLogs} 条审计`} />
        <StatCard label="数据源" value={data.kpi.datasourceCount} icon={<DatabaseOutlined />} accent="success"
                  hint="已接入数据源数量" />
      </div>

      <div className="dl-grid dl-grid-charts">
        <div className="dl-card" style={{ gridColumn: 'span 2', minWidth: 0 }}>
          <div className="dl-card-title">
            <span>执行趋势 · 近 7 天</span>
            <Tag color="default" style={{ borderRadius: 4 }}>EXECUTE</Tag>
          </div>
          <div className="dl-chart-wrap">
            <ReactECharts option={trendOption} style={{ height: 280, width: '100%' }} opts={{ renderer: 'canvas' }} />
          </div>
        </div>
        <div className="dl-card" style={{ minWidth: 0 }}>
          <div className="dl-card-title">
            <span>状态分布</span>
            <span style={{ fontSize: 12, color: palette.surface.textTertiary, fontWeight: 400 }}>近 7 天</span>
          </div>
          {data.statusDistribution.length === 0
            ? <Empty description="暂无数据" />
            : <div className="dl-chart-wrap"><ReactECharts option={statusOption} style={{ height: 240, width: '100%' }} /></div>}
        </div>
      </div>

      <div className="dl-grid dl-grid-2">
        <div className="dl-card" style={{ minWidth: 0 }}>
          <div className="dl-card-title">
            <span>最活跃用户 TOP 10</span>
            <span style={{ fontSize: 12, color: palette.surface.textTertiary, fontWeight: 400 }}>近 7 天</span>
          </div>
          {data.topUsers.length === 0
            ? <Empty description="暂无数据" />
            : <div className="dl-chart-wrap">
                <ReactECharts option={usersOption} style={{ height: Math.max(140, data.topUsers.length * 28 + 20), width: '100%' }} />
              </div>}
        </div>

        <div className="dl-card" style={{ minWidth: 0 }}>
          <div className="dl-card-title">
            <span>最近高危拦截</span>
            <Tag color="orange" style={{ borderRadius: 4 }}>BLOCKED</Tag>
          </div>
          {data.recentBlocked.length === 0 ? (
            <Empty description="还没有拦截记录" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.recentBlocked.map((r) => (
                <div key={r.id} style={{
                  border: '1px solid #ffe58f',
                  background: '#fffbe6',
                  borderRadius: 10,
                  padding: '10px 12px',
                }}>
                  <div style={{
                    display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4,
                    fontSize: 12, color: '#5b6171',
                  }}>
                    <span>
                      <b>{r.username}</b> @ {r.datasourceName || '-'} · {r.clientIp || ''}
                    </span>
                    <span>{dayjs(r.createdAt).format('MM-DD HH:mm:ss')}</span>
                  </div>
                  <div style={{ marginTop: 4, fontSize: 12.5, color: '#0f1115', wordBreak: 'break-all' }} className="dl-mono">
                    <Tooltip title={r.errorMessage}>
                      {(r.sqlText || '').slice(0, 110)}
                    </Tooltip>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
