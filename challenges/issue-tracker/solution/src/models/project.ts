export type Role = 'owner' | 'member';

export interface Project {
  id: number;
  name: string;
  ownerId: number;
}

export interface ProjectMembership extends Project {
  role: Role;
}
