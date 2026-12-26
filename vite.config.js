import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import chatHandler from './api/chat.js';
import registerHandler from './api/register.js';
import templatesHandler from './api/templates.js';

function createJsonMiddleware(handler, fallbackPayload = { error: 'Internal Error' }) {
  return (req, res) => {
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.statusCode = 200;
      res.end();
      return;
    }

    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }

    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', async () => {
      const fakeRes = {
        setHeader: (k, v) => {
          try {
            res.setHeader(k, v);
          } catch { }
        },
        status: (code) => {
          res.statusCode = code;
          return fakeRes;
        },
        json: (data) => {
          try {
            if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(data));
          } catch { }
          return fakeRes;
        },
        end: (data) => {
          res.end(data);
          return fakeRes;
        },
      };

      try {
        const parsedBody = body ? JSON.parse(body) : {};
        await handler({ method: 'POST', body: parsedBody }, fakeRes);
      } catch (err) {
        console.error('[DEV API Middleware Error]:', err);
        fakeRes.status(200).json(fallbackPayload);
      }
    });
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (!process.env.GEMINI_API_KEY) {
    process.env.GEMINI_API_KEY = env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY || '';
  }
  if (!process.env.VITE_GEMINI_API_KEY) {
    process.env.VITE_GEMINI_API_KEY = env.VITE_GEMINI_API_KEY || '';
  }
  if (!process.env.SUPABASE_URL) {
    process.env.SUPABASE_URL = env.SUPABASE_URL || env.VITE_SUPABASE_URL || '';
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    process.env.SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY || '';
  }

  return {
    plugins: [
      react(),
      {
        name: 'local-api-dev-middleware',
        configureServer(server) {
          server.middlewares.use(
            '/api/chat',
            createJsonMiddleware(chatHandler, {
              answer: 'Halo! Asisten AI KPP Pratama Rengat siap membantu Anda seputar perpajakan.',
            })
          );
          server.middlewares.use(
            '/api/register',
            createJsonMiddleware(registerHandler, {
              error: 'Gagal menghubungi endpoint registrasi.',
            })
          );
          server.middlewares.use(
            '/api/templates',
            createJsonMiddleware(templatesHandler, {
              error: 'Gagal menghubungi endpoint templates.',
            })
          );
        },
      },
    ],
    build: {
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/recharts')) return 'vendor-recharts';
            if (id.includes('node_modules/@supabase')) return 'vendor-supabase';
            if (
              id.includes('node_modules/react') ||
              id.includes('node_modules/react-dom') ||
              id.includes('node_modules/react-router')
            ) {
              return 'vendor-react';
            }
          },
        },
      },
    },
  };
});
