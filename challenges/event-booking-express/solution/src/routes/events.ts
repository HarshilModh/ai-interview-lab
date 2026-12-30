import { Router } from 'express';
import type { Clock } from '../clock';
import { userOf } from '../middleware/currentUser';
import { methodNotAllowed } from '../middleware/errorHandler';
import type { Booking } from '../models/booking';
import type { Services } from '../services';
import { Fields } from '../utils/fields';
import { bookingJson, eventJson, pageJson } from './json';

const MAX_TITLE_LENGTH = 120;
const MAX_CAPACITY = 500;

export function eventRoutes({ events, bookings, waitlist }: Services, clock: Clock): Router {
  const router = Router();
  const toJson = (booking: Booking) => bookingJson(booking, waitlist.position(booking));

  router
    .route('/')
    .get((req, res) => {
      const query = new Fields(req.query);
      const availableOnly = query.flag('available');
      query.check();
      res.json(pageJson(events.listUpcoming(availableOnly, req.query), eventJson));
    })
    .post((req, res) => {
      const body = new Fields(req.body);
      const event = {
        title: body.text('title', MAX_TITLE_LENGTH),
        startsAt: body.futureTime('starts_at', clock.now()),
        capacity: body.wholeNumber('capacity', { min: 1, max: MAX_CAPACITY }),
        priceCents: body.wholeNumber('price_cents', { min: 0 }),
      };
      body.check();
      res.status(201).json(eventJson(events.createEvent(userOf(res), event)));
    })
    .all(methodNotAllowed);

  router
    .route('/:id(\\d+)')
    .get((req, res) => {
      res.json(eventJson(events.getEvent(Number(req.params.id))));
    })
    .all(methodNotAllowed);

  router
    .route('/:id(\\d+)/capacity')
    .patch((req, res) => {
      const body = new Fields(req.body);
      const capacity = body.wholeNumber('capacity', { min: 1, max: MAX_CAPACITY });
      body.check();
      res.json(eventJson(events.changeCapacity(userOf(res), Number(req.params.id), capacity)));
    })
    .all(methodNotAllowed);

  router
    .route('/:id(\\d+)/cancel')
    .post((req, res) => {
      res.json(eventJson(events.cancelEvent(userOf(res), Number(req.params.id))));
    })
    .all(methodNotAllowed);

  router
    .route('/:id(\\d+)/bookings')
    .get((req, res) => {
      res.json(pageJson(events.listBookings(userOf(res), Number(req.params.id), req.query), toJson));
    })
    .post((req, res) => {
      const body = new Fields(req.body);
      const seats = body.wholeNumber('seats', { min: 1 });
      body.check();
      res.status(201).json(toJson(bookings.book(userOf(res), Number(req.params.id), seats)));
    })
    .all(methodNotAllowed);

  return router;
}
