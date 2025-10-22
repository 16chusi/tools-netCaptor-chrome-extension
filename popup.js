// Popup Script
let currentTab = null;

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;
  
  document.getElementById('pageUrl').textContent = tab.url || '-';
  document.getElementById('pageTitle').textContent = tab.title || '-';
  
  // 加载保存的端口
  const stored = await chrome.storage.local.get(['wsPort']);
  if (stored.wsPort) {
    document.getElementById('portInput').value = stored.wsPort;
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
    
    // 保存端口
    await chrome.storage.local.set({ wsPort: port });
    
    // 发起连接
    try {
      const response = await chrome.runtime.sendMessage({ type: 'connect', port });
      // 等待一下让连接建立
      await new Promise(resolve => setTimeout(resolve, 500));
      await updateStatus();
      
      const status = await chrome.runtime.sendMessage({ type: 'get_status' });
      if (status.connected) {
        alert('连接成功!');
      } else {
        alert('连接失败,请检查端口是否正确');
      }
    } catch (e) {
      alert('连接失败: ' + e.message);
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
}

async function updateStatus() {
  const response = await chrome.runtime.sendMessage({ type: 'get_status' });
  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  
  if (response.connected) {
    statusDot.classList.add('connected');
    statusText.textContent = `已连接 (${response.wsPort})`;
  } else {
    statusDot.classList.remove('connected');
    statusText.textContent = '未连接';
  }
}

document.addEventListener('DOMContentLoaded', init);
