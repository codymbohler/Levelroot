import { Router } from 'express';
import { pool } from '../lib/db';

const router = Router();

router.get('/api/games', async (req, res) => {
  try {
    const limit = Math.min(parseInt(String(req.query.limit || '20'), 10) || 20, 100);
    const offset = parseInt(String(req.query.offset || '0'), 10) || 0;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'rating_count';

    const developer = typeof req.query.developer === 'string' ? req.query.developer : null;
    const publisher = typeof req.query.publisher === 'string' ? req.query.publisher : null;
    const genre = typeof req.query.genre === 'string' ? req.query.genre : null;
    const year = typeof req.query.year === 'string' ? req.query.year : null;
    const status = typeof req.query.status === 'string' ? req.query.status : null;

    let orderBy = 'rating_count DESC, title ASC';
    if (sort === 'title') orderBy = 'title ASC';
    else if (sort === 'release_date') orderBy = 'release_date DESC NULLS LAST';
    else if (sort === 'average_rating') orderBy = 'average_rating DESC NULLS LAST, rating_count DESC';

    let whereClauses = [];
    let values: any[] = [];
    let paramIndex = 1;

    whereClauses.push('game_type IN (0, 8, 9)');

    if (q) {
      whereClauses.push(`title ILIKE $${paramIndex}`);
      values.push(`%${q}%`);
      paramIndex++;
    }
    if (developer) {
      whereClauses.push(`$${paramIndex} = ANY(developers)`);
      values.push(developer);
      paramIndex++;
    }
    if (publisher) {
      whereClauses.push(`$${paramIndex} = ANY(publishers)`);
      values.push(publisher);
      paramIndex++;
    }
    if (genre) {
      whereClauses.push(`$${paramIndex} = ANY(genres)`);
      values.push(genre);
      paramIndex++;
    }
    if (year) {
      if (year === 'upcoming') {
        whereClauses.push(`release_date > NOW()`);
        orderBy = 'hypes DESC NULLS LAST';
      } else {
        const yearNum = parseInt(year, 10);
        if (!Number.isNaN(yearNum)) {
          whereClauses.push(`release_date >= $${paramIndex} AND release_date < $${paramIndex + 1}`);
          values.push(`${yearNum}-01-01`, `${yearNum + 1}-01-01`);
          paramIndex += 2;
        }
      }
    }
    if (status) {
      const statusNum = parseInt(status, 10);
      if (!Number.isNaN(statusNum)) {
        whereClauses.push(`game_status = $${paramIndex}`);
        values.push(statusNum);
        paramIndex++;
      }
    }

    const whereString = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT id, slug, title, COALESCE(cover_override, cover) AS cover, release_date, average_rating, rating_count
       FROM games
       ${whereString}
       ORDER BY ${orderBy}
       LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
      [...values, limit, offset]
    );

    return res.json({
      games: result.rows,
      pagination: { limit, offset },
    });
  } catch (err) {
    console.error('games list error:', err);
    return res.status(500).json({ error: 'something went wrong' });
  }
});

