import { ADA, type Api, BEN, CLEO, DAY, HOUR, MINUTE, makeApi } from './helpers';

let api: Api;
beforeEach(() => {
  api = makeApi();
});

const cancel = (booking: number, as: number) => api.post(`/bookings/${booking}/cancel`, as);

describe('cancelling a booking', () => {
  it('frees its seats', async () => {
    const event = await api.event({ capacity: 5 });
    const booking = await api.book(BEN, event, 5);
    const res = await cancel(booking, BEN);
    expect([res.status, res.body.status]).toEqual([200, 'cancelled']);
    expect((await api.get(`/events/${event}`)).body.seats_left).toBe(5);
  });

  it('cannot be done twice', async () => {
    const booking = await api.book(BEN, await api.event());
    await cancel(booking, BEN);
    expect((await cancel(booking, BEN)).status).toBe(409);
  });

  it('nobody else can do it', async () => {
    const booking = await api.book(BEN, await api.event());
    expect((await cancel(booking, CLEO)).status).toBe(403);
    expect(await api.status(booking)).toBe('confirmed');
  });
});

describe('notice', () => {
  // Confirmed seats need a day of notice. Booking moves the clock on by a minute.

  it('in time exactly a day before', async () => {
    const booking = await api.book(BEN, await api.event({ days: 2 }));
    api.clock.advance(23 * HOUR + 59 * MINUTE);
    expect((await cancel(booking, BEN)).status).toBe(200);
  });

  it('too late within a day of the start', async () => {
    const booking = await api.book(BEN, await api.event({ days: 1 }));
    expect((await cancel(booking, BEN)).status).toBe(409);
    expect(await api.status(booking)).toBe('confirmed');
  });

  it('the organizer needs none', async () => {
    const booking = await api.book(BEN, await api.event({ days: 1 }));
    expect((await cancel(booking, ADA)).status).toBe(200);
  });

  it('a waiting booking needs none', async () => {
    const event = await api.event({ days: 1, capacity: 2 });
    await api.book(CLEO, event, 2);
    const waiting = await api.book(BEN, event);
    expect((await cancel(waiting, BEN)).status).toBe(200);
  });

  it('nobody can cancel after the start', async () => {
    const booking = await api.book(BEN, await api.event({ days: 1 }));
    api.clock.advance(DAY);
    expect((await cancel(booking, ADA)).status).toBe(409);
  });
});
