// Builds the playground into dist/ (design 11.1):
// - base "./", so it works from any sub-path, such as GitHub Pages' /<repo>/;
// - one React and one CodeMirror, even through the linked editor;
// - the content security policy, written into the built page (design 8);
// - the repo's address for the page's links, from the build's environment (design 10).

import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { repoUrlFrom } from './src/content.ts';
import { CONTENT_SECURITY_POLICY } from './src/policy.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/**
 * Right after <meta charset>, ahead of every script and stylesheet. At build time only: the development
 * server's live reload needs connections the policy blocks.
 */
function contentSecurityPolicy(): Plugin {
  const charset = '<meta charset="utf-8" />';
  return {
    name: 'roundtrip-content-security-policy',
    apply: 'build',
    transformIndexHtml: (html) => {
      if (!html.includes(charset) || CONTENT_SECURITY_POLICY.includes('"')) throw new Error('index.html needs <meta charset="utf-8" /> for the policy.');
      return html.replace(charset, `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`);
    },
  };
}

export default defineConfig({
  root: here,
  base: './',
  plugins: [react(), contentSecurityPolicy()],
  define: {
    __REPO_URL__: JSON.stringify(repoUrlFrom(process.env) ?? ''),
  },
  resolve: {
    dedupe: ['react', 'react-dom', '@codemirror/state', '@codemirror/view', '@codemirror/language'],
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
});
