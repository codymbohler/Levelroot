import 'dotenv/config';
import { pool } from '../src/lib/db';

const CLIENT_ID = process.env.TWITCH_CLIENT_ID;
const CLIENT_SECRET = process.env.TWITCH_CLIENT_SECRET;
if (!CLIENT_ID || !CLIENT_SECRET) {
  throw new Error('TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET not set in .env');
}

const GAMES_PER_YEAR = 100;
const UPCOMING_LIMIT = 100;
const FIRST_YEAR = 1970;
const LAST_YEAR = 2026;
const REQUEST_DELAY_MS = 300;

// --- auth ---------------------------------------------------------------

let accessToken: string | null = null;

async function getToken(): Promise<string> {
  if (accessToken) return accessToken;
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID as string,
      client_secret: CLIENT_SECRET as string,
      grant_type: 'client_credentials',
    }),
  });
  if (!res.ok) throw new Error(`token ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as { access_token: string };
  accessToken = data.access_token;
  return accessToken;
}

async function igdb(path: string, body: string): Promise<any[]> {
  const token = await getToken();
  const res = await fetch(`https://api.igdb.com/v4/${path}`, {
    method: 'POST',
    headers: {
      'Client-ID': CLIENT_ID as string,
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    body,
  });
  if (!res.ok) throw new Error(`IGDB ${path} ${res.status}: ${await res.text()}`);
  return (await res.json()) as any[];
}

// --- field list ---------------------------------------------------------

const FIELDS = [
  'name', 'slug', 'summary', 'storyline', 'first_release_date',
  'rating', 'rating_count', 'hypes', 'game_status', 'game_type',
  'cover.url',
  'genres.name',
  'platforms.name',
  'game_engines.name',
  'player_perspectives.name',
  'game_modes.name',
  'multiplayer_modes.*',
  'screenshots.url',
  'artworks.url',
  'videos.video_id',
  'age_ratings.organization', 'age_ratings.rating_category',
  'involved_companies.developer', 'involved_companies.publisher',
  'involved_companies.company.name',
  'dlcs',
  'expansions',
  'standalone_expansions',
  'remakes',
  'remasters',
].join(',');

// --- helpers ------------------------------------------------------------

function bigCover(url: string | undefined): string | null {
  if (!url) return null;
  return 'https:' + url.replace('/t_thumb/', '/t_cover_big/');
}
function sizedImage(url: string | undefined, size: string): string | null {
  if (!url) return null;
  return 'https:' + url.replace('/t_thumb/', `/${size}/`);
}

const ESRB_LABELS: Record<number, string> = {
  1: 'RP', 2: 'EC', 3: 'E', 4: 'E10+', 5: 'T', 6: 'M', 7: 'AO',
};
const PEGI_LABELS: Record<number, string> = {8:'3', 9:'7', 10:'12', 11:'16', 12:'18'};

function pickAgeRatings(arr: any[] | undefined): { esrb: string | null; pegi: string | null } {
  let esrb: string | null = null;
  let pegi: string | null = null;
  for (const r of arr ?? []) {
    if (r.organization === 1 && ESRB_LABELS[r.rating_category]) esrb = ESRB_LABELS[r.rating_category];
    if (r.organization === 2 && PEGI_LABELS[r.rating_category]) pegi = PEGI_LABELS[r.rating_category];
  }
  return { esrb, pegi };
}

function splitCompanies(arr: any[] | undefined): { developers: string[]; publishers: string[] } {
  const developers: string[] = [];
  const publishers: string[] = [];
  for (const ic of arr ?? []) {
    const name = ic.company?.name;
    if (!name) continue;
    if (ic.developer) developers.push(name);
    if (ic.publisher) publishers.push(name);
  }
  return { developers, publishers };
}

// --- upsert -------------------------------------------------------------

