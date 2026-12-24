import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import astro from 'eslint-plugin-astro';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'dist-e2e/', 'dist-e2e-keys/', '.astro/', 'node_modules/', 'public/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...astro.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  // Глобальні типи (ImageMetadata тощо) перевіряє TypeScript, no-undef для TS/Astro лише шкодить
  { files: ['**/*.ts', '**/*.astro'], rules: { 'no-undef': 'off' } },
];
