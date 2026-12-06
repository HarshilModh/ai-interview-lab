export interface Post {
  id: number;
  authorId: number;
  body: string;
  hidden: boolean;
  createdAt: string;
}

export interface Report {
  id: number;
  postId: number;
  reporterId: number;
  reason: string;
  createdAt: string;
}
