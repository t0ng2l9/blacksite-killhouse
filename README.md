# BLACKSITE // KILLHOUSE 04

- **开始日期**：2026-12-02
- **状态**：#已完成
- **技术栈**：TypeScript / Three.js / WebGL2 / GLSL / Web Audio API / Vite / Cloudflare Workers
- **一句话说明**：基于 WebGL2 的写实战术第一人称射击（FPS）微型杀伤屋关卡，纯程序化 PBR 材质、体积光、物理弹道与战术 AI。
- **在线试玩**：https://blacksite-killhouse.zetongliu219.workers.dev

---

## 目标

做一个体量小（单个雨夜工业 CQB 杀伤屋院落）但视觉与手感尽量向 AAA 看齐的浏览器端 FPS：
- 100% 纯程序化生成的 PBR 贴图（Albedo + Sobel 法线 + 粗糙度 + 金属度），包含雨后反光水洼、波纹集装箱、防爆沙袋、钢制高台。
- 精细建模的 MK-18 MOD-X 战术卡宾枪（全息瞄具红点、可拆卸消音器、PEQ-15 实时射线激光、枪灯、弹匣换弹动画、枪械检视）。
- 支持常规电影视角与 **Bodycam（执法记录仪广角畸变）** 视角切换，以及 **LIVE BREACH（波次对抗）** 和 **KILLHOUSE TRIAL（钢靶计时）** 双模式。

---

## 怎么跑起来

```bash
# 安装依赖并本地启动
npm install
npm run dev

# 类型检查与打包
npm run build

# 部署到 Cloudflare Workers / Pages
npm run deploy
```

---

## 模块划分

| 文件 | 职责 |
|---|---|
| `src/main.ts` | 主循环、第一人称移动/跳跃/蹲伏/Q&E探头物理、射线弹道判定 |
| `src/textures/PBRTextures.ts` | 纯程序化 PBR 材质合成引擎（湿地混凝土、集装箱、枪械金属等） |
| `src/engine/Environment.ts` | 黄昏暴风雨天空盒 Shader、PMREM 环境光反射、雨丝粒子、体积光锥 |
| `src/engine/PostProcessing.ts` | HalfFloat MSAA 合成器、UnrealBloom、色散/锐化/暗角/Bodycam 畸变 |
| `src/level/KillhouseLevel.ts` | 工业杀伤屋场景、可攀爬钢制斜坡与二层走廊、可引爆燃料桶、远景城市剪影 |
| `src/weapon/TacticalRifle.ts` | MK-18 MOD-X 多部件建模、弹簧阻尼后坐力、ADS 机瞄、换弹与检视动画 |
| `src/audio/SoundEngine.ts` | 零外部音频文件的 Web Audio 合成器（枪声、水泥院落混响、弹壳落地、脚步声） |
| `src/effects/EffectsSystem.ts` | 曳光弹、旋转抛壳、弹孔贴花、火花碎屑、手雷与油桶爆炸粒子 |
| `src/enemies/CombatSystem.ts` | 装甲哨兵与侦察无人机 AI、爆头判定、钢靶计时课程 |
| `src/ui/HudController.ts` | 战术罗盘、动态准星、命中反馈、击杀播报与 Bodycam 叠加层 |

---

## 踩过的坑

> 这一栏直接就是博客素材，遇到就问自己："这个能不能写成一篇？"

| 日期 | 问题 | 怎么解决的 | 已写成博客？ |
|---|---|---|---|
| 2026-12-02 | 浏览器或内嵌 Webview 中调用 `requestPointerLock()` 可能抛出未捕获 Promise 异常 | 对 `requestPointerLock()` 返回的 Promise 加 `.catch()` 兜底，即使未锁定指针也能正常进入游戏界面 | [ ] |
| 2026-12-02 | Bodycam 模式下 HUD 四角元素与 `REC` 水印/时间轴重叠 | 将 Bodycam 顶部和底部信息偏移至 HUD 面板内侧安全区，并微调镜头桶形畸变缩放系数 | [ ] |
| 2026-12-02 | Wrangler v4 创建 Pages 项目时自动迁移到新版 Workers Assets | 直接使用 `npm run deploy`（`npm run build && wrangler deploy`）部署静态资源到 `*.workers.dev` | [ ] |

---

## 待做

- [x] 程序化 PBR 贴图与雨夜水洼反射
- [x] MK-18 武器系统、ADS 全息瞄准与 Web Audio 音效
- [x] 部署至 Cloudflare 公网可访问
- [ ] 后续可扩展：更多武器切换（战术霰弹枪/手枪）、联机对战

---

## 复盘（项目结束后填）

**学到最多的是什么**：纯靠 Canvas2D 噪声+Sobel 法线+PMREM 环境贴图+后处理管线，不依赖任何外部美术/音频资源也能在浏览器做出强质感的三维写实画面。

**如果重做，会怎么做**：把射线检测和碰撞体按空间网格/BVH 分区，进一步支撑更大规模的室内外复合地图。

**下一步可以做什么更难的项目**：接入 WebRTC / WebSocket 多人联机同步，或增加屏幕空间反射（SSR）增强积水倒影真实度。
