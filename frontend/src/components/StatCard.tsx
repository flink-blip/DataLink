import type { ReactNode } from 'react'

interface Props {
  label: string
  value: ReactNode
  hint?: ReactNode
  icon?: ReactNode
  accent?: 'brand' | 'success' | 'warning' | 'danger' | 'info'
  trend?: { value: number; positive?: boolean }
}

const accentBg: Record<string, string> = {
  brand: 'linear-gradient(135deg, #3a5cff 0%, #5d83ff 100%)',
  success: 'linear-gradient(135deg, #16a34a 0%, #22c55e 100%)',
  warning: 'linear-gradient(135deg, #f59e0b 0%, #fbbf24 100%)',
  danger: 'linear-gradient(135deg, #ef4444 0%, #f87171 100%)',
  info: 'linear-gradient(135deg, #0ea5e9 0%, #38bdf8 100%)',
}

export default function StatCard({ label, value, hint, icon, accent = 'brand', trend }: Props) {
  return (
    <div className="dl-statcard">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <div style={{ color: '#5b6171', fontSize: 12, fontWeight: 500, letterSpacing: 0.3 }}>
            {label.toUpperCase()}
          </div>
          <div style={{
            fontSize: 28, fontWeight: 600, color: '#0f1115',
            marginTop: 6, fontVariantNumeric: 'tabular-nums', letterSpacing: -0.4,
          }}>
            {value}
          </div>
          {hint != null && (
            <div style={{ color: '#5b6171', fontSize: 12, marginTop: 6 }}>
              {hint}
              {trend && (
                <span style={{
                  marginLeft: 6,
                  color: trend.positive ? '#16a34a' : '#ef4444',
                  fontWeight: 500,
                }}>
                  {trend.positive ? '▲' : '▼'} {Math.abs(trend.value)}%
                </span>
              )}
            </div>
          )}
        </div>
        {icon && (
          <div
            style={{
              width: 40, height: 40, borderRadius: 10,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: accentBg[accent],
              color: '#fff', fontSize: 20,
              boxShadow: '0 4px 12px rgba(15,17,21,0.08)',
            }}
          >
            {icon}
          </div>
        )}
      </div>
    </div>
  )
}
