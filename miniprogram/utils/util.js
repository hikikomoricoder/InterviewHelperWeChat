const formatTime = date => {
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()
  const hour = date.getHours()
  const minute = date.getMinutes()

  return `${[year, month, day].map(formatNumber).join('/')} ${[hour, minute].map(formatNumber).join(':')}`
}

const formatNumber = n => {
  n = n.toString()
  return n[1] ? n : `0${n}`
}

/**
 * 格式化时间戳为相对时间描述
 */
function formatRelativeTime(timestamp) {
  const now = Date.now()
  const diff = now - timestamp
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour

  if (diff < minute) return '刚刚'
  if (diff < hour) return Math.floor(diff / minute) + '分钟前'
  if (diff < day) return Math.floor(diff / hour) + '小时前'
  if (diff < 7 * day) return Math.floor(diff / day) + '天前'
  return formatTime(new Date(timestamp))
}

/**
 * 格式化秒数为时分秒格式
 */
function formatDuration(seconds) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) {
    return `${formatNumber(h)}:${formatNumber(m)}:${formatNumber(s)}`
  }
  return `${formatNumber(m)}:${formatNumber(s)}`
}

/**
 * 任务状态对应的中文描述
 */
const STATUS_TEXT = {
  created: '待上传录音',
  uploaded: '已上传录音',
  transcribing: '转写中',
  transcribed: '待AI评估',
  evaluating: '评估中',
  completed: '评估完成',
  preprocessed: '待生成问题'
}

/**
 * 定向备面任务的专用状态描述
 */
const PREP_STATUS_TEXT = {
  created: '待信息预处理',
  preprocessed: '待生成问题',
  completed: '已完成'
}

/**
 * 任务类型对应的中文描述
 */
const TASK_TYPE_TEXT = {
  evaluation: '面试评价',
  mock: '模拟面试',
  preparation: '定向备面'
}

/**
 * 获取任务类型对应的中文文字
 */
function getTaskTypeText(type) {
  return TASK_TYPE_TEXT[type] || '面试评价'
}

/**
 * 获取状态对应的中文文字
 */
function getStatusText(status, type) {
  if (type === 'preparation') {
    return PREP_STATUS_TEXT[status] || '未知状态'
  }
  return STATUS_TEXT[status] || '未知状态'
}

module.exports = {
  formatTime,
  formatRelativeTime,
  formatDuration,
  getStatusText,
  STATUS_TEXT,
  getTaskTypeText,
  TASK_TYPE_TEXT
}
