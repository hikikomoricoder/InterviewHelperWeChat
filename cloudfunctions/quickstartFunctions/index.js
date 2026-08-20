const cloud = require("wx-server-sdk");
cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
});
const https = require("https");
const { URL } = require("url");

const db = cloud.database();
// 获取openid
const getOpenId = async () => {
  // 获取基础信息
  const wxContext = cloud.getWXContext();
  return {
    openid: wxContext.OPENID,
    appid: wxContext.APPID,
    unionid: wxContext.UNIONID,
  };
};

// 获取小程序二维码
const getMiniProgramCode = async () => {
  // 获取小程序二维码的buffer
  const resp = await cloud.openapi.wxacode.get({
    path: "pages/index/index",
  });
  const { buffer } = resp;
  // 将图片上传云存储空间
  const upload = await cloud.uploadFile({
    cloudPath: "code.png",
    fileContent: buffer,
  });
  return upload.fileID;
};

// 创建集合
const createCollection = async () => {
  try {
    // 创建集合
    await db.createCollection("sales");
    await db.collection("sales").add({
      // data 字段表示需新增的 JSON 数据
      data: {
        region: "华东",
        city: "上海",
        sales: 11,
      },
    });
    await db.collection("sales").add({
      // data 字段表示需新增的 JSON 数据
      data: {
        region: "华东",
        city: "南京",
        sales: 11,
      },
    });
    await db.collection("sales").add({
      // data 字段表示需新增的 JSON 数据
      data: {
        region: "华南",
        city: "广州",
        sales: 22,
      },
    });
    await db.collection("sales").add({
      // data 字段表示需新增的 JSON 数据
      data: {
        region: "华南",
        city: "深圳",
        sales: 22,
      },
    });
    return {
      success: true,
    };
  } catch (e) {
    // 这里catch到的是该collection已经存在，从业务逻辑上来说是运行成功的，所以catch返回success给前端，避免工具在前端抛出异常
    return {
      success: true,
      data: "create collection success",
    };
  }
};

// 查询数据
const selectRecord = async () => {
  // 返回数据库查询结果
  return await db.collection("sales").get();
};

// 更新数据
const updateRecord = async (event) => {
  try {
    // 遍历修改数据库信息
    for (let i = 0; i < event.data.length; i++) {
      await db
        .collection("sales")
        .where({
          _id: event.data[i]._id,
        })
        .update({
          data: {
            sales: event.data[i].sales,
          },
        });
    }
    return {
      success: true,
      data: event.data,
    };
  } catch (e) {
    return {
      success: false,
      errMsg: e,
    };
  }
};

// 新增数据
const insertRecord = async (event) => {
  try {
    const insertRecord = event.data;
    // 插入数据
    await db.collection("sales").add({
      data: {
        region: insertRecord.region,
        city: insertRecord.city,
        sales: Number(insertRecord.sales),
      },
    });
    return {
      success: true,
      data: event.data,
    };
  } catch (e) {
    return {
      success: false,
      errMsg: e,
    };
  }
};

// 删除数据
const deleteRecord = async (event) => {
  try {
    await db
      .collection("sales")
      .where({
        _id: event.data._id,
      })
      .remove();
    return {
      success: true,
    };
  } catch (e) {
    return {
      success: false,
      errMsg: e,
    };
  }
};

// 腾讯云 ASR SDK（仅在调用 ASR 相关接口时按需加载）
let asrSdk = null;
const getAsrSdk = () => {
  if (!asrSdk) {
    asrSdk = require('tencentcloud-sdk-nodejs-asr');
  }
  return asrSdk;
};

// 通过云文件 ID 获取临时访问链接
const getCloudTempUrl = async (fileID) => {
  const res = await cloud.getTempFileURL({
    fileList: [fileID]
  });
  const file = res.fileList && res.fileList[0];
  if (!file || !file.tempFileURL) {
    throw new Error('获取云存储文件链接失败');
  }
  return file.tempFileURL;
};

