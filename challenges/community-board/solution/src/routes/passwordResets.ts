import { Router } from 'express';
import type { PasswordResetService } from '../services/passwordResetService';

export function passwordResetRoutes(resets: PasswordResetService): Router {
  const router = Router();

  router.post('/', (req, res) => {
    resets.requestReset(req.body?.email);
    res.status(202).json({ message: 'If that address has an account, a reset link is on its way.' });
  });

  router.post('/:token', (req, res) => {
    resets.resetPassword(req.params.token, req.body?.password);
    res.status(204).end();
  });

  return router;
}
