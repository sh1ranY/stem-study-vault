![STEM Study Vault: lectures, practice and mock exams in one place](assets/cover.jpg)

[中文说明](README.zh-CN.md) · [Run it](#run-it) · [Add a course](#add-your-own-course) · [Put it online](#put-it-online)

# STEM Study Vault

A self-hosted study desk for technical courses. Each lecture page holds the notes, the videos and the questions that belong to it, so you can read an idea and test it on the same page. Timed mock exams and a progress view use the same question bank.

I built it for my own modules at Liverpool. This public edition shares the reading, practice and exam code of my private version, with small original courses in place of university material.

![A lecture on convolution with formulas, a worked echo example and a practice card in the text](docs/images/lecture.jpg)

## What it does

| Part | Details |
| --- | --- |
| **Read** | Markdown notes with LaTeX formulas, tables, callouts and checkboxes that save. Practice cards sit inside the text, right after the idea they test. |
| **Practise** | Single and multiple choice, fill-in blanks and open questions. Search by text or topic, bookmark, and retry only what you missed. |
| **Sit a mock** | The server sets the deadline and withholds answers and solutions until you submit. Drafts save as you type and carry over to another device. |
| **Review** | First-try accuracy kept apart from the latest try, weak topics, and progress for each lecture. |
| **Edit** | Change notes and questions in the browser. If another device changed the same page first, the save is refused and nothing is overwritten. |

| ![A boundary-value question answered correctly, with the solution below](docs/images/practice.jpg) | ![A mock exam with four minutes left on the server clock](docs/images/mock.jpg) |
| :--- | :--- |
| Practice with the solution shown after answering | A timed mock exam |

## Run it

You need Node.js 24. No account or API key is required.

```sh
npm ci
npm run db:init
cp .dev.vars.example .dev.vars
npm run dev
```

In a second terminal, load the demo courses and open [localhost:5173](http://localhost:5173/):

```sh
npm run seed
```

The demo has three short courses in software engineering, databases, and signals and systems: 12 lectures, 12 practice questions and three mock exams, all original. The interface is in English. `HUB_LANG=zh npm run dev` switches it to Chinese.

## How it is built

```mermaid
flowchart LR
    A["React app<br/>notes, practice, exams"] -->|"JSON API"| B["Cloudflare Worker<br/>Hono"]
    B --> C[("D1 (SQLite)<br/>notes, questions, attempts")]
    D["seed/<br/>Markdown + JSON"] -->|npm run seed| B
```

| Path | Contents |
| --- | --- |
| [`src/`](src) | The React interface. Each file in `src/views/` is one page. |
| [`worker/`](worker) | The API, server-side exam rules and the single-user login |
| [`migrations/`](migrations) | The database schema |
| [`seed/`](seed) | The demo courses |
| [`locales/`](locales) | English text, applied to the Chinese source when the app is built |

Every answer is stored as its own row, so accuracy and progress are always computed from the full history.

## Add your own course

Copy a folder in `seed/`, for example `seed/ELEC270`, and edit four things:

1. `course.json`: the code, name and order
2. `L01.md`, `L02.md` and so on: a `# Title` line followed by the notes
3. `questions.json`: each question names the lecture it belongs to
4. `papers.json`: mock exams with a time limit in minutes

Then run `npm run seed`. It adds new content and keeps edits made in the browser. `npm run seed -- --replace` overwrites them with your files. To place a practice card inside the notes, list the question IDs:

```markdown
> [!practice] Convolve with an impulse
> - demo-elec270-02 | Treat the delay and the gain separately.
```

## Put it online

The app runs on Cloudflare Workers with one password for one person.

```sh
npx wrangler d1 create study_hub        # copy the database_id into wrangler.jsonc
npm run db:init:remote
npx wrangler secret put LOGIN_PASSWORD
npx wrangler secret put SESSION_SECRET  # any long random string
npm run deploy
```

Until a password is set, every page redirects to the login screen and the API returns 401. Five wrong passwords lock an address for 15 minutes. Check that you are allowed to upload your course files before adding them.

## Checks and limits

`npm test` checks the demo answers, the links between notes and questions, blank marking and the English text. Reading, answering, a mock exam and the progress page were also checked in desktop Chrome, and a lecture page at phone width.

- Open questions are marked by the reader.
- There is one user per deployment and no sharing between students.
- I have not measured whether it improves grades.

## Earlier version

Until December 2026 this repository held a Codex skill that wrote Obsidian notes, together with a separate app called Study Studio. Both remain available under the [`obsidian-skill` tag](https://github.com/sh1ranY/stem-study-vault/tree/obsidian-skill).

## License

[MIT](LICENSE). This is a student project by [Peixuan Yang](https://github.com/sh1ranY), developed with AI assistance.
