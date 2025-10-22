// Content Script
console.log('[NetCaptor] Content script 已加载');

let isSelectMode = false;
let highlightedElement = null;
let overlayDiv = null;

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

function generateSelector(element) {
  if (element.id) return `#${element.id}`;
  
  if (element.className) {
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

document.addEventListener('mousemove', (e) => {
  if (!isSelectMode) return;
  const element = document.elementFromPoint(e.clientX, e.clientY);
  if (element && element !== overlayDiv) highlightElement(element);
}, true);

document.addEventListener('click', (e) => {
  if (!isSelectMode) return;
  
  e.preventDefault();
  e.stopPropagation();
  
  const element = highlightedElement || e.target;
  const selector = generateSelector(element);
  const text = element.innerText || element.textContent || element.value || '';
  
  chrome.runtime.sendMessage({
    type: 'element_clicked',
    selector,
    text,
    tagName: element.tagName
  });
  
  toggleSelectMode(false);
}, true);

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
      const el = document.querySelector(message.selector);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => el.click(), 300);
        sendResponse({ success: true });
      } else {
        sendResponse({ success: false, error: '元素未找到' });
      }
      break;
      
    case 'input_text':
      const input = document.querySelector(message.selector);
      if (input) {
        input.focus();
        input.value = message.text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        sendResponse({ success: true });
      } else {
        sendResponse({ success: false, error: '元素未找到' });
      }
      break;
  }
  return true;
});

init();
