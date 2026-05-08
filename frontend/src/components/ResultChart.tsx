import { useEffect, useMemo, useState } from 'react'
import { Empty, Radio, Select, Space } from 'antd'
import {
  LineChartOutlined, BarChartOutlined, PieChartOutlined, DotChartOutlined,
} from '@ant-design/icons'
import ReactECharts from 'echarts-for-react'
import { palette } from '../theme/tokens'
import { baseChartOption } from '../theme/charts'

interface ColumnMeta { name: string; type: string }

interface Props {
  columns: ColumnMeta[]
  rows: unknown[][]
  height?: number
}

type ChartType = 'line' | 'bar' | 'pie' | 'scatter'

const NUMERIC_TYPES = /int|decimal|numeric|float|double|number|long|short|byte|bit/i
const TIME_TYPES = /date|time|timestamp/i

function isNumeric(c: ColumnMeta) { return NUMERIC_TYPES.test(c.type) }
function isTime(c: ColumnMeta)    { return TIME_TYPES.test(c.type) }

function autoPick(columns: ColumnMeta[], rows: unknown[][]) {
  if (columns.length === 0 || rows.length === 0) {
    return { x: '', ys: [] as string[], type: 'bar' as ChartType }
  }
  // X 优先时间 → 第一个非数值列 → 第一列
  const timeCol = columns.find(isTime)
  const nonNumCol = columns.find((c) => !isNumeric(c))
  const x = timeCol?.name || nonNumCol?.name || columns[0].name

  // Y 选所有数值列；如果一个都没有，取第一列以外的列
  let ys = columns.filter((c) => c.name !== x && isNumeric(c)).map((c) => c.name)
  if (ys.length === 0 && columns.length >= 2) ys = [columns[1].name]
  if (ys.length === 0) ys = [columns[0].name]

  // 默认图表类型：时间 X → 折线；少行 + 单 Y → 饼；其余柱状
  let type: ChartType = 'bar'
  if (timeCol) type = 'line'
  else if (rows.length <= 12 && ys.length === 1) type = 'pie'
  return { x, ys, type }
}

