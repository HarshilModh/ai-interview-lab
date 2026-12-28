import { ADA, type Api, BEN, CLEO, DEV, ELI, makeApi } from './helpers';

let api: Api;
beforeEach(() => {
  api = makeApi();
});

describe('joining', () => {
  it('a booking that does not fit waits', async () => {
    const event = await api.event({ capacity: 5 });
    await api.book(BEN, event, 4);
    expect(await api.status(await api.book(CLEO, event, 2))).toBe('waitlisted');
  });

  it('a booking that fits still waits behind others', async () => {
    const event = await api.event({ capacity: 5 });
    await api.book(BEN, event, 4);
    await api.book(CLEO, event, 2);
    expect(await api.status(await api.book(DEV, event, 1))).toBe('waitlisted');
  });

  it('position counts from one', async () => {
    const event = await api.event({ capacity: 1 });
    await api.book(BEN, event);
    const positions = [];
    for (const user of [CLEO, DEV, ELI]) {
      const booking = await api.book(user, event);
      positions.push((await api.get(`/bookings/${booking}`)).body.waitlist_position);
    }
    expect(positions).toEqual([1, 2, 3]);
  });
});

describe('filling free seats', () => {
  it('the longest waiting goes first', async () => {
    const event = await api.event({ capacity: 2 });
    const taken = await api.book(BEN, event, 2);
    const first = await api.book(CLEO, event, 2);
    const second = await api.book(DEV, event, 2);
    await api.post(`/bookings/${taken}/cancel`, BEN);
    expect([await api.status(first), await api.status(second)]).toEqual(['confirmed', 'waitlisted']);
  });

  it('several bookings can be confirmed at once', async () => {
    const event = await api.event({ capacity: 4 });
    const taken = await api.book(BEN, event, 4);
    const waiting = [];
    for (const user of [CLEO, DEV, ELI]) waiting.push(await api.book(user, event, 1));
    await api.post(`/bookings/${taken}/cancel`, BEN);
    for (const booking of waiting) expect(await api.status(booking)).toBe('confirmed');
    expect((await api.get(`/events/${event}`)).body.seats_left).toBe(1);
  });

  it('a small booking does not overtake a large one', async () => {
    const event = await api.event({ capacity: 4 });
    await api.book(BEN, event, 2);
    const taken = await api.book(CLEO, event, 2);
    const large = await api.book(DEV, event, 3);
    const small = await api.book(ELI, event, 1);
    await api.post(`/bookings/${taken}/cancel`, CLEO);
    expect([await api.status(large), await api.status(small)]).toEqual(['waitlisted', 'waitlisted']);
  });

  it('a large booking leaving the queue lets the next in', async () => {
    const event = await api.event({ capacity: 4 });
    await api.book(BEN, event, 3);
    const large = await api.book(DEV, event, 3);
    const small = await api.book(ELI, event, 1);
    await api.post(`/bookings/${large}/cancel`, DEV);
    expect(await api.status(small)).toBe('confirmed');
  });

  it('added seats go to the waitlist', async () => {
    const event = await api.event({ capacity: 2 });
    await api.book(BEN, event, 2);
    const waiting = await api.book(CLEO, event, 2);
    const res = await api.patch(`/events/${event}/capacity`, ADA, { capacity: 5 });
    expect(await api.status(waiting)).toBe('confirmed');
    expect(res.body).toMatchObject({ seats_left: 1, waiting: 0 });
  });
});
