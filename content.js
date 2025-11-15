// Content Script
console.log('[NetCaptor] Content script 已加载');

let isSelectMode = false;
let highlightedElement = null;
let overlayDiv = null;

function findElement(selector, selectorType = 'css') {
  if (selectorType === 'xpath') {
    const result = document.evaluate(selector, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
    return result.singleNodeValue;
  } else {
    return document.querySelector(selector);
  }
}

function init() {
  chrome.runtime.sendMessage({ type: 'page_loaded', title: document.title });
  createOverlay();
}

function createOverlay() {
  overlayDiv = document.createElement('div');
  overlayDiv.style.cssText = `
    position: absolute;
    border: 2px solid #ff4444;
    background: rgba(255, 68, 68, 0.1);
    pointer-events: none;
    z-index: 999999;
    display: none;
  `;
  document.body.appendChild(overlayDiv);
}

function highlightElement(element) {
  if (!element || !overlayDiv) return;
  
  const rect = element.getBoundingClientRect();
  overlayDiv.style.display = 'block';
  overlayDiv.style.top = (rect.top + window.scrollY) + 'px';
  overlayDiv.style.left = (rect.left + window.scrollX) + 'px';
  overlayDiv.style.width = rect.width + 'px';
  overlayDiv.style.height = rect.height + 'px';
  
  highlightedElement = element;
}

function clearHighlight() {
  if (overlayDiv) overlayDiv.style.display = 'none';
  highlightedElement = null;
}

function generateCssSelector(element) {
  if (element.id) return `#${element.id}`;
  
  if (element.className && typeof element.className === 'string') {
    const classes = element.className.split(' ').filter(c => c).join('.');
    if (classes) return `${element.tagName.toLowerCase()}.${classes}`;
  }
  
  let path = [];
  let current = element;
  
  while (current && current !== document.body) {
    let selector = current.tagName.toLowerCase();
    if (current.parentElement) {
      const siblings = Array.from(current.parentElement.children);
      const index = siblings.indexOf(current) + 1;
      selector += `:nth-child(${index})`;
    }
    path.unshift(selector);
    current = current.parentElement;
  }
  
  return path.join(' > ');
}

function generateXPath(element) {
  if (element.id) return `//*[@id="${element.id}"]`;
  
  const parts = [];
  let current = element;
  
  while (current && current.nodeType === Node.ELEMENT_NODE) {
    let index = 0;
    let sibling = current.previousSibling;
    
    while (sibling) {
      if (sibling.nodeType === Node.ELEMENT_NODE && sibling.nodeName === current.nodeName) {
        index++;
      }
      sibling = sibling.previousSibling;
    }
    
    const tagName = current.nodeName.toLowerCase();
    const pathIndex = index > 0 ? `[${index + 1}]` : '';
    parts.unshift(`${tagName}${pathIndex}`);
    
    current = current.parentNode;
  }
  
  return '/' + parts.join('/');
}

document.addEventListener('mousemove', (e) => {
  if (!isSelectMode) return;
  const element = document.elementFromPoint(e.clientX, e.clientY);
  if (element && element !== overlayDiv) highlightElement(element);
}, true);

document.addEventListener('click', async (e) => {
  if (!isSelectMode) return;
  
  e.preventDefault();
  e.stopPropagation();
  
  const element = highlightedElement || e.target;
  const cssSelector = generateCssSelector(element);
  const xpath = generateXPath(element);
  const text = element.innerText || element.textContent || element.value || '';
  
  // 获取用户选择的选择器类型
  chrome.storage.local.get(['selectorType'], async (result) => {
    const selectorType = result.selectorType || 'css';
    const selectorToCopy = selectorType === 'xpath' ? xpath : cssSelector;
    
    // 复制到剪贴板
    try {
      await navigator.clipboard.writeText(selectorToCopy);
      console.log(`[NetCaptor] ${selectorType.toUpperCase()} 选择器已复制到剪贴板:`, selectorToCopy);
      
      // 显示提示
      showToast(`${selectorType === 'xpath' ? 'XPath' : 'CSS'} 选择器已复制`);
    } catch (err) {
      console.error('[NetCaptor] 复制失败:', err);
    }
  });
  
  chrome.runtime.sendMessage({
    type: 'element_clicked',
    selector: cssSelector,
    xpath: xpath,
    text,
    tagName: element.tagName
  });
  
  toggleSelectMode(false);
}, true);

function showToast(message) {
  const toast = document.createElement('div');
  toast.textContent = message;
  toast.style.cssText = `
    position: fixed;
    top: 20px;
    left: 50%;
    transform: translateX(-50%);
    padding: 12px 24px;
    background: #323232;
    color: white;
    border-radius: 4px;
    font-size: 14px;
    z-index: 10000000;
    box-shadow: 0 2px 8px rgba(0,0,0,0.2);
  `;
  document.body.appendChild(toast);
  
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s';
    setTimeout(() => document.body.removeChild(toast), 300);
  }, 2000);
}