// 初始化腾讯云 ASR 客户端
const createAsrClient = (secretId, secretKey, region) => {
  const sdk = getAsrSdk();
  const AsrClient = sdk.asr.v20190614.Client;
  return new AsrClient({
    credential: { secretId, secretKey },
    region: region || 'ap-guangzhou',
    profile: {
      signMethod: 'TC3-HMAC-SHA256',
      httpProfile: {
        reqMethod: 'POST',
        reqTimeout: 30
      }
    }
  });
};

// 创建录音文件识别任务并轮询结果
const transcribeAudio = async (event) => {
  const {
    fileID,
    audioUrl,
    region,
    engineModelType,
    speakerDiarization,
    speakerNumber
  } = event;

  try {
    // 从云函数环境变量读取腾讯云密钥，前端不再传递，避免泄露
    const finalSecretId = process.env.tencent_cloud_id;
    const finalSecretKey = process.env.tencent_cloud_key;
    const finalRegion = region;

    if (!finalSecretId || !finalSecretKey) {
      return { success: false, errMsg: '缺少腾讯云密钥（SecretId / SecretKey）' };
    }

    // 优先使用传入的 URL，否则通过 fileID 获取临时 URL
    let url = audioUrl;
    if (!url && fileID) {
      url = await getCloudTempUrl(fileID);
    }
    if (!url) {
      return { success: false, errMsg: '缺少音频文件 URL 或云文件 ID' };
    }

    const client = createAsrClient(finalSecretId, finalSecretKey, finalRegion);

    // 创建识别任务，直接传入参数对象
    const createParams = {
      EngineModelType: engineModelType || '16k_zh',
      ChannelNum: 1,
      ResTextFormat: speakerDiarization ? 2 : 1,
      SourceType: 0,
      Url: url
    };
    if (speakerDiarization) {
      createParams.SpeakerDiarization = 1;
      createParams.SpeakerNumber = Number(speakerNumber) || 2;
    }

    const createRes = await client.CreateRecTask(createParams);
    const taskId = createRes.Data && createRes.Data.TaskId;
    if (!taskId) {
      return { success: false, errMsg: '创建 ASR 任务失败：未返回任务 ID' };
    }

    // 简单轮询几次，尽快返回 taskId，由前端持续轮询（云函数执行时间有限）
    const maxRetries = 6;
    const interval = 500;
    for (let i = 0; i < maxRetries; i++) {
      await new Promise((resolve) => setTimeout(resolve, interval));

      const queryRes = await client.DescribeTaskStatus({ TaskId: taskId });
      const taskData = queryRes.Data;
      const status = taskData && taskData.Status;

      if (status === 2) {
        // 成功，直接返回识别结果（新版 SDK 通常已自动解码）
        const resultText = taskData.Result || '';
        return { success: true, text: resultText };
      }
      if (status === 3) {
        return {
          success: false,
          errMsg: 'ASR 任务执行失败：' + (taskData.ErrorMsg || '未知错误')
        };
      }
      // status: 0=任务创建，1=执行中，继续轮询
    }

    // 轮询超时，返回任务 ID 供前端继续查询
    return {
      success: false,
      errCode: 'ASR_TASK_PENDING',
      errMsg: '转写任务处理中，请稍后重试',
      taskId
    };
  } catch (e) {
    console.error('transcribeAudio error', e);
    return { success: false, errMsg: e.message || 'ASR 服务调用失败' };
  }
};

// 查询录音文件识别任务状态
const queryTranscriptionTask = async (event) => {
  const { taskId, region } = event;
  if (!taskId) {
    return { success: false, errMsg: '缺少任务 ID' };
  }

  // 从云函数环境变量读取腾讯云密钥，前端不再传递，避免泄露
  const finalSecretId = process.env.tencent_cloud_id;
  const finalSecretKey = process.env.tencent_cloud_key;
  const finalRegion = region;

  if (!finalSecretId || !finalSecretKey) {
    return { success: false, errMsg: '缺少腾讯云密钥（SecretId / SecretKey）' };
  }

  try {
    const client = createAsrClient(finalSecretId, finalSecretKey, finalRegion);
    const queryRes = await client.DescribeTaskStatus({ TaskId: taskId });
    const taskData = queryRes.Data;
    const status = taskData && taskData.Status;

    if (status === 2) {
      const resultText = taskData.Result || '';
      return { success: true, text: resultText };
    }
    if (status === 3) {
      return {
        success: false,
        errMsg: 'ASR 任务执行失败：' + (taskData.ErrorMsg || '未知错误')
      };
    }
    return { success: false, errCode: 'ASR_TASK_PENDING', errMsg: '转写任务处理中', taskId };
  } catch (e) {
    console.error('queryTranscriptionTask error', e);
    return { success: false, errMsg: e.message || '查询 ASR 任务失败' };
  }
};

// 腾讯云 OCR SDK（仅在调用 OCR 相关接口时按需加载）
let ocrSdk = null;
const getOcrSdk = () => {
  if (!ocrSdk) {
    ocrSdk = require('tencentcloud-sdk-nodejs-ocr');
  }
  return ocrSdk;
};

// 初始化腾讯云 OCR 客户端
const createOcrClient = (secretId, secretKey, region) => {
  const sdk = getOcrSdk();
  const OcrClient = sdk.ocr.v20181119.Client;
  return new OcrClient({
    credential: { secretId, secretKey },
    region: region || 'ap-guangzhou',
    profile: {
      signMethod: 'TC3-HMAC-SHA256',
      httpProfile: {
        reqMethod: 'POST',
        reqTimeout: 30
      }
    }
  });
};

// 通用印刷体识别（通过 ImageBase64 传递图片内容，LanguageType 固定为 zh）
const recogPrintedText = async (event) => {
  const { imageBase64, region } = event;

  try {
    // 从云函数环境变量读取腾讯云密钥，前端不再传递，避免泄露
    const finalSecretId = process.env.tencent_cloud_id;
    const finalSecretKey = process.env.tencent_cloud_key;
    const finalRegion = region;

    if (!finalSecretId || !finalSecretKey) {
      return { success: false, errMsg: '缺少腾讯云密钥（SecretId / SecretKey）' };
    }

    if (!imageBase64) {
      return { success: false, errMsg: '缺少图片内容（imageBase64）' };
    }

    // 如果前端传来的是 dataURL，需要去掉前缀
    let base64Content = imageBase64;
    if (base64Content.startsWith('data:')) {
      base64Content = base64Content.split(',')[1] || '';
    }
    if (!base64Content) {
      return { success: false, errMsg: '图片 Base64 内容无效' };
    }

    const client = createOcrClient(finalSecretId, finalSecretKey, finalRegion);
    const res = await client.GeneralBasicOCR({
      ImageBase64: base64Content,
      LanguageType: 'zh'
    });

    const detections = res.TextDetections || [];
    const texts = detections.map(item => item.DetectedText).filter(Boolean);

    return {
      success: true,
      text: texts.join('\n'),
      texts,
      rawResponse: res
    };
  } catch (e) {
    console.error('recogPrintedText error', e);
    return { success: false, errMsg: e.message || 'OCR 服务调用失败' };
  }
};

// ==================== LLM 调用（面试评估 / 转写格式化 / 岗位需求清洗 / 面试题生成）====================

// 获取 LLM 配置：API Key 只能从云函数环境变量读取，URL/Model 可从前端覆盖
function getLlmConfig(llmConfig = {}) {
  const apiUrl = process.env.llm_api_url || llmConfig.llmApiUrl;
  const apiKey = process.env.llm_api_key;
  const model = process.env.llm_model || llmConfig.llmModel;

  if (!apiKey) {
    throw new Error('缺少 LLM API 密钥，请在云函数环境变量中配置 llm_api_key');
  }
  if (!apiUrl) {
    throw new Error('缺少 LLM API 地址');
  }
  return { apiUrl, apiKey, model: model || 'deepseek-v4-flash' };
}

