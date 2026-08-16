# Release 发布说明

## 包命名规范

上架包(AGC AppPack)统一命名:

```
Graphcraft-<versionName>.app
```

示例:`Graphcraft-31.1.6.app`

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