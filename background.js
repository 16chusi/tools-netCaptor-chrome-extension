// Background Service Worker
let wsConnection = null;
let isConnected = false;
let wsPort = null;
let interceptRules = new Map(); // 存储拦截规则: ruleId -> {urlPattern, action, ...}
let nextRuleId = 1;
let currentDebuggerTabId = null;
let reconnectTimer = null;



async function connectToWailsApp(port) {
  // 关闭旧连接
  if (wsConnection) {
    try {
      wsConnection.close();
    } catch (e) {}
    wsConnection = null;
  }
  
  // 从存储获取端口或使用传入的端口
  if (!port) {
    const stored = await chrome.storage.local.get(['wsPort']);
    port = stored.wsPort;
  }
  
  if (!port) {
    console.log('[NetCaptor] 未设置 WebSocket 端口');
    return Promise.reject(new Error('未设置端口'));
  }
  
  wsPort = port;
  const WS_URL = `ws://localhost:${wsPort}/ws`;
  console.log('[NetCaptor] 连接到:', WS_URL);
  
  return new Promise((resolve, reject) => {
    try {
      wsConnection = new WebSocket(WS_URL);
    
      wsConnection.onopen = () => {
        console.log('[NetCaptor] 已连接');
        isConnected = true;
        sendToWailsApp({ type: 'connection', status: 'connected' });
        resolve(true);
      };
    
    wsConnection.onmessage = (event) => {
      const message = JSON.parse(event.data);
      console.log('[NetCaptor Background] 📨 收到WebSocket消息:', message.type);
      handleWailsMessage(message);
    };
    
      wsConnection.onerror = (error) => {
        console.error('[NetCaptor] WebSocket 错误:', error);
        isConnected = false;
        reject(error);
      };
      
      wsConnection.onclose = () => {
        console.log('[NetCaptor] 断开连接');
        isConnected = false;
        
        // 启动自动重连（20秒后）
        if (!reconnectTimer) {
          console.log('[NetCaptor] 将在20秒后自动重连...');
          reconnectTimer = setTimeout(async () => {
            reconnectTimer = null;
            console.log('[NetCaptor] 尝试自动重连...');
            const port = await discoverWSPort();
            if (port) {
              connectToWailsApp(port);
            }
          }, 20000);
        }
      };
    } catch (error) {
      console.error('[NetCaptor] 连接失败:', error);
      reject(error);
    }
  });
}

function sendToWailsApp(message) {
  if (wsConnection?.readyState === WebSocket.OPEN) {
    wsConnection.send(JSON.stringify(message));
    return true;
  }
  return false;
}

function handleWailsMessage(message) {
  console.log('[NetCaptor] 收到消息:', message);
  
  switch (message.type) {
    case 'click_element':
      executeAction(message.data, 'click_element');
      break;
    case 'input_text':
      executeAction(message.data, 'input_text');
      break;
    case 'extract_data':
      executeExtractData(message.data);
      break;
    case 'navigate':
      executeNavigate(message.data);
      break;
    case 'wait':
      executeWait(message.data);
      break;
    case 'scroll_page':
      executeAction(message.data, 'scroll_page');
      break;
    case 'screenshot':
      executeScreenshot(message.data);
      break;
    case 'get_page_info':
      executeGetPageInfo(message.data);
      break;
    case 'get_page_dom':
      executeGetPageDOM(message.data);
      break;
    case 'setup_intercept':
      executeSetupIntercept(message.data);
      break;
    case 'remove_intercept':
      executeRemoveIntercept(message.data);
      break;
  }
}

async function executeAction(data, action) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const response = await chrome.tabs.sendMessage(tab.id, { action, ...data });
    sendToWailsApp({ type: 'action_result', data: { action, success: true } });
  } catch (error) {
    sendToWailsApp({ type: 'action_result', data: { action, success: false, error: error.message } });
  }
}

