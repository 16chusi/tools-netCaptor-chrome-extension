# NetCaptor Chrome Extension

Chrome 浏览器插件,用于与 NetCaptor Wails 应用通信,实现页面元素交互和自动化。

## 功能特性

- 页面元素选择和点击
- 自动化表单填充
- 数据提取
- 与 Wails 应用实时通信

## 安装方法

1. 打开 Chrome 浏览器
2. 访问 `chrome://extensions/`
3. 开启右上角"开发者模式"
4. 点击"加载已解压的扩展程序"
5. 选择 `chrome-extension` 目录

## 使用说明

1. 启动 NetCaptor Wails 应用
2. 在应用的"设置"中查看 WebSocket 端口号
3. 点击浏览器工具栏的插件图标
4. 输入 WebSocket 端口号,点击"连接"
5. 连接成功后,点击"选择页面元素"开始使用

## 技术架构

- Manifest V3
- WebSocket 通信 (使用 Wails HTTP 端口)
- Content Script 页面注入
- Background Service Worker

## 工作流程

1. 用户在插件面板输入 Wails 应用的 HTTP 端口
2. 插件连接到 `ws://localhost:{port}/ws`
3. 建立双向通信
4. 实现页面元素交互和自动化

## 开发

修改代码后,在 `chrome://extensions/` 页面点击刷新按钮即可。
