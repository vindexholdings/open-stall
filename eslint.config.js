// @ts-check
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['docs/design-reference/approved-prototype/icons.js', 'docs/design-reference/approved-prototype/leaflet.js', 'apps/admin/**', '**/node_modules/**', '**/dist/**', '**/.expo/**', 'supabase/.temp/**'],
  },
]);
