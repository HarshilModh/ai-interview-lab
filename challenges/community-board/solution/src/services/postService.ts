import { type Clock, timestamp } from '../clock';
import { BadRequestError, NotFoundError } from '../errors';
import type { Post } from '../models/post';
import type { User } from '../models/user';
import type { PostRepository } from '../repositories/postRepository';

export class PostService {
  constructor(
    private readonly posts: PostRepository,
    private readonly clock: Clock,
  ) {}

  /** The board: moderators also see hidden posts. */
  listBoard(user: User): Post[] {
    return user.role === 'moderator' ? this.posts.findAll() : this.posts.findVisible();
  }

  createPost(user: User, body: unknown): Post {
    if (typeof body !== 'string' || body.trim() === '') {
      throw new BadRequestError('body is required');
    }
    return this.posts.create(user.id, body.trim(), timestamp(this.clock));
  }

  /** A post as the user may see it: a hidden post only exists for moderators. */
  getPost(user: User, postId: number): Post {
    const post = this.posts.findById(postId);
    if (!post || (post.hidden && user.role !== 'moderator')) {
      throw new NotFoundError('Post not found');
    }
    return post;
  }
}
