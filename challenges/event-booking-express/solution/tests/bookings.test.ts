import { ADA, type Api, BEN, CLEO, DAY, DEV, makeApi } from './helpers';

let api: Api;
beforeEach(() => {
  api = makeApi();
});

describe('booking seats', () => {
  it('returns the new booking', async () => {
    const event = await api.event({ price_cents: 1500 });
    const res = await api.post(`/events/${event}/bookings`, BEN, { seats: 2 });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: res.body.id,
      event_id: event,
      event_title: 'Pottery workshop',
      user: { id: BEN, name: 'Ben' },
      seats: 2,
      status: 'confirmed',
      total_cents: 3000,
      waitlist_position: null,
      created_at: '2026-03-02T09:00:00Z',
    });
  });

  it('can take the last seats', async () => {
    const event = await api.event({ capacity: 5 });
    await api.book(BEN, event, 3);
    expect(await api.status(await api.book(CLEO, event, 2))).toBe('confirmed');
  });

  it.each([0, -1, 'many', null])('rejects an invalid number of seats: %p', async (seats) => {
    const event = await api.event();
    expect((await api.post(`/events/${event}/bookings`, BEN, { seats })).status).toBe(400);
  });

  it('rejects more seats than the event has', async () => {
    const event = await api.event({ capacity: 2 });
    expect((await api.post(`/events/${event}/bookings`, BEN, { seats: 3 })).status).toBe(409);
  });

  it('unknown event is 404', async () => {
    expect((await api.post('/events/999/bookings', BEN, { seats: 1 })).status).toBe(404);
  });

  it('refused once the event has started', async () => {
    const event = await api.event({ days: 1 });
    api.clock.advance(DAY);
    expect((await api.post(`/events/${event}/bookings`, BEN, { seats: 1 })).status).toBe(409);
  });

  it('refused for a cancelled event', async () => {
    const event = await api.event();
    await api.post(`/events/${event}/cancel`);
    expect((await api.post(`/events/${event}/bookings`, BEN, { seats: 1 })).status).toBe(409);
  });
});

describe('seats per person', () => {
  it('at most six over all bookings', async () => {
    const event = await api.event({ capacity: 20 });
    await api.book(BEN, event, 4);
    expect((await api.post(`/events/${event}/bookings`, BEN, { seats: 3 })).status).toBe(409);
    expect((await api.post(`/events/${event}/bookings`, BEN, { seats: 2 })).status).toBe(201);
  });

  it('waiting seats count', async () => {
    const event = await api.event({ capacity: 6 });
    await api.book(CLEO, event, 5);
    await api.book(BEN, event, 4);
    expect((await api.post(`/events/${event}/bookings`, BEN, { seats: 3 })).status).toBe(409);
  });

  it('cancelled seats do not count', async () => {
    const event = await api.event({ capacity: 20 });
    await api.post(`/bookings/${await api.book(BEN, event, 6)}/cancel`, BEN);
    expect((await api.post(`/events/${event}/bookings`, BEN, { seats: 6 })).status).toBe(201);
  });

  it('each event has its own limit', async () => {
    await api.book(BEN, await api.event(), 6);
    expect((await api.post(`/events/${await api.event()}/bookings`, BEN, { seats: 6 })).status).toBe(201);
  });
});

describe('prices', () => {
  const total = async (price_cents: number, seats: number) => {
    const event = await api.event({ price_cents });
    return (await api.post(`/events/${event}/bookings`, BEN, { seats })).body.total_cents;
  };

  it('three seats pay the full price', async () => {
    expect(await total(1000, 3)).toBe(3000);
  });

  it('four seats get ten percent off', async () => {
    expect(await total(1000, 4)).toBe(3600);
  });

  it('the discount is rounded half up on the whole booking', async () => {
    expect(await total(1249, 5)).toBe(5620);
  });

  it('a free event costs nothing', async () => {
    expect(await total(0, 5)).toBe(0);
  });
});

describe('one booking', () => {
  it('seen by its owner and the organizer', async () => {
    const booking = await api.book(BEN, await api.event());
    expect((await api.get(`/bookings/${booking}`, BEN)).status).toBe(200);
    expect((await api.get(`/bookings/${booking}`, ADA)).status).toBe(200);
  });

  it('hidden from everyone else', async () => {
    const booking = await api.book(BEN, await api.event());
    expect((await api.get(`/bookings/${booking}`, CLEO)).status).toBe(403);
  });

  it('unknown booking is 404', async () => {
    expect((await api.get('/bookings/999', BEN)).status).toBe(404);
  });
});

describe('my bookings', () => {
  it('newest first with cancelled ones', async () => {
    const event = await api.event();
    const first = await api.book(BEN, event);
    const second = await api.book(BEN, event);
    const third = await api.book(BEN, event);
    await api.post(`/bookings/${second}/cancel`, BEN);
    const res = await api.get('/bookings', BEN);
    expect(res.body.items.map((b: { id: number; status: string }) => [b.id, b.status])).toEqual([
      [third, 'confirmed'],
      [second, 'cancelled'],
      [first, 'confirmed'],
    ]);
  });

  it('only your own', async () => {
    const event = await api.event();
    await api.book(CLEO, event);
    const mine = await api.book(DEV, event);
    const res = await api.get('/bookings', DEV);
    expect(res.body.items.map((b: { id: number }) => b.id)).toEqual([mine]);
  });
});
