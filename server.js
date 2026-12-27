import express from 'express';
import { importArticle } from './importer.js';

const app = express();
app.disable('x-powered-by');
app.post('/api/article', express.json({ limit: '6kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!/^(localhost|127\.0\.0\.1)$/.test(req.hostname) ||
      (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) {
    return res.status(403).json({ error: 'Open VeriChain on localhost to import articles.' });
  }
  if (typeof req.body?.url !== 'string' || !req.body.url.trim()) {
    return res.status(400).json({ error: 'Enter a public article URL.' });
  }
  try {
    res.json(await importArticle(req.body.url));
  } catch (error) {
    res.status(error.status || 422).json({ error: error.message });
  }
});

if (process.argv.includes('--dev')) {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true } });
  app.use(vite.middlewares);
} else {
  app.use(express.static('dist'));
}

const port = Number(process.env.PORT || 3000);
app.listen(port, '127.0.0.1', () => console.log(`VeriChain: http://localhost:${port}`));
