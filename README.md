# dsh-asciify

> **给人类用户：不用自己看下面，直接把这个仓库链接发给你的 AI（DSH / Claude / Codex 等），让它照着下面的部署说明帮你装好就行。**

DeepSeek Harness (DSH) 的纯 ASCII 地球与月球空态背景插件。

- 默认在对话空态底部展示地球地平线，自动适配深色 / 浅色主题。
- **点击地球或月球本体**可丝滑缩放，在高空无缝跨屏巡航与近景地平线之间切换（点击空白处不误触）。
- 开始对话时自动消散退场并释放占用，回到新会话自动恢复。

## 效果展示

| 地球缩放（点击查看高清 MP4） | 月球缩放（点击查看高清 MP4） |
| :---: | :---: |
| [![地球缩放](assets/earth-zoom.gif)](assets/earth-zoom.mp4) | [![月球缩放](assets/moon-zoom.gif)](assets/moon-zoom.mp4) |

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

### 更新与卸载

- **更新**：在 `<REPO_DIR>` 执行 `git pull` 后重启 DSH（若修改了 `src/` 下源码，先执行 `pnpm install && pnpm run build:plugin`）。
- **卸载**：从 `<PROFILE_DIR>/package.json` 的 `dependencies` 与 `dsh.profile.bundles` 中移除 `dsh-asciify`，仅移除 `<PROFILE_DIR>/node_modules/dsh-asciify` 软链/联接（Windows 用 `cmd /c rmdir "<PROFILE_DIR>\node_modules\dsh-asciify"`，勿递归删除原目录），重启 DSH 即可。
