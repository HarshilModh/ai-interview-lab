import { Api, MINUTE, makeApi, resetToken } from './helpers';

const MIA_EMAIL = 'mia@example.com';

describe('password reset', () => {
  let api: Api;
  beforeEach(() => {
    api = makeApi();
  });

  const setPassword = (token: string, password = 'a-brand-new-one') =>
    api.raw.post(`/password-resets/${token}`).send({ password });
  const signIn = (password: string) => api.raw.post('/sessions').send({ email: MIA_EMAIL, password });

  it('asking for a reset answers 202 and emails a link to the account', async () => {
    const res = await api.raw.post('/password-resets').send({ email: MIA_EMAIL });
    expect(res.status).toBe(202);
    const emails = api.emailsTo(MIA_EMAIL);
    expect(emails).toHaveLength(1);
    expect(emails[0].body).toMatch(/token=[0-9a-f]{32}/);
  });

  it('asking to reset an unknown email answers the same as a known one', async () => {
    const known = await api.raw.post('/password-resets').send({ email: MIA_EMAIL });
    const unknown = await api.raw.post('/password-resets').send({ email: 'nobody@example.com' });
    expect(unknown.status).toBe(202);
    expect(unknown.body).toEqual(known.body);
    expect(api.emailsTo('nobody@example.com')).toEqual([]);
  });

  it('asking without an email is rejected with 400', async () => {
    const res = await api.raw.post('/password-resets').send({});
    expect(res.status).toBe(400);
  });

  it('a reset link sets a new password', async () => {
    const token = await resetToken(api, MIA_EMAIL);
    expect((await setPassword(token, 'a-brand-new-one')).status).toBe(204);
    expect((await signIn('a-brand-new-one')).status).toBe(200);
    expect((await signIn('mia-password-1')).status).toBe(401);
  });

  it('a reset link works only once', async () => {
    const token = await resetToken(api, MIA_EMAIL);
    expect((await setPassword(token, 'first-new-password')).status).toBe(204);
    const again = await setPassword(token, 'second-new-password');
    expect(again.status).toBe(400);
    expect((await signIn('first-new-password')).status).toBe(200);
  });

  it('a reset link still works just before 30 minutes have passed', async () => {
    const token = await resetToken(api, MIA_EMAIL);
    api.clock.advance(29 * MINUTE);
    expect((await setPassword(token)).status).toBe(204);
  });

  it('a reset link stops working after 30 minutes', async () => {
    const token = await resetToken(api, MIA_EMAIL);
    api.clock.advance(31 * MINUTE);
    const res = await setPassword(token);
    expect(res.status).toBe(400);
    expect((await signIn('mia-password-1')).status).toBe(200);
  });

  it('asking for a new link makes the earlier one stop working', async () => {
    const first = await resetToken(api, MIA_EMAIL);
    await resetToken(api, MIA_EMAIL);
    const res = await setPassword(first);
    expect(res.status).toBe(400);
  });

  it('the newest link works after asking twice', async () => {
    await resetToken(api, MIA_EMAIL);
    const second = await resetToken(api, MIA_EMAIL);
    expect((await setPassword(second)).status).toBe(204);
  });

  it('a new password shorter than 8 characters is rejected', async () => {
    const token = await resetToken(api, MIA_EMAIL);
    const res = await setPassword(token, 'short');
    expect(res.status).toBe(400);
    expect((await signIn('mia-password-1')).status).toBe(200);
  });

  it('an unknown reset link is rejected with 400', async () => {
    const res = await setPassword('0123456789abcdef0123456789abcdef');
    expect(res.status).toBe(400);
  });
});
