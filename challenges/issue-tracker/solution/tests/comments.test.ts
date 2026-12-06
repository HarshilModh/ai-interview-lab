import { ADA, Api, BEN, CLEO, DEV, WEBSITE, comment, fileIssue, makeApi } from './helpers';

interface CommentBody {
  id: number;
  body: string;
  authorId: number;
}

describe('comments', () => {
  let api: Api;
  let issue: number;
  beforeEach(async () => {
    api = makeApi();
    issue = await fileIssue(api, BEN, WEBSITE);
  });

  it('commenting responds with 201 and the comment', async () => {
    const res = await api.post(`/issues/${issue}/comments`, CLEO, { body: '  Happens on mobile too ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ issueId: issue, authorId: CLEO, body: 'Happens on mobile too' });
  });

  it('a blank comment is rejected with 400', async () => {
    const res = await api.post(`/issues/${issue}/comments`, CLEO, { body: '  ' });
    expect(res.status).toBe(400);
  });

  it('comments are listed in the order they were written', async () => {
    await comment(api, CLEO, issue, 'first');
    await comment(api, BEN, issue, 'second');
    await comment(api, ADA, issue, 'third');
    const res = await api.get(`/issues/${issue}/comments`, BEN);
    expect(res.body.items.map((c: CommentBody) => c.body)).toEqual(['first', 'second', 'third']);
  });

  it('an issue\'s comment count goes up when someone comments', async () => {
    await comment(api, CLEO, issue);
    await comment(api, ADA, issue);
    const res = await api.get(`/issues/${issue}`, BEN);
    expect(res.body.commentCount).toBe(2);
  });

  it('someone outside the project cannot read its comments', async () => {
    const res = await api.get(`/issues/${issue}/comments`, DEV);
    expect(res.status).toBe(403);
  });

  it('someone outside the project cannot comment on its issues', async () => {
    const res = await api.post(`/issues/${issue}/comments`, DEV, { body: 'Drive-by' });
    expect(res.status).toBe(403);
  });

  it('commenting on an issue that does not exist returns 404', async () => {
    const res = await api.post('/issues/999/comments', CLEO, { body: 'Hello' });
    expect(res.status).toBe(404);
  });

  it('the author can delete their own comment', async () => {
    const id = await comment(api, BEN, issue);
    expect((await api.delete(`/comments/${id}`, BEN)).status).toBe(204);
    const res = await api.get(`/issues/${issue}/comments`, BEN);
    expect(res.body.items).toEqual([]);
  });

  it('the project owner can delete anyone\'s comment', async () => {
    const id = await comment(api, CLEO, issue);
    expect((await api.delete(`/comments/${id}`, ADA)).status).toBe(204);
  });

  it('a member cannot delete someone else\'s comment', async () => {
    const id = await comment(api, CLEO, issue);
    const res = await api.delete(`/comments/${id}`, BEN);
    expect(res.status).toBe(403);
    const after = await api.get(`/issues/${issue}/comments`, BEN);
    expect(after.body.items.map((c: CommentBody) => c.id)).toEqual([id]);
  });

  it('deleting a comment that does not exist returns 404', async () => {
    const res = await api.delete('/comments/999', ADA);
    expect(res.status).toBe(404);
  });
});
