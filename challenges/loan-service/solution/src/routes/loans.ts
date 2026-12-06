import { Router } from 'express';
import { userOf } from '../middleware/currentUser';
import type { LoanService } from '../services/loanService';
import type { PaymentService } from '../services/paymentService';
import { parseId } from '../utils/ids';

export function loanRoutes(loans: LoanService, payments: PaymentService): Router {
  const router = Router();

  router.post('/', (req, res) => {
    res.status(201).json(loans.requestLoan(userOf(res), req.body ?? {}));
  });

  router.get('/', (req, res) => {
    res.json({ items: loans.listLoans(userOf(res), req.query.status) });
  });

  router.get('/:id', (req, res) => {
    res.json(loans.getLoan(userOf(res), parseId(req.params.id, 'id')));
  });

  router.get('/:id/schedule', (req, res) => {
    res.json({ installments: loans.getSchedule(userOf(res), parseId(req.params.id, 'id')) });
  });

  router.post('/:id/fund', (req, res) => {
    res.json(loans.fund(userOf(res), parseId(req.params.id, 'id')));
  });

  router.get('/:id/payments', (req, res) => {
    res.json({ items: payments.listPayments(userOf(res), parseId(req.params.id, 'id')) });
  });

  router.post('/:id/payments', (req, res) => {
    res.json(payments.pay(userOf(res), parseId(req.params.id, 'id'), req.body?.amountCents));
  });

  return router;
}
