import { ADA, type Api, BEN, CLEO, DAY, HOUR, START, makeApi } from './helpers';

let api: Api;
beforeEach(() => {
  api = makeApi();
});

describe('publishing', () => {
  const CHESS = { title: 'Chess evening', starts_at: '2026-03-09T18:00:00Z', capacity: 20, price_cents: 500 };

  it('returns the new event', async () => {
    const res = await api.post('/events', BEN, CHESS);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: res.body.id,
      title: 'Chess evening',
      organizer: { id: BEN, name: 'Ben' },
      starts_at: '2026-03-09T18:00:00Z',
      capacity: 20,
      price_cents: 500,
      status: 'scheduled',
      seats_left: 20,
      waiting: 0,
    });
  });

  it.each([
    ['title', '  '],
    ['capacity', 0],
    ['price_cents', -1],
    ['starts_at', 'soon'],
  ])('rejects an invalid field: %s', async (field, value) => {
    const res = await api.post('/events', ADA, { ...CHESS, [field]: value });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields)).toEqual([field]);
  });

  it('rejects a start in the past', async () => {
    const starts_at = new Date(START - HOUR).toISOString();
    expect((await api.post('/events', ADA, { ...CHESS, starts_at })).status).toBe(400);
  });
});

describe('listing', () => {
  const titles = async (path: string) =>
    (await api.get(path)).body.items.map((event: { title: string }) => event.title);

  it('soonest first', async () => {
    await api.event({ title: 'Later', days: 9 });
    await api.event({ title: 'Sooner', days: 2 });
    await api.event({ title: 'Between', days: 5 });
    expect(await titles('/events')).toEqual(['Sooner', 'Between', 'Later']);
  });

  it('leaves out events that have started', async () => {
    await api.event({ title: 'Yesterday', days: 1 });
    await api.event({ title: 'Next week', days: 7 });
    api.clock.advance(2 * DAY);
    expect(await titles('/events')).toEqual(['Next week']);
  });

  it('leaves out cancelled events', async () => {
    const cancelled = await api.event({ title: 'Called off' });
    await api.event({ title: 'Still on' });
    await api.post(`/events/${cancelled}/cancel`);
    expect(await titles('/events')).toEqual(['Still on']);
  });

  it('available leaves out full events', async () => {
    const full = await api.event({ title: 'Full', capacity: 2 });
    await api.event({ title: 'Has room', capacity: 2 });
    await api.book(BEN, full, 2);
    expect(await titles('/events?available=true')).toEqual(['Has room']);
    expect((await api.get('/events')).body.total).toBe(2);
  });

  it('second page continues after the first', async () => {
    for (let day = 1; day <= 5; day++) await api.event({ title: `Day ${day}`, days: day });
    expect(await titles('/events?page=2&page_size=2')).toEqual(['Day 3', 'Day 4']);
    const res = await api.get('/events?page=2&page_size=2');
    expect(res.body).toMatchObject({ page: 2, page_size: 2 });
  });

  it('total counts every page', async () => {
    for (const days of [1, 2, 3]) await api.event({ days });
    expect((await api.get('/events?page_size=2')).body.total).toBe(3);
  });

  it.each(['page=0', 'page_size=0', 'page_size=51', 'page=two'])('rejects an invalid page: %s', async (query) => {
    expect((await api.get(`/events?${query}`)).status).toBe(400);
  });
});

describe('one event', () => {
  it('counts confirmed seats and waiting bookings', async () => {
    const event = await api.event({ capacity: 5 });
    await api.book(BEN, event, 3);
    await api.book(CLEO, event, 4);
    expect((await api.get(`/events/${event}`)).body).toMatchObject({ seats_left: 2, waiting: 1 });
  });

  it('unknown event is 404', async () => {
    const res = await api.get('/events/999');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'event not found' });
  });
});

describe('capacity', () => {
  it('organizer adds seats', async () => {
    const event = await api.event({ capacity: 5 });
    const res = await api.patch(`/events/${event}/capacity`, ADA, { capacity: 8 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ capacity: 8, seats_left: 8 });
  });

  it('only the organizer can change it', async () => {
    const event = await api.event({ capacity: 5 });
    expect((await api.patch(`/events/${event}/capacity`, BEN, { capacity: 50 })).status).toBe(403);
  });

  it('cannot go below the confirmed seats', async () => {
    const event = await api.event({ capacity: 5 });
    await api.book(BEN, event, 4);
    expect((await api.patch(`/events/${event}/capacity`, ADA, { capacity: 3 })).status).toBe(409);
    expect((await api.patch(`/events/${event}/capacity`, ADA, { capacity: 4 })).status).toBe(200);
  });
});

describe('cancelling an event', () => {
  it('cancels its bookings', async () => {
    const event = await api.event({ capacity: 3 });
    const confirmed = await api.book(BEN, event, 3);
    const waiting = await api.book(CLEO, event, 1);
    const res = await api.post(`/events/${event}/cancel`);
    expect([res.status, res.body.status]).toEqual([200, 'cancelled']);
    expect([await api.status(confirmed), await api.status(waiting)]).toEqual(['cancelled', 'cancelled']);
  });

  it('only the organizer can cancel it', async () => {
    expect((await api.post(`/events/${await api.event()}/cancel`, BEN)).status).toBe(403);
  });

  it('cannot be cancelled twice', async () => {
    const event = await api.event();
    await api.post(`/events/${event}/cancel`);
    expect((await api.post(`/events/${event}/cancel`)).status).toBe(409);
  });
});

describe('attendees', () => {
  it('organizer sees active bookings in order', async () => {
    const event = await api.event({ capacity: 4 });
    const first = await api.book(BEN, event, 3);
    const second = await api.book(CLEO, event, 2);
    const gone = await api.book(BEN, event, 1);
    await api.post(`/bookings/${gone}/cancel`, BEN);
    const res = await api.get(`/events/${event}/bookings`, ADA);
    expect(res.body.items.map((b: { id: number }) => b.id)).toEqual([first, second]);
  });

  it('others cannot see them', async () => {
    expect((await api.get(`/events/${await api.event()}/bookings`, BEN)).status).toBe(403);
  });
});

describe('who is asking', () => {
  it.each([{}, { 'X-User-Id': '99' }, { 'X-User-Id': 'ada' }])('a missing or unknown user gets 401: %p', async (headers) => {
    const res = await api.raw.get('/events').set(headers);
    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
  });

  it('an unknown path is a json 404', async () => {
    const res = await api.get('/nothing-here');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'not found' });
  });
});
