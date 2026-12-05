# 快速上手：在 Minecraft 里用 AI 设计并建造

本文按「第一次装好 → 建出第一栋房子」的顺序写，以 Windows 为例；Linux/macOS 用对应的 `.sh` 脚本，命令相同。各项操作的完整说明见 [mod-guide.md](mod-guide.md)。

## 0. 需要准备什么

| 项目 | 说明 |
|---|---|
| Minecraft 1.21.1 + NeoForge 21.1.x | 用启动器（Prism、CurseForge 等）建一个 NeoForge 实例 |
| Node.js ≥ 20 | https://nodejs.org ，装好后 `node -v` 能看到版本号 |
| JDK 21 | 只在自己编译 mod 时需要 |
| 一种 AI harness（二选一） | **Claude Code**：需要 Claude 订阅。**Antigravity CLI（`agy`）**：用 Google 账号，可跑 Gemini 等模型 |

一次设计在后台跑约 5–20 分钟，消耗的是你自己 harness 的订阅额度。

## 1. 取得仓库并编译 mod

```powershell
git clone <仓库地址> voxelcraft
cd voxelcraft\mod
.\gradlew.bat jar
```

产物是 `mod\build\libs\voxelcraft-0.1.0.jar`，把它复制到实例的 `mods\` 文件夹。仓库里的 `release\voxelcraft-0.1.0.jar` 是和源码同一次提交的构建，不想自己编译时直接用它。联机时，服务端和每个客户端都要装。

## 2. 登录 AI harness

**用 Claude（默认）**
```powershell
npm install -g @anthropic-ai/claude-code
claude auth login        # 选订阅账号登录
```

**用 Gemini（agy）**
1. 安装 Antigravity CLI，运行一次 `agy` 并完成 Google 登录。
2. 在 `<游戏目录>\voxelcraft` 文件夹里运行一次 `agy`，在提示时选择**信任该文件夹**，然后退出。无头会话不会弹出这个提示。
3. 用 `agy models` 看看有哪些模型可用，比如 `gemini-4-neon-high`。

## 3. 安装 AI 桥接

桥接是一个本机 Node 进程，mod 会自动启动它。它会调用你登录好的 harness，并负责渲染预览图。

```powershell
cd voxelcraft            # 仓库根目录
powershell -ExecutionPolicy Bypass -File scripts\install-bridge.ps1 -GameDir "<游戏目录>"            # 用 Claude
powershell -ExecutionPolicy Bypass -File scripts\install-bridge.ps1 -GameDir "<游戏目录>" -Agent agy # 用 Gemini
```

- **游戏目录**是包含 `mods\` 的那个文件夹，例如 Prism 实例的 `...\instances\<实例名>\minecraft`，官方启动器是 `%APPDATA%\.minecraft`。
- 脚本会下载一个无头浏览器（约 100 MB），装到 `<游戏目录>\voxelcraft\bridge\`。最后的自检应当全部是 ✓。

## 4. 配置（只有用 Gemini 时才需要）

先启动一次游戏，生成 `<游戏目录>\config\voxelcraft-common.toml`，然后编辑：

```toml
[bridge]
agent = "agy"                   # 默认是 "claude"
model = "gemini-4-neon-high"    # 可选，空 = harness 默认模型
effort = ""                     # 可选：low | medium | high | xhigh | max
agentPath = ""                  # agy / claude 不在 PATH 上时填完整路径
```

改完重启游戏，或在游戏里执行 `/voxelcraft bridge restart`。

## 5. 第一次使用（大约 10 分钟）

1. **进世界确认桥接就绪**：建一个创造模式世界，在聊天栏输入 `/voxelcraft bridge status`，应显示就绪和已登录。
2. **拿工具**：在创造物品栏的「VoxelCraft」标签页里拿**规划杖**、**空白图纸**和**建造机**。
3. **框选场地**：手持规划杖，**左键**点一个角，**右键**点对角，出现黄色线框。
   - 框要向下包含地面，AI 才会贴合地形。
   - 第一次建议框 30×20×30 左右；框越大，设计越慢。
4. **描述需求**：**Shift+右键**打开 VoxelCraft 界面，左边选中「＋ 新设计」。写下需求，比如「山坡上的两层日式茶屋，木结构，灰瓦，带外廊」，然后点**扫描并设计**。也可以直接在界面里输入两个角的坐标。
5. **等待**：界面会自动切到新任务，显示进度、每一轮的预览图和评审意见。期间可以继续玩，之后手持规划杖或蓝图 Shift+右键都能回到这里。
6. **领取**：完成后点聊天栏里的 **[领取]**，或者在任务的「概览」页点「取得蓝图」。
7. **预览**：手持蓝图，原位置会出现半透明虚影。需要换位置时，右键一个方块把蓝图移过去，或者在「放置」页输入坐标；**Alt+滚轮**切换旋转、镜像等工具，**Ctrl+滚轮**执行当前工具。
8. **建造**：
   - **创造模式**：手持蓝图 Shift+右键，在「放置」页点「立即建造」。不满意可以点聊天栏的 [撤销]。
   - **生存模式**：
     1. 放下建造机，右键打开，把蓝图放进左上角的槽。机器不会自己开工。
     2. 看界面右侧的材料核对：还需要多少、有多少、缺多少。
     3. 把材料放进机器，或者关联旁边的箱子：先 Shift+右键建造机，再 Shift+右键箱子。
     4. 核对表显示齐全（或者够先建一部分）后，点「开始」。速度会按蓝图大小自动调整。
     5. 蓝图挪到别处建、要把那里原有的树和地形清掉时，打开「清空范围」。
9. **不满意就修改**：在任务的「概览」页写修改意见（如「屋顶再陡一点，加个院门」），点「修改」。界面会切到新的修改任务（列表里标「↳」）。完成后，点「手中蓝图换成这一版」，手里的蓝图就换成新版，位置不变。

## 6. 常见问题

| 现象 | 处理 |
|---|---|
| `bridge status` 显示 NOT_INSTALLED | 第 3 步的 `-GameDir` 路径不对，桥接要装在 `<游戏目录>\voxelcraft\bridge\` |
| 显示未登录 | Claude：重新运行 `claude auth login`。agy：在终端运行一次 `agy` 登录，然后 `/voxelcraft bridge restart` |
| 找不到 node / claude / agy | 在 toml 里填 `bridge.node` 或 `bridge.agentPath` 的完整路径（启动器可能拿不到你终端里的 PATH） |
| 设计失败：额度用尽 | 订阅的时段额度用完了，等额度重置后再试，或换另一个 harness |
| 用 agy 时一直失败，或卡在第一步 | 确认已在 `<游戏目录>\voxelcraft` 里信任过工作区（见第 2 步）。如果还不行，把 `<游戏目录>\voxelcraft\jobs\<任务>\transcript.jsonl` 的最后几行发给开发者 |
| 设计里有些格子是空的，聊天栏提示「本游戏中不存在的方块」 | AI 用了不存在的方块 id。这些格子已跳过，不会被挖空。可以在「材料」页换成别的方块，或者让 AI 修改 |
| 设计任务一启动就失败，日志里路径在空格处断开 | 旧版桥接的问题，重新运行第 3 步安装新版桥接 |
| 虚影、界面显示异常 | 记下画质和光影设置，按 [mod-guide.md](mod-guide.md) 末尾的清单反馈 |

反馈问题时，请附上 `logs\latest.log` 中带 `[voxelcraft]` 的行，以及 `/voxelcraft bridge status` 的输出。
