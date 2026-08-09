# Graphcraft

> 基于开源 [draw.io](https://github.com/jgraph/drawio) 移植的鸿蒙(HarmonyOS)图表编辑器,支持 2in1 电脑与平板。

## 简介

Graphcraft 是一个离线优先的鸿蒙绘图/图表应用,把 draw.io(v31.1.5)移植到 HarmonyOS 原生架构(ArkTS + ArkWeb),针对 PC 与平板做了沉浸式、触控与文件系统的深度适配。

## 功能特性

- **离线本地化**:去除云端服务(Google/Dropbox/OneDrive),文件全部走系统原生文件选择器
- **沉浸式窗口**:PC/平板沉浸布局,三键避让,各主题(经典/简易/极简/草图/atlas)布局适配
- **文件关联**:文件管理器直接打开 `.drawio` / `.xml` / `.svg`
- **深色模式**:跟随系统外观
- **未保存保护**:草稿自动保存 + 退出确认
- **触屏拖拽**:无鼠标环境按住菜单栏拖动窗口
- **完整 draw.io 能力**:流程图、UML、网络图、思维导图等全功能

## 技术栈

- **HarmonyOS ArkTS / ArkUI / ArkWeb**
- **draw.io v31.1.5**(AGPL-3.0,已移植适配)

## 构建

需要 DevEco Studio 5.0+。

1. 打开 `app/` 目录
2. 配置签名(Project Structure → Signing Configs)
3. 构建 HAP:
   ```bash
   devecocli build --build-mode release
   ```
4. 构建 .app(商店上传包):
   ```bash
   node "<DevEco>/tools/hvigor/bin/hvigorw.js" --mode project -p product=default -p buildMode=release assembleApp
   ```

> 签名材料(`app/keystore/`、`build-profile.json5`)为本地敏感配置,不入库,需自行配置。

## 开源协议

本应用遵循 **GNU AGPL-3.0** 开源,包含并移植了 [draw.io](https://github.com/jgraph/drawio)(© JGraph Ltd / draw.io AG,AGPL-3.0)。被修改的 draw.io 源码随应用内置(`rawfile/drawio`),修改记录见 git 历史与 `DRAWIO_CUSTOMIZATION_GUIDE.md`。

详见 [LICENSE](LICENSE) 与 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

## 相关文档

- [MODIFICATIONS.md](MODIFICATIONS.md) — 修改说明(面向读者,概览本项目对 draw.io 的改动)
- [DRAWIO_CUSTOMIZATION_GUIDE.md](DRAWIO_CUSTOMIZATION_GUIDE.md) — 定制化升级迁移指南(面向开发者,升级 draw.io 时逐项重做)
