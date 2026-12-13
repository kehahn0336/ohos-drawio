# Release 发布说明

## 包命名规范

上架包(AGC AppPack)统一命名:

```
Graphcraft-<versionName>.app
```

示例:`Graphcraft-31.1.6.app`

## v31.1.7 (versionCode 3101007)

- **产物**: `Graphcraft-31.1.7.app`(仓库根目录)
- **大小**: 142 MB（内层 `entry-default.hap` 148.4 MB，与 v31.1.6 同体量；本版命令行工具打包外层未二次 DEFLATE 压缩）
- **SHA-256**: `415D9D9E62A098023E9EBE700A3DDAEE48FD55EE8168B7EB015698C02243BD42`
- **ACL 核对**: **无需新增 ACL 权限**。本版新增的 `ohos.permission.PRINT` 为 `normal` / `system_grant` 开放权限；Profile (`Graphcraft_v20260809Release.p7b`, 有效期至 2029-08-09) 中已包含全部 5 项受限 ACL 权限。
- **更新内容**:
  - 修复离线 PDF 导出白屏：改用 ArkWeb 原生 `createPdf` + 虚拟 URL 渲染，支持单页/多页/页码范围导出、高级导出 PDF 入口及“包含我的图表副本”（PDF 1.4 Incremental Update 内嵌 XML，导出 `.drawio.pdf` 可重新打开编辑）
  - 对接鸿蒙原生系统打印（`ohos.permission.PRINT` + `createWebPrintDocumentAdapter` + `print.print`），`Ctrl+P` / `文件 → 打印...` 直接拉起系统打印预览
  - 修复 `.drawio` / `.mxfile` 文件关联（新增自定义 UTD `utd.json5`）与冷/热启动打开空白、文件名变成未命名及未保存状态问题；支持原地保存与只读目录自动降级“另存为”
  - 兼容直接打开普通矢量 `.svg` 图片（自动建画布导入，保留 `.drawio.svg` 原生编辑）
  - 更换新版琥珀橙双框流程图分层图标（启用 `$media:layered_image`），统一桌面/启动页/顶栏视觉
  - 性能优化与清理：消除打开文件重复读盘、菜单栏高度快速探测、隐藏离线无效菜单、移除无用 `jspdf.min.js`

## v31.1.6 (versionCode 3101006)

- **产物**: `Graphcraft-31.1.6.app`(仓库根目录)
- **大小**: 51.3 MB
- **SHA-256**: `0908E141D1375D1C5FC29AD6B47DD620432D8C4B1E3E358BBA939580B2A018F1`

### 签名信息

| 项 | 值 |
|---|---|
| 签名配置 | `release`(build-profile.json5) |
| 密钥库 | `app/keystore/graphcraft.p12` |
| keyAlias | `graphcraft` |
| 签名算法 | `SHA256withECDSA` |
| Profile | `app/keystore/Graphcraft_v20260809Release.p7b`(AGC,包名 `com.hanqiang.hmdrawio`) |
| 证书 | `app/keystore/Graphcraft_20260809.cer` |

### 构建命令(上架重打包)

```powershell
# 1. HAP(release 签名)
devecocli build --build-mode release
# 2. AppPack(.app)
cd app
$env:DEVECO_SDK_HOME = 'C:\Program Files\Huawei\DevEco Studio\sdk'
$env:DEVECO_HOME = 'C:\Program Files\Huawei\DevEco Studio'
node 'C:\Program Files\Huawei\DevEco Studio\tools\hvigor\bin\hvigorw.js' assembleApp --mode project -p product=default -p buildMode=release --no-daemon
# 3. 产物 app/build/outputs/default/app-default-signed.app → 复制为 Graphcraft-<version>.app
```