router.get('/api/games/featured', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, slug, title, COALESCE(cover_override, cover) AS cover, release_date, average_rating, rating_count, screenshots, banner_image
       FROM games
       WHERE cover IS NOT NULL AND rating_count > 500 AND game_type = 0
       ORDER BY RANDOM()
       LIMIT 5`
    );
    return res.json({ games: result.rows });
  } catch (err) {
    console.error('featured games error:', err);
    return res.status(500).json({ error: 'something went wrong' });
  }
});

router.get('/api/games/:slug/similar', async (req, res) => {
  try {
    const { slug } = req.params;

    const sourceResult = await pool.query(
      `SELECT id, genres, developers FROM games WHERE slug = $1 LIMIT 1`,
      [slug]
    );
    const source = sourceResult.rows[0];
    if (!source) {
      return res.status(404).json({ error: 'game not found' });
    }

    const genres = source.genres ?? [];
    const developers = source.developers ?? [];
    const targetCount = 6;

    const similarResult = await pool.query(
      `WITH scored AS (
         SELECT
           id, slug, title,
           COALESCE(cover_override, cover) AS cover,
           release_date, average_rating, rating_count,
           (
             COALESCE(array_length(ARRAY(
               SELECT UNNEST(developers) INTERSECT SELECT UNNEST($2::text[])
             ), 1), 0) * 3
             +
             COALESCE(array_length(ARRAY(
               SELECT UNNEST(genres) INTERSECT SELECT UNNEST($1::text[])
             ), 1), 0)
           ) AS score
         FROM games
         WHERE id <> $3
           AND game_type = 0
           AND (
             developers && $2::text[]
             OR genres && $1::text[]
           )
       )
       SELECT id, slug, title, cover, release_date, average_rating, rating_count
       FROM scored
       WHERE score > 0
       ORDER BY score DESC, rating_count DESC, average_rating DESC NULLS LAST
       LIMIT $4`,
      [genres, developers, source.id, targetCount]
    );

    let games = similarResult.rows;

    if (games.length < targetCount) {
      const excludeIds = [source.id, ...games.map((g) => g.id)];
      const needed = targetCount - games.length;

      const fallbackResult = await pool.query(
        `SELECT id, slug, title,
                COALESCE(cover_override, cover) AS cover,
                release_date, average_rating, rating_count
         FROM games
         WHERE NOT (id = ANY($1::text[]))
           AND game_type = 0
           AND average_rating IS NOT NULL
         ORDER BY (genres && $2::text[]) DESC NULLS LAST,
                  rating_count DESC,
                  average_rating DESC
         LIMIT $3`,
        [excludeIds, genres, needed]
      );

      games = [...games, ...fallbackResult.rows];
    }

    return res.json({ games });
  } catch (err) {
    console.error('similar games error:', err);
    return res.status(500).json({ error: 'something went wrong' });
  }
});

router.get('/api/games/:slug', async (req, res) => {
  try {
    const { slug } = req.params;

    const result = await pool.query(
      `SELECT id, slug, title, cover, cover_override, release_date, description,
       storyline, average_rating, rating_count, hypes, game_status,
       esrb_rating, pegi_rating,
       genres, developers, publishers, platforms, game_engines,
       player_perspectives, game_modes, multiplayer_modes,
       dlc_ids, expansion_ids, remake_ids, remaster_ids,
       screenshots, banner_image, trailer_url
         FROM games
         WHERE slug = $1
         LIMIT 1`,
      [slug]
    );

    const game = result.rows[0];
    if (!game) {
      return res.status(404).json({ error: 'game not found' });
    }

    const idArrays = {
      dlc: game.dlc_ids ?? [],
      expansion: game.expansion_ids ?? [],
      remake: game.remake_ids ?? [],
      remaster: game.remaster_ids ?? [],
    };
    const allIds = [...idArrays.dlc, ...idArrays.expansion, ...idArrays.remake, ...idArrays.remaster];
    const titleMap: Record<number, string> = {};
    if (allIds.length > 0) {
      const rel = await pool.query(
        'SELECT igdb_id, title FROM games WHERE igdb_id = ANY($1::int[])',
        [allIds]
      );
      for (const row of rel.rows) titleMap[row.igdb_id] = row.title;
    }
    game.dlc_names = idArrays.dlc.map((id: number) => titleMap[id]).filter(Boolean);
    game.expansion_names = idArrays.expansion.map((id: number) => titleMap[id]).filter(Boolean);
    game.remake_names = idArrays.remake.map((id: number) => titleMap[id]).filter(Boolean);
    game.remaster_names = idArrays.remaster.map((id: number) => titleMap[id]).filter(Boolean);

    return res.json({ game });
  } catch (err) {
    console.error('game fetch error:', err);
    return res.status(500).json({ error: 'something went wrong' });
  }
});

export default router;