// 构建面试评估的系统提示词
function buildEvaluateSystemPrompt(position, jobDescText) {
  const jobDescSection = jobDescText
    ? `\n\n岗位需求如下，评估时请结合该岗位需求判断候选人的专业能力与回答匹配度：\n${jobDescText}`
    : '';
  return `你是一位资深的面试官和职业辅导专家，拥有丰富的面试评估经验。${position ? '当前面试的岗位是：' + position : ''}${jobDescSection}

请仔细分析面试记录，按照以下要求进行评估：

1. 识别面试中的问答对（面试官的问题和候选人的回答）
2. 对每个回答进行评分（0-100分）
3. 针对每个回答给出改进建议和参考答案
4. 给出整体评估和总分${jobDescText ? '\n5. 结合岗位需求评估候选人的专业能力与岗位匹配度' : ''}

请严格按照以下JSON格式返回结果。注意：
1. 只返回 JSON 对象本身，不要添加任何解释性文字、markdown 代码块标记或注释
2. JSON 字符串中若包含双引号，必须进行转义
3. 确保 JSON 语法完整且合法
{
  "overallScore": 数字,
  "overallFeedback": "整体评价文字",
  "dimensions": {
    "communication": 数字,
    "professionalism": 数字,
    "logic": 数字,
    "confidence": 数字
  },
  "dimensionsFeedback": {
    "communication": "沟通表达评价",
    "professionalism": "专业能力评价",
    "logic": "逻辑思维评价",
    "confidence": "自信度评价"
  },
  "qaAnalysis": [
    {
      "question": "面试官的问题",
      "answer": "候选人的回答",
      "score": 数字,
      "feedback": "对该回答的评价",
      "suggestion": "改进建议和参考答案"
    }
  ],
  "strengths": ["亮点1", "亮点2"],
  "weaknesses": ["不足1", "不足2"],
  "suggestions": ["改进建议1", "改进建议2"]
}

维度说明：
- communication: 沟通表达能力（表达清晰度、语言组织能力）
- professionalism: 专业能力（岗位相关知识和经验）
- logic: 逻辑思维（回答的逻辑性、条理性）
- confidence: 自信度（回答的自信程度、气场）

评分标准：
- 90-100: 优秀
- 75-89: 良好
- 60-74: 合格
- 60以下: 需改进`;
}

// 调用大模型 API（OpenAI 兼容格式）
function callLlmApi(apiUrl, apiKey, model, messages, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(apiUrl);
    const requestData = JSON.stringify({
      model,
      messages,
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens ?? 131072,
      ...(options.responseFormat ? { response_format: options.responseFormat } : {})
    });

    const reqOptions = {
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname + url.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + apiKey,
        'Content-Length': Buffer.byteLength(requestData)
      },
      timeout: 55000
    };

    const req = https.request(reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode === 200) {
          try {
            const json = JSON.parse(data);
            const choice = json.choices && json.choices[0];
            const content = choice && choice.message && choice.message.content;

            if (!content) {
              reject(new Error('AI返回内容为空，可能超出长度限制'));
              return;
            }
            if (choice.finish_reason === 'length') {
              reject(new Error('AI回复被截断（超出max_tokens限制）'));
              return;
            }
            resolve(content);
          } catch (e) {
            reject(new Error('解析AI返回结果失败：' + e.message));
          }
        } else {
          let errMsg = 'API返回错误 (' + res.statusCode + ')';
          try {
            const json = JSON.parse(data);
            if (json.error && json.error.message) errMsg = json.error.message;
          } catch (e) {}
          reject(new Error(errMsg));
        }
      });
    });

    req.on('error', (err) => {
      reject(new Error('请求AI服务失败：' + err.message));
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('请求AI服务超时'));
    });

    req.write(requestData);
    req.end();
  });
}

