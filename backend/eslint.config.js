import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'
import eslintConfigPrettier from 'eslint-config-prettier/flat'

// Mirrors frontend/eslint.config.js without the React plugins, and with
// Node globals instead of browser globals.
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.ts'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      // Last, so it can turn off any rule that would fight Prettier.
      eslintConfigPrettier,
    ],
    languageOptions: {
      globals: globals.node,
    },
  },
])
