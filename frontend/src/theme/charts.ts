import { palette } from './tokens'
import type { EChartsOption } from 'echarts-for-react/lib/types'

export function baseChartOption(): EChartsOption {
  return {
    color: palette.chart,
    textStyle: {
      fontFamily: '-apple-system, "Inter", "PingFang SC", sans-serif',
      color: palette.surface.textSecondary,
    },
    grid: { left: 32, right: 24, top: 32, bottom: 32, containLabel: true },
    tooltip: {
      backgroundColor: '#0f1115',
      borderColor: '#0f1115',
      textStyle: { color: '#fff', fontSize: 12 },
      extraCssText: 'border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.18);',
    },
  }
}
