// Popup Script
let currentTab = null;

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;
  
  document.getElementById('pageUrl').textContent = tab.url || '-';
  document.getElementById('pageTitle').textContent = tab.title || '-';
  
  // 加载保存的端口、设备模式和等待模式
  const stored = await chrome.storage.local.get(['wsPort', 'deviceMode', 'waitMode']);
  if (stored.wsPort) {
    document.getElementById('portInput').value = stored.wsPort;
  }
  if (stored.deviceMode) {
    document.getElementById('deviceMode').value = stored.deviceMode;
  }
  if (stored.waitMode) {
    document.getElementById('waitMode').value = stored.waitMode;
  }
  
  // 更新状态
  updateStatus();
  
  // 连接按钮
  document.getElementById('connectBtn').addEventListener('click', async () => {
    const port = parseInt(document.getElementById('portInput').value);
    if (!port || port < 1 || port > 65535) {
      alert('请输入有效端口 (1-65535)');
      return;
    }
    
    await chrome.storage.local.set({ wsPort: port });
    
    try {
      await chrome.runtime.sendMessage({ type: 'connect', port });
      await new Promise(resolve => setTimeout(resolve, 500));
      await updateStatus();
      
      const status = await chrome.runtime.sendMessage({ type: 'get_status' });
      if (!status.connected) {
        alert('连接失败,请检查端口是否正确');
      }
    } catch (e) {
      alert('连接失败: ' + e.message);
    }
  });
  
  // 断开按钮
  document.getElementById('disconnectBtn').addEventListener('click', async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'disconnect' });
      await updateStatus();
    } catch (e) {
      console.error('断开失败:', e);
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
  
  // 设备模式切换
  document.getElementById('deviceMode').addEventListener('change', async (e) => {
    const mode = e.target.value;
    await chrome.storage.local.set({ deviceMode: mode });
    await chrome.runtime.sendMessage({ type: 'set_device_mode', mode });
  });
  
  // 测试 User-Agent
  document.getElementById('testUABtn').addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const result = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => navigator.userAgent
      });
      const ua = result[0].result;
      const isMobile = ua.includes('iPhone') || ua.includes('Android') || ua.includes('Mobile');
      alert('当前 User-Agent:\n\n' + ua + '\n\n设备类型: ' + (isMobile ? '📱 移动端' : '🖥️ PC端'));
    } catch (e) {
      alert('获取 User-Agent 失败: ' + e.message);
    }
  });
}

async function updateStatus() {
  const response = await chrome.runtime.sendMessage({ type: 'get_status' });
  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  const connectBtn = document.getElementById('connectBtn');
  const disconnectBtn = document.getElementById('disconnectBtn');
  
  if (response.connected) {
    statusDot.classList.add('connected');
    statusText.textContent = `已连接 (${response.wsPort})`;
    connectBtn.style.display = 'none';
    disconnectBtn.style.display = 'block';
  } else {
    statusDot.classList.remove('connected');
    statusText.textContent = '未连接';
    connectBtn.style.display = 'block';
    disconnectBtn.style.display = 'none';
  }
}

document.addEventListener('DOMContentLoaded', init);