async function executeNavigate(data) {
  try {
    // 检查是否为 chrome:// URL
    if (data.url.startsWith('chrome://') || data.url.startsWith('chrome-extension://')) {
      throw new Error('Cannot access a chrome:// URL');
    }
    
    console.log('[NetCaptor] ========== 开始执行导航 ==========');
    console.log('[NetCaptor] URL:', data.url);
    console.log('[NetCaptor] 打开方式:', data.openMode);
    console.log('[NetCaptor] 设备模式:', data.deviceMode || 'desktop');
    
    const openMode = data.openMode || 'current';
    const deviceMode = data.deviceMode || 'desktop';
    let tab;
    
    if (openMode === 'new') {
      // 新窗口：先创建空白页，设置User-Agent后再导航
      console.log('[NetCaptor] 模式：新窗口');
      tab = await chrome.tabs.create({ url: 'about:blank', active: true });
      console.log('[NetCaptor] 新标签页已创建，tabId:', tab.id);
    } else {
      // 当前窗口
      console.log('[NetCaptor] 模式：当前窗口');
      const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (currentTab && !currentTab.url.startsWith('chrome://') && !currentTab.url.startsWith('chrome-extension://')) {
        tab = currentTab;
        console.log('[NetCaptor] 使用当前标签页，tabId:', tab.id);
      } else {
        console.log('[NetCaptor] 当前标签页不可用，创建新标签页');
        tab = await chrome.tabs.create({ url: 'about:blank', active: true });
        console.log('[NetCaptor] 新标签页已创建，tabId:', tab.id);
      }
    }
    
    // 根据设备模式设置User-Agent
    const userAgents = {
      desktop: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      mobile: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      tablet: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
    };
    
    const userAgent = userAgents[deviceMode] || userAgents.desktop;
    
    try {
      await chrome.debugger.attach({ tabId: tab.id }, '1.3');
      await chrome.debugger.sendCommand({ tabId: tab.id }, 'Emulation.clearDeviceMetricsOverride');
      
      // 如果是移动或平板模式，设置设备尺寸
      if (deviceMode === 'mobile') {
        await chrome.debugger.sendCommand({ tabId: tab.id }, 'Emulation.setDeviceMetricsOverride', {
          width: 375,
          height: 812,
          deviceScaleFactor: 3,
          mobile: true
        });
      } else if (deviceMode === 'tablet') {
        await chrome.debugger.sendCommand({ tabId: tab.id }, 'Emulation.setDeviceMetricsOverride', {
          width: 768,
          height: 1024,
          deviceScaleFactor: 2,
          mobile: true
        });
      }
      
      await chrome.debugger.sendCommand({ tabId: tab.id }, 'Emulation.setUserAgentOverride', {
        userAgent: userAgent
      });
      console.log('[NetCaptor] ✅ 已设置', deviceMode, 'User-Agent');
    } catch (e) {
      console.error('[NetCaptor] ❌ 设置User-Agent失败:', e.message);
    }
    
    // 导航到目标URL
    await chrome.tabs.update(tab.id, { url: data.url });
    
    let responded = false;
    
    // 等待页面加载完成并注入 content script
    chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
      if (tabId === tab.id && info.status === 'complete' && !responded) {
        chrome.tabs.onUpdated.removeListener(listener);
        console.log('[NetCaptor] 导航完成，等待 content script 加载...');
        
        // 分离debugger
        chrome.debugger.detach({ tabId: tab.id }).catch(e => {
          console.log('[NetCaptor] debugger已分离或未连接');
        });
        
        // 等待一下确保 content script 已加载
        setTimeout(() => {
          responded = true;
          console.log('[NetCaptor] 导航完成:', data.url);
          sendToWailsApp({ 
            type: 'action_result', 
            data: { 
              action: 'navigate', 
              success: true,
              requestId: data.requestId // 传递请求ID
            } 
          });
        }, 500);
      }
    });
    
    // 超时保护
    setTimeout(() => {
      if (!responded) {
        responded = true;
        sendToWailsApp({ 
          type: 'action_result', 
          data: { 
            action: 'navigate', 
            success: true,
            requestId: data.requestId // 传递请求ID
          } 
        });
      }
    }, 15000);
  } catch (error) {
    console.error('[NetCaptor] 导航失败:', error);
    sendToWailsApp({ 
      type: 'action_result', 
      data: { 
        action: 'navigate', 
        success: false, 
        error: error.message,
        requestId: data.requestId // 传递请求ID
      } 
    });
  }
}

function executeWait(data) {
  const duration = data.duration || 1000;
  setTimeout(() => {
    sendToWailsApp({ 
      type: 'action_result', 
      data: { 
        action: 'wait', 
        success: true,
        requestId: data.requestId // 传递请求ID
      } 
    });
  }, duration);
}

