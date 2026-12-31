# dsh-asciify

[![dsh-asciify 官方宣传片（点击观看 1080p 有声高清 MP4）](assets/showcase.gif)](assets/showcase.mp4)

<p align="center">
  <a href="assets/showcase.mp4"><b>▶ 观看 1080p 有声高清宣传片（30s · 含配乐与音效）</b></a>
</p>

> **给人类用户：不用自己看下面，直接把这个仓库链接发给你的 AI（DSH / Claude / Codex 等），让它照着下面的部署说明帮你装好就行。**

DeepSeek Harness (DSH) 的纯 ASCII 地球与月球空态背景插件。

- 默认在对话空态底部展示地球地平线，自动适配深色 / 浅色主题；**点击地球或月球本体**可丝滑切换近景与高空无缝巡航。
- 支持切换**自定义动画模式**（点空态右下角极淡 `✦` 图标打开 Linear 风格配置浮层）：上传 MP4 / GIF 后类原生鲸鱼交互——点击空白丝滑涌现、播完或再点自动消散；默认配柔和「星空顶」背景（可开关），并可选开启「星尘汇聚」（汇聚后隐入纯黑、由外向内散回星空）。
- 开始对话时自动消散退场并彻底归零占用，回到新会话自动恢复。

## 效果展示

### 地球缩放（点击查看高清 MP4）

[![地球缩放](assets/earth-zoom.gif)](assets/earth-zoom.mp4)

### 月球缩放（点击查看高清 MP4）

[![月球缩放](assets/moon-zoom.gif)](assets/moon-zoom.mp4)

### 自定义绿幕抠像 · ASCII 字符（点击查看高清 MP4）

[![自定义绿幕抠像 ASCII](assets/custom-chroma-ascii.gif)](assets/custom-chroma-ascii.mp4)

### 自定义绿幕抠像 · 细腻点阵（点击查看高清 MP4）

[![自定义绿幕抠像 点阵](assets/custom-chroma-dot.gif)](assets/custom-chroma-dot.mp4)

---

## AI 部署指南（For AI Agents）

本仓库已包含可直接运行的构建产物（`index.js`、`client.js`、`cordis.patch.yml` 及 `src/celestial/maps/*.jpg`），**无需重新编译即可直接安装**。按以下步骤执行：

### 1. 克隆仓库到本地

选择一个持久目录 `<REPO_DIR>`（例如 Windows 下 `D:/dsh-asciify` 或 `~/.dsh/plugins/dsh-asciify`）：

```bash
git clone https://github.com/YUAN-27/dsh-asciify.git <REPO_DIR>
```

### 2. 定位 DSH Desktop Profile 目录

- **Windows**: `%USERPROFILE%\.dsh\profiles\desktop`
- **macOS / Linux**: `~/.dsh/profiles/desktop`

下文记为 `<PROFILE_DIR>`。操作前先备份 `<PROFILE_DIR>/package.json`（如复制为 `package.json.bak`）。

### 3. 将插件链接到 Profile 的 `node_modules`

- **Windows（无需管理员权限，使用目录联接 Junction）**：
  ```powershell
  cmd /c mklink /J "<PROFILE_DIR>\node_modules\dsh-asciify" "<REPO_DIR>"
  ```
- **macOS / Linux**：
  ```bash
  ln -sfn "<REPO_DIR>" "<PROFILE_DIR>/node_modules/dsh-asciify"
  ```

### 4. 注册到 `<PROFILE_DIR>/package.json`

保留原有配置，仅向以下两处追加 `dsh-asciify`（若已存在则更新，勿重复添加）：

1. `dependencies` 中加入（路径统一用正斜杠 `/`）：
   ```json
   "dsh-asciify": "file:<REPO_DIR_WITH_FORWARD_SLASHES>"
   ```
2. `dsh.profile.bundles` 数组末尾加入：
   ```json
   "dsh-asciify"
   ```

### 5. 校验并提示用户重启 DSH

1. 检查以下文件在链接目录中均存在：
   - `<PROFILE_DIR>/node_modules/dsh-asciify/package.json`
   - `<PROFILE_DIR>/node_modules/dsh-asciify/index.js`
   - `<PROFILE_DIR>/node_modules/dsh-asciify/client.js`
   - `<PROFILE_DIR>/node_modules/dsh-asciify/cordis.patch.yml`
2. 提示用户**完全重启 DSH 客户端**生效（仅 `Ctrl+R` 刷新不会重新加载宿主清单）。

### 6. 自定义动画素材须知（AI 部署完成后请务必主动告知用户）

为保持插件极致轻量化（不内置几十 MB 的 AI 抠图模型、不拖慢 DSH 内存与启动速度），插件内置的是**轻量绿幕 / 蓝幕 / 纯色 / 透明底抠像**。请在部署完成后主动提醒用户：

1. **导入前先确认视频素材是否符合要求**：优先使用**单一主体 + 绿幕 / 纯色 / 透明底**的短 MP4 或 GIF（推荐 3~6 秒），效果最干净锐利。
2. **如果素材是复杂实景背景**：建议先做一次预抠像处理（导出为**绿幕 MP4** 或**透明底 GIF**）再拖入插件：
   - **在线免折腾**：直接上传到 [unscreen.com](https://www.unscreen.com) 一键去背导出；
   - **交给 AI 本地跑开源工具**：用户也可以直接让你（AI Agent）调用 GitHub 开源视频/图像抠像项目 [PeterL1n/RobustVideoMatting](https://github.com/PeterL1n/RobustVideoMatting)（视频专用，不闪烁）或 [danielgatis/rembg](https://github.com/danielgatis/rembg) 提前把视频转成绿幕 MP4 后再导入插件。

### 更新与卸载

- **更新**：在 `<REPO_DIR>` 执行 `git pull` 后重启 DSH（若修改了 `src/` 下源码，先执行 `pnpm install && pnpm run build:plugin`）。
- **卸载**：从 `<PROFILE_DIR>/package.json` 的 `dependencies` 与 `dsh.profile.bundles` 中移除 `dsh-asciify`，仅移除 `<PROFILE_DIR>/node_modules/dsh-asciify` 软链/联接（Windows 用 `cmd /c rmdir "<PROFILE_DIR>\node_modules\dsh-asciify"`，勿递归删除原目录），重启 DSH 即可。
