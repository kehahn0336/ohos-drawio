# Third-Party Licenses / 第三方许可声明

本应用(Graphcraft)包含并移植了以下第三方开源软件。

---

## draw.io — GNU AGPL-3.0

- **项目**:draw.io(jgraph/drawio)
- **版权**:© 2006-2024 JGraph Ltd / draw.io AG
- **许可**:GNU Affero General Public License v3.0(AGPL-3.0)
- **许可全文**:<https://www.gnu.org/licenses/agpl-3.0.html>

### 修改 / 移植说明

本应用对 draw.io 做了以下适配(逐项说明见 `DRAWIO_CUSTOMIZATION_GUIDE.md`,修改记录见项目 git 历史):

- 离线本地化,去除云端服务集成(Google / Dropbox / OneDrive),文件读写走系统原生选择器
- 沉浸式窗口、三键避让、各主题(经典 / 简易 / 极简 / 草图 / atlas)布局适配
- 深色模式跟随系统
- 未保存草稿自动保存与退出确认
- 触屏拖拽窗口

**被修改的 draw.io 源码随本应用内置**(`rawfile/drawio` 目录),接收者可从中获取对应源码。

---

## 本应用(Graphcraft)

- 遵循 **AGPL-3.0** 开源(整体见根目录 `LICENSE`)
- 开源地址:<https://gitee.com/kehahn/Graphcraft>
