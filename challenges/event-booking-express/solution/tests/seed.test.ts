import { type Api, BEN, CLEO, makeApi } from './helpers';

let api: Api;
beforeEach(() => {
  api = makeApi();
});

describe('the sample data', () => {
  it('the service starts with upcoming events and a waitlist', async () => {
    api.addSampleEvents();
    const events = (await api.get('/events')).body.items;
    expect(events.map((event: { title: string }) => event.title).sort()).toEqual([
      'Chess evening',
      'Pottery workshop',
      'Rooftop concert',
    ]);
    expect((await api.get('/bookings', BEN)).body.items[0].status).toBe('confirmed');
    expect((await api.get('/bookings', CLEO)).body.items[0].status).toBe('waitlisted');
  });
});
