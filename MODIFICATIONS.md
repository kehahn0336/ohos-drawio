# 修改说明

本应用是 [draw.io](https://github.com/jgraph/drawio)(v31.1.5) 的鸿蒙移植版。在保留 draw.io 完整绘图能力的基础上,针对 HarmonyOS(2in1 电脑 / 平板)做了以下修改:

## 1. 离线本地化

- **移除云端依赖**:禁用 Google Drive / Dropbox / OneDrive 集成(离线应用无网络权限,加载 SDK 只会报错)。
- **原生文件系统**:打开 / 保存 / 导出全部走系统原生文件选择器,不使用 draw.io 自带的浏览器式对话框。
- **文件关联**:文件管理器可直接用本应用打开 `.drawio` / `.xml` / `.svg` 文件。

## 2. 窗口与界面适配

- **沉浸式窗口**:PC/平板隐藏系统窗口装饰,内容填满窗口;同时跟踪窗口三键位置,让菜单栏内容自动避开。
- **三键避让**:顶栏为右上角最小化/最大化/关闭三键预留固定宽度(`--ohos-title-pad`),不重叠。
- **各主题布局适配**:
  - **简易(simple)**:把"未保存"状态从绘图前移到格式后,并按三键宽度左移右按钮组,消除 8cm 空档与截断。
  - **草图(sketch)**:右上角操作栏固定位置,避开三键,不再随窗口变化位移。
  - **atlas**:保持其紧凑布局;左上角图标替换为项目图标。
  - **经典 / 极简**:保证菜单栏不顶到三键。
- **深色模式**:跟随系统外观自动切换。
- **右上角图标**:移除 draw.io 的 GitHub 跳转 logo 与共享按钮(分享按钮见第 8 节)。

## 3. 数据与体验

- **未保存保护**:改动后自动保存草稿(IndexedDB),意外退出可恢复;退出时若有未保存改动弹出确认框。
- **触屏拖窗**:无鼠标环境下,按住菜单栏即可拖动窗口(平板 / 触屏电脑)。

## 6. 折叠屏与多形态适配

- **形态识别**(`EntryAbility.detectDeviceForm`,写入 `AppStorage('deviceForm')`,经 URL `?form=` 注入页面):
  - `pc`(2in1)/ `tablet`(平板)/ `phone`(直板手机,`isFoldable()=false`)
  - `book-fold`(双折叠,单铰链)/ `flip-fold`(小折叠,单铰链 + 展开细长 21:9)/ `tri-fold`(三折叠,双铰链)/ `wide-fold`(阔折叠)
  - **阔折叠按展开宽高比识别**:运行时 `deviceType` 报 `foldable`(非 `widefold`),靠展开屏比例区分——`1.2~2.0` 宽屏 = `wide-fold`,`~1.0` 近方形 = `book-fold`;否则阔折叠会被误判成双折,继承其 PORTRAIT 刷新而在宽屏上转错方向。
- **方向策略**(手机类全部沉浸式:隐藏状态栏/导航栏):
  - 直板手机:`USER_ROTATION_LANDSCAPE` —— 恒定横屏(绘图是横屏活动),可旋转;
  - **折叠屏单屏**(未展开 / 折叠态,手机比例)→ `LANDSCAPE`(绝对横屏;**不能用 `USER_ROTATION_LANDSCAPE`,外屏被系统锁竖屏时它不生效**);
  - **折叠屏展开**(各形态独立):
    - 双折叠 → `PORTRAIT`→`UNSPECIFIED` 双跳刷新(一次 `UNSPECIFIED` 会保留折叠方向,必须强制刷新一次);
    - 三折叠 / 阔折叠 → `AUTO_ROTATION`(未锁跟随传感器方向,展开大屏自然正向;锁定跟随锁方向;**绝对方向在展开屏上会 180° 倒置或偏转 90°,`UNSPECIFIED` 在锁定时被忽略、画面钉死在横屏**);
    - 小折叠 → 展开交还 `UNSPECIFIED`(展开屏 21:9 细长,横屏太矮)。
  - 展开事件用 `getFoldStatus()` 取权威状态——**不能信 `foldDisplayModeChange` 的 mode 值**:三折叠全展开报 `mode=5`(非 `FULL=1`),直接当折叠会把展开屏钉死在横屏。
- **折叠联动**:
  - 监听 `foldStatusChange`(book/tri)与 `foldDisplayModeChange`(阔折叠只走显示模式事件);
  - 展开判定含数值状态 `1 / 11 / 13 / 14`(SDK 枚举只有 1/11;**13/14 双屏态也是展开**,否则双屏被强制横屏、锁定时"切不动、始终横着");
  - 方向切换**延迟 700ms** 应用(折叠动画中途立即设置会让画面反向闪一帧);
  - 折叠/展开改变窗口尺寸后,页面自动重新测量菜单栏高度(拖拽条跟随);`--ohos-title-pad` 在手机类设备注入 0px(无 PC 三键,消除 140px 空档)。

## 4. 性能

- 移除不必要的 500ms 布局轮询(加短路保护),空闲时进程 CPU≈0。
- 移除开发期全量 console 日志转发。

## 5. 合规

- 保留 draw.io 的 AGPL-3.0 版权归属;应用内"帮助 → 关于"展示来源、适配内容与开源地址。
- 本项目整体按 AGPL-3.0 开源,详见 [LICENSE](LICENSE) 与 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

## 7. 紧凑模式开关修复 + 手机默认紧凑

- **背景**:draw.io 的"折叠 / 展开"(紧凑模式)按钮在手机上点了没反应——旧适配把 `setCompactMode` 无条件强制为 false,并每 1 秒轮询清除紧凑类,用户开关被彻底禁用。
- **修复**(`PostConfig.js` 顶部块 + `grapheditor.css`):
  - 用户操作(`remember === true`,折叠按钮点击)放行,开关可双向切换;
  - 自动调用(设置恢复 / 主题切换 / 全屏按钮)按形态给默认值:存在已存偏好则尊重偏好,否则**直板手机(`?form=phone`)默认紧凑**,其余形态默认非紧凑;atlas 主题保持紧凑;
  - **启动引导窗**:draw.io 上游在矮屏(`740 >= screen.height`)启动后毫秒级自动点击折叠按钮(带 `remember === true`),直板手机上该自动点击正是所需默认(放行,除非用户存过"展开"偏好),其他形态 5 秒内视为自动点击强制非紧凑;
  - **紧凑模式可退出**:上游 CSS 在紧凑模式下隐藏整个按钮组,触屏设备无路可退;现覆盖为保持按钮组可见(全屏 / 折叠 / 格式),atlas 主题保持原样。
- **验证**:Pura 90 手机模拟器——全新安装启动即紧凑(`mh=30`,`compact=true`),折叠按钮可见可退出;Mate X7 / 三折叠模拟器——非紧凑,按钮双向切换正常。

## 8. 分享按钮移除

- **背景**:draw.io 上游在经典(kennedy)主题 + 打开文件时,菜单栏按钮组显示蓝色"分享"按钮(`shareButton`,class `geBtn gePrimaryBtn`);离线应用没有分享目标,且该按钮会挤占布局。
- **修复**(`grapheditor.css`):`.geButtonContainer .geBtn.gePrimaryBtn { display: none !important; }` —— 该选择器只命中菜单栏分享按钮(其余 `.gePrimaryBtn` 都在对话框中,不受影响),所有主题生效。
- **验证**:MateBook 2in1 实测——打开文件后右上角蓝色分享按钮消失,周围按钮位置正常。

## 9. 离线矢量 PDF 导出（单页 / 多页 / 内嵌图表副本）

- **背景**:draw.io 默认 PDF 导出 POST 到 `EXPORT_URL` 占位地址,在离线应用里返回 404 导致白屏。
- **实现**(`PostConfig.js` + `Index.ets`):
  - 拦截 `EditorUi.prototype.downloadFile('pdf')` 与 `ExportDialog.exportFile('pdf')`，支持单页、多页（`createTemporaryGraph` 离屏遍历）与页码范围导出，并内联 SVG 图片、防多页 ID 冲突、兼容深色模式。
  - 原生系统打印对接：`module.json5` 声明 `ohos.permission.PRINT`，`文件 → 打印...`（`Ctrl+P`）通过 `pdfController.createWebPrintDocumentAdapter()` + `print.print()` 直接拉起鸿蒙系统打印预览弹窗（支持选打印机、份数、纸张、自动横竖向、多页自适应排版）。
  - 原生侧独立 `pdfController` + `pdfSchemeHandler` 通过虚拟 URL (`drawio://local/__ohos_pdf_export.html`) 加载 HTML（彻底规避 `loadData` 遇 `#` 截断与长度上限），按 96 DPI 将像素换算为英寸传给 ArkWeb `createPdf` 输出真矢量 PDF，且在 `finally` 中立即隐藏渲染层避免白闪或取消保存卡死。
  - 支持“包含我的图表副本”（`includeXml`）：自动命名 `*.drawio.pdf`，通过 PDF 1.4 标准 Incremental Update 无损写入 `/Subject` 元数据，导出的 PDF 可直接拖回/打开继续二次编辑。

## 10. `.drawio` / `.mxfile` 文件关联与冷热启动打开修复

- **自定义 UTD**:新增 `rawfile/arkdata/utd/utd.json5` 注册 `com.hanqiang.hmdrawio.drawio`（归属 `general.xml`，关联 `.drawio` / `.mxfile`），在 `module.json5` 使用标准 UTD（`com.hanqiang.hmdrawio.drawio`、`general.xml`、`general.svg-image`）声明 `FileOpen`。
- **外部打开修复**:冷启动通过 `?extopen=1` 跳过异步 `checkDrafts()` 防止孤儿草稿顶替外部文件（避免打开变成 `未命名绘图.drawio` + 未保存状态）；在 `setupFilePort`/`onPageEnd` 主动消费外部 URI 并绑定原生 `fileHandle` 支持直接 `Ctrl+S` 原地保存；只读目录无写权限时自动降级弹出“另存为”。
- **其他优化**:去除 `open` 分支重复读盘与 Base64 编码、去除菜单栏高度测量 4 秒硬等待、隐藏离线不可用的 `exportUrl`/`publishLink` 菜单、页面销毁释放未关闭 fd。

---

**技术细节**:若你是开发者,想了解每一项修改在代码里改了什么、以及如何随 draw.io 版本升级重新应用,请见 [DRAWIO_CUSTOMIZATION_GUIDE.md](DRAWIO_CUSTOMIZATION_GUIDE.md)。
