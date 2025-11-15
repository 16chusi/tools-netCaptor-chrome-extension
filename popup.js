// Popup Script
let currentTab = null;

// 从API自动发现WS端口
async function discoverWSPort() {
  try {
    // 获取配置的代理端口，默认8080
    const stored = await chrome.storage.local.get(['proxyPort']);
    const proxyPort = stored.proxyPort || 8888;
    
    const response = await fetch(`http://localhost:${proxyPort}/api/ws-port`);
    if (response.ok) {
      const data = await response.json();
      return data.wsPort;
    }
  } catch (error) {
    console.log('无法自动发现WS端口:', error.message);
  }
  return null;
}

async function loadDeviceInfo() {
  if (!currentTab || !currentTab.id) return;
  
  try {
    const result = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: () => {
        const ua = navigator.userAgent;
        const isMobile = /iPhone|iPad|iPod|Android|Mobile/i.test(ua);
        const isTablet = /iPad|Android.*Tablet/i.test(ua);
        
        let deviceType = '🖥️ 桌面设备';
        if (isTablet) {
          deviceType = '📱 平板设备';
        } else if (isMobile) {
          deviceType = '📱 移动设备';
        }
        
        return {
          userAgent: ua,
          deviceType: deviceType,
          viewport: `${window.innerWidth} × ${window.innerHeight}`
        };
      }
    });
    
    if (result && result[0] && result[0].result) {
      const info = result[0].result;
      document.getElementById('userAgent').textContent = info.userAgent;
      document.getElementById('deviceType').textContent = info.deviceType;
      document.getElementById('viewport').textContent = info.viewport;
    }
  } catch (error) {
    console.error('获取设备信息失败:', error);
    document.getElementById('userAgent').textContent = '无法获取（请刷新页面）';
    document.getElementById('deviceType').textContent = '-';
    document.getElementById('viewport').textContent = '-';
  }
}

async function init() {
  console.log('[Popup] 初始化开始...');
  
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;
  console.log('[Popup] 当前标签页:', tab);
  
  document.getElementById('pageUrl').textContent = tab.url || '-';
  document.getElementById('pageTitle').textContent = tab.title || '-';
  
  // 加载设备信息
  await loadDeviceInfo();
  
  // 尝试自动发现端口
  const discoveredPort = await discoverWSPort();
  console.log('[Popup] 发现的端口:', discoveredPort);
  
  // 加载保存的端口和等待模式
  const stored = await chrome.storage.local.get(['wsPort', 'waitMode', 'proxyPort', 'selectorType']);
  
  // 加载代理端口配置
  if (stored.proxyPort) {
    document.getElementById('proxyPortInput').value = stored.proxyPort;
  } else {
    document.getElementById('proxyPortInput').value = 8888; // 默认值
  }
  
  if (stored.waitMode) {
    document.getElementById('waitMode').value = stored.waitMode;
  }
  
  if (stored.selectorType) {
    document.getElementById('selectorType').value = stored.selectorType;
  }
  
  // 更新状态
  console.log('[Popup] 开始更新状态...');
  updateStatus();
  
  // 定期更新状态（每2秒）
  setInterval(updateStatus, 2000);
  
  // 连接/断开按钮
  document.getElementById('connectionBtn').addEventListener('click', async () => {
    const status = await chrome.runtime.sendMessage({ type: 'get_status' });
    
    if (status.connected) {
      // 当前已连接，执行断开
      try {
        await chrome.runtime.sendMessage({ type: 'disconnect' });
        await updateStatus();
      } catch (e) {
        console.error('断开失败:', e);
      }
    } else {
      // 当前未连接，执行连接
      const port = await discoverWSPort();
      if (port) {
        try {
          await chrome.runtime.sendMessage({ type: 'connect', port });
          await new Promise(resolve => setTimeout(resolve, 500));
          await updateStatus();
        } catch (e) {
          alert('连接失败: ' + e.message);
        }
      } else {
        alert('无法获取WebSocket端口，请确保NetCaptor应用已启动');
      }
    }
  });
  
  // 刷新设备信息按钮
  document.getElementById('refreshInfoBtn').addEventListener('click', async () => {
    await loadDeviceInfo();
  });
  
  // 代理端口失去焦点时自动保存
  document.getElementById('proxyPortInput').addEventListener('blur', async (e) => {
    const port = parseInt(e.target.value);
    if (!port || port < 1024 || port > 65535) {
      console.log('[Popup] 无效端口，使用默认值8888');
      e.target.value = 8888;
      await chrome.storage.local.set({ proxyPort: 8888 });
      return;
    }
    
    await chrome.storage.local.set({ proxyPort: port });
    console.log('[Popup] 代理端口已保存:', port);
    
    // 保存后尝试重新发现并连接
    const wsPort = await discoverWSPort();
    if (wsPort) {
      try {
        await chrome.runtime.sendMessage({ type: 'connect', port: wsPort });
        await new Promise(resolve => setTimeout(resolve, 500));
        await updateStatus();
      } catch (e) {
        console.log('[Popup] 重新连接失败:', e);
      }
    }
  });
  
  // 选择元素按钮
  document.getElementById('selectElementBtn').addEventListener('click', async () => {
    try {
      await chrome.tabs.sendMessage(currentTab.id, {
        action: 'toggle_select_mode',
        enabled: true
      });
      window.close();
    } catch (error) {
      console.error('启动选择模式失败:', error);
      alert('启动选择模式失败,请刷新页面后重试');
    }
  });
  
  // 等待模式切换
  document.getElementById('waitMode').addEventListener('change', async (e) => {
    const mode = e.target.value;
    await chrome.storage.local.set({ waitMode: mode });
  });
  
  // 选择器类型切换
  document.getElementById('selectorType').addEventListener('change', async (e) => {
    const type = e.target.value;
    await chrome.storage.local.set({ selectorType: type });
    console.log('[Popup] 选择器类型已保存:', type);
  });
}

