// eslint.config.mjs
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import next from 'eslint-config-next';
import globals from 'globals';

export default [
  // ignore บางโฟลเดอร์ตอน lint
  {
    // functions/ มี eslint config ของตัวเอง (CommonJS)
    ignores: ['.next/**', 'node_modules/**', 'dist/**', 'out/**', 'functions/**', 'next-env.d.ts', 'public/vendor/**'],
  },

  // กติกาพื้นฐาน JS + TS
  js.configs.recommended,
  ...tseslint.configs.recommended,

  // Next.js rules (core-web-vitals รวมอยู่ใน config ใหม่แล้ว)
  ...next,

  // ตั้งค่าภาษา/ตัวแปร global
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      // เติม custom rules ได้ตามต้องการ
      // 'no-console': ['warn', { allow: ['error', 'warn'] }],
    },
  },
];
