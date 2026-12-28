import { createApp } from './app';
import { systemClock } from './clock';
import { createDb } from './db/connection';
import { seedEvents } from './db/seed';
import { createServices } from './services';

const port = Number(process.env.PORT ?? 8080);

const db = createDb();
seedEvents(createServices(db), systemClock);

createApp(db).listen(port, () => {
  console.log(`event-booking listening on http://localhost:${port}`);
});
