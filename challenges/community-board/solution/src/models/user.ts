export type Role = 'member' | 'moderator';

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
}

export interface UserWithPassword extends User {
  passwordHash: string;
  passwordSalt: string;
}
