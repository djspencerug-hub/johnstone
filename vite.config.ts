import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {build as esbuild} from 'esbuild';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';

const ROOT_DIR =
  typeof import.meta.dirname === 'string'
    ? import.meta.dirname
    : path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Builds pure-JS Cloudflare Worker bundles (dist-worker/worker.js + dist/_worker.js)
      // and emits Pages routing + Workers .assetsignore with zero TypeScript files in dist/.
      {
        name: 'cloudflare-worker-bundle',
        apply: 'build',
        async closeBundle(error?: Error): Promise<void> {
          if (error) {
            return;
          }
          const distDir = path.resolve(ROOT_DIR, 'dist');
          const workerOutDir = path.resolve(ROOT_DIR, 'dist-worker');
          const workerEntry = path.resolve(ROOT_DIR, 'cloudflare/worker.ts');

          if (!fs.existsSync(distDir) || !fs.existsSync(workerEntry)) {
            return;
          }

          fs.mkdirSync(workerOutDir, {recursive: true});

          const buildResult = await esbuild({
            entryPoints: [workerEntry],
            outfile: path.resolve(workerOutDir, 'worker.js'),
            bundle: true,
            format: 'esm',
            platform: 'browser',
            target: 'es2022',
            conditions: ['workerd', 'worker', 'browser'],
            mainFields: ['browser', 'module', 'main'],
            minify: true,
            treeShaking: true,
            write: true,
            define: {
              'process.env.NODE_ENV': '"production"',
            },
          });

          if (buildResult.errors.length === 0) {
            fs.copyFileSync(
              path.resolve(workerOutDir, 'worker.js'),
              path.resolve(distDir, '_worker.js'),
            );
          }

          fs.writeFileSync(
            path.resolve(distDir, '_routes.json'),
            JSON.stringify(
              {
                version: 1,
                include: ['/api/*', '/admin', '/admin.html', '/robots.txt', '/sitemap.xml'],
                exclude: ['/assets/*'],
              },
              null,
              2,
            ) + '\n',
            'utf8',
          );

          fs.writeFileSync(
            path.resolve(distDir, '.assetsignore'),
            ['_worker.js', '_worker.js.map', '_routes.json'].join('\n') + '\n',
            'utf8',
          );
        },
      },
    ],
    build: {
      chunkSizeWarningLimit: 600,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              },
              {
                name: 'vendor-supabase',
                test: /node_modules[\\/]@supabase[\\/]/,
              },
              {
                name: 'vendor-ui',
                test: /node_modules[\\/](lucide-react|motion|framer-motion)[\\/]/,
              },
            ],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
