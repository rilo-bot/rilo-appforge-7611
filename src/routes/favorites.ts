import { Router } from 'express';
import type { Db } from 'mongodb';
import { randomUUID } from 'crypto';
import type { Favorite } from '../contract';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';

export function createFavoritesRouter(db: Db): Router {
  const router = Router();
  const col = db.collection<Omit<Favorite, 'id'> & { _id?: unknown }>('favorites');

  // GET /api/favorites — list all favorites for the authenticated user
  router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId!;
      const docs = await col.find({ userId }).sort({ savedAt: -1 }).toArray();

      const favorites: Favorite[] = docs.map((doc) => {
        const { _id, ...rest } = doc as typeof doc & { _id: unknown };
        return rest as Favorite;
      });

      res.json(favorites);
    } catch (err) {
      console.error('list-favorites error:', err);
      res.status(500).json({ error: 'Failed to retrieve favorites.' });
    }
  });

  // POST /api/favorites — save a video as a favorite
  router.post('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId!;
      const body: Omit<Favorite, 'id' | 'userId' | 'savedAt'> = req.body;

      // Validate required fields
      const required = [
        'videoId',
        'title',
        'thumbnail',
        'channelTitle',
        'viewCount',
        'likeCount',
        'publishedAt',
        'query',
      ] as const;

      for (const field of required) {
        if (typeof body[field] !== 'string' || body[field].trim() === '') {
          res.status(400).json({ error: `Missing or invalid field: ${field}` });
          return;
        }
      }

      const favorite: Favorite = {
        id: randomUUID(),
        userId,
        videoId: body.videoId.trim(),
        title: body.title.trim(),
        thumbnail: body.thumbnail.trim(),
        channelTitle: body.channelTitle.trim(),
        viewCount: body.viewCount.trim(),
        likeCount: body.likeCount.trim(),
        publishedAt: body.publishedAt.trim(),
        query: body.query.trim(),
        savedAt: new Date().toISOString(),
      };

      await col.insertOne({ ...favorite } as never);

      res.status(201).json(favorite);
    } catch (err) {
      console.error('create-favorite error:', err);
      res.status(500).json({ error: 'Failed to save favorite.' });
    }
  });

  // DELETE /api/favorites/:id — remove a favorite by id
  router.delete('/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId!;
      const { id } = req.params;

      if (!id) {
        res.status(400).json({ error: 'Missing favorite id.' });
        return;
      }

      const result = await col.deleteOne({ id, userId });

      if (result.deletedCount === 0) {
        res.status(404).json({ error: 'Favorite not found or does not belong to you.' });
        return;
      }

      res.status(204).send();
    } catch (err) {
      console.error('delete-favorite error:', err);
      res.status(500).json({ error: 'Failed to delete favorite.' });
    }
  });

  return router;
}
