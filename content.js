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
  
  const selectorInfo = `CSS: ${cssSelector}\n\nXPath: ${xpath}`;
  
  // 复制到剪贴板
  try {
    await navigator.clipboard.writeText(selectorInfo);
    console.log('[NetCaptor] 选择器已复制到剪贴板');
    
    // 显示提示
    showToast('选择器已复制到剪贴板');
  } catch (err) {
    console.error('[NetCaptor] 复制失败:', err);
  }
  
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
        console.log('[NetCaptor] 第一个元素 HTML:', elements[0].outerHTML.substring(0, 200));
        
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
        console.log('[NetCaptor] div.article-item 数量:', document.querySelectorAll('div.article-item').length);
        console.log('[NetCaptor] .img-cover 数量:', document.querySelectorAll('.img-cover').length);
        sendResponse({ success: false, error: '元素未找到' });
      }
      break;
  }
  return true;
});

init();
