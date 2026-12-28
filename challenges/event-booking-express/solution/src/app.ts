import express from 'express';
import { type Clock, systemClock } from './clock';
import type { Db } from './db/connection';
import { currentUser } from './middleware/currentUser';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { UserRepository } from './repositories/userRepository';
import { bookingRoutes } from './routes/bookings';
import { eventRoutes } from './routes/events';
import { createServices } from './services';

export function createApp(db: Db, clock: Clock = systemClock): express.Express {
  const services = createServices(db, clock);
  const knownUser = currentUser(new UserRepository(db));

  const app = express();
  app.use(express.json());
  app.use('/events', knownUser, eventRoutes(services, clock));
  app.use('/bookings', knownUser, bookingRoutes(services));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
