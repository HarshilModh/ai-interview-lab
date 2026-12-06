import express from 'express';
import { type Clock, systemClock } from './clock';
import type { Db } from './db/connection';
import { currentUser } from './middleware/currentUser';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { LoanRepository } from './repositories/loanRepository';
import { PaymentRepository } from './repositories/paymentRepository';
import { UserRepository } from './repositories/userRepository';
import { loanRoutes } from './routes/loans';
import { LoanService } from './services/loanService';
import { PaymentService } from './services/paymentService';

export function createApp(db: Db, clock: Clock = systemClock): express.Express {
  const loanRepo = new LoanRepository(db);
  const loans = new LoanService(loanRepo, clock);
  const payments = new PaymentService(new PaymentRepository(db), loanRepo, loans, clock);

  const app = express();
  app.use(express.json());
  app.use(currentUser(new UserRepository(db)));
  app.use('/loans', loanRoutes(loans, payments));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