export default function ResultChart({ columns, rows, height = 360 }: Props) {
  const [chartType, setChartType] = useState<ChartType>('bar')
  const [xCol, setXCol] = useState<string>('')
  const [yCols, setYCols] = useState<string[]>([])

  useEffect(() => {
    const picked = autoPick(columns, rows)
    setChartType(picked.type)
    setXCol(picked.x)
    setYCols(picked.ys)
  }, [columns, rows])

  const xIdx = useMemo(() => columns.findIndex((c) => c.name === xCol), [columns, xCol])
  const yIdxs = useMemo(() => yCols.map((y) => columns.findIndex((c) => c.name === y)).filter((i) => i >= 0), [columns, yCols])

  const option = useMemo(() => {
    if (xIdx < 0 || yIdxs.length === 0 || rows.length === 0) return null

    const xData = rows.map((r) => {
      const v = r[xIdx]
      return v == null ? '' : String(v)
    })
    const numbers = (idx: number) => rows.map((r) => {
      const v = r[idx]
      if (v == null) return null
      const n = typeof v === 'number' ? v : Number(v)
      return Number.isFinite(n) ? n : null
    })

    if (chartType === 'pie') {
      const yi = yIdxs[0]
      const data = rows.map((r) => {
        const v = r[yi]
        const n = typeof v === 'number' ? v : Number(v)
        return { name: String(r[xIdx] ?? ''), value: Number.isFinite(n) ? n : 0 }
      }).filter((d) => d.value > 0)

      return {
        ...baseChartOption(),
        grid: undefined,
        legend: { orient: 'vertical', right: 0, top: 'middle',
                  textStyle: { fontSize: 11, color: palette.surface.textSecondary } },
        tooltip: { trigger: 'item' },
        series: [{
          type: 'pie', radius: ['54%', '76%'], center: ['38%', '50%'],
          avoidLabelOverlap: true, label: { show: false }, labelLine: { show: false },
          itemStyle: { borderColor: '#fff', borderWidth: 2 },
          data,
        }],
      }
    }

    const series = yIdxs.map((idx, sIdx) => ({
      name: columns[idx].name,
      type: chartType === 'scatter' ? 'scatter' : chartType,
      smooth: chartType === 'line',
      data: numbers(idx),
      itemStyle: { color: palette.chart[sIdx % palette.chart.length] },
      ...(chartType === 'line' ? {
        symbol: 'circle', symbolSize: 6,
        lineStyle: { width: 2.5 },
        ...(yIdxs.length === 1 ? {
          areaStyle: {
            color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: palette.chart[sIdx % palette.chart.length] + '33' },
                { offset: 1, color: palette.chart[sIdx % palette.chart.length] + '00' },
              ] }
          }
        } : {}),
      } : {}),
      ...(chartType === 'bar' ? {
        barMaxWidth: 40,
        itemStyle: {
          color: palette.chart[sIdx % palette.chart.length],
          borderRadius: [4, 4, 0, 0],
        },
      } : {}),
    }))

    return {
      ...baseChartOption(),
      legend: yIdxs.length > 1 ? {
        data: yIdxs.map((i) => columns[i].name), top: 0, right: 0,
        icon: 'roundRect', itemWidth: 12, itemHeight: 8,
        textStyle: { fontSize: 11, color: palette.surface.textSecondary },
      } : { show: false },
      grid: { left: 50, right: 24, top: yIdxs.length > 1 ? 36 : 16, bottom: 32, containLabel: true },
      xAxis: {
        type: 'category', data: xData,
        axisLine: { show: false }, axisTick: { show: false },
        axisLabel: { color: palette.surface.textTertiary, fontSize: 11,
                     rotate: xData.length > 8 ? 30 : 0 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#eef0f4', type: 'dashed' } },
        axisLabel: { color: palette.surface.textTertiary, fontSize: 11 },
      },
      tooltip: { trigger: 'axis' },
      series,
    }
  }, [columns, rows, chartType, xIdx, yIdxs])

  if (columns.length === 0 || rows.length === 0) {
    return <Empty description="无结果数据" style={{ marginTop: 30 }} />
  }
  if (rows.length > 5000) {
    return (
      <Empty description={
        <span>结果集 {rows.length} 行 ，超过 5000 行不渲染图表（建议加 LIMIT 后再画）</span>
      } style={{ marginTop: 30 }} />
    )
  }

  return (
    <div>
      <Space wrap style={{ marginBottom: 12 }}>
        <Radio.Group value={chartType} onChange={(e) => setChartType(e.target.value)} size="small" optionType="button" buttonStyle="solid">
          <Radio value="line"><LineChartOutlined /> 折线</Radio>
          <Radio value="bar"><BarChartOutlined /> 柱状</Radio>
          <Radio value="pie"><PieChartOutlined /> 饼图</Radio>
          <Radio value="scatter"><DotChartOutlined /> 散点</Radio>
        </Radio.Group>
        <span style={{ fontSize: 12, color: '#5b6171', marginLeft: 8 }}>X 轴</span>
        <Select
          size="small"
          value={xCol}
          onChange={setXCol}
          style={{ minWidth: 140 }}
          options={columns.map((c) => ({ value: c.name, label: <span>{c.name} <span style={{ color: '#999', fontSize: 10 }}>{c.type}</span></span> }))}
        />
        <span style={{ fontSize: 12, color: '#5b6171' }}>{chartType === 'pie' ? '值列' : 'Y 轴'}</span>
        <Select
          size="small"
          mode={chartType === 'pie' ? undefined : 'multiple'}
          value={chartType === 'pie' ? yCols[0] : yCols}
          onChange={(v: any) => setYCols(typeof v === 'string' ? [v] : v)}
          style={{ minWidth: 200 }}
          maxTagCount={3}
          options={columns
            .filter((c) => c.name !== xCol)
            .map((c) => ({
              value: c.name,
              label: (
                <span>
                  {c.name}
                  <span style={{ color: isNumeric(c) ? '#16a34a' : '#999', fontSize: 10, marginLeft: 4 }}>
                    {c.type}{isNumeric(c) ? ' ✓' : ''}
                  </span>
                </span>
              ),
            }))}
        />
      </Space>
      {option ? (
        <ReactECharts option={option} style={{ height, width: '100%' }} />
      ) : (
        <Empty description="请选择 X / Y 列" />
      )}
    </div>
  )
}
