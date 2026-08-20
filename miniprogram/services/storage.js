/**
 * 任务存储服务
 * 使用微信小程序本地存储管理面试任务
 */

const cloudStorage = require('./cloud-storage')

const STORAGE_KEY = 'interview_tasks'

/**
 * 生成唯一ID
 */
function generateId() {
  return 'task_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9)
}

/**
 * 获取所有任务
 * @returns {Array} 任务列表，按创建时间倒序
 */
function getTasks() {
  const tasks = wx.getStorageSync(STORAGE_KEY) || []
  return tasks.sort((a, b) => b.createdAt - a.createdAt)
}

/**
 * 获取单个任务
 * @param {string} id 任务ID
 * @returns {Object|null} 任务对象
 */
function getTask(id) {
  const tasks = wx.getStorageSync(STORAGE_KEY) || []
  return tasks.find(t => t.id === id) || null
}

/**
 * 创建新任务
 * @param {Object} data { name, position, company, type }
 * @returns {Object} 创建的任务对象
 */
function createTask(data) {
  const tasks = wx.getStorageSync(STORAGE_KEY) || []
  const now = Date.now()
  const task = {
    id: generateId(),
    name: data.name || '未命名任务',
    type: data.type || 'evaluation',
    position: data.position || '',
    company: data.company || '',
    jobDescImage: data.jobDescImage || '',
    jobDescText: data.jobDescText || '',
    selfDescText: data.selfDescText || '',
    resumeImage: data.resumeImage || '',
    status: 'created',
    audioPath: '',
    audioCloudFileID: '',
    audioCloudUrl: '',
    audioName: '',
    audioDuration: 0,
    transcript: '',
    evaluation: null,
    prepQuestions: null,
    createdAt: now,
    updatedAt: now
  }
  tasks.push(task)
  wx.setStorageSync(STORAGE_KEY, tasks)
  return task
}

/**
 * 删除任务并清理关联数据
 * @param {string} id 任务ID
 */
function deleteTask(id) {
  const tasks = wx.getStorageSync(STORAGE_KEY) || []
  const task = tasks.find(t => t.id === id)

  // 检查并清理关联的云存储录音文件（若未删除则执行删除）
  if (task && task.audioCloudFileID) {
    cloudStorage.deleteFile(task.audioCloudFileID)
  }

  // 清理关联的临时文件（岗位需求图片等）
  const tempFiles = [task && task.jobDescImage, task && task.resumeImage].filter(Boolean)
  tempFiles.forEach(filePath => {
    try {
      const fs = wx.getFileSystemManager()
      fs.unlink({
        filePath: filePath,
        fail() {
          // 临时文件可能已不存在，忽略错误
        }
      })
    } catch (e) {
      // 忽略文件清理错误
    }
  })

  const filtered = tasks.filter(t => t.id !== id)
  wx.setStorageSync(STORAGE_KEY, filtered)
}

/**
 * 更新任务
 * @param {string} id 任务ID
 * @param {Object} data 要更新的字段
 * @returns {Object|null} 更新后的任务对象
 */
function updateTask(id, data) {
  const tasks = wx.getStorageSync(STORAGE_KEY) || []
  const index = tasks.findIndex(t => t.id === id)
  if (index === -1) return null
  tasks[index] = { ...tasks[index], ...data, updatedAt: Date.now() }
  wx.setStorageSync(STORAGE_KEY, tasks)
  return tasks[index]
}

module.exports = {
  getTasks,
  getTask,
  createTask,
  deleteTask,
  updateTask
}
