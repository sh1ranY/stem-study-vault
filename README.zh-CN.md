![STEM Study Vault：讲义、练习和模考放在一起](assets/cover.jpg)

[English](README.md) · [本地运行](#本地运行) · [加入自己的课程](#加入自己的课程) · [部署上线](#部署上线)

# STEM Study Vault

给理工科课程用的自建学习台。每一讲的讲义、网课和题目都在同一页，读完一个概念可以马上练。计时模考和学习数据共用同一个题库。

我为自己在利物浦大学的课程做了它。公开版沿用私人版本的阅读、刷题和模考代码，课程内容换成了简短的原创示例，不含学校资料。

![卷积一讲：公式、回声示例和嵌在正文里的练习卡片](docs/images/lecture.jpg)

## 能做什么

| 功能 | 说明 |
| --- | --- |
| **读** | Markdown 讲义，支持 LaTeX 公式、表格、提示框和可保存的勾选框。练习卡片直接嵌在对应概念后面。 |
| **练** | 单选、多选、下拉填空和开放题。可以按文字或知识点搜索、收藏，只重做没做对的题。 |
| **考** | 截止时间由服务器决定，交卷前不返回答案和解析。草稿边写边存，换设备可以接着做。 |
| **看数据** | 首次答对率和最近答对率分开统计，列出易错知识点和每一讲的进度。 |
| **改** | 在网页上直接编辑讲义和题目。如果另一台设备先改过同一页，保存会被拒绝，不会互相覆盖。 |

| ![边界值题答对后，下方显示解析](docs/images/practice.jpg) | ![服务器计时的模考，还剩四分多钟](docs/images/mock.jpg) |
| :--- | :--- |
| 作答后显示解析 | 计时模考 |

## 本地运行

需要 Node.js 24，不需要账号或 API 密钥。

```sh
npm ci
npm run db:init
cp .dev.vars.example .dev.vars
HUB_LANG=zh npm run dev
```

另开一个终端载入示例课程，再打开 [localhost:5173](http://localhost:5173/)：

```sh
npm run seed
```

示例包含软件工程、数据库、信号与系统三门短课，共 12 讲、12 道练习和 3 套模考，全部原创，内容为英文。去掉 `HUB_LANG=zh` 就是英文界面。

## 怎么搭的

```mermaid
flowchart LR
    A["React 网页<br/>讲义、练习、模考"] -->|"JSON 接口"| B["Cloudflare Worker<br/>Hono"]
    B --> C[("D1（SQLite）<br/>讲义、题目、作答")]
    D["seed/<br/>Markdown + JSON"] -->|npm run seed| B
```

| 位置 | 内容 |
| --- | --- |
| [`src/`](src) | React 界面，`src/views/` 下每个文件是一个页面 |
| [`worker/`](worker) | 接口、服务器端的模考规则和单人登录 |
| [`migrations/`](migrations) | 数据库表结构 |
| [`seed/`](seed) | 示例课程 |
| [`locales/`](locales) | 英文词表，构建时替换中文原文 |

每次作答单独存一条，准确率和进度始终由完整历史算出。

## 加入自己的课程

复制 `seed/` 里的一个文件夹，例如 `seed/ELEC270`，然后改四处：

1. `course.json`：课程代码、名称和顺序
2. `L01.md`、`L02.md` 等：第一行 `# 标题`，下面是讲义
3. `questions.json`：每道题写明属于哪一讲
4. `papers.json`：模考和限时分钟数

运行 `npm run seed` 载入。它只补充新内容，保留你在网页上的修改。`npm run seed -- --replace` 会用文件覆盖。要把练习卡片放进讲义，列出题号即可：

```markdown
> [!practice] Convolve with an impulse
> - demo-elec270-02 | Treat the delay and the gain separately.
```

## 部署上线

应用运行在 Cloudflare Workers 上，一个密码，一个人用。

```sh
npx wrangler d1 create study_hub        # 把 database_id 填进 wrangler.jsonc
npm run db:init:remote
npx wrangler secret put LOGIN_PASSWORD
npx wrangler secret put SESSION_SECRET  # 任意一段长随机字符串
npm run deploy
```

没有设置密码时，所有页面都会跳到登录页，接口返回 401。同一地址连续输错 5 次会锁定 15 分钟。上传课程资料前请确认你有权使用。

## 检查与限制

`npm test` 检查示例答案、讲义与题目的链接、填空判分和英文词表。阅读、作答、模考和学习数据也在桌面 Chrome 里走过一遍，讲义页另外检查了手机宽度。

- 开放题由读者自评。
- 一次部署只供一个人使用，学生之间不能共享。
- 没有测量过对成绩的影响。

## 旧版本

2026 年 12 月以前，这个仓库是一个生成 Obsidian 讲义的 Codex skill，以及一个叫 Study Studio 的独立应用。两者都保留在 [`obsidian-skill` 标签](https://github.com/sh1ranY/stem-study-vault/tree/obsidian-skill)下。

## 许可证

[MIT](LICENSE)。这是[杨沛轩](https://github.com/sh1ranY)在 AI 协助下开发的学生项目。
