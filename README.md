# 微光 · LITTLE LIGHT

> 每一次重来，都不是白费。

一个关于「重来」的小小解谜，支持**简体中文 / English 双语**，并配有**全球排行榜**。
单文件游戏、零依赖服务端、离线也能玩；把过去的自己变成回声，一起点亮星门。

![首页](preview.png)
![游玩画面](gameplay.png)
![全球排行榜](leaderboard.png)

## 马上开始

```bash
# 需要 Node.js 18+，不需要 npm install
node server.mjs
# 打开 http://localhost:3000
```

也可以直接双击 `index.html` 离线游玩；排行榜在 `file://` 下会如实提示“需要部署或启动服务”，不会伪造数据。

- **桌面**：WASD / 方向键移动；`R` 结束本轮；`Z` 撤销上一轮；`Esc` 暂停；`M` 静音。
- **手机 / 平板**：自动显示方向键、结束本轮、撤销、重开按钮。

## 玩法

1. 每轮有一定星砂，每走一格消耗 1 粒；用尽时这一轮自动结束。
2. 按 `R` 结束本轮，刚才的你会变成一位**回声**。下一轮开始，它沿着你的路线重走一遍。
3. 踩上星印会点亮它，但每轮开始时所有星印都会熄灭。
4. 同一轮里，你和回声一起重新点亮**全部**星印，并让任意一位（现在的你，或任何过去的你）站进星门，就通关。

没有失败。九个夜晚，目标轮数依次为 **2 / 3 / 3 / 3 / 4 / 4 / 4 / 4 / 5**；
不超过目标轮数通关得三颗星，每夜还藏着一枚可选星屑。九关的目标轮数均由状态搜索验证为真实最少轮数。

## 中英双语

- 首次打开按浏览器语言自动选择：中文环境显示**微光**，其余环境显示 **LITTLE LIGHT**。
- 首页右上角的 `EN / 中文` 按钮一键切换；暂停菜单、帮助、星图、排行榜弹窗底部也都有语言切换。
- 切换后立即生效：标题、关卡名、提示、教程、结算、排行榜文案、离线/错误提示都会一起切换，无需刷新；当前所在关卡与游戏进度不受影响。
- 语言选择保存在本机存档里，下次打开保持上次选择。
- 九个夜晚的英文名：First Glimmer / Three Seals / Star Bridge / Mirror Pool / The Star Gate / Echo Cloister / A Thousand Lights / Full Circle / Daybreak。

## 全球排行榜

- 入口：首页的「全球排行榜」按钮、暂停菜单、星图弹窗、通关弹窗。
- 榜单按以下顺序排名：**星辉总数（高→低）→ 总轮数（低→高）→ 星屑数（高→低）→ 更早达成**。
- 星辉上限 27（9 夜 × 3 星），九夜全三星时总轮数为 32；星屑共 9 枚，只作同分时的次级比较。
- 榜上昵称 1–12 个字符，支持中文、英文、Emoji 等；不需要邮箱、手机号或密码。
- 第一次提交时，浏览器会生成一个随机匿名 token 保存在本机；同一浏览器之后通关会自动更新自己的成绩，服务端只保留更好的那份。
- 分数由服务端根据提交的**每夜最少轮数**重新计算星辉，客户端不能直接指定星辉和名次；服务端会校验关卡编号、最少轮数不低于该夜目标、昵称长度与字符、匿名 token 格式，并做请求频率限制。
- 说明：这是休闲向榜单，成绩由客户端上报、服务端做一致性校验，但不做账号体系或防作弊级的可信验证；适合朋友之间或公开小站使用。

### 数据与隐私

服务端只存：昵称、匿名 token、每夜最少轮数与星屑、计算得到的星辉/轮数/星屑、首次与最近提交时间。
不收集邮箱、IP 入库、设备指纹或任何分析数据。需要清空榜单时，删除 `data/leaderboard.json` 并重启服务即可。

## 部署到网上

### 方式 A：Docker（推荐，适用于 VPS / Fly.io / Railway / Render 等）

```bash
docker build -t little-light .
docker run -d --name little-light -p 3000:3000 \
  -v little-light-data:/app/data little-light
```

> **重要**：排行榜保存在 `/app/data/leaderboard.json`，请务必为 `/app/data` 挂载持久化磁盘（Persistent Disk / Volume）；否则容器重建后榜单会清空。
> 服务按单实例、单进程设计；内存中维护排名并持久化到 JSON 文件。不要同时开多个副本抢同一个数据文件。

平台设置：构建方式选 Dockerfile（或直接用 `node server.mjs` 作为 Start Command），容器端口 3000，健康检查路径 `/api/health`，挂载持久盘到 `/app/data`。