// 执行 LLM 任务
async function executeLlmTask(type, params, llmConfig) {
  const cfg = getLlmConfig(llmConfig);
  let messages = [];
  let options = {};

  if (type === 'evaluate') {
    const { transcript, position, jobDescText } = params;
    messages = [
      { role: 'system', content: buildEvaluateSystemPrompt(position, jobDescText) },
      { role: 'user', content: '请评估以下面试记录：\n\n' + transcript }
    ];
    options = { responseFormat: { type: 'json_object' }, temperature: 0.7 };
  } else if (type === 'format') {
    const { transcript } = params;
    const systemPrompt = '你是一位专业的面试记录整理助手。你的任务是将录音转文字结果整理为规范的对话格式，每句话都需要明确归属为"面试官："或"候选人："。请保持原意，去除时间戳和说话人编号，仅输出整理后的对话内容，不要添加额外说明。';
    const userPrompt = `这是一段录音转文字结果，带时间范围，和说话人编号，说话人编号不一定准确，需要用逻辑辅助，文本内容为面试，需要将以下文本转换为面试官：候选人：的模式，每句话都需要有归属。接文本。

${transcript}`;
    messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ];
    options = { temperature: 0.3 };
  } else if (type === 'cleanJobDesc') {
    const { text } = params;
    if (!text) {
      throw new Error('缺少待整理的岗位需求文本');
    }
    const systemPrompt = '你是一位招聘需求整理助手。请从用户提供的 OCR 识别文本中提取招聘需求相关内容，去除无关内容（如页眉页脚、广告、水印、导航栏、公司简介、联系方式等无关信息），只保留岗位职责、任职要求、岗位福利等招聘需求文本。保持原文措辞，不要添加任何解释、总结或格式说明，直接输出整理后的招聘需求文本。';
    const userPrompt = `以下是一张岗位需求图片的 OCR 识别结果，请提取其中的招聘需求内容：\n\n${text}`;
    messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ];
    options = { temperature: 0.2 };
  } else if (type === 'generateInterviewQA') {
    const { jobDescText, selfDescText, position, count } = params;
    if (!jobDescText) {
      throw new Error('缺少岗位需求信息');
    }
    const countNum = Math.min(Math.max(parseInt(count) || 5, 1), 30);
    const positionSection = position ? `\n目标岗位：${position}` : '';
    const selfDescSection = selfDescText ? `\n\n候选人自身情况描述：\n${selfDescText}` : '';
    const systemPrompt = `你是一位资深的面试官和面试辅导专家。你将根据招聘岗位需求信息和候选人的自身情况描述，生成有针对性的面试问题与参考回答。${positionSection}${selfDescSection}

请基于以上信息，生成 ${countNum} 个面试问题与参考回答。要求：
1. 问题应覆盖专业技能、项目经验、综合素质等维度
2. 问题需结合岗位需求中的关键技能和职责
3. 如有候选人自身情况描述，问题应结合其背景进行个性化设计
4. 参考回答应详尽、专业，具有参考价值
5. 难度适中，由浅入深

请严格按照以下JSON格式返回结果。注意：
1. 只返回 JSON 对象本身，不要添加任何解释性文字、markdown 代码块标记或注释
2. JSON 字符串中若包含双引号，必须进行转义
3. 确保 JSON 语法完整且合法
{
  "questions": [
    {
      "question": "面试问题",
      "answer": "参考回答"
    }
  ]
}`;
    const userPrompt = `请根据以下岗位需求信息生成 ${countNum} 个面试问题与参考回答：\n\n${jobDescText}`;
    messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ];
    options = { responseFormat: { type: 'json_object' }, temperature: 0.7 };
  } else if (type === 'analyzeJobMatch') {
    const { jobDescText, selfDescText, position } = params;
    if (!jobDescText || !selfDescText) {
      throw new Error('缺少岗位需求或自身情况描述信息');
    }
    const positionSection = position ? `\n目标岗位：${position}` : '';
    const systemPrompt = `你是一位资深的职业规划顾问和招聘专家。请根据招聘岗位需求信息和候选人的自身情况描述，进行岗位匹配度分析。${positionSection}

请从以下维度综合评估：
1. 技能匹配度：候选人技能与岗位要求的契合程度
2. 经验匹配度：候选人工作经验与岗位要求的对应程度
3. 综合素质：教育背景、软技能等方面的匹配情况
4. 差距分析：候选人与岗位要求之间的主要差距

请严格按照以下JSON格式返回结果。注意：
1. 只返回 JSON 对象本身，不要添加任何解释性文字、markdown 代码块标记或注释
2. JSON 字符串中若包含双引号，必须进行转义
3. 确保 JSON 语法完整且合法
{
  "matchScore": 75,
  "matchLevel": "较高匹配",
  "overallAnalysis": "综合评价文本",
  "strengths": ["优势1", "优势2"],
  "gaps": ["差距1", "差距2"],
  "suggestions": ["建议1", "建议2"]
}

字段说明：
- matchScore: 0-100的整数，表示综合匹配度分数
- matchLevel: 匹配等级文字，如"高度匹配"（≥85）、"较高匹配"（70-84）、"中等匹配"（55-69）、"较低匹配"（40-54）、"低匹配"（<40）
- overallAnalysis: 100-200字的综合评价
- strengths: 候选人的优势列表（2-4条）
- gaps: 主要差距列表（2-4条）
- suggestions: 提升建议列表（2-4条）`;
    const userPrompt = `请分析以下岗位与候选人的匹配度：\n\n【招聘岗位需求】\n${jobDescText}\n\n【候选人自身情况】\n${selfDescText}`;
    messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ];
    options = { responseFormat: { type: 'json_object' }, temperature: 0.5 };
  } else {
    throw new Error('不支持的 LLM 任务类型：' + type);
  }

  return await callLlmApi(cfg.apiUrl, cfg.apiKey, cfg.model, messages, options);
}

