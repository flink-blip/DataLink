import axios from 'axios'
import { message } from 'antd'

const client = axios.create({
  baseURL: '/api',
  timeout: 60_000,
})

client.interceptors.request.use((config) => {
  const token = localStorage.getItem('datalink-token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

client.interceptors.response.use(
  (resp) => {
    const body = resp.data
    if (body && typeof body.code === 'number') {
      if (body.code === 0) return body.data
      if (body.code === 401) {
        localStorage.removeItem('datalink-token')
        localStorage.removeItem('datalink-user')
        if (location.pathname !== '/login') location.href = '/login'
      }
      message.error(body.message || `请求失败 (${body.code})`)
      return Promise.reject(new Error(body.message || `error ${body.code}`))
    }
    return body
  },
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('datalink-token')
      localStorage.removeItem('datalink-user')
      if (location.pathname !== '/login') location.href = '/login'
    } else {
      message.error(err.response?.data?.message || err.message || '网络错误')
    }
    return Promise.reject(err)
  },
)

export default client