async function executeExtractData(data) {
  const maxRetries = 3;
  let lastError;
  
  for (let i = 0; i < maxRetries; i++) {
    try {
      console.log(`[NetCaptor] 执行数据提取 (第 ${i + 1} 次尝试):`, data);
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      
      // 等待一下确保 content script 已加载
      if (i > 0) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      
      const response = await chrome.tabs.sendMessage(tab.id, { action: 'extract_data', ...data });
      console.log('[NetCaptor] 提取响应:', response);
      
      // 只添加必要的 undefined 检查
      if (response) {
        console.log('[NetCaptor] 数据提取响应详情:', response);
        sendToWailsApp({ 
          type: 'action_result', 
          data: { 
            action: 'extract', 
            success: response.success, 
            value: response.value,
            error: response.error || (response.success ? null : '数据提取失败，可能是选择器未找到元素')
          } 
        });
        return;
      } else {
        throw new Error('Content script 没有响应');
      }
    } catch (error) {
      console.error(`[NetCaptor] 提取失败 (第 ${i + 1} 次):`, error.message);
      lastError = error;
      if (i < maxRetries - 1) {
        console.log('[NetCaptor] 将重试...');
      }
    }
  }
  
  // 所有重试失败
  console.error('[NetCaptor] 所有重试失败');
  sendToWailsApp({ 
    type: 'action_result', 
    data: { 
      action: 'extract', 
      success: false, 
      error: lastError ? lastError.message : '数据提取失败'
    } 
  });
}



// 执行截图
async function executeScreenshot(data) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    // 确保调试器已连接
    try {
      await chrome.debugger.attach({ tabId: tab.id }, '1.3');
    } catch (e) {
      // 可能已经连接了，忽略错误
    }
    
    let result;
    
    if (data.format === 'pdf') {
      // PDF 打印
      result = await chrome.debugger.sendCommand({ tabId: tab.id }, 'Page.printToPDF', {
        landscape: false,
        displayHeaderFooter: false,
        printBackground: true,
        preferCSSPageSize: true
      });
    } else {
      // 截图
      const captureParams = {
        format: data.format || 'png',
        quality: data.format === 'jpeg' ? (data.quality || 80) : undefined,
        captureBeyondViewport: data.captureType === 'fullpage'
      };
      
      if (data.captureType === 'element' && data.selector) {
        // 元素截图需要先获取元素位置
        const elementInfo = await chrome.tabs.sendMessage(tab.id, {
          action: 'get_element_bounds',
          selector: data.selector
        });
        
        if (elementInfo && elementInfo.success) {
          captureParams.clip = {
            x: elementInfo.bounds.x,
            y: elementInfo.bounds.y,
            width: elementInfo.bounds.width,
            height: elementInfo.bounds.height,
            scale: 1
          };
        }
      }
      
      result = await chrome.debugger.sendCommand({ tabId: tab.id }, 'Page.captureScreenshot', captureParams);
    }
    
    if (result && result.data) {
      // 将base64数据发送给Go后端保存
      sendToWailsApp({
        type: 'screenshot',
        data: {
          success: true,
          imageData: result.data,
          savePath: data.savePath,
          format: data.format
        }
      });
    } else {
      throw new Error('截图失败：未获取到数据');
    }
    
  } catch (error) {
    console.error('[NetCaptor] 截图失败:', error);
    sendToWailsApp({
      type: 'screenshot',
      data: {
        success: false,
        error: error.message
      }
    });
  }
}

// 获取页面信息
async function executeGetPageInfo(data) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    let result = {};
    
    if (data.info === 'title') {
      result.title = tab.title || 'unknown_title';
    } else if (data.info === 'url') {
      result.url = tab.url || 'unknown_url';
    }
    
    sendToWailsApp({
      type: 'get_page_info',
      data: {
        success: true,
        ...result
      }
    });
    
  } catch (error) {
    console.error('[NetCaptor] 获取页面信息失败:', error);
    sendToWailsApp({
      type: 'get_page_info',
      data: {
        success: false,
        error: error.message
      }
    });
  }
}

