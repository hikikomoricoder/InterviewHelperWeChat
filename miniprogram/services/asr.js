/**
 * 语音转文字服务 (ASR)
 * 通过云函数调用腾讯云 ASR SDK 进行录音文件识别
 */

const config = require('../config/config')

/**
 * 调用云函数
 * @param {string} type 云函数动作类型
 * @param {Object} data 附加参数
 * @returns {Promise<Object>}
 */
function callCloudFunction(type, data = {}) {
  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name: 'quickstartFunctions',
      data: { type, ...data },
      timeout: 30000,
      success: (res) => {
        const result = res.result || {}
        if (result.success) {
          resolve(result)
        } else {
          const err = new Error(result.errMsg || '云函数调用失败')
          if (result.errCode) {
            err.code = result.errCode
          }
          if (result.taskId) {
            err.taskId = result.taskId
          }
          reject(err)
        }
      },
      fail: (err) => {
        reject(new Error('云函数调用失败：' + (err.errMsg || err.message)))
      }
    })
  })
}

/**
 * 轮询查询 ASR 任务结果
 * @param {string} taskId ASR 任务 ID
 * @param {Object} cfg 配置对象
 * @returns {Promise<string>}
 */
function pollTranscriptionTask(taskId, cfg) {
  return new Promise((resolve, reject) => {
    const maxRetries = 60
    const interval = 3000
    let retries = 0

    const doQuery = () => {
      callCloudFunction('queryTranscriptionTask', {
        taskId,
        region: cfg.asrRegion
      }).then((result) => {
        if (result.text) {
          resolve(result.text)
        } else {
          reject(new Error('转写结果为空'))
        }
      }).catch((err) => {
        if (err.code === 'ASR_TASK_PENDING') {
          retries++
          if (retries >= maxRetries) {
            reject(new Error('转写任务处理超时，请稍后重试'))
            return
          }
          setTimeout(doQuery, interval)
        } else {
          reject(err)
        }
      })
    }

    doQuery()
  })
}

/**
 * 将音频文件转为文字
 * @param {string} audioUrl 云存储音频文件的临时访问 URL
 * @returns {Promise<string>} 转写文本
 */
function transcribeAudio(audioUrl) {
  return new Promise((resolve, reject) => {
    const cfg = config.getConfig()

    // 如果未配置腾讯云 ASR 地域，提示用户配置
    if (!cfg.asrRegion) {
      reject(new Error('ASR_NO_CONFIG'))
      return
    }

    callCloudFunction('transcribeAudio', {
      audioUrl,
      region: cfg.asrRegion,
      engineModelType: cfg.asrEngineModelType || '16k_zh',
      speakerDiarization: cfg.asrSpeakerDiarization ? 1 : 0,
      speakerNumber: cfg.asrSpeakerNumber || 2
    }).then((result) => {
      if (result.text) {
        resolve(result.text)
        return
      }
      reject(new Error('转写结果为空，请检查音频文件'))
    }).catch((err) => {
      if (err.code === 'ASR_TASK_PENDING' && err.taskId) {
        // 任务创建成功但还在处理中，前端持续轮询
        pollTranscriptionTask(err.taskId, cfg).then(resolve).catch(reject)
      } else {
        reject(err)
      }
    })
  })
}

/**
 * 查询已创建的 ASR 任务状态
 * @param {string} taskId ASR 任务 ID
 * @returns {Promise<string>} 转写文本
 */
function queryTranscriptionTask(taskId) {
  return new Promise((resolve, reject) => {
    const cfg = config.getConfig()

    if (!cfg.asrRegion) {
      reject(new Error('ASR_NO_CONFIG'))
      return
    }

    callCloudFunction('queryTranscriptionTask', {
      taskId,
      region: cfg.asrRegion
    }).then((result) => {
      if (result.text) {
        resolve(result.text)
      } else {
        reject(new Error('转写结果为空'))
      }
    }).catch((err) => {
      if (err.code === 'ASR_TASK_PENDING') {
        reject(new Error('转写任务处理中，请稍后重试'))
      } else {
        reject(err)
      }
    })
  })
}

module.exports = {
  transcribeAudio,
  queryTranscriptionTask
}
