import { useEffect, useMemo, useState } from 'react'
import {
  Button, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tabs, Tag, App as AntdApp, Tooltip,
} from 'antd'
import {
  PlusOutlined, ReloadOutlined, DeleteOutlined, EditOutlined, ApiOutlined, DatabaseOutlined, ClockCircleOutlined,
} from '@ant-design/icons'
import { api, type DatasourceView } from '../api'
import PageHeader from '../components/PageHeader'
import HealthDot from '../components/HealthDot'

export default function Datasources() {
  const { message } = AntdApp.useApp()
  const [data, setData] = useState<DatasourceView[]>([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<DatasourceView | null>(null)
  const [form] = Form.useForm()
  const [activeTab, setActiveTab] = useState<string>('all')
  const [healthMap, setHealthMap] = useState<Record<number, { ok: boolean; latency: number }>>({})

  async function load() {
    setLoading(true)
    try {
      setData(await api.listDatasources())
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const grouped = useMemo(() => ({
    all: data,
    dev: data.filter((d) => d.envGroup === 'dev'),
    test: data.filter((d) => d.envGroup === 'test'),
    prod: data.filter((d) => d.envGroup === 'prod'),
  }), [data])

  const visible = grouped[activeTab as keyof typeof grouped] || data

  function openCreate() {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ dbType: 'MYSQL', port: 3306, permissionLevel: 'READ', envGroup: 'dev', sslEnabled: false, clusterMode: false })
    setModalOpen(true)
  }

  function openEdit(row: DatasourceView) {
    setEditing(row)
    form.resetFields()
    form.setFieldsValue({ ...row, password: '', clusterMode: !!row.clusterMode, sslEnabled: !!row.sslEnabled })
    setModalOpen(true)
  }

  async function onSubmit() {
    const values = await form.validateFields()
    if (editing) {
      await api.updateDatasource(editing.id, values)
      message.success('已更新')
    } else {
      await api.createDatasource(values)
      message.success('已创建')
    }
    setModalOpen(false)
    load()
  }

  async function testInModal() {
    const values = await form.validateFields()
    if (editing && !values.password) {
      message.warning('编辑模式下测试连接需要重新输入密码')
      return
    }
    const res = await api.testNewDatasource(values)
    if (res.success) message.success(`连接成功 · ${res.latencyMs}ms`)
    else message.error('连接失败：' + res.message)
  }

  async function testRow(id: number) {
    const res = await api.testExistingDatasource(id)
    setHealthMap((m) => ({ ...m, [id]: { ok: res.success, latency: res.latencyMs } }))
    if (res.success) message.success(`连接成功 · ${res.latencyMs}ms`)
    else message.error('连接失败：' + res.message)
  }

  async function onDelete(id: number) {
    await api.deleteDatasource(id)
    message.success('已删除')
    load()
  }

  return (
    <div className="dl-page">
      <PageHeader
        title="数据源"
        subtitle={`已接入 ${data.length} 个数据源 · 密码使用 AES-256-GCM 加密存储`}
        extra={
          <Space>
            <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>新建数据源</Button>
          </Space>
        }
      />

      <div className="dl-card" style={{ padding: 0 }}>
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          style={{ padding: '0 20px' }}
          items={[
            { key: 'all', label: <span>全部 <Tag style={{ marginLeft: 4 }}>{grouped.all.length}</Tag></span> },
            { key: 'dev', label: <span>开发 <Tag color="green" style={{ marginLeft: 4 }}>{grouped.dev.length}</Tag></span> },
            { key: 'test', label: <span>测试 <Tag color="orange" style={{ marginLeft: 4 }}>{grouped.test.length}</Tag></span> },
            { key: 'prod', label: <span>生产 <Tag color="red" style={{ marginLeft: 4 }}>{grouped.prod.length}</Tag></span> },
          ]}
        />
        <Table
          rowKey="id"
          loading={loading}
          dataSource={visible}
          pagination={{ pageSize: 20 }}
          style={{ padding: '0 8px 12px' }}
          columns={[
            {
              title: '名称', dataIndex: 'name', render: (v, row) => (
                <Space>
                  <DatabaseOutlined style={{ color: '#5d83ff' }} />
                  <b>{v}</b>
                  <Tag color="blue" style={{ fontSize: 10 }}>{row.dbType}</Tag>
                </Space>
              ),
            },
            { title: '环境', dataIndex: 'envGroup', width: 90, render: (v) =>
                <Tag color={v === 'prod' ? 'red' : v === 'test' ? 'orange' : 'green'}>{v}</Tag> },
            { title: '主机', render: (_, r) => (
                <span>
                  <span className="dl-mono">{r.host}:{r.port}</span>
                  {r.sslEnabled && <Tag color="green" style={{ marginLeft: 6, fontSize: 10 }}>SSL</Tag>}
                  {r.clusterMode && <Tag color="purple" style={{ marginLeft: 4, fontSize: 10 }}>CLUSTER</Tag>}
                </span>
              ) },
            { title: '默认库', dataIndex: 'defaultDb', width: 120 },
            { title: '权限', dataIndex: 'permissionLevel', width: 90, render: (v) =>
                <Tag color={v === 'DDL' ? 'red' : v === 'WRITE' ? 'orange' : 'green'}>
                  {v === 'READ' ? '只读' : v === 'WRITE' ? '读写' : 'DDL'}
                </Tag> },
            { title: '健康', width: 110, render: (_, r) => {
                const h = healthMap[r.id]
                if (!h) return <span style={{ color: '#bbb', fontSize: 12 }}>未检测</span>
                return <HealthDot status={h.ok ? 'success' : 'danger'}
                                  label={h.ok ? `正常 ${h.latency}ms` : '不可达'} />
              } },
            { title: '创建', dataIndex: 'createdAt', width: 130, render: (v) =>
                <span style={{ fontSize: 12, color: '#5b6171' }}>
                  <ClockCircleOutlined style={{ marginRight: 4 }} />
                  {v ? v.slice(5, 16).replace('T', ' ') : '-'}
                </span> },
            {
              title: '操作', width: 220, render: (_, row) => (
                <Space>
                  <Tooltip title="测试连接">
                    <Button size="small" icon={<ApiOutlined />} onClick={() => testRow(row.id)} />
                  </Tooltip>
                  <Tooltip title="编辑">
                    <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(row)} />
                  </Tooltip>
                  <Popconfirm title="确认删除？" onConfirm={() => onDelete(row.id)}>
                    <Tooltip title="删除">
                      <Button size="small" danger icon={<DeleteOutlined />} />
                    </Tooltip>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </div>

      <Modal
        title={editing ? '编辑数据源' : '新建数据源'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        width={600}
        footer={[
          <Button key="test" icon={<ApiOutlined />} onClick={testInModal}>测试连接</Button>,
          <Button key="cancel" onClick={() => setModalOpen(false)}>取消</Button>,
          <Button key="ok" type="primary" onClick={onSubmit}>保存</Button>,
        ]}
      >
        <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}>
            <Input placeholder="如：生产-订单库" />
          </Form.Item>
          <Space.Compact style={{ width: '100%' }}>
            <Form.Item name="dbType" label="类型" rules={[{ required: true }]} style={{ width: 130 }}>
              <Select
                options={[
                  { value: 'MYSQL', label: 'MySQL' },
                  { value: 'POSTGRESQL', label: 'PostgreSQL' },
                  { value: 'REDIS', label: 'Redis' },
                ]}
                onChange={(v) => {
                  // 类型切换时联动默认端口
                  if (v === 'POSTGRESQL') form.setFieldValue('port', 5432)
                  else if (v === 'REDIS')      form.setFieldValue('port', 6379)
                  else if (v === 'MYSQL')      form.setFieldValue('port', 3306)
                }}
              />
            </Form.Item>
            <Form.Item name="envGroup" label="环境" style={{ width: 130, marginLeft: 8 }}>
              <Select options={[
                { value: 'dev', label: 'dev' },
                { value: 'test', label: 'test' },
                { value: 'prod', label: 'prod' },
              ]} />
            </Form.Item>
            <Form.Item name="permissionLevel" label="权限" style={{ width: 130, marginLeft: 8 }}>
              <Select options={[
                { value: 'READ', label: '只读' },
                { value: 'WRITE', label: '读写' },
                { value: 'DDL', label: 'DDL' },
              ]} />
            </Form.Item>
          </Space.Compact>
          <Space.Compact style={{ width: '100%' }}>
            <Form.Item
              name="host"
              label="主机"
              rules={[{ required: true }]}
              extra="支持 IP 或域名（含阿里云 RDS / AWS RDS / 腾讯云 CDB 等云端点）"
              style={{ flex: 1 }}
            >
              <Input placeholder="127.0.0.1  /  rm-xxx.mysql.rds.aliyuncs.com" />
            </Form.Item>
            <Form.Item name="port" label="端口" rules={[{ required: true }]} style={{ width: 140, marginLeft: 8 }}>
              <InputNumber style={{ width: '100%' }} />
            </Form.Item>
          </Space.Compact>
          <Form.Item shouldUpdate={(p, c) => p.dbType !== c.dbType} noStyle>
            {({ getFieldValue }) => {
              const isRedis = getFieldValue('dbType') === 'REDIS'
              return (
                <Form.Item
                  name="username"
                  label="用户名"
                  rules={[{ required: !isRedis, message: '请输入用户名' }]}
                  extra={isRedis ? 'Redis 默认无需用户名（仅 Redis 6+ ACL 模式才填）' : undefined}
                >
                  <Input placeholder={isRedis ? '可留空' : ''} />
                </Form.Item>
              )
            }}
          </Form.Item>
          <Form.Item shouldUpdate={(p, c) => p.dbType !== c.dbType} noStyle>
            {({ getFieldValue }) => {
              const isRedis = getFieldValue('dbType') === 'REDIS'
              return (
                <Form.Item
                  name="password"
                  label="密码"
                  rules={[{ required: !editing && !isRedis, message: '请输入密码' }]}
                  extra={
                    editing ? '留空则保留原密码'
                      : isRedis ? 'Redis 默认无密码可留空（设了 requirepass 才填）'
                      : ''
                  }
                >
                  <Input.Password placeholder={isRedis ? '可留空' : ''} />
                </Form.Item>
              )
            }}
          </Form.Item>
          <Form.Item name="defaultDb" label="默认数据库">
            <Input placeholder="可选；若不填则使用连接默认库" />
          </Form.Item>
          <Form.Item
            name="sslEnabled"
            label="启用 SSL/TLS"
            valuePropName="checked"
            extra="云数据库（特别是 AWS RDS）通常要求 SSL；自建库本地连不必开"
          >
            <Switch checkedChildren="开" unCheckedChildren="关" />
          </Form.Item>
          <Form.Item
            shouldUpdate={(prev, cur) => prev.dbType !== cur.dbType}
            noStyle
          >
            {({ getFieldValue }) => getFieldValue('dbType') === 'REDIS' ? (
              <Form.Item
                name="clusterMode"
                label="Redis 集群模式"
                valuePropName="checked"
                extra="开启后用 RedisClusterClient 连接（AWS ElastiCache cluster mode enabled / 自建 Redis Cluster / 配置端点）"
              >
                <Switch checkedChildren="集群" unCheckedChildren="单机" />
              </Form.Item>
            ) : null}
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} placeholder="如：主从地址 / 业务负责人 / 上线日期等" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