function toggleSelectMode(enabled) {
  isSelectMode = enabled;
  if (!enabled) clearHighlight();
  document.body.style.cursor = enabled ? 'crosshair' : '';
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case 'toggle_select_mode':
      toggleSelectMode(message.enabled);
      sendResponse({ success: true });
      break;
      
    case 'click_element':
      const el = findElement(message.selector, message.selectorType);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => el.click(), 300);
        sendResponse({ success: true });
      } else {
        sendResponse({ success: false, error: '元素未找到' });
      }
      break;
      
    case 'input_text':
      const input = findElement(message.selector, message.selectorType);
      if (input) {
        input.focus();
        input.value = message.text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        sendResponse({ success: true });
      } else {
        sendResponse({ success: false, error: '元素未找到' });
      }
      break;
      
    case 'get_element_bounds':
      const element = findElement(message.selector, message.selectorType);
      if (element) {
        const rect = element.getBoundingClientRect();
        sendResponse({ 
          success: true, 
          bounds: {
            x: rect.left + window.scrollX,
            y: rect.top + window.scrollY,
            width: rect.width,
            height: rect.height
          }
        });
      } else {
        sendResponse({ success: false, error: '元素未找到' });
      }
      break;
      
    case 'scroll_page':
      console.log('[NetCaptor] 执行滚动:', message.scrollType);
      const scrollType = message.scrollType || 'bottom';
      const interval = message.interval || 500;
      
      if (scrollType === 'bottom') {
        let lastHeight = document.body.scrollHeight;
        const scrollToBottom = () => {
          window.scrollTo(0, document.body.scrollHeight);
          setTimeout(() => {
            const newHeight = document.body.scrollHeight;
            if (newHeight > lastHeight) {
              lastHeight = newHeight;
              scrollToBottom();
            } else {
              sendResponse({ success: true });
            }
          }, interval);
        };
        scrollToBottom();
        return true;
      } else if (scrollType === 'times') {
        const times = message.times || 5;
        let count = 0;
        const scrollInterval = setInterval(() => {
          window.scrollBy(0, window.innerHeight);
          count++;
          if (count >= times) {
            clearInterval(scrollInterval);
            sendResponse({ success: true });
          }
        }, interval);
        return true;
      } else if (scrollType === 'distance') {
        const distance = message.distance || 1000;
        window.scrollBy({ top: distance, behavior: 'smooth' });
        setTimeout(() => sendResponse({ success: true }), interval);
        return true;
      }
      break;
      
    case 'extract_data':
      console.log('[NetCaptor] ========== 提取数据开始 ==========');
      console.log('[NetCaptor] selector:', message.selector);
      console.log('[NetCaptor] selectorType:', message.selectorType);
      console.log('[NetCaptor] attribute:', message.attribute);
      console.log('[NetCaptor] 当前 URL:', window.location.href);
      console.log('[NetCaptor] 页面标题:', document.title);
      console.log('[NetCaptor] 页面加载状态:', document.readyState);
      
      // 获取全局等待模式设置
      chrome.storage.local.get(['waitMode'], (result) => {
        const waitMode = result.waitMode || 'standard';
        console.log('[NetCaptor] 使用等待模式:', waitMode);
        
        // 等待页面和异步请求完成
        const waitForPageComplete = () => {
          return new Promise((resolve) => {
            if (waitMode === 'none') {
              console.log('[NetCaptor] 无需等待模式，立即执行');
              resolve();
            } else if (waitMode === 'complete') {
              console.log('[NetCaptor] 完整等待模式，监控异步请求...');
              
              let pendingRequests = 0;
              let lastActivity = Date.now();
              
              // 监控 fetch 请求
              const originalFetch = window.fetch;
              window.fetch = function(...args) {
                pendingRequests++;
                console.log('[NetCaptor] 检测到 fetch 请求，待完成请求数:', pendingRequests);
                return originalFetch.apply(this, args).finally(() => {
                  pendingRequests--;
                  lastActivity = Date.now();
                  console.log('[NetCaptor] fetch 请求完成，剩余请求数:', pendingRequests);
                });
              };
              
              // 监控 XMLHttpRequest
              const originalOpen = XMLHttpRequest.prototype.open;
              const originalSend = XMLHttpRequest.prototype.send;
              
              XMLHttpRequest.prototype.open = function(...args) {
                this._netcaptor_tracked = true;
                return originalOpen.apply(this, args);
              };
              
              XMLHttpRequest.prototype.send = function(...args) {
                if (this._netcaptor_tracked) {
                  pendingRequests++;
                  console.log('[NetCaptor] 检测到 XHR 请求，待完成请求数:', pendingRequests);
                  
                  const onComplete = () => {
                    pendingRequests--;
                    lastActivity = Date.now();
                    console.log('[NetCaptor] XHR 请求完成，剩余请求数:', pendingRequests);
                  };
                  
                  this.addEventListener('load', onComplete);
                  this.addEventListener('error', onComplete);
                  this.addEventListener('abort', onComplete);
                }
                return originalSend.apply(this, args);
              };
              
              // 检查是否所有请求都完成
              const checkComplete = () => {
                const now = Date.now();
                const timeSinceLastActivity = now - lastActivity;
                
                console.log('[NetCaptor] 检查状态 - 待完成请求:', pendingRequests, '距离最后活动:', timeSinceLastActivity + 'ms');
                
                if (pendingRequests === 0 && timeSinceLastActivity > 1000) {
                  console.log('[NetCaptor] ✓ 所有异步请求已完成，页面稳定');
                  // 恢复原始方法
                  window.fetch = originalFetch;
                  XMLHttpRequest.prototype.open = originalOpen;
                  XMLHttpRequest.prototype.send = originalSend;
                  resolve();
                } else {
                  setTimeout(checkComplete, 500);
                }
              };
              
              // 初始等待
              setTimeout(checkComplete, 1000);
            } else {
              console.log('[NetCaptor] 标准等待模式，检测DOM稳定性');
              // 标准的内容稳定性检测
              let lastContent = document.body.innerHTML;
              let stableCount = 0;
              
              const checkStability = () => {
                const currentContent = document.body.innerHTML;
                if (currentContent === lastContent) {
                  stableCount++;
                  if (stableCount >= 3) {
                    resolve();
                    return;
                  }
                } else {
                  stableCount = 0;
                  lastContent = currentContent;
                }
                setTimeout(checkStability, 500);
              };
              
              setTimeout(checkStability, 1000);
            }
          });
        };
        
        waitForPageComplete().then(() => {
          console.log('[NetCaptor] 页面准备完毕，开始查找元素...');
          
          let elements;
          if (message.selectorType === 'xpath') {
            const result = document.evaluate(message.selector, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
            elements = [];
            for (let i = 0; i < result.snapshotLength; i++) {
              elements.push(result.snapshotItem(i));
            }
          } else {
            elements = Array.from(document.querySelectorAll(message.selector));
          }
          
          console.log('[NetCaptor] 找到元素数量:', elements.length);
          
          if (elements.length > 0) {
            console.log('[NetCaptor] 第一个元素:', elements[0]);
            console.log('[NetCaptor] 第一个元素 HTML:', elements[0].outerHTML);
            console.log('[NetCaptor] 第一个元素 textContent:', elements[0].textContent);
            console.log('[NetCaptor] 第一个元素 innerText:', elements[0].innerText);
            
            const values = elements.map((el, idx) => {
              let value;
              const tagName = el.tagName.toLowerCase();
              
              // 智能属性检测
              if (message.attribute === 'href') {
                // 如果是 img/video/audio 元素，优先使用 src
                if (['img', 'video', 'audio', 'source'].includes(tagName)) {
                  value = el.src || el.getAttribute('src');
                  console.log(`[NetCaptor] 元素[${idx}] 自动使用 src (元素类型: ${tagName}):`, value);
                } else {
                  value = el.href || el.getAttribute('href');
                  console.log(`[NetCaptor] 元素[${idx}] 使用 href:`, value);
                }
              } else {
                switch (message.attribute) {
                  case 'text':
                    value = el.innerText || el.textContent;
                    break;
                  case 'src':
                    value = el.src || el.getAttribute('src');
                    break;
                  case 'value':
                    value = el.value;
                    break;
                  default:
                    value = el.getAttribute(message.attribute);
                }
                console.log(`[NetCaptor] 元素[${idx}] ${message.attribute}:`, value);
              }
              return value;
            }).filter(v => v);
            
            console.log('[NetCaptor] 过滤后的值:', values);
            const result = values.length === 1 ? values[0] : values;
            console.log('[NetCaptor] 最终返回:', result);
            sendResponse({ success: true, value: result });
          } else {
            console.log('[NetCaptor] ❌ 未找到匹配的元素');
            console.log('[NetCaptor] 尝试查找类似元素...');
            console.log('[NetCaptor] 所有 li 元素:', document.querySelectorAll('li').length);
            console.log('[NetCaptor] 所有 .number 元素:', document.querySelectorAll('.number').length);
            console.log('[NetCaptor] 页面 HTML 片段:', document.body.innerHTML.substring(0, 500));
            sendResponse({ success: false, error: '元素未找到' });
          }
        });
      });
      
      return true; // 异步响应
      break;
      
    case 'get_page_dom':
      console.log('[NetCaptor] 🔍 开始获取页面DOM...');
      try {
        const url = window.location.href;
        const title = document.title;
        let content = '';
        let contentSize = 0;
        
        // 根据请求的内容类型获取不同的内容
        const contentType = message.contentType || 'text';
        
        switch (contentType) {
          case 'text':
            // 只获取纯文本内容
            content = document.body.innerText || document.body.textContent || '';
            break;
            
          case 'html':
            // 获取body的HTML，但移除script和style标签
            const bodyClone = document.body.cloneNode(true);
            // 移除script标签
            bodyClone.querySelectorAll('script').forEach(el => el.remove());
            // 移除style标签
            bodyClone.querySelectorAll('style').forEach(el => el.remove());
            content = bodyClone.innerHTML;
            break;
            
          case 'table':
            // 专门提取表格数据
            const tables = document.querySelectorAll('table');
            const tableData = Array.from(tables).map(table => {
              const rows = Array.from(table.querySelectorAll('tr'));
              return rows.map(row => {
                const cells = Array.from(row.querySelectorAll('td, th'));
                return cells.map(cell => cell.innerText.trim());
              });
            });
            content = JSON.stringify(tableData);
            break;
            
          case 'image':
            // 获取图片信息
            const images = document.querySelectorAll('img');
            const imageData = Array.from(images).map(img => ({
              src: img.src,
              alt: img.alt || '',
              title: img.title || '',
              width: img.width,
              height: img.height
            }));
            content = JSON.stringify(imageData);
            break;
            
          case 'mixed':
            // 混合内容：文本 + 表格 + 图片信息
            const textContent = document.body.innerText || '';
            const mixedData = {
              text: textContent.substring(0, 10000), // 限制文本长度
              tables: Array.from(document.querySelectorAll('table')).slice(0, 5).map(table => {
                const rows = Array.from(table.querySelectorAll('tr')).slice(0, 10);
                return rows.map(row => {
                  const cells = Array.from(row.querySelectorAll('td, th'));
                  return cells.map(cell => cell.innerText.trim());
                });
              }),
              images: Array.from(document.querySelectorAll('img')).slice(0, 10).map(img => ({
                src: img.src,
                alt: img.alt || ''
              }))
            };
            content = JSON.stringify(mixedData);
            break;
            
          default:
            content = document.documentElement.outerHTML;
        }
        
        contentSize = content.length;
        console.log(`[NetCaptor] ✅ ${contentType}内容获取成功，长度:`, contentSize, '字符');
        console.log('[NetCaptor] 📤 发送响应...');
        
        sendResponse({ 
          success: true, 
          html: content,
          contentType: contentType,
          contentSize: contentSize,
          url: url,
          title: title
        });
        
        console.log('[NetCaptor] ✅ 响应已发送');
      } catch (error) {
        console.error('[NetCaptor] ❌ 获取DOM失败:', error);
        sendResponse({ 
          success: false, 
          error: error.message 
        });
      }
      break;
  }
  return true;
});

init();
