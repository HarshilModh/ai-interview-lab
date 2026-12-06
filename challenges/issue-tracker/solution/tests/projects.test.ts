import { ADA, CLEO, ELI, makeApi } from './helpers';

describe('projects', () => {
  it('a request without a user is rejected with 401', async () => {
    const res = await makeApi().raw.get('/projects');
    expect(res.status).toBe(401);
  });

  it('a request from an unknown user is rejected with 401', async () => {
    const res = await makeApi().get('/projects', 99);
    expect(res.status).toBe(401);
  });

  it('lists only the projects you belong to, with your role', async () => {
    const res = await makeApi().get('/projects', CLEO);
    expect(res.status).toBe(200);
    expect(res.body.items.map((p: { id: number; role: string }) => [p.id, p.role])).toEqual([
      [1, 'member'],
      [2, 'owner'],
    ]);
  });

  it('someone in no project gets an empty list', async () => {
    const res = await makeApi().get('/projects', ELI);
    expect(res.body.items).toEqual([]);
  });

  it('the owner is shown as the owner', async () => {
    const res = await makeApi().get('/projects', ADA);
    expect(res.body.items).toEqual([{ id: 1, name: 'Website', ownerId: ADA, role: 'owner' }]);
  });
});