let reconnectTimer = null;
let reconnectCountdown = 0;

async function updateStatus() {
  try {
    console.log('[Popup] 开始获取状态...');
    const response = await chrome.runtime.sendMessage({ type: 'get_status' });
    console.log('[Popup] 状态响应:', response);
    
    const statusDot = document.getElementById('statusDot');
    const statusText = document.getElementById('statusText');
    const connectionBtn = document.getElementById('connectionBtn');
    const reconnectTimerEl = document.getElementById('reconnectTimer');
    
    if (response && response.connected) {
      console.log('[Popup] 显示已连接状态');
      statusDot.classList.add('connected');
      statusText.textContent = `已连接 (${response.wsPort})`;
      connectionBtn.textContent = '断开';
      connectionBtn.className = 'btn btn-disconnect';
      
      // 清除重连定时器
      if (reconnectTimer) {
        clearInterval(reconnectTimer);
        reconnectTimer = null;
      }
    } else {
    statusDot.classList.remove('connected');
    statusText.textContent = '未连接';
    connectionBtn.textContent = '连接';
    connectionBtn.className = 'btn btn-primary';
    
    // 启动自动重连倒计时
    if (!reconnectTimer) {
      reconnectCountdown = 20;
      
      reconnectTimer = setInterval(async () => {
        reconnectCountdown--;
        if (reconnectCountdown > 0) {
          connectionBtn.textContent = `${reconnectCountdown}s`;
        } else {
          connectionBtn.textContent = '连接中...';
          // 尝试重连
          const port = await discoverWSPort();
          if (port) {
            try {
              await chrome.runtime.sendMessage({ type: 'connect', port });
              await new Promise(resolve => setTimeout(resolve, 500));
              await updateStatus();
            } catch (e) {
              console.log('自动重连失败:', e);
              // 重置倒计时继续尝试
              reconnectCountdown = 20;
              connectionBtn.textContent = '连接';
            }
          } else {
            // 重置倒计时继续尝试
            reconnectCountdown = 20;
            connectionBtn.textContent = '连接';
          }
        }
      }, 1000);
    }
  }
  } catch (error) {
    console.error('[Popup] 更新状态失败:', error);
  }
}

document.addEventListener('DOMContentLoaded', init);