// 获取页面DOM
async function executeGetPageDOM(data) {
  console.log('[NetCaptor Background] 🔍 执行获取页面DOM，类型:', data.contentType || 'text');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    console.log('[NetCaptor Background] 📤 向content script发送get_page_dom消息...');
    const response = await chrome.tabs.sendMessage(tab.id, { 
      action: 'get_page_dom',
      contentType: data.contentType || 'text'
    });
    
    console.log('[NetCaptor Background] 📨 收到content script响应:', response?.success, '内容大小:', response?.contentSize);
    
    sendToWailsApp({
      type: 'get_page_dom',
      data: {
        success: response?.success || false,
        html: response?.html || '',
        contentType: response?.contentType || 'text',
        contentSize: response?.contentSize || 0,
        url: response?.url || '',
        title: response?.title || '',
        error: response?.error
      }
    });
    
    console.log('[NetCaptor Background] ✅ DOM响应已发送给Wails');
  } catch (error) {
    console.error('[NetCaptor Background] ❌ 获取页面DOM失败:', error);
    sendToWailsApp({
      type: 'get_page_dom',
      data: {
        success: false,
        error: error.message
      }
    });
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'element_clicked') {
    sendToWailsApp({
      type: 'element_clicked',
      data: {
        selector: message.selector,
        text: message.text,
        url: sender.tab.url,
        tabId: sender.tab.id
      }
    });
  } else if (message.type === 'connect') {
    connectToWailsApp(message.port)
      .then(() => {
        sendResponse({ success: true, connected: true });
      })
      .catch((error) => {
        sendResponse({ success: false, error: error.message });
      });
    return true;
  } else if (message.type === 'disconnect') {
    // 清除自动重连定时器
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    // 关闭WebSocket连接
    if (wsConnection) {
      wsConnection.close();
      wsConnection = null;
    }
    isConnected = false;
    sendResponse({ success: true });
    return true;
  } else if (message.type === 'get_status') {
    sendResponse({ connected: isConnected, wsPort });
    return true;
  }
  sendResponse({ received: true });
  return true;
});

chrome.runtime.onInstalled.addListener(async () => {
  console.log('[NetCaptor] 插件已安装/更新');
  
  // 清理所有标签页的设备模拟
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.url.startsWith('chrome://') && !tab.url.startsWith('chrome-extension://')) {
        try {
          await chrome.debugger.detach({ tabId: tab.id });
        } catch (e) {
          // 忽略未连接的错误
        }
      }
    }
    console.log('[NetCaptor] 已清理所有标签页的debugger连接');
  } catch (e) {
    console.log('[NetCaptor] 清理debugger失败:', e.message);
  }
  
  // 优先尝试自动发现端口
  let port = await discoverWSPort();
  console.log('[NetCaptor] onInstalled - 自动发现端口:', port);
  
  // 如果自动发现失败，使用存储的端口
  if (!port) {
    const stored = await chrome.storage.local.get(['wsPort']);
    port = stored.wsPort;
    console.log('[NetCaptor] onInstalled - 使用存储的端口:', port);
  }
  
  if (port) {
    console.log('[NetCaptor] onInstalled - 尝试连接到端口:', port);
    connectToWailsApp(port);
  }
});

// 监听调试器分离事件
chrome.debugger.onDetach.addListener((source, reason) => {
  if (source.tabId === currentDebuggerTabId) {
    console.log('[NetCaptor] 调试器已分离:', reason);
    currentDebuggerTabId = null;
  }
});

// 设置请求拦截
async function executeSetupIntercept(data) {
  try {
    const ruleId = nextRuleId++;
    const { urlPattern, action, mockResponse, redirectUrl, statusCode, saveDirectory } = data;
    
    console.log('[NetCaptor] 设置拦截规则:', { ruleId, urlPattern, action });
    
    // 保存规则信息
    interceptRules.set(ruleId, { urlPattern, action, mockResponse, redirectUrl, statusCode, saveDirectory });
    
    let rule;
    if (action === 'block') {
      // 阻断请求
      rule = {
        id: ruleId,
        priority: 1,
        action: { type: 'block' },
        condition: {
          urlFilter: urlPattern,
          resourceTypes: ['xmlhttprequest', 'main_frame', 'sub_frame']
        }
      };
    } else if (action === 'redirect' && redirectUrl) {
      // 重定向
      rule = {
        id: ruleId,
        priority: 1,
        action: { type: 'redirect', redirect: { url: redirectUrl } },
        condition: {
          urlFilter: urlPattern,
          resourceTypes: ['xmlhttprequest', 'main_frame', 'sub_frame']
        }
      };
    } else if (action === 'mock' && mockResponse) {
      // Mock响应 - 使用data URL
      const dataUrl = `data:application/json;charset=utf-8,${encodeURIComponent(mockResponse)}`;
      rule = {
        id: ruleId,
        priority: 1,
        action: { type: 'redirect', redirect: { url: dataUrl } },
        condition: {
          urlFilter: urlPattern,
          resourceTypes: ['xmlhttprequest']
        }
      };
    } else if (action === 'download' && saveDirectory) {
      // 下载 - 使用webRequest监听
      setupDownloadIntercept(ruleId, urlPattern, saveDirectory);
    }
    
    if (rule) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        addRules: [rule]
      });
      console.log('[NetCaptor] 拦截规则已设置:', ruleId);
    }
    
    sendToWailsApp({ 
      type: 'action_result', 
      data: { action: 'setup_intercept', success: true, ruleId } 
    });
  } catch (error) {
    console.error('[NetCaptor] 设置拦截失败:', error);
    sendToWailsApp({ 
      type: 'action_result', 
      data: { action: 'setup_intercept', success: false, error: error.message } 
    });
  }
}

