// Vercel serverless entrypoint. The Vercel project's root directory must be
// `server/`; server/vercel.json rewrites every request to this function.
import { createServerApp } from '../src/server.js';

const app = createServerApp();

export default app;
