import { Api, BEN, CLEO, DEV, ELI, MOBILE, WEBSITE, fileIssue, makeApi } from './helpers';

interface IssueBody {
  id: number;
  projectId: number;
  title: string;
  status: string;
  assigneeId: number | null;
}

describe('issues', () => {
  let api: Api;
  beforeEach(() => {
    api = makeApi();
  });

  it('filing an issue responds with 201 and the new issue', async () => {
    const res = await api.post(`/projects/${WEBSITE}/issues`, BEN, { title: 'Footer overlaps text', priority: 'high' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ projectId: WEBSITE, title: 'Footer overlaps text', status: 'open', priority: 'high', createdBy: BEN, commentCount: 0 });
  });

  it('an issue is filed with medium priority and no assignee by default', async () => {
    const res = await api.post(`/projects/${WEBSITE}/issues`, BEN, { title: 'Typo on pricing page' });
    expect(res.body).toMatchObject({ priority: 'medium', assigneeId: null });
  });

  it('the title is saved without surrounding spaces', async () => {
    const res = await api.post(`/projects/${WEBSITE}/issues`, BEN, { title: '  Slow search  ' });
    expect(res.body.title).toBe('Slow search');
  });

  it('filing an issue with a blank title is rejected with 400', async () => {
    const res = await api.post(`/projects/${WEBSITE}/issues`, BEN, { title: '   ' });
    expect(res.status).toBe(400);
  });

  it('an unknown priority is rejected with 400', async () => {
    const res = await api.post(`/projects/${WEBSITE}/issues`, BEN, { title: 'Broken link', priority: 'urgent' });
    expect(res.status).toBe(400);
  });

  it('an issue can only be assigned to a member of its project', async () => {
    const res = await api.post(`/projects/${WEBSITE}/issues`, BEN, { title: 'Broken link', assigneeId: DEV });
    expect(res.status).toBe(400);
  });

  it('someone outside the project cannot file issues in it', async () => {
    const res = await api.post(`/projects/${WEBSITE}/issues`, DEV, { title: 'Broken link' });
    expect(res.status).toBe(403);
  });

  it('someone outside the project cannot list its issues', async () => {
    const res = await api.get(`/projects/${WEBSITE}/issues`, ELI);
    expect(res.status).toBe(403);
  });

  it('a project that does not exist returns 404', async () => {
    const res = await api.get('/projects/99/issues', BEN);
    expect(res.status).toBe(404);
  });

  it('lists a project\'s issues oldest first, with the total', async () => {
    const a = await fileIssue(api, BEN, WEBSITE, { title: 'First' });
    const b = await fileIssue(api, CLEO, WEBSITE, { title: 'Second' });
    await fileIssue(api, CLEO, MOBILE, { title: 'Elsewhere' });
    const res = await api.get(`/projects/${WEBSITE}/issues`, BEN);
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: IssueBody) => i.id)).toEqual([a, b]);
    expect(res.body.total).toBe(2);
  });

  it('filters a project\'s issues by status', async () => {
    await fileIssue(api, BEN, WEBSITE, { title: 'Still open' });
    const started = await fileIssue(api, BEN, WEBSITE, { title: 'Being worked on' });
    await api.patch(`/issues/${started}/status`, BEN, { status: 'in_progress' });
    const res = await api.get(`/projects/${WEBSITE}/issues?status=in_progress`, BEN);
    expect(res.body.items.map((i: IssueBody) => i.id)).toEqual([started]);
    expect(res.body.total).toBe(1);
  });

  it('filtering by assignee shows only that person\'s issues in this project', async () => {
    const mine = await fileIssue(api, BEN, WEBSITE, { title: 'For Cleo', assigneeId: CLEO });
    await fileIssue(api, BEN, WEBSITE, { title: 'For Ben', assigneeId: BEN });
    await fileIssue(api, CLEO, MOBILE, { title: 'Cleo on mobile', assigneeId: CLEO });
    const res = await api.get(`/projects/${WEBSITE}/issues?assignee=${CLEO}`, BEN);
    expect(res.body.items.map((i: IssueBody) => i.title)).toEqual(['For Cleo']);
    expect(res.body.items[0].id).toBe(mine);
  });

  it('an unknown status filter is rejected with 400', async () => {
    const res = await api.get(`/projects/${WEBSITE}/issues?status=done`, BEN);
    expect(res.status).toBe(400);
  });

  it('pageSize limits how many issues a page returns', async () => {
    for (let i = 1; i <= 7; i++) await fileIssue(api, BEN, WEBSITE, { title: `Issue ${i}` });
    const res = await api.get(`/projects/${WEBSITE}/issues?pageSize=5`, BEN);
    expect(res.body.items).toHaveLength(5);
    expect(res.body).toMatchObject({ total: 7, page: 1, pageSize: 5 });
  });

  it('page must be a positive integer', async () => {
    const res = await api.get(`/projects/${WEBSITE}/issues?page=0`, BEN);
    expect(res.status).toBe(400);
  });

  it('fetching an issue returns it to a project member', async () => {
    const id = await fileIssue(api, BEN, WEBSITE, { title: 'Logo is blurry' });
    const res = await api.get(`/issues/${id}`, CLEO);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, title: 'Logo is blurry' });
  });

  it('someone outside the project cannot see one of its issues', async () => {
    const id = await fileIssue(api, BEN, WEBSITE);
    const res = await api.get(`/issues/${id}`, DEV);
    expect(res.status).toBe(403);
  });

  it('an issue that does not exist returns 404', async () => {
    const res = await api.get('/issues/999', BEN);
    expect(res.status).toBe(404);
  });

  it('a non-numeric issue id is rejected with 400', async () => {
    const res = await api.get('/issues/abc', BEN);
    expect(res.status).toBe(400);
  });

  it('an issue can be assigned and unassigned', async () => {
    const id = await fileIssue(api, BEN, WEBSITE);
    const assigned = await api.patch(`/issues/${id}/assignee`, BEN, { assigneeId: CLEO });
    expect(assigned.body.assigneeId).toBe(CLEO);
    const cleared = await api.patch(`/issues/${id}/assignee`, BEN, { assigneeId: null });
    expect(cleared.body.assigneeId).toBeNull();
  });
});
