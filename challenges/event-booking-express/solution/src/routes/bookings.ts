import { Router } from 'express';
import { userOf } from '../middleware/currentUser';
import { methodNotAllowed } from '../middleware/errorHandler';
import type { Booking } from '../models/booking';
import type { Services } from '../services';
import { bookingJson, pageJson } from './json';

export function bookingRoutes({ bookings, waitlist }: Services): Router {
  const router = Router();
  const toJson = (booking: Booking) => bookingJson(booking, waitlist.position(booking));

  router
    .route('/')
    .get((req, res) => {
      res.json(pageJson(bookings.listMine(userOf(res), req.query), toJson));
    })
    .all(methodNotAllowed);

  router
    .route('/:id(\\d+)')
    .get((req, res) => {
      res.json(toJson(bookings.getBooking(userOf(res), Number(req.params.id))));
    })
    .all(methodNotAllowed);

  router
    .route('/:id(\\d+)/cancel')
    .post((req, res) => {
      res.json(toJson(bookings.cancel(userOf(res), Number(req.params.id))));
    })
    .all(methodNotAllowed);

  return router;
}
