/**
 * 云开发存储服务
 * 管理录音文件在云存储中的上传、链接获取与删除
 */

/**
 * 上传音频文件到云存储
 * @param {string} filePath 本地音频文件临时路径
 * @param {function} onProgress 上传进度回调 (可选)
 * @returns {Promise<{fileID: string, cloudPath: string}>}
 */
function uploadAudio(filePath, onProgress) {
  return new Promise((resolve, reject) => {
    if (!wx.cloud) {
      reject(new Error('当前基础库不支持云能力，请升级微信版本'))
      return
    }

    // 提取扩展名，兜底为 mp3
    const extMatch = filePath.match(/\.([a-zA-Z0-9]+)$/)
    const ext = extMatch ? extMatch[1].toLowerCase() : 'mp3'
    const cloudPath = `audio/${Date.now()}_${Math.random().toString(36).substr(2, 9)}.${ext}`

    const uploadTask = wx.cloud.uploadFile({
      cloudPath,
      filePath,
      success(res) {
        if (res.fileID) {
          resolve({ fileID: res.fileID, cloudPath })
        } else {
          reject(new Error('上传云存储失败：未返回 fileID'))
        }
      },
      fail(err) {
        reject(new Error('上传云存储失败：' + (err.errMsg || err.message)))
      }
    })

    if (onProgress && uploadTask) {
      uploadTask.onProgressUpdate(onProgress)
    }
  })
}

/**
 * 根据云文件 ID 获取临时访问链接
 * @param {string} fileID 云文件 ID
 * @returns {Promise<string>} 临时下载链接
 */
function getTempFileURL(fileID) {
  return new Promise((resolve, reject) => {
    if (!wx.cloud) {
      reject(new Error('当前基础库不支持云能力'))
      return
    }

    wx.cloud.getTempFileURL({
      fileList: [fileID],
      success(res) {
        const file = res.fileList && res.fileList[0]
        if (file && file.tempFileURL) {
          resolve(file.tempFileURL)
        } else {
          reject(new Error('获取云存储文件链接失败'))
        }
      },
      fail(err) {
        reject(new Error('获取云存储文件链接失败：' + (err.errMsg || err.message)))
      }
    })
  })
}

/**
 * 删除云存储文件
 * @param {string} fileID 云文件 ID
 * @returns {Promise<void>}
 */
function deleteFile(fileID) {
  return new Promise((resolve) => {
    if (!wx.cloud || !fileID) {
      resolve()
      return
    }

    wx.cloud.deleteFile({
      fileList: [fileID],
      success: resolve,
      fail(err) {
        // 文件可能已不存在，忽略删除失败
        console.warn('删除云存储文件失败', err)
        resolve()
      }
    })
  })
}

module.exports = {
  uploadAudio,
  getTempFileURL,
  deleteFile
}
