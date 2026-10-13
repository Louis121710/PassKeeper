"use strict";
const globals = require('globals');

const base = {
    rules: {
        'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
        'no-undef': 'error',
        'no-var': 'error',
        'prefer-const': 'warn',
        eqeqeq: ['warn', 'always', { null: 'ignore' }],
        'no-eval': 'error',
        'no-implied-eval': 'error',
        'no-new-func': 'error'
    }
};

module.exports = [
    { ignores: ['node_modules/', 'dist/', 'docs/', 'coverage/', '.venv/', '.claude/'] },
    { ...base, files: ['**/*.js'], languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { ...globals.node } } },
    // the interface: ES modules running in the browser
    { ...base, files: ['src/renderer/js/**/*.js', 'src/renderer/theme.js', 'src/renderer/chooser.js'], languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.browser, api: 'readonly', PKStrength: 'readonly', pk: 'readonly' } } },
    // shared files are loaded by both sides (module.exports when present, a window global otherwise)
    { ...base, files: ['src/shared/**/*.js', 'src/preload/**/*.js'], languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } } },
    { ...base, files: ['test/**/*.js'], languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { ...globals.node } } }
];