async function upsertGame(g: any): Promise<void> {
  const cover = bigCover(g.cover?.url);
  const screenshots = (g.screenshots ?? []).map((s: any) => sizedImage(s.url, 't_720p')).filter(Boolean);
  const banner =
    (g.screenshots ?? [])[0]?.url
      ? sizedImage((g.screenshots ?? [])[0].url, 't_1080p')
      : (g.artworks ?? [])[0]?.url
        ? sizedImage((g.artworks ?? [])[0].url, 't_1080p')
        : null;
  const trailer = (g.videos ?? [])[0]?.video_id
    ? `https://www.youtube.com/watch?v=${(g.videos ?? [])[0].video_id}`
    : null;

  const { esrb, pegi } = pickAgeRatings(g.age_ratings);
  const { developers, publishers } = splitCompanies(g.involved_companies);

  const idOf = (x: any) => (typeof x === 'number' ? x : x?.id);

  const dlcIds = (g.dlcs ?? []).map(idOf).filter((v: any) => v != null);
  const expansionIds = [
    ...(g.expansions ?? []),
    ...(g.standalone_expansions ?? []),
  ].map(idOf).filter((v: any) => v != null);
  const remakeIds = (g.remakes ?? []).map(idOf).filter((v: any) => v != null);
  const remasterIds = (g.remasters ?? []).map(idOf).filter((v: any) => v != null);

  const baseParams = [
    g.id, g.slug, g.name, cover, banner,
    g.first_release_date ? new Date(g.first_release_date * 1000) : null,
    g.summary ?? null, g.storyline ?? null,
    g.rating ?? null, g.rating_count ?? 0, g.hypes ?? null, g.game_status ?? null,
    esrb, pegi,
    (g.genres ?? []).map((x: any) => x.name),
    developers, publishers,
    (g.platforms ?? []).map((x: any) => x.name),
    (g.game_engines ?? []).map((x: any) => x.name),
    (g.player_perspectives ?? []).map((x: any) => x.name),
    (g.game_modes ?? []).map((x: any) => x.name),
    screenshots, trailer,
    JSON.stringify(g.multiplayer_modes ?? []),
    dlcIds, expansionIds, remakeIds, remasterIds,
    g.game_type ?? null,
  ];

  const SQL = `
    INSERT INTO games (
      id, igdb_id, slug, title, cover, banner_image, release_date,
      description, storyline, average_rating, rating_count, hypes, game_status,
      esrb_rating, pegi_rating, genres, developers, publishers, platforms,
      game_engines, player_perspectives, game_modes, screenshots, trailer_url,
      multiplayer_modes,
      dlc_ids, expansion_ids, remake_ids, remaster_ids, game_type
    ) VALUES (
      gen_random_uuid()::text, $1, $2, $3, $4, $5, $6,
      $7, $8, $9, $10, $11, $12,
      $13, $14, $15, $16, $17, $18,
      $19, $20, $21, $22, $23, $24,
      $25, $26, $27, $28, $29
    )
    ON CONFLICT (igdb_id) DO UPDATE SET
      slug = EXCLUDED.slug, title = EXCLUDED.title, cover = EXCLUDED.cover,
      banner_image = EXCLUDED.banner_image, release_date = EXCLUDED.release_date,
      description = EXCLUDED.description, storyline = EXCLUDED.storyline,
      average_rating = EXCLUDED.average_rating, rating_count = EXCLUDED.rating_count,
      hypes = EXCLUDED.hypes, game_status = EXCLUDED.game_status,
      esrb_rating = EXCLUDED.esrb_rating, pegi_rating = EXCLUDED.pegi_rating,
      genres = EXCLUDED.genres, developers = EXCLUDED.developers,
      publishers = EXCLUDED.publishers, platforms = EXCLUDED.platforms,
      game_engines = EXCLUDED.game_engines, player_perspectives = EXCLUDED.player_perspectives,
      game_modes = EXCLUDED.game_modes, screenshots = EXCLUDED.screenshots,
      trailer_url = EXCLUDED.trailer_url,
      multiplayer_modes = EXCLUDED.multiplayer_modes,
      dlc_ids = EXCLUDED.dlc_ids, expansion_ids = EXCLUDED.expansion_ids,
      remake_ids = EXCLUDED.remake_ids, remaster_ids = EXCLUDED.remaster_ids,
      game_type = EXCLUDED.game_type,
      updated_at = NOW()
  `;

  try {
    await pool.query(SQL, baseParams);
  } catch (err: any) {
    if (err.code === '23505' && /games_slug_key/.test(err.constraint || '')) {
      const retryParams = [...baseParams];
      retryParams[1] = `${g.slug}-${g.id}`;
      await pool.query(SQL, retryParams);
    } else {
      throw err;
    }
  }
}