### 方式 B：任意支持 Node.js 的平台

- 启动命令：`node server.mjs`（或 `npm start`）
- Node 版本：18 或更高；没有第三方依赖。
- 环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口（大多数平台会自动注入） |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DATA_FILE` | `./data/leaderboard.json` | 榜单 JSON 的绝对/相对路径；确保目录可写且持久化 |
| `CORS_ORIGIN` | `*` | 允许跨域访问 API 的来源；同源部署无需设置 |

### 方式 C：静态托管 + 独立 API（可选）

游戏本体是单个 `index.html`，可以放在任意静态托管。只要把 `server.mjs` 单独部署到有持久盘的 Node 服务，然后在页面 `<head>` 里加：

```html
<meta name="little-light-api-base" content="https://你的-api-域名">
```

或在页面脚本前设置 `window.LITTLE_LIGHT_API_BASE = 'https://你的-api-域名'`，并把服务的 `CORS_ORIGIN` 设为你的静态站点域名即可。
若只做纯静态托管且没有 API：游戏照常可玩，排行榜会提示“服务暂时不可用”，不会崩、也不会展示假榜单。

## API（也可以自己接监控或脚本）

- `GET /api/leaderboard?limit=50&token=<anonymous-token>` → 前 N 名、总数、自己的名次与是否在榜；token 可省略。
- `POST /api/leaderboard`，JSON：

```json
{
  "token": "随机匿名标识（8–80 位字母数字、-、_）",
  "name": "昵称（1–12 字符）",
  "levels": [
    { "i": 0, "loops": 2, "shard": true },
    { "i": 1, "loops": 3, "shard": true }
  ]
}
```

`i` 是 0–8 的关卡序号，`loops` 是该夜的最佳轮数（不得低于该夜目标，上限 999），`shard` 是否拿到星屑。
服务端据此计算星辉并返回 `{ ok, rank, total, entry }`；同一 token 再次提交只会保留更好的成绩（昵称可改）。
- `GET /api/health` → `{ ok: true, name: "little-light", uptime }`。

错误返回 `{ ok: false, error: "invalid_name" | "invalid_levels" | "invalid_token" | "rate_limited" | ... }`，HTTP 400 / 429。
请求体上限 16 KB；每个 IP 每 10 分钟最多 60 次提交、每分钟最多 300 次读取（内存限流，重启后清零）。

## 文件

| 文件 | 说明 |
| --- | --- |
| `index.html` | 完整游戏（CSS/JS/音效全部内联，约 240 KB，无外部请求） |
| `server.mjs` | 零依赖 Node 服务：静态文件白名单 + 排行榜 API + JSON 持久化 |
| `package.json` | `npm start` / `npm run dev`（`node --watch server.mjs`） |
| `Dockerfile` / `.dockerignore` | 可直接构建的部署镜像 |
| `favicon.svg` / `robots.txt` | 站点小图标与爬虫声明 |
| `preview.png` / `gameplay.png` / `leaderboard.png` | 预览图 |
| `README.md` | 本文件 |

`server.mjs` 只对外提供白名单里的前端文件和 `/api/*`；`server.mjs`、`package.json`、`data/` 等不会作为静态文件被访问。

## 已验证

- 九个关卡在真实无头 Chromium 中按实际事件完整通关：9/9 夜、全部三星、全部星屑、终章结局与星图正常，页面零报错。
- 10 组玩法交互回归全部通过：阻挡不扣步、星砂耗尽自动生成回声、回声在星门里通关、多轮回声 + 星屑撤销快照、暂停/帮助/星图嵌套弹窗、按钮失焦、音效开关、触屏长按方向键与轻点、刷新后进度保留、`prefers-reduced-motion`。
- 13 组排行榜 API / 浏览器集成测试全部通过：空榜、非法昵称/token/关卡校验、服务端重算分数、同 token 只保留更好成绩、并列排序规则、重启后数据保留、静态文件白名单、不暴露 `server.mjs`/数据目录、真实页面提交上榜、两位玩家不同分数、刷新后名次与“我的名次”同步更新、榜单持久化，以及英文界面提交/切换语言保留已输入昵称。
- 10 组双语回归全部通过：英文浏览器自动英文、英文首页与游戏 HUD 无残留中文、暂停/帮助/星图/胜利弹窗切换、关卡名与提示实时更新、语言选择跨刷新保存、离线排行榜英文提示、英文手机布局 390×844 无横向溢出、中文环境默认中文。
- 首页、游玩、帮助、暂停、胜利、星图与排行榜均支持键盘焦点、焦点陷阱和 ARIA 标签。

---

晚安，记得给星星留一盏灯。
