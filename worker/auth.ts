import type { Context, MiddlewareHandler } from 'hono';
import type { Env } from './index';

// 单人密码登录。
// - 密码存在 Cloudflare 的加密变量 LOGIN_PASSWORD 里（用 `npx wrangler secret put LOGIN_PASSWORD` 设置），代码里没有。
// - 登录成功后发一个签名 Cookie（HttpOnly、Secure），180 天有效；改密码或换 SESSION_SECRET 会让所有设备重新登录。
// - 同一 IP 连续输错 5 次锁 15 分钟。
// - 没设密码时一律拒绝（DEV_OPEN=1 只在本地 .dev.vars 里用）。

const COOKIE = 'hub_session';
const DAYS = 180;
const enc = new TextEncoder();

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// 比较两个字符串的签名，耗时与内容无关
async function same(a: string, b: string, secret: string) {
  const [x, y] = await Promise.all([hmac(secret, a), hmac(secret, b)]);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.min(x.length, y.length); i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}
// 签名里带上密码的指纹：改了密码，旧 Cookie 自动失效
const fingerprint = (env: Env) => hmac(env.SESSION_SECRET, 'pw:' + env.LOGIN_PASSWORD);

async function makeToken(env: Env) {
  const exp = Date.now() + DAYS * 86400_000;
  return `${exp}.${await hmac(env.SESSION_SECRET, `${exp}.${await fingerprint(env)}`)}`;
}
async function validToken(env: Env, token: string | undefined) {
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || +exp < Date.now()) return false;
  return same(sig, await hmac(env.SESSION_SECRET, `${exp}.${await fingerprint(env)}`), env.SESSION_SECRET);
}
const readCookie = (c: Context) => (c.req.header('cookie') ?? '').split(/;\s*/).find((p) => p.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
const configured = (env: Env) => !!(env.LOGIN_PASSWORD && env.SESSION_SECRET);
const isDevOpen = (env: Env) => env.DEV_OPEN === '1';

export const requireLogin: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  if (isDevOpen(c.env)) return next();
  const p = new URL(c.req.url).pathname;
  if (p === '/login' || p === '/api/login' || p === '/icon.svg' || p === '/manifest.webmanifest') return next();
  if (configured(c.env) && (await validToken(c.env, readCookie(c)))) return next();
  if (p.startsWith('/api/')) return c.json({ error: '需要登录' }, 401);
  return c.redirect('/login' + (p !== '/' ? '?next=' + encodeURIComponent(p + new URL(c.req.url).search) : ''), 302);
};

export async function login(c: Context<{ Bindings: Env }>) {
  const env = c.env;
  if (!configured(env)) return c.json({ error: '网站还没有设置密码' }, 503);
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const now = Date.now();
  const row = await env.DB.prepare('SELECT n, until FROM login_fail WHERE ip = ?').bind(ip).first<{ n: number; until: number }>();
  if (row && row.until > now) return c.json({ error: `输错太多次了，${Math.ceil((row.until - now) / 60000)} 分钟后再试` }, 429);
  const { password } = await c.req.json<{ password?: string }>().catch(() => ({ password: '' }));
  if (!password || !(await same(password, env.LOGIN_PASSWORD, env.SESSION_SECRET))) {
    const n = (row && row.until <= now && row.n >= 5 ? 0 : row?.n ?? 0) + 1;
    await env.DB.prepare('INSERT OR REPLACE INTO login_fail (ip, n, until) VALUES (?, ?, ?)').bind(ip, n, n >= 5 ? now + 15 * 60000 : 0).run();
    return c.json({ error: n >= 5 ? '输错太多次了，15 分钟后再试' : `密码不对（还能试 ${5 - n} 次）` }, 401);
  }
  await env.DB.prepare('DELETE FROM login_fail WHERE ip = ?').bind(ip).run();
  const secure = new URL(c.req.url).protocol === 'https:' ? '; Secure' : '';
  c.header('Set-Cookie', `${COOKIE}=${await makeToken(env)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${secure}`);
  return c.json({ ok: true });
}

export function logout(c: Context) {
  c.header('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  return c.json({ ok: true });
}

export function loginPage(c: Context<{ Bindings: Env }>) {
  const ready = configured(c.env);
  return c.html(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>登录 · 学习台</title><link rel="icon" href="/icon.svg"><style>
:root{--bg:#FBF8F2;--card:#fff;--ink:#2B2A27;--muted:#857D6C;--line:#E4DED2;--accent:#9C4A2F;--bad:#A33A2A;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#16181B;--card:#1E2125;--ink:#E4E4E0;--muted:#80838A;--line:#2A2D31;--accent:#5DCAA5;--bad:#F09595;color-scheme:dark}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:15px/1.7 -apple-system,"PingFang SC",system-ui,sans-serif;padding:16px;box-sizing:border-box}
form{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:28px;width:100%;max-width:340px;box-sizing:border-box}
h1{font:600 22px "Songti SC",Georgia,serif;margin:0 0 4px}p{margin:0 0 18px;color:var(--muted);font-size:13.5px}
input{width:100%;box-sizing:border-box;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin-bottom:12px}
input:focus{outline:2px solid var(--accent);outline-offset:1px}
button{width:100%;font:inherit;font-weight:500;border:0;border-radius:8px;padding:10px;background:var(--accent);color:var(--bg);cursor:pointer}
#err{color:var(--bad);font-size:13.5px;min-height:1.5em;margin:10px 0 0}</style></head><body>
<form id="f"><h1>学习台</h1><p>${ready ? '输入密码。这台设备会记住登录 180 天。' : '网站还没有设置密码，暂时不能登录。'}</p>
<input id="pw" type="password" autocomplete="current-password" placeholder="密码" aria-label="密码" ${ready ? 'autofocus' : 'disabled'}>
<button ${ready ? '' : 'disabled'}>登录</button><div id="err" role="alert"></div></form>
<script>
const f=document.getElementById('f'),err=document.getElementById('err');
f.addEventListener('submit',async e=>{e.preventDefault();err.textContent='';
const pw=document.getElementById('pw').value;if(!pw){err.textContent='先输入密码';return}
const r=await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:pw})});
const j=await r.json().catch(()=>({}));
if(r.ok){const n=new URLSearchParams(location.search).get('next');location.href=(n&&n.startsWith('/')&&!n.startsWith('//')?n:'/')+(n&&n.includes('#')?'':location.hash)}else err.textContent=j.error||'登录失败';});
</script></body></html>`);
}