// 设置下载拦截
function setupDownloadIntercept(ruleId, urlPattern, saveDirectory) {
  const listener = (details) => {
    const url = details.url;
    // 简单的通配符匹配
    const pattern = urlPattern.replace(/\*/g, '.*');
    const regex = new RegExp(pattern);
    
    if (regex.test(url)) {
      console.log('[NetCaptor] 拦截到下载请求:', url);
      
      // 提取文件名
      let filename = url.split('/').pop().split('?')[0] || 'download';
      
      // 使用Chrome下载 API
      chrome.downloads.download({
        url: url,
        filename: filename,
        saveAs: false
      }, (downloadId) => {
        if (chrome.runtime.lastError) {
          console.error('[NetCaptor] 下载失败:', chrome.runtime.lastError);
        } else {
          console.log('[NetCaptor] 下载开始:', downloadId, filename);
        }
      });
    }
  };
  
  // 保存listener以便后续移除
  interceptRules.get(ruleId).listener = listener;
  
  chrome.webRequest.onBeforeRequest.addListener(
    listener,
    { urls: ['<all_urls>'] },
    ['blocking']
  );
}

// 移除请求拦截
async function executeRemoveIntercept(data) {
  try {
    const { ruleId } = data;
    console.log('[NetCaptor] 移除拦截规则:', ruleId);
    
    if (interceptRules.has(ruleId)) {
      const rule = interceptRules.get(ruleId);
      
      // 如果有webRequest listener，移除它
      if (rule.listener) {
        chrome.webRequest.onBeforeRequest.removeListener(rule.listener);
      }
      
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [ruleId]
      });
      interceptRules.delete(ruleId);
      console.log('[NetCaptor] 拦截规则已移除:', ruleId);
    }
    
    sendToWailsApp({ 
      type: 'action_result', 
      data: { action: 'remove_intercept', success: true } 
    });
  } catch (error) {
    console.error('[NetCaptor] 移除拦截失败:', error);
    sendToWailsApp({ 
      type: 'action_result', 
      data: { action: 'remove_intercept', success: false, error: error.message } 
    });
  }
}

// 从API获取WS端口
async function discoverWSPort() {
  try {
    // 获取配置的代理端口，默认8080
    const stored = await chrome.storage.local.get(['proxyPort']);
    const proxyPort = stored.proxyPort || 8080;
    
    const response = await fetch(`http://localhost:${proxyPort}/api/ws-port`);
    if (response.ok) {
      const data = await response.json();
      console.log('[NetCaptor] 自动发现WS端口:', data.wsPort);
      return data.wsPort;
    }
  } catch (error) {
    console.log('[NetCaptor] 无法自动发现WS端口:', error.message);
  }
  return null;
}

// 启动时尝试连接
(async () => {
  console.log('[NetCaptor] 扩展启动，开始自动连接流程...');
  
  // 清除所有动态规则（可能包含User-Agent修改规则）
  try {
    const rules = await chrome.declarativeNetRequest.getDynamicRules();
    const ruleIds = rules.map(rule => rule.id);
    if (ruleIds.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: ruleIds
      });
      console.log('[NetCaptor] 已清除', ruleIds.length, '条动态规则');
    }
  } catch (e) {
    console.log('[NetCaptor] 清除动态规则失败:', e.message);
  }
  
  // 优先尝试自动发现端口
  let port = await discoverWSPort();
  console.log('[NetCaptor] 自动发现结果:', port);
  
  // 如果自动发现失败，使用存储的端口
  if (!port) {
    const stored = await chrome.storage.local.get(['wsPort']);
    port = stored.wsPort;
    console.log('[NetCaptor] 使用存储的端口:', port);
  }
  
  if (port) {
    console.log('[NetCaptor] 尝试连接到端口:', port);
    connectToWailsApp(port);
  } else {
    console.log('[NetCaptor] 未找到WS端口，等待手动连接');
  }
})();
