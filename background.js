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
    case 'navigate':
      executeNavigate(message.data);
      break;
    case 'wait':
      executeWait(message.data);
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
    
    // 等待页面加载完成
    chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
      if (tabId === tab.id && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        console.log('[NetCaptor] 导航完成:', data.url);
        sendToWailsApp({ type: 'action_result', data: { action: 'navigate', success: true } });
      }
    });
    
    // 超时保护
    setTimeout(() => {
      sendToWailsApp({ type: 'action_result', data: { action: 'navigate', success: true } });
    }, 10000);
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
