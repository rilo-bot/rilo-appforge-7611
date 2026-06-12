import { Router } from 'express';
import type { Db } from 'mongodb';
import crypto from 'crypto';
import type { ApiContract } from '../contract';

type VideoResult = ApiContract['search-videos']['response'][number];

type SortFilter = 'original' | 'most_played' | 'most_liked';

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_RESULTS = 20;
const YT_SEARCH_URL = 'https://www.googleapis.com/youtube/v3/search';
const YT_VIDEOS_URL = 'https://www.googleapis.com/youtube/v3/videos';
const FETCH_TIMEOUT_MS = 10_000;

function normalizeQuery(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, ' ');
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

export function createSearchRouter(db: Db): Router {
  const router = Router();
  const cache = db.collection('search_cache');

  // GET /api/search?q=<query>&filter=<original|most_played|most_liked>
  router.get('/', async (req, res): Promise<void> => {
    const rawQuery = req.query['q'];
    const rawFilter = req.query['filter'];

    if (!rawQuery || typeof rawQuery !== 'string' || rawQuery.trim().length === 0) {
      res.status(400).json({ error: 'Query parameter "q" is required.' });
      return;
    }

    const filter: SortFilter =
      rawFilter === 'most_played' || rawFilter === 'most_liked'
        ? (rawFilter as SortFilter)
        : 'original';

    const normalizedQ = normalizeQuery(rawQuery);
    const cacheKey = `${normalizedQ}::${filter}`;

    // Check cache
    try {
      const cached = await cache.findOne({ query: cacheKey });
      if (cached && cached.cachedAt) {
        const age = Date.now() - new Date(cached.cachedAt as string).getTime();
        if (age < CACHE_TTL_MS) {
          const results: VideoResult[] = JSON.parse(cached.results as string);
          res.json(results);
          return;
        }
      }
    } catch {
      // Cache miss or parse error — proceed to live fetch
    }

    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) {
      res.status(500).json({ error: 'YouTube API is not configured.' });
      return;
    }

    // Step 1: Search for videos
    let videoIds: string[] = [];
    let searchItems: Array<{ id: { videoId: string }; snippet: Record<string, unknown> }> = [];

    try {
      const searchParams = new URLSearchParams({
        part: 'snippet',
        q: normalizedQ,
        type: 'video',
        maxResults: String(MAX_RESULTS),
        key: apiKey,
      });

      const searchRes = await fetchWithTimeout(`${YT_SEARCH_URL}?${searchParams}`, FETCH_TIMEOUT_MS);

      if (!searchRes.ok) {
        const errText = await searchRes.text().catch(() => '');
        console.error('YouTube search API error:', searchRes.status, errText);
        res.status(502).json({ error: 'YouTube search failed. Please try again.' });
        return;
      }

      const searchData = await searchRes.json() as {
        items?: Array<{
          id: { videoId: string };
          snippet: {
            title: string;
            thumbnails: { medium?: { url: string }; default?: { url: string } };
            channelTitle: string;
            publishedAt: string;
          };
        }>;
      };

      searchItems = (searchData.items ?? []) as typeof searchItems;
      videoIds = searchItems.map((item) => item.id.videoId).filter(Boolean);
    } catch (err) {
      console.error('YouTube search fetch error:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'Could not reach YouTube. Please try again.' });
      return;
    }

    if (videoIds.length === 0) {
      res.json([]);
      return;
    }

    // Step 2: Fetch statistics for the video IDs
    let statsMap: Record<string, { viewCount: string; likeCount: string }> = {};

    try {
      const statsParams = new URLSearchParams({
        part: 'statistics',
        id: videoIds.join(','),
        key: apiKey,
      });

      const statsRes = await fetchWithTimeout(`${YT_VIDEOS_URL}?${statsParams}`, FETCH_TIMEOUT_MS);

      if (!statsRes.ok) {
        const errText = await statsRes.text().catch(() => '');
        console.error('YouTube videos API error:', statsRes.status, errText);
        // Non-fatal — return results without stats
      } else {
        const statsData = await statsRes.json() as {
          items?: Array<{
            id: string;
            statistics: { viewCount?: string; likeCount?: string };
          }>;
        };

        for (const item of statsData.items ?? []) {
          statsMap[item.id] = {
            viewCount: item.statistics?.viewCount ?? '0',
            likeCount: item.statistics?.likeCount ?? '0',
          };
        }
      }
    } catch (err) {
      console.error('YouTube stats fetch error:', err instanceof Error ? err.message : err);
      // Non-fatal — continue with empty stats
    }

    // Step 3: Build enriched result objects
    let results: VideoResult[] = searchItems.map((item) => {
      const snippet = item.snippet as {
        title: string;
        thumbnails: { medium?: { url: string }; default?: { url: string } };
        channelTitle: string;
        publishedAt: string;
      };
      const videoId = item.id.videoId;
      const stats = statsMap[videoId] ?? { viewCount: '0', likeCount: '0' };
      const thumbnail =
        snippet.thumbnails?.medium?.url ??
        snippet.thumbnails?.default?.url ??
        '';

      return {
        videoId,
        title: snippet.title ?? '',
        thumbnail,
        channelTitle: snippet.channelTitle ?? '',
        viewCount: stats.viewCount,
        likeCount: stats.likeCount,
        publishedAt: snippet.publishedAt ?? '',
      };
    });

    // Step 4: Sort
    if (filter === 'most_played') {
      results.sort((a, b) => Number(b.viewCount) - Number(a.viewCount));
    } else if (filter === 'most_liked') {
      results.sort((a, b) => Number(b.likeCount) - Number(a.likeCount));
    } else {
      // original — sort by publishedAt descending (newest first)
      results.sort(
        (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
      );
    }

    // Step 5: Cache the result
    try {
      const nowIso = new Date().toISOString();
      await cache.replaceOne(
        { query: cacheKey },
        {
          id: crypto.randomUUID(),
          query: cacheKey,
          results: JSON.stringify(results),
          cachedAt: nowIso,
        },
        { upsert: true }
      );
    } catch (err) {
      // Cache write failure is non-fatal
      console.error('Cache write error:', err instanceof Error ? err.message : err);
    }

    res.json(results);
  });

  return router;
}
