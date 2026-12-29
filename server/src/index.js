import { createServerApp } from './server.js';

let app;
try {
  app = createServerApp();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`SoteriaER API listening on http://localhost:${port}`);
});
