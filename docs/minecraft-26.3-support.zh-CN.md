# Minecraft Java 26.3 适配

核对日期：2026-10-19。此适配解决新建工程、整合包迁移目标目录及工作台创建工程被 26.2 上限拦截的问题，并补齐 26.3 新建资源包、数据包的描述格式。

## 版本与来源

复用现有版本目录、项目模板、Java 管理与工作台 MCP 服务，无新增 npm 依赖。继续采用官方构建插件和 MDK，避免另写构建或启动实现；许可证及上游归属沿用现有集成。随应用增加少量版本元数据，不内置游戏资源；实际构建、下载和运行仍需要相应工具与资源。

| 平台 | 内置 26.3 依赖 | Gradle / 插件 |
| --- | --- | --- |
| Fabric | Loader 0.19.5；Fabric API 0.164.0+26.3 | 9.6.0 / Loom 1.17.21 |
| Forge | 26.3-66.0.13 | 9.7.1 / ForgeGradle 7.0.31 |
| NeoForge | 26.3.0.94 | 9.2.1 / ModDevGradle 2.0.148 |
| Paper | 26.3.build.205-stable | 沿用插件模板 |
| Folia | 26.3.build.3-alpha | 沿用插件模板；测试版 |
| Spigot | 26.3-R0.1-SNAPSHOT | 沿用插件模板 |

联网目录按官方已发布版本刷新。更新前的目录缓存会刷新；离线回退时将内置 26.3 条目补入旧模组目录缓存。服务端插件目录升级缓存修订号，使用带 26.3 的官方快照回退。

- [Mojang 版本清单](https://piston-meta.mojang.com/mc/game/version_manifest_v2.json)：Java 25，`java-runtime-epsilon`。
- [Fabric 26.3 适配说明](https://www.fabricmc.net/2026/09/15/263.html)、[Loader 元数据](https://meta.fabricmc.net/v2/versions/loader/26.3)、[Fabric API 元数据](https://maven.fabricmc.net/net/fabricmc/fabric-api/fabric-api/maven-metadata.xml)。
- [Forge 26.3 MDK](https://maven.minecraftforge.net/net/minecraftforge/forge/26.3-66.0.13/forge-26.3-66.0.13-mdk.zip)：26.3 非混淆模板不再生成旧 mappings 配置。
- [NeoForge 26.3 官方模板](https://github.com/NeoForgeMDKs/MDK-26.3-ModDevGradle)、[版本元数据](https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml)。
- [Minecraft 26.3 发布说明](https://www.minecraft.net/en-us/article/minecraft-java-edition-26-3)：资源格式 97.1，数据格式 121.0；新建内容写入 `min_format` / `max_format`，函数目录采用 `function/`。

## 验证与边界

相关测试覆盖版本边界、首次离线/旧缓存回退、官方在线目录、Java 与 Gradle 配置、模板产物、资源包创建/校验/导出/导入，以及工作台实际 MCP 通道创建 Fabric 26.3 工程并回读；只读模式拒绝创建。验证日志保存在 `test-results/minecraft-26.3/`。

26.3 模板加入仓库及生成的 CI 构建矩阵。已有项目不会自动重写源码或升级依赖；迁移到 26.3 后的业务 API 变化仍需逐项处理。Quilt 26.3 不在已适配范围，物品可视化编辑与原版目录沿用原有版本限制。

本轮类型检查通过；包含实际 MCP 创建/回读的相关回归为 235 项通过，最终受影响服务回归为 56 项通过，包含官方在线目录的专项为 33 项通过（这些集合有重叠，不累加）。Fabric、Forge、NeoForge 的 26.3 模板均已实际 Gradle 构建成功，并检查生成了非 sources 的 JAR。Forge 续验约 30 秒通过（`forge-build-final.log`）；NeoForge 首次构建约 6 分 45 秒通过（`neoforge-build-final.log`）。

真实构建测试复用应用的 `managedJavaEnvironment`，解决 Windows 本机套接字目录引发的 Gradle 连接错误。首次 Forge 验证在约 22:27 宿主应用中断时停止，宿主退出原因未确定；用户要求继续后逐项运行，JVM 使用 ActiveProcessorCount=2、默认最大堆 1536 MiB，Gradle 限制两个 worker，已完成剩余构建。

界面冒烟通过：读取实际 `CreateProjectDialog` 源码，在 1440 像素浅色窗口和 390 像素深色窄窗口验证 Fabric / Forge / NeoForge 选择并提交 26.3，Paper / Spigot / Folia 可选择 26.3，Quilt 不展示 26.3，目录刷新和创建失败后保留输入并可重试。该检查使用实际组件与样式，IPC 使用测试替身；不等于已在打包应用中完成创建。日志为 `ui.log`，截图为 `create-1440.png`、`create-390.png`。复现命令：`node node_modules/vitest/vitest.mjs run --config test-results/minecraft-26.3/ui.vitest.config.mjs`。

游戏内 AI 点击和截图已接入 26.3 的 Fabric / Forge / NeoForge 精确发布包，固定使用 minecraft-mod-mcp v0.4.8。专用适配器使用 26.3 的 SDL 输入编号、公开 GUI API 和原版异步 GPU 截图接口；旧版本继续使用原适配器。实现、许可、维护方法及实测边界见 [模组真实交互测试](minecraft-mcp-integration.zh-CN.md)。

已在 Windows / Java 25 上，分别用 Fabric 0.19.5、Forge 26.3-66.0.13、NeoForge 26.3.0.94 的真实 26.3 客户端，通过实际 stdio MCP → 工作台桥接 → 原生测试服务 → 游戏控制 Mod，验证 GUI/状态读取、1280×720 原始 PNG、坐标点击打开选项、按钮索引返回标题页以及拒绝过期 revision，并检查真实截图。Forge / NeoForge 另验证 Escape 关闭选项页。证据为 `test-results/minecraft-26.3/` 中 `live-project`、`live-forge`、`live-neoforge` 下的 `mcp-live-result.json`。该验收使用隔离实例中的最小编译模组，不复制用户存档；不代表全部业务模组和世界内操作已经验证。各服务端核心运行及打包应用交互未在本轮验证。

本次 MCP 相关回归 218 项通过；下载、恢复及原生 MCP 的最终专项 42 项通过（与前者有重叠），三个已下载发布包的补丁保真检查通过，后端类型检查通过。首次运行另发现 XMCL / Undici 7 的 HTTP 错误传递不兼容，已在现有下载 dispatcher 中接入官方错误拦截器，验证真实下载库能够从 404 失败源切换到含 302 跳转的可用源；不升级或替换下载依赖。
