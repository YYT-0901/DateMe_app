# DateMe Mobile App (`DateMe_app`)

DateMe 手机端应用，基于 **React 19 + TypeScript + Vite 7 + Capacitor 8.6** 构建，同时支持 **iOS（Swift Package Manager + UIScene）** 与 **Android（targetSdk 36 + Edge-to-Edge）**。

## 手机端交互设计特点

- **原生感应用壳层**：固定顶栏 + 独立滚动主内容区 + 固定 5 栏底部导航（日程 / 预约 / 好友 / 消息 / 我的），适配刘海屏、灵动岛与底部手势条安全区（`viewport-fit=cover` + Capacitor 8 `SystemBars` `insetsHandling: 'css'`）。
- **单手拇指优先操作**：
  - 所有详情、表单、筛选、月历选择、24 小时时钟、搜索与日历精灵（小历 / Cali）均采用底部滑出抽屉（BottomSheet），并支持 Android 物理返回键逐层关闭。
  - **日程页**：顶部横向好友头像切换条、可左右滑动切换周次的 7 日日期条、按日时间线 + 一键整点快捷槽位、本周列表视图、悬浮主操作按钮（FAB）。
  - **下拉刷新与触觉反馈**：顶部下拉触发刷新，关键交互结合 `@capacitor/haptics` 提供轻触反馈。
  - **实时 WebSocket 与系统消息通知**：手机端不使用浏览器的 30 秒轮询，改为通过一次性票据连接后端 WebSocket（`POST /api/ws/ticket` + `GET /api/ws`）实时接收好友请求、预约请求、预约确认等动态；离开应用时结合 `@capacitor/local-notifications`（Web 预览降级为 Browser Notification API）弹出系统消息，点击通知可直达对应页面。新用户进入首页时自动弹出通知授权引导，授权后自动开启系统消息通知；在「我的 → 通知方式」可独立开关系统消息通知（关闭前需二次确认）与邮件消息通知（默认关闭）。
- **离线兜底与网络感知**：结合 `@capacitor/network` 监听网络状态，离线时展示顶部离线提示并保留最近同步的个人日程摘要（绝不缓存密码、CSRF 或 AI 令牌密钥）。
- **中英双语（设备本地保存）**：支持简体中文（默认）与 English 一键切换，仅保存在设备本地 `localStorage`（`dateme_locale`），每次请求自动携带 `X-DateMe-Language`，不修改后端数据库。
- **内置服务器连接配置**：手机端可在登录页或「我的 -> 服务器连接」填写并测试你的 DateMe 后端地址（支持 HTTPS 线上服务或局域网开发服务），通过 Capacitor 原生 HTTP（`CapacitorHttp` + `CapacitorCookies`）稳定维持会话 Cookie。

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 浏览器手机模式预览（对接本地 DateMe 后端）

确保 `DateMe_backend` 已运行在 `http://127.0.0.1:8080`（或设置环境变量 `DATEME_BACKEND_URL`），然后启动开发服务器：

```bash
npm run dev
```

访问 `http://localhost:5174`，在浏览器开发者工具中切换到手机视口（如 `390×844`）即可体验完整交互。

也可以直接构建后交由 `DateMe_backend` 托管静态资源：

```bash
npm run build
# 在 DateMe_backend 目录运行：
# ./bin/dateme -frontend ../DateMe_app/dist
```

### 3. 同步到 iOS / Android 原生工程

```bash
npm run build:mobile
```

- **打开 Android Studio**：
  ```bash
  npx cap open android
  ```
  需要安装 Android Studio、JDK 21 及 Android SDK API 36。

- **打开 Xcode（仅 macOS）**：
  ```bash
  npx cap open ios
  ```
  需要 macOS + Xcode 26+（本项目已默认启用 Swift Package Manager 与 `UIScene` 生命周期）。

### 4. 真机局域网热重载（仅开发期使用）

1. 启动前端监听局域网：`npm run dev`（默认监听 `0.0.0.0:5174`）
2. 临时传入 `CAP_SERVER_URL` 同步原生配置（不要提交含 `server.url` 的配置）：
   ```powershell
   $env:CAP_SERVER_URL = "http://<你的电脑局域网IP>:5174"
   npx cap sync
   Remove-Item Env:CAP_SERVER_URL
   ```
