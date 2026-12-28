import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

export default [
  { ignores: ['dist', 'node_modules'] },
  {
    // Backend (Express) and its tests run on Node, not in the browser.
    files: ['server/**/*.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      globals: {
        ...globals.browser,
        ...globals.es2021,
      },
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...js.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      // Data fetching lives in effects and sets loading/error state before awaiting.
      // That is intentional here; the rule is aimed at derived-state cascades.
      'react-hooks/set-state-in-effect': 'off',
      'no-unused-vars': [
        'error',
        // JSX-only identifiers are used at render time; without eslint-plugin-react
        // the core rule cannot see `<Component />` as a reference.
        { varsIgnorePattern: '^(_|[A-Z])', argsIgnorePattern: '^(_|[A-Z])' },
      ],
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true, allowExportNames: ['useAuth'] },
      ],
    },
  },
];
