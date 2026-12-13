# Graphcraft

<p>
  <img src="app/entry/src/main/resources/rawfile/drawio/images/icon.png" alt="Graphcraft Icon" width="72" height="72" />
</p>

> 基于开源 [draw.io](https://github.com/jgraph/drawio) 移植的纯离线 **HarmonyOS（鸿蒙）** 流程图与架构图编辑器，全面适配 2in1 电脑、平板、折叠屏与直板手机。

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Platform: HarmonyOS](https://img.shields.io/badge/HarmonyOS-5.0.5%2B%20%28API%2017%2B%29-0A59F7.svg)](#构建)
[![Version](https://img.shields.io/badge/Version-v31.1.7-F59E0B.svg)](RELEASE.md)

## 简介

**Graphcraft** 是一款离线优先的鸿蒙绘图与图表编辑应用，将开源 [draw.io](https://github.com/jgraph/drawio) 完整移植至 HarmonyOS 原生架构（**ArkTS + ArkUI + ArkWeb**）。在保留 draw.io 全部专业绘图能力（流程图、系统架构图、UML、ER 图、网络拓扑、思维导图、BPMN 等）的基础上，针对鸿蒙多形态设备做了系统级的本地化、文件关联、离线矢量 PDF 导出与原生打印深度适配。

## 功能特性

- **纯离线本地化**：无网络权限依赖，移除 Google Drive / Dropbox / OneDrive 等云端服务，所有打开、保存与导出均走 HarmonyOS 系统原生文件选择器。
- **离线矢量 PDF 导出**：基于 ArkWeb 原生 `createPdf` 离线输出真矢量 PDF（文字可选中、放大不糊），支持单页 / 多页 / 自定义页码范围，并支持「包含我的图表副本」（导出 `.drawio.pdf` 可重新打开二次编辑）。
- **鸿蒙系统原生打印**：集成 HarmonyOS PrintKit，`文件 → 打印` / `Ctrl+P` 直接拉起系统打印预览，自由选择打印机、纸张、自动横竖向与份数。
- **原生文件关联**：通过自定义 UTD（`utd.json5`）注册 `.drawio` / `.mxfile` / `.xml` / `.svg` 关联，文件管理器双击即可直接打开并 `Ctrl+S` 原地保存（只读目录自动降级另存为）；普通 `.svg` 矢量图可自动导入画布。
- **全形态设备适配**：
  - **2in1 电脑 / 平板**：沉浸式无边框窗口、顶栏三键自动避让、触屏按住菜单栏拖窗、触控板双指缩放映射画布缩放、多主题（经典 / 简易 / 极简 / 草图 / Atlas）布局修正。
  - **手机 / 折叠屏**：独立适配直板机、双折叠、三折叠、阔折叠与小折叠的展开/折叠方向策略及紧凑模式开关。
- **深色模式 & 数据保护**：跟随系统外观自动切换深浅色；IndexedDB 草稿自动保存 + 未保存退出确认，防止误关丢稿。

## 技术栈

- **HarmonyOS**：ArkTS / ArkUI / ArkWeb / CoreFileKit / BasicServicesKit (PrintKit)
- **绘图内核**：[draw.io](https://github.com/jgraph/drawio)（AGPL-3.0，已深度离线适配）

## 构建

需要 **DevEco Studio 5.0+** 或 HarmonyOS `command-line-tools`（API 17+）：

1. 打开 `app/` 目录，或先在本机生成/配置签名（`Project Structure → Signing Configs` 或 `devecocli signature generate`）。
2. 构建 HAP：
   ```bash
   cd app
   devecocli build --build-mode release
   ```
3. 构建上架包（`.app`）：
   ```bash
   cd app
   hvigorw assembleApp --mode project -p product=default -p buildMode=release --no-daemon
   ```

> 签名材料（`app/keystore/`、`app/build-profile.json5`）与构建产物为本地敏感/临时文件，已加入 `.gitignore`，需自行配置。

## 代码仓库

- **GitHub**：https://github.com/kehahn0336/ohos-drawio
- **GitCode**：https://gitcode.com/kehahn/ohos-drawio
- **Gitee**：https://gitee.com/kehahn/Graphcraft

## 相关文档

- [MODIFICATIONS.md](MODIFICATIONS.md) — 适配修改总览（面向用户与读者）
- [DRAWIO_CUSTOMIZATION_GUIDE.md](DRAWIO_CUSTOMIZATION_GUIDE.md) — draw.io 定制升级迁移指南（面向开发者）
- [RELEASE.md](RELEASE.md) — 版本发布与构建说明

## 开源协议

本应用遵循 **GNU AGPL-3.0** 开源协议，包含并移植了 [draw.io](https://github.com/jgraph/drawio)（© JGraph Ltd / draw.io AG，AGPL-3.0）。所有修改代码均随仓库公开，详见 [LICENSE](LICENSE) 与 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。