3. 打包发布前，务必不设置 `CAP_SERVER_URL` 重新执行 `npm run build:mobile`。

## 后端对接说明

- **登录方式**：邮箱密码登录、邮箱验证码登录、邮箱验证码注册及 OAuth/OIDC（如 Google）登录与注册均可在 iOS / Android 原生端直接工作。原生端通过 `@capacitor/browser`（Chrome Custom Tabs / `SFSafariViewController`）打开后端 `/api/auth/oidc/start?client=app&app_challenge=...`，授权完成后后端重定向回自定义深度链接 `dateme://auth/callback?ticket=...`，App 再携带本地随机 `verifier` 调用 `POST /api/auth/oidc/exchange` 换取会话 Cookie（新账号则进入设置昵称与密码的 `oidc-register` 步骤）。生产环境需为后端配置正式 HTTPS `PUBLIC_URL`，并在 OAuth 提供商后台登记 `${PUBLIC_URL}/api/auth/oidc/callback`。
- **日历精灵（小历 / Cali）**：Web 预览下使用 SSE 流式输出（`Accept: text/event-stream`）；在原生端自动使用后端内置的 JSON 响应模式（`Accept: application/json`），避免 `CapacitorHttp` 缓冲阻塞。
- **FCM 离线推送（Android 免费）**：已内置 `@capacitor/push-notifications` 与后端 FCM HTTP v1 接入。启用步骤：
  1. 在 [Firebase Console](https://console.firebase.google.com/) 创建免费 Spark 项目，为 Android 应用（包名 `com.dateme.app`）下载 `google-services.json`，放入 `DateMe_app/android/app/google-services.json`（已被 `.gitignore` 忽略）。
  2. 在 Firebase 项目设置 →「服务账号」生成私钥 JSON，放到 `DateMe_backend/.local/firebase-service-account.json`，并在 `DateMe_backend/.env` 配置 `FCM_CREDENTIALS_FILE=.local/firebase-service-account.json`。
  3. 对后端数据库执行迁移 0008（`go run ./cmd/dateme -migrate`），重新构建安装 App（`npm run build:mobile` + Android Studio / Gradle）并重启后端即可。未放置 `google-services.json` 时 App 仍可正常构建并通过 WebSocket + 原生本地通知运行。

## GitHub Release 自动打包发布

推送 `v*` 标签（如 `v1.0.0`）会自动触发 `.github/workflows/release-android.yml` 编译 Android APK 并创建 GitHub Release 供用户直接下载：

- 默认后端地址为 `http://8.152.103.207:8888`（可在仓库 Variables/Secrets 设置 `VITE_API_BASE_URL` 覆盖，或由用户在 App 内修改）。
- 如需让云端构建的 APK 内置 FCM 推送，可在仓库 Secrets 添加 `GOOGLE_SERVICES_JSON`（填入 `google-services.json` 原文或 Base64）。
- 如需使用固定正式签名证书支持后续无缝覆盖升级，可在仓库 Secrets 添加 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。

## 上架 App Store / Google Play 前检查清单

在提交正式商店审核前，请完成以下事项（无法在纯 Windows 环境中替代）：

1. **应用图标与启动页**：已生成全套像素风图标与启动页，如需替换可更新资源并同步。
2. **账号删除合规（Apple 5.1.1(v) / Google Play 要求）**：由于 DateMe 支持应用内注册账号，正式上架前需先在 `DateMe_backend` 补充完整的「注销/删除账号」接口并在「我的 -> 账号」中接入。
3. **iOS 隐私清单与签名**：在 Xcode 中配置 Team / Bundle ID，添加并核对 `PrivacyInfo.xcprivacy`，归档前确认 `Info.plist` 中 `ITSAppUsesNonExemptEncryption` 为 `false`。
4. **Android 签名与商店政策**：配置 Release keystore 生成 `.aab`，验证 Android 15/16 真机 Edge-to-Edge 安全区与 16 KB 页大小对齐；个人 Google Play 开发者账号需先完成 12 人 × 14 天封闭测试。