// --- passes -------------------------------------------------------------

async function ingestYear(year: number): Promise<number> {
  const start = Math.floor(new Date(Date.UTC(year, 0, 1)).getTime() / 1000);
  const end = Math.floor(new Date(Date.UTC(year + 1, 0, 1)).getTime() / 1000);
  const body = `fields ${FIELDS};
    where game_type = 0 & first_release_date >= ${start} & first_release_date < ${end};
    sort rating_count desc;
    limit ${GAMES_PER_YEAR};`;
  const games = await igdb('games', body);
  let ok = 0;
  for (const g of games) {
    try {
      await upsertGame(g);
      ok++;
    } catch (err: any) {
      console.error(`  [${year}] upsert failed for ${g.name} (${g.id}): ${err.message}`);
    }
  }
  return ok;
}

async function ingestUpcoming(): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const body = `fields ${FIELDS};
    where game_type = 0 & first_release_date > ${now};
    sort hypes desc;
    limit ${UPCOMING_LIMIT};`;
  const games = await igdb('games', body);
  let ok = 0;
  for (const g of games) {
    try {
      await upsertGame(g);
      ok++;
    } catch (err: any) {
      console.error(`  [upcoming] upsert failed for ${g.name} (${g.id}): ${err.message}`);
    }
  }
  return ok;
}

async function ingestRelatedGames(): Promise<number> {
  const idResult = await pool.query(`
    SELECT DISTINCT unnest(
      COALESCE(dlc_ids, '{}') || COALESCE(expansion_ids, '{}') ||
      COALESCE(remake_ids, '{}') || COALESCE(remaster_ids, '{}')
    ) AS id
    FROM games WHERE game_type = 0
  `);
  const ids: number[] = idResult.rows.map((r) => r.id).filter((id) => id != null);
  console.log(`Fetching ${ids.length} referenced related games…`);
  if (ids.length === 0) return 0;

  let ok = 0;
  const BATCH = 500;
  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = ids.slice(i, i + BATCH);
    const body = `fields ${FIELDS};
      where id = (${batch.join(',')});
      limit ${BATCH};`;
    const games = await igdb('games', body);
    for (const g of games) {
      try { await upsertGame(g); ok++; }
      catch (err: any) { console.error(`  related upsert failed for ${g.name} (${g.id}): ${err.message}`); }
    }
    await new Promise((r) => setTimeout(r, REQUEST_DELAY_MS));
  }
  return ok;
}

// --- main ---------------------------------------------------------------

async function main() {
  let total = 0;
  for (let year = FIRST_YEAR; year <= LAST_YEAR; year++) {
    try {
      const n = await ingestYear(year);
      total += n;
      console.log(`[${year}] ${n} games`);
    } catch (err: any) {
      console.error(`[${year}] failed: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, REQUEST_DELAY_MS));
  }

  try {
    const n = await ingestUpcoming();
    total += n;
    console.log(`[upcoming] ${n} games`);
  } catch (err: any) {
    console.error(`[upcoming] failed: ${err.message}`);
  }

  try {
    const n = await ingestRelatedGames();
    total += n;
    console.log(`[related] ${n} games`);
  } catch (err: any) {
    console.error(`[related] failed: ${err.message}`);
  }

  console.log(`\nDone. Upserted ${total} games.`);
  await pool.end();
}

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});