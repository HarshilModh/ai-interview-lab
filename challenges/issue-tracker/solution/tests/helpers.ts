import request from 'supertest';
import { createApp } from '../src/app';
import { createDb } from '../src/db/connection';

// Seeded users (see the README).
export const ADA = 1; // owner of project 1
export const BEN = 2; // member of project 1
export const CLEO = 3; // member of project 1, owner of project 2
export const DEV = 4; // member of project 2
export const ELI = 5; // in no project

export const WEBSITE = 1;
export const MOBILE = 2;

/** A fresh app with its own in-memory database and the seeded users and projects. */
export function makeApi() {
  const agent = request(createApp(createDb()));
  return {
    get: (path: string, as: number) => agent.get(path).set('X-User-Id', String(as)),
    post: (path: string, as: number, body: object = {}) => agent.post(path).set('X-User-Id', String(as)).send(body),
    patch: (path: string, as: number, body: object = {}) => agent.patch(path).set('X-User-Id', String(as)).send(body),
    delete: (path: string, as: number) => agent.delete(path).set('X-User-Id', String(as)),
    raw: agent,
  };
}

export type Api = ReturnType<typeof makeApi>;

export async function fileIssue(api: Api, as: number, projectId: number, fields: object = {}): Promise<number> {
  const res = await api.post(`/projects/${projectId}/issues`, as, { title: 'Login button does nothing', ...fields });
  if (res.status !== 201) throw new Error(`could not file an issue: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id;
}

export async function comment(api: Api, as: number, issueId: number, body = 'I can reproduce this'): Promise<number> {
  const res = await api.post(`/issues/${issueId}/comments`, as, { body });
  if (res.status !== 201) throw new Error(`could not comment: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id;
}
