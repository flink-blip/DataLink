interface Props {
  status: 'success' | 'warning' | 'danger' | 'info'
  label?: string
}

const labelMap = {
  success: '正常',
  warning: '注意',
  danger: '异常',
  info: '空闲',
}

export default function HealthDot({ status, label }: Props) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', fontSize: 12, color: '#5b6171' }}>
      <span className={`dl-badge-dot ${status}`} />
      {label ?? labelMap[status]}
    </span>
  )
}
