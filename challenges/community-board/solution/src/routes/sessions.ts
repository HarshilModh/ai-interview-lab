import { Router } from 'express';
import type { AuthService } from '../services/authService';

export function sessionRoutes(auth: AuthService): Router {
  const router = Router();

  router.post('/', (req, res) => {
    const user = auth.signIn(req.body?.email, req.body?.password);
    res.json({ userId: user.id, name: user.name, role: user.role });
  });

  return router;
}
