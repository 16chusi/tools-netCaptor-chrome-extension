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
      chrome.tabs.create({ url: message.data.url });
      break;
  }
}

async function executeAction(data, action) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.tabs.sendMessage(tab.id, { action, ...data });
    sendToWailsApp({ type: 'action_result', action, success: true });
  } catch (error) {
    sendToWailsApp({ type: 'action_result', action, success: false, error: error.message });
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
