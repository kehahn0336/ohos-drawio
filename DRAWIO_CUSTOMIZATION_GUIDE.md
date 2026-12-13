# Graphcraft draw.io 定制化升级迁移指南

> 本项目把 draw.io(约 v31.1.5)整个打包进 `app/entry/src/main/resources/rawfile/drawio/`,做了一系列**离线化 / 本地化 / 沉浸式**定制。
> **升级 draw.io 版本时**,打包源码里的直接改动会被覆盖,必须按本清单**逐项重新应用**;独立补丁文件通常保留,但要核对新版 API 是否兼容。

---

## 一、文件总览

| 文件 | 类型 | 升级时 |
|---|---|---|
| `rawfile/drawio/js/PreConfig.js` | 独立补丁(加载于 app.min.js 之前) | 保留,核对 urlParams |
| `rawfile/drawio/js/ohos-files.js` | 独立补丁(原生文件桥 shim) | 保留,核对 API |
| `rawfile/drawio/js/PostConfig.js` | **独立补丁(核心运行时补丁)** | 保留,逐块核对 draw.io API |
| `rawfile/drawio/js/bootstrap.js` | 独立补丁(**加载顺序**关键修改) | 保留,核对加载顺序 |
| `rawfile/drawio/js/app.min.js` | **打包源码直接改动(2 处)** | **升级必重做** |
| `rawfile/drawio/styles/grapheditor.css` | **打包源码追加(3 组规则)** | **升级必重做** |
| `entry/src/main/ets/pages/Index.ets` | ArkTS 原生侧 | 保留,核对桥/窗口 API |
| `entry/src/main/ets/entryability/EntryAbility.ets` | ArkTS 原生侧 | 保留,核对窗口/权限 API |

---

## 二、打包源码直接改动(升级会被覆盖,必须重做)

### 2.1 `js/app.min.js` — 2 处

**① Atlas 左上角图标源**(换掉黄色 draw.io logo)

- 原文(约位置 `this.icon.setAttribute` 处):
  ```js
  this.icon.setAttribute("src", IMAGE_PATH+"/logo-flat-small.png")
  ```
- 改为:
  ```js
  this.icon.setAttribute("src", "images/icon.png")
  ```
- 说明:atlas 主题左上角是一个 `<img class="geSmallAppIcon">`,源码把它的 `src` 指向黄色 logo。改成我们的 `images/icon.png`(rawfile 里已有该文件),从第一帧就是我们自己的图标,不闪黄色。
- 搜索定位:`logo-flat-small.png`(全文件唯一)。

**② 草图(sketch)顶栏固定位置**(避开三键)

- 原文(草图分支 `sketchMenubarElt.style.cssText`):
  ```
  position:absolute;right:12px;top:10px;height:44px
  ```
- 改为:
  ```
  position:absolute;right:152px;top:10px;height:44px
  ```
- 说明:草图右上角操作栏原本 `right:12px`,会顶到三键。固定 `right:152px`(12 + 预留三键宽 140px)。**不要**用 `var(--ohos-title-pad)` 做 calc——变量运行时变化会导致它几秒后位移。
- 搜索定位:`right:12px;top:10px;height:44px`(全文件唯一)。

### 2.2 `styles/grapheditor.css` — 文件末尾追加 3 组规则(都以 `/* Graphcraft:` 注释标记)

```css
/* Graphcraft: default window-key width */
:root {
  --ohos-title-pad: 140px;   /* 三键固定预留宽度 */
}

/* Graphcraft: atlas theme icon */
.geAtlas .geAppIcon { display: none !important; }              /* 隐藏上栏多余的通用图标 */
.geAtlas .geSmallAppIcon { width: 22px !important; height: 22px !important; object-fit: contain; }  /* 左上角图标改小 */

/* Graphcraft: keep menubar/toolbar clear of the three window keys */
.geMenubarContainer, .geMenubar, #geMenubar {
  padding-right: var(--ohos-title-pad, 8px) !important;
}
.geEditor:not(.geSketch) .geToolbarContainer {
  padding-right: var(--ohos-title-pad, 8px) !important;
}
```

