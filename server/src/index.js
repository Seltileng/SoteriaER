import { pathToFileURL } from 'node:url';

import express from 'express';

import { createServerApp } from './server.js';

const app = createServerApp({ app: express() });

const isDirectRun =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

// Vercel detects Express from this entrypoint and serves the default export.
// Only start a listener when the file is run directly outside Vercel.
if (!process.env.VERCEL && isDirectRun) {
  const port = Number(process.env.PORT) || 4000;
  app.listen(port, () => {
    console.log(`SoteriaER API listening on http://localhost:${port}`);
  });
}

export default app;