// 直接调用大模型并返回结果（同步执行，不使用中间存储）
const callLlm = async (event) => {
  const { taskType, params, llmConfig = {} } = event;
  if (!taskType || !params) {
    return { success: false, errMsg: '缺少任务类型或参数' };
  }

  console.log('[callLlm] 开始执行:', taskType);

  try {
    const result = await executeLlmTask(taskType, params, llmConfig);
    console.log('[callLlm] 执行完成:', taskType);
    return { success: true, result };
  } catch (e) {
    console.error('[callLlm] 执行失败:', taskType, e);
    return { success: false, errMsg: e.message || 'LLM 调用失败' };
  }
};

// const getOpenId = require('./getOpenId/index');
// const getMiniProgramCode = require('./getMiniProgramCode/index');
// const createCollection = require('./createCollection/index');
// const selectRecord = require('./selectRecord/index');
// const updateRecord = require('./updateRecord/index');
// const fetchGoodsList = require('./fetchGoodsList/index');
// const genMpQrcode = require('./genMpQrcode/index');
// 云函数入口函数
exports.main = async (event, context) => {
  switch (event.type) {
    case "getOpenId":
      return await getOpenId();
    case "getMiniProgramCode":
      return await getMiniProgramCode();
    case "createCollection":
      return await createCollection();
    case "selectRecord":
      return await selectRecord();
    case "updateRecord":
      return await updateRecord(event);
    case "insertRecord":
      return await insertRecord(event);
    case "deleteRecord":
      return await deleteRecord(event);
    case "transcribeAudio":
      return await transcribeAudio(event);
    case "queryTranscriptionTask":
      return await queryTranscriptionTask(event);
    case "callLlm":
      return await callLlm(event);
    case "recogPrintedText":
      return await recogPrintedText(event);
    default:
      return { success: false, errMsg: '未知云函数类型：' + event.type };
  }
};
