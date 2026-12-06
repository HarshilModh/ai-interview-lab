import { makeApi } from './helpers';

describe('signing in', () => {
  it('the right email and password sign you in', async () => {
    const res = await makeApi().raw.post('/sessions').send({ email: 'mia@example.com', password: 'mia-password-1' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ userId: 1, name: 'Mia', role: 'member' });
  });

  it('the email is matched without regard to case', async () => {
    const res = await makeApi().raw.post('/sessions').send({ email: 'Mia@Example.com', password: 'mia-password-1' });
    expect(res.status).toBe(200);
  });

  it('a wrong password is rejected with 401', async () => {
    const res = await makeApi().raw.post('/sessions').send({ email: 'mia@example.com', password: 'guess' });
    expect(res.status).toBe(401);
  });

  it('an unknown email is rejected with 401', async () => {
    const res = await makeApi().raw.post('/sessions').send({ email: 'nobody@example.com', password: 'mia-password-1' });
    expect(res.status).toBe(401);
  });

  it('board requests without a user are rejected with 401', async () => {
    const res = await makeApi().raw.get('/posts');
    expect(res.status).toBe(401);
  });
});
