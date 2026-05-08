import type { ReactNode } from 'react'

interface Props {
  title: string
  subtitle?: string
  extra?: ReactNode
}

export default function PageHeader({ title, subtitle, extra }: Props) {
  return (
    <div className="dl-page-header">
      <div>
        <h1 className="dl-page-title">{title}</h1>
        {subtitle && <div className="dl-page-subtitle">{subtitle}</div>}
      </div>
      {extra && <div>{extra}</div>}
    </div>
  )
}