- 说明:`--ohos-title-pad` 是三键固定预留宽度(**不再运行时测量**)。简易主题的右组左移也引用它。
- 升级时把这 3 组规则重新追加到新版 grapheditor.css 末尾即可(若新版已有同名规则,注意 `!important` 优先级)。

---

## 三、独立补丁文件(升级通常保留,核对兼容)

### 3.1 `js/PreConfig.js` — 关键 urlParams

| 项 | 值 | 目的 |
|---|---|---|
| `urlParams['sync']` | `'manual'` | 关闭自动同步 |
| `urlParams['gapi']/['db']/['od']` | `'0'` | **禁用 Google/Dropbox/OneDrive 云集成**(离线应用无 INTERNET 权限,加载 SDK 会报错) |
| `urlParams['openInSameWin']` | `'1'` | 文件在当前窗口打开(单 WebView 无多窗口) |
| `urlParams['dark']` | `'auto'` | 跟随系统深色模式 |
| `window.DRAWIO_PUBLIC_BUILD` | `true` | 公共构建 |

### 3.2 `js/ohos-files.js` — 原生文件桥 shim

- 覆盖 `window.showOpenFilePicker` / `window.showSaveFilePicker` → 通过 `window.__ohosFileApi('open'/'save'/'read'/'write'/'close')` 走 WebMessagePort 到原生侧(Index.ets 的 NativeBridge 用 DocumentViewPicker 打开系统文件选择器)。
- 暴露 `window.__ohosPort`(PostConfig 的 `setModified` 推送用它)。
- 升级注意:新版 draw.io 若改了 File System Access API 调用方式,需核对 shim 签名。

### 3.3 `js/bootstrap.js` — [OHOS] 加载顺序(关键)

- 在 `loadAppJS()` 里:`mxscript('js/app.min.js', ...)` **之后、`checkAllLoaded()`/`App.main()` 之前**,`mxscript('js/PostConfig.js', startApp, ..., startApp)`。
- **为什么**:上游 PostConfig 在 `checkAllLoaded()` 之后加载,会与 `App.main()` 竞态,导致 PostConfig 里的 prototype 覆盖(草稿自动保存、未保存关闭守卫、菜单替换等)静默失效。必须提前加载。
- 升级注意:核对新版 bootstrap.js 的 `loadAppJS`/`checkAllLoaded` 结构,保留这段提前加载 + onError 兜底。

### 3.4 `entry/src/main/ets/pages/Index.ets`(ArkTS 原生侧)

- **WebMessagePort 桥**(`NativeBridge`):处理 open/save/read/write/close/persist/activate,`setupFilePort` 防重入 + 3s/8s 重试。
- **窗口关闭守卫**:`windowWillClose` 监听,`isModified` 时弹"未保存的更改"确认框;确认退出则 `removeDraft()`。
- **透明拖拽层**:顶栏 onTouch 移动窗口(`startMoving`),高度按 `fetchMenuBarHeight` 测量。
- `onConsole`:转发 WebView console 到 hilog。
- **注意**:`onTitleBtnWidthChange` 现为**空操作**——三键避让 padding 已在 grapheditor.css 固定(见 2.2),不再运行时注入。

### 3.5 `entry/src/main/ets/entryability/EntryAbility.ets`

- `customizeSchemes`:注册 `drawio://` 自定义 scheme(WebSchemeHandler 从 rawfile 供图)。
- `requestDirPermissions`:5 个权限(READ_WRITE_DOWNLOAD/DOCUMENTS/DESKTOP_DIRECTORY、READ_PASTEBOARD、FILE_ACCESS_PERSIST)。
- **沉浸式窗口**:2in1/tablet 时 `setWindowDecorVisible(false)`、`setWindowLayoutFullScreen(true)`、`setWindowSystemBarEnable([])`;监听 `windowTitleButtonRectChange` 拿三键宽度。
- **窗口模式检测**:`getGlobalWindowMode()`(FULLSCREEN=1)→ 全屏/自由多窗走沉浸,悬浮窗走系统默认(三键)。

---

## 四、PostConfig.js 各补丁块明细(升级时逐块核对)

