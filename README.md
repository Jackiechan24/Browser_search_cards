# 搜索卡片 · Search Cards

为百度和 Google 的桌面端网页搜索结果提供可自定义的卡片布局。基于 Chrome Manifest V3，使用原生 JavaScript、CSS 和 HTML，无第三方运行时依赖。

当前版本：**0.2.10**。历史更新见 [CHANGELOG.md](CHANGELOG.md)。

## 功能

- 百度、Google 分别启用、分别保存外观设置。
- 单列居中 / 双列居中，小窗口自动回到单列。
- 调整内容宽度、内边距、卡片间距、圆角、字号、阴影和颜色。
- 清爽、渐变、深色三个外观预设。
- 已识别的 AI 概览、翻译、视频、图片、商品及相关搜索模块适配。
- AI 摘要和右侧栏显示开关，右下角返回顶部。
- 保留原始链接、结果顺序与原生控件；关闭扩展后恢复原页面。

![搜索结果卡片样式预览](docs/popup-result-preview.png)

## 安装到 Chrome

1. 克隆本仓库，或下载仓库 ZIP 并解压到固定位置。
2. 打开 Chrome 扩展管理页（chrome://extensions），启用“开发者模式”。
3. 点击“加载已解压的扩展程序”，选择包含 manifest.json 的仓库根目录。
4. 在扩展菜单中固定“搜索卡片”，刷新百度或 Google 搜索页。
5. 点击扩展图标调整布局、颜色和阅读选项。

扩展运行无需 npm install。不要在加载后移动或删除文件夹。更新文件后，在扩展管理页点击“重新加载”，再刷新已打开的搜索页；原有设置保留。

其他搜索排版扩展或油猴脚本可能与此扩展冲突；出现结果不可见或重叠时，可停用同类排版脚本后刷新。

## 支持范围

适用于百度和 Google 桌面端网页搜索，支持的域名在 [manifest.json](manifest.json) 中列出。Google“全部”和“网页”分类适用；图片、视频、新闻、购物、地图和 AI Mode 等独立搜索分类不处理。

搜索引擎会按账号、地区和查询词提供不同结构；无法确认边界的模块保留原样。服务端已省略的摘要无法在客户端补全。本项目不包含广告过滤、站点屏蔽或自动翻页。

## 开发与测试

生产扩展文件：

| 路径 | 用途 |
| --- | --- |
| manifest.json | Chrome MV3 清单 |
| shared/settings.js | 设置、配色与搜索页面范围 |
| content/adapters.js | 搜索结果与特殊模块识别 |
| content/content.js | 动态监听、排版与原样恢复 |
| content/content.css | 有作用域的卡片样式 |
| popup/ | 中文设置界面 |
| icons/ | 扩展和搜索引擎图标 |

浏览器回归需要 Node.js、puppeteer-core 以及 Chromium 或 Chrome for Testing。测试在独立浏览器中运行，不读取日常 Chrome 用户配置。部分普通 Chrome 版本不接受命令行加载扩展。

安装开发依赖：

~~~sh
npm ci
~~~

PowerShell 示例：

~~~powershell
$env:PUPPETEER_EXECUTABLE_PATH = 'C:\path\to\chrome.exe'
npm test
~~~

macOS / Linux 示例：

~~~sh
PUPPETEER_EXECUTABLE_PATH=/path/to/chrome npm test
~~~

也可使用 CHROME_PATH 指定浏览器路径，PUPPETEER_MODULE 指定已有的 puppeteer-core 模块路径。

| 命令 | 检查内容 |
| --- | --- |
| npm test | Google 模块、地区提示、百度新闻图文布局回归，以及 MV3 弹窗、权限和设置存储检查 |
| npm run test:baidu-news -- /path/to/baidu.html | 使用本地百度保存页回放新闻组合卡片的图文间距、长内容和窄屏布局 |
| npm run test:location -- /path/to/google.html | 使用本地 Google 保存页回放顶部地区提示 |
| npm run test:ai-replay -- /path/to/google.html | 使用本地保存的 Google 故障页回放 |
| npm run test:smoke -- /path/to/baidu.html | 附加本地百度保存页的商品与相关搜索回放 |

本地保存页及相邻的 _files 资源目录不随仓库发布。回放会删除网页脚本和事件属性，并阻断外部网络，仅使用本地样式和素材；回放不等同于线上网络交互验证。0.2.5 的验证范围见 [验证记录](docs/verification-0.2.5.md)。

## 打包

使用 PowerShell 7：

~~~powershell
pwsh -File ./build.ps1
~~~

默认在仓库的父目录生成 search-cards-0.2.10.zip 和 search-cards-0.2.10-source.zip。可通过 -OutputDirectory 指定输出目录。运行包只包含 16 个必要文件；源码包额外包含测试、截图、说明和打包脚本。

## 隐私与权限

- storage：只在 chrome.storage.local 中保存外观偏好。
- activeTab：点击扩展图标时读取当前标签页是否适用，并显示当前状态。
- 内容脚本仅匹配清单中明确列出的百度和 Google 域名。
- 扩展不发送网络请求，不上传搜索词，不收集浏览历史，不使用分析服务，不加载远程代码。
- 搜索页原生内容仍由搜索引擎自行加载。
- 清单中的 key 是固定扩展标识所用的公开密钥，不是私钥或 API 凭据。

## 许可证

[MIT](LICENSE)。
