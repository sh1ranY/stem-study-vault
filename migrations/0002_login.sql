-- 登录输错计数：同一 IP 连续输错 5 次锁 15 分钟
CREATE TABLE login_fail (
  ip TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  until INTEGER NOT NULL
);