> 每个 IIFE 覆盖 draw.io 的某个内部 API。**升级新版 draw.io 时,若对应 API 变了,补丁会失效,需按新版源码调整。**

| # | 功能 | 覆盖的 draw.io API | 升级注意 |
|---|---|---|---|
| 1 | 打开/导入走原生选择器 | `Menus.prototype.addSubmenu`('openFrom'/'importFrom') | 菜单 key 变化 |
| 2 | 保存/Save As 走原生 | `App.prototype.saveFile` | 保存流程变化 |
| 3 | 关闭自动保存 | `Editor.prototype.autosave = false` | — |
| 4 | 导出走原生保存 | `EditorUi.prototype.doSaveLocalFile` | 导出参数变化 |
| 4b | 离线矢量 PDF 导出（单/多页/内嵌副本） | `EditorUi.prototype.downloadFile('pdf')` + `ExportDialog.exportFile` | 导出参数/多页 API 变化 |
| 5 | 隐藏云协作按钮 | CSS `.geButtonContainer{display:none}` | — |
| 6 | 帮助菜单精简 + 快捷键弹窗 | `Menus.prototype.put`('help') | 帮助菜单结构 |
| 7 | 设备模式 | `App.getStoredMode` → MODE_DEVICE | 模式枚举 |
| 8 | 未保存状态推原生 | `DrawioFile.prototype.setModified` | 状态入口 |
| 9 | 暴露 `window.__ui` | `App.prototype.init` | 关闭守卫用 |
| 10 | 草稿自动保存(2s 防抖) | `App.prototype.init` + `file.saveDraft()` | 草稿机制 |
| 11 | 强制在线 | `navigator.onLine`、`EditorUi.prototype.isOffline` | — |
| 12 | 左上角图标替换 | `fixIcon()` 处理 `.geAppIcon` + `.geSmallAppIcon` | atlas 图标 |
| 13 | 隐藏 同步/重命名/副本/共享/在线URL + 打印重定向 PDF | `Menus.prototype.hiddenMenuItems` + `print` action | 菜单 key |
| 14 | 打开最近 & 外部文件打开（含 `?extopen=1` 禁草稿竞态 + 只读另存降级） | `EditorUi.prototype.fileLoaded` + `App.prototype.loadFile` + `checkDrafts` + `LocalFile.prototype.saveFile` | 最近列表/外部打开机制 |
| 15 | 最近列表显示绝对路径 | `Menus.prototype.put`('openRecent') | — |
| 16 | 移除右下 GitHub logo | CSS 规则 `a[href=github]{display:none}` | — |
| 17 | 简易主题:状态栏完整显示 + 隐藏共享 | CSS `.geSimple:not(.geSketch) .geStatus{...}` | 注意别漏到草图 |
| 18 | **简易主题布局修正** | fix():未保存重排到格式后 + 锚点中和 + **左移 `--ohos-title-pad`** + 短路 | 核心,见下 |
| 19 | 紧凑模式:atlas 保持紧凑,其他强制非紧凑 | `App.prototype.setCompactMode` + 持续清除 geCompactMode | atlas 判定用 `.geAtlas` |

### 4.1 简易主题布局修正(#18)要点

- 简易主题顶栏原生为:`[文本 矩形 形状 自由绘图 插入] —8cm空档— [未保存][绘图][格式]`,未保存被压缩、顶到三键。
- 补丁做三件事:
  1. **重排**:把 `.geStatus`(未保存)从 sketchMainMenuElt 挪进 sketchMenubarElt、放到格式之后 → `[绘图 格式 未保存]`。
  2. **锚点中和**:从格式按钮向上找右锚 flex 容器(flex-end/grow/auto-margin),设 `flex-grow:0; justify-content:flex-start; margin-left:0`。
  3. **左移**:三个元素 `transform: translateX(calc(-1 * var(--ohos-title-pad, 8px)))`——**自适应三键宽度**,不是硬编码。
- **短路保护**:缓存元素引用,布局稳定后 500ms tick 只做廉价检查,不跑 getBoundingClientRect/getComputedStyle(避免性能问题)。
- 只作用于 `Editor.currentTheme === 'simple'`,离开时用 `applyStyle`/`touched` 记录还原,不污染其他主题。

