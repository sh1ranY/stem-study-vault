import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';
import { english } from './locales/plugin';

// 界面默认英文；HUB_LANG=zh npm run dev 使用中文原文
export default defineConfig({
  plugins: [...(process.env.HUB_LANG === 'zh' ? [] : [english()]), react(), cloudflare()],
});
