// Background Service Worker
let wsConnection = null;
let isConnected = false;
let wsPort = null;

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
  }
}

async function executeAction(data, action) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.tabs.sendMessage(tab.id, { action, ...data });
    sendToWailsApp({ type: 'action_result', data: { action, success: true } });
  } catch (error) {
    sendToWailsApp({ type: 'action_result', data: { action, success: false, error: error.message } });
  }
}

async function executeNavigate(data) {
  try {
    console.log('[NetCaptor] 执行导航:', data.url);
    const tab = await chrome.tabs.create({ url: data.url, active: true });
    
    let responded = false;
    
    // 等待页面加载完成并注入 content script
    chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
      if (tabId === tab.id && info.status === 'complete' && !responded) {
        chrome.tabs.onUpdated.removeListener(listener);
        console.log('[NetCaptor] 导航完成，等待 content script 加载...');
        
        // 等待一下确保 content script 已加载
        setTimeout(() => {
          responded = true;
          console.log('[NetCaptor] 导航完成:', data.url);
          sendToWailsApp({ type: 'action_result', data: { action: 'navigate', success: true } });
        }, 500);
      }
    });
    
    // 超时保护
    setTimeout(() => {
      if (!responded) {
        responded = true;
        sendToWailsApp({ type: 'action_result', data: { action: 'navigate', success: true } });
      }
    }, 15000);
  } catch (error) {
    console.error('[NetCaptor] 导航失败:', error);
    sendToWailsApp({ type: 'action_result', data: { action: 'navigate', success: false, error: error.message } });
  }
}

function executeWait(data) {
  const duration = data.duration || 1000;
  setTimeout(() => {
    sendToWailsApp({ type: 'action_result', data: { action: 'wait', success: true } });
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
      sendToWailsApp({ 
        type: 'action_result', 
        data: { 
          action: 'extract', 
          success: response.success, 
          value: response.value 
        } 
      });
      return;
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
      error: lastError.message 
    } 
  });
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
    if (wsConnection) {
      try {
        wsConnection.close();
      } catch (e) {}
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
  console.log('[NetCaptor] 插件已安装');
  const stored = await chrome.storage.local.get(['wsPort']);
  if (stored.wsPort) {
    connectToWailsApp(stored.wsPort);
  }
});

// 启动时尝试连接
(async () => {
  const stored = await chrome.storage.local.get(['wsPort']);
  if (stored.wsPort) {
    connectToWailsApp(stored.wsPort);
  }
})();