---

## 五、升级流程(重做步骤)

1. **替换 draw.io 源码**:把新版 draw.io 的 `index.html`、`js/`、`styles/`、`images/` 等拷进 `rawfile/drawio/`,保留本项目独立的 `js/ohos-files.js`、`js/PreConfig.js`、`js/PostConfig.js`、`js/bootstrap.js`。
2. **重做 app.min.js 两处**(2.1):atlas 图标源、草图顶栏 `right:152px`。
3. **追加 grapheditor.css 三组规则**(2.2):`--ohos-title-pad`、atlas 图标 CSS、padding 规则。
4. **核对 PreConfig 的 urlParams**(3.1)是否仍在(云禁用、同窗打开、暗色)。
5. **核对 bootstrap.js 加载顺序**(3.3):PostConfig 必须在 `checkAllLoaded()` 前加载。
6. **逐块核对 PostConfig.js**(第四节):新版 draw.io 若改了被覆盖的 API,调整对应补丁。
7. **核对原生侧**(3.4/3.5):桥的协议、窗口 API、权限。
8. **构建 + 逐主题验证**(见下)。

## 七、遗留待办(后期版本优化)

> 以下问题当前已接受或缓处理,升级/大版本迭代时一并优化。

| # | 问题 | 现状 | 后期优化方向 |
|---|---|---|---|
| 1 | **简易主题启动闪现** | 简易布局修正仍是 PostConfig 运行时补丁(2s 后生效),打开时先闪原生排列再变修正排列 | 源码化重排(把 statusContainer 挂载点挪到 sketchMenubarElt 的格式之后)+ 左移改 CSS。把握 ~50%,有破坏当前完美状态的风险 |
| 2 | **onConsole 全量日志**(Index.ets) | 每条 WebView console 都写 hilog | 过滤只留关键关键字(如 `__OHOS_BRIDGE__`),减少 I/O |
| 3 | **拖拽条高度测量硬等待**(Index.ets onPageEnd) | 已从 8s 降到 4s 固定等待 | 改成"菜单栏就绪即测量"(重试/事件),去掉固定等待 |
| 4 | **拖影** | LTPO 动态刷新率特性,120Hz 正常,对比 electron 有拖影 | 无解,除非换渲染方式(记录在案) |
| 5 | **升级脆弱性** | app.min.js 直接改 2 处、PostConfig 覆盖十几个 draw.io 内部 API | 升级新版必须按本文档逐项重做;长期可评估从 PostConfig 迁移到更稳的插件机制 |
| 6 | **dev 模式不可用** | rawfile 缺 `mxgraph/src`,未压缩源码(diagramly/*.js)加载不了 | 如需调试未压缩源码,补齐 mxgraph 依赖 |
| 7 | **主题切换闪现(简易→经典)** | 已知回归:简易 fix 把未保存的 DOM 节点搬进 sketchMenubarElt,切换主题时 draw.io 重建与搬动短暂冲突,未保存会和左边菜单重叠一下再自愈。B 方案(离开简易时挪回菜单栏)未奏效,已还原 | 需源码级根治:理解 draw.io 主题切换对 statusContainer 的精确处理,让搬动在重建前干净还原;或改用不搬 DOM 的定位方案 |

## 六、验证清单(升级后逐个主题过一遍)

- [ ] **简易**:`[插入][绘图][格式][未保存]` 连续,未保存在格式右边、完整显示,左移后不顶三键、不与插入重叠。
- [ ] **草图**:右上角操作栏稳定在 `right:152px`,不顶三键、不几秒后位移。
- [ ] **atlas**:左上角是我们图标(不闪黄色、点击不跳转)、大小 22px、上栏无多余图标;保持紧凑。
- [ ] **经典/极简**:菜单栏内容不顶三键(padding 140px 避让)。
- [ ] 文件打开/保存/最近走原生选择器;未保存退出有确认框;草稿可恢复。
- [ ] 无 500ms 布局轮询性能问题(进程空闲时 CPU≈0)。
