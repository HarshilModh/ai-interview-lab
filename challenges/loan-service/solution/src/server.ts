import { createApp } from './app';
import { createDb } from './db/connection';

const port = Number(process.env.PORT ?? 8080);

createApp(createDb()).listen(port, () => {
  console.log(`loan-service listening on http://localhost:${port}`);
});
