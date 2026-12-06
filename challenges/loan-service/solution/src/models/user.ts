export type Role = 'borrower' | 'lender';

export interface User {
  id: number;
  name: string;
  role: Role;
}
