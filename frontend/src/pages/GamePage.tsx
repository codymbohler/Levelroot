import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { fetchGame, fetchGameLogs, updateGameLog, toggleWishlist, fetchSimilarGames } from '../lib/api';
import type { GameDetail, GameLog } from '../lib/api';
import { useAuth } from '../lib/auth';
import LogModal from '../components/LogModal';
import ReviewListCard from '../components/ReviewListCard';
import TrailerModal from '../components/TrailerModal';
import GameLogBox from '../components/GameLogBox';
import AdminGameModal from '../components/AdminGameModal';
import GameGrid from '../components/GameGrid';
import type { GridGame } from '../components/GameGrid';

function genreLabel(g: string): string {
  return g === 'Role-playing (RPG)' ? 'RPG' : g;
}

function platformLabel(p: string): string {
  const map: Record<string, string> = {
    'PC (Microsoft Windows)': 'PC',
    'PlayStation': 'PS1',
    'PlayStation 2': 'PS2',
    'PlayStation 3': 'PS3',
    'PlayStation 4': 'PS4',
    'PlayStation 5': 'PS5',
    'PlayStation Portable': 'PSP',
    'PlayStation Vita': 'PS Vita',
    'Nintendo Switch': 'Switch',
    'Nintendo 3DS': '3DS',
    'Nintendo DS': 'DS',
    'Nintendo 64': 'N64',
    'Game Boy Advance': 'GBA',
    'Game Boy': 'GB',
    'Game Boy Color': 'GBC',
    'Super Nintendo Entertainment System': 'SNES',
    'Nintendo Entertainment System': 'NES',
    'Nintendo GameCube': 'GameCube',
    'Xbox': 'Xbox',
    'Xbox 360': 'Xbox 360',
    'Xbox One': 'Xbox One',
    'Xbox Series X|S': 'Xbox Series',
  };
  return map[p] ?? p;
}

function relatedName(name: string, gameTitle: string): string {
  // Strip a leading "<gameTitle> - " / "<gameTitle>: " / "<gameTitle> – " prefix.
  const t = gameTitle.trim();
  if (t && name.toLowerCase().startsWith(t.toLowerCase())) {
    const rest = name.slice(t.length).replace(/^\s*[-:–—]\s*/, '').trim();
    if (rest) return rest;
  }
  return name;
}

function statusLabel(status: number | null): string | null {
  switch (status) {
    case 2: return 'ALPHA';
    case 3: return 'BETA';
    case 4: return 'EARLY ACCESS';
    case 5: return 'OFFLINE';
    case 6: return 'CANCELLED';
    case 7: return 'RUMORED';
    case 8: return 'DELISTED';
    default: return null;
  }
}

function CappedList({ items }: { items: string[] }) {
  const [expanded, setExpanded] = useState(false);
  if (items.length === 0) return null;
  const visible = expanded ? items : items.slice(0, 3);
  return (
    <div className="mt-2">
      <ul className={expanded ? 'max-h-48 overflow-y-auto' : ''}>
        {visible.map((name) => (
          <li key={name} className="text-sm text-ink-muted leading-relaxed">{name}</li>
        ))}
      </ul>
      {items.length > 3 && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="text-xs text-ink-muted hover:text-accent-green transition-colors mt-1"
        >
          {expanded ? 'show less' : `+${items.length - 3} more`}
        </button>
      )}
    </div>
  );
}

function describeMultiplayer(modes: MultiplayerMode[]): string[] {
  const out: string[] = [];
  for (const m of modes) {
    if (m.onlinemax) out.push(`Up to ${m.onlinemax} players online`);
    if (m.offlinemax) out.push(`Up to ${m.offlinemax} players offline`);
    if (m.onlinecoopmax) out.push(`${m.onlinecoopmax}-player online co-op`);
    if (m.offlinecoopmax) out.push(`${m.offlinecoopmax}-player offline co-op`);
    if (m.splitscreen) out.push('Splitscreen');
    if (m.lancoop) out.push('LAN co-op');
    if (m.campaigncoop) out.push('Campaign co-op');
    if (m.dropin) out.push('Drop-in/drop-out');
  }
  return [...new Set(out)];
}

function GamePage() {
  const { slug } = useParams<{ slug: string }>();
  const { user, token } = useAuth();
  const [game, setGame] = useState<GameDetail | null>(null);
  const [logs, setLogs] = useState<GameLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [similar, setSimilar] = useState<GridGame[]>([]);
  const [tab, setTab] = useState<'studios' | 'story' | 'genres' | 'gamemodes'>('studios');

  // Rating states
  const [myRating, setMyRating] = useState<number | null>(null);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  // Wishlist state
  const [isWishlisted, setIsWishlisted] = useState(false);

  // Derived state for our log
  const myLog = logs.find(log => log.user_id === user?.id);
  const isPlayed = myLog?.is_played || false;
  const isBeat = myLog?.is_beat || false;


  async function reloadLogs(gameId: string) {
    try {
      const data = await fetchGameLogs(gameId);
      setLogs(data);
      const mine = data.find(l => l.user_id === user?.id);
      setMyRating(mine?.rating || null);

      if (user) {
        const wishRes = await fetch(`http://localhost:4000/api/wishlist/${user.id}`);
        const wishData = await wishRes.json();
        setIsWishlisted(wishData.games.some((g: any) => g.id === gameId));
      }
    } catch (err) {
      console.error(err);
    }
  }

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    fetchGame(slug)
      .then((g) => {
        setGame(g);
        reloadLogs(g.id);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));

    // Independent of the game fetch — keyed on slug only.
    fetchSimilarGames(slug)
      .then(setSimilar)
      .catch(() => setSimilar([]));
  }, [slug, user]);

  if (loading) return <main className="px-8 py-12 text-ink-muted">Loading…</main>;
  if (error || !game) return <main className="px-8 py-12"><p className="text-red-400">{error || 'Game not found'}</p></main>;

  const year = game.release_date ? new Date(game.release_date).getFullYear() : '—';
  const bannerImage = game.banner_image || (game.screenshots && game.screenshots.length > 0 ? game.screenshots[0] : null) || game.cover;

  async function handleRatingClick(newRating: number) {
    if (!token || !game) return;
    setRatingBusy(true);
    const targetRating = myRating === newRating ? null : newRating;
    try {
      await updateGameLog(token, game.id, { rating: targetRating, isPlayed: true });
      await reloadLogs(game.id);
    } finally {
      setRatingBusy(false);
    }
  }

  async function handleBeatToggle() {
    if (!token || !game) return;
    setRatingBusy(true);
    try {
      await updateGameLog(token, game.id, { isBeat: !isBeat, isPlayed: true });
      await reloadLogs(game.id);
    } finally {
      setRatingBusy(false);
    }
  }

  async function handlePlayedToggle() {
    if (!token || !game) return;
    if (isPlayed) {
      if (myLog?.review || myLog?.rating) {
        if (!confirm('This will remove your rating and reviews for this game. Are you sure?')) return;
      }
    }
    setRatingBusy(true);
    try {
      await updateGameLog(token, game.id, { isPlayed: !isPlayed });
      await reloadLogs(game.id);
    } finally {
      setRatingBusy(false);
    }
  }

  async function handleWishlistToggle() {
    if (!token || !game) return;
    setRatingBusy(true);
    try {
      await toggleWishlist(token, game.id);
      await reloadLogs(game.id);
    } finally {
      setRatingBusy(false);
    }
  }

  return (
    <main className="pb-24">
      {/* HERO BANNER */}
      <div className="relative w-full h-[55vh] min-h-[450px] -mt-[88px]">
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${bannerImage})` }} />
        <div className="absolute inset-0 bg-gradient-to-t from-canvas via-transparent/0 to-60%" />
        <div className="absolute inset-0 bg-gradient-to-r from-canvas/70 via-transparent to-canvas/70" />
      </div>

      {/* MAIN CONTENT */}
      <div className="relative z-20 px-8 max-w-5xl mx-auto -mt-[110px]">
        <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-10 items-start">

{/* COLUMN 1: Sticky poster rail */}
<div className="w-48 md:w-full md:sticky md:top-28 shrink-0 md:pt-9">
  {/* Cover */}
  <div className="rounded-md overflow-hidden bg-charcoal shadow-2xl border border-hairline aspect-[2/3]">
    {(game.cover_override || game.cover) ? (
      <img src={game.cover_override || game.cover} alt={game.title} className="w-full h-full object-cover" />
    ) : (
      <div className="w-full h-full flex items-center justify-center text-ink-muted">no cover</div>
    )}
  </div>

  {/* Rail info box */}
  <div className="mt-10 rounded-md bg-surface border border-hairline divide-y divide-hairline">

    {game.trailer_url && (
      <div className="py-3 text-center">
        <button
          onClick={() => setTrailerOpen(true)}
          className="text-sm font-bold text-ink-muted hover:text-accent-green transition-colors"
        >
          Watch Trailer
        </button>
      </div>
    )}

    {statusLabel(game.game_status) && (
      <div className="px-3 py-3 text-center">
        <p className="text-xs uppercase tracking-wider font-bold text-ink-muted">
          {statusLabel(game.game_status)}
        </p>
      </div>
    )}

    {game.platforms && game.platforms.length > 0 && (
      <div className="px-3 py-3">
        <p className="text-sm text-ink-muted leading-relaxed text-center">
          {game.platforms.map(platformLabel).join(', ')}
        </p>
      </div>
    )}

    {game.remake_names && game.remake_names.length > 0 && (
      <div className="px-3 py-3">
        <p className="text-xs uppercase tracking-wider font-bold text-ink-muted mb-1">Remakes</p>
        <CappedList items={game.remake_names.map((n) => relatedName(n, game.title))} />
      </div>
    )}

    {game.remaster_names && game.remaster_names.length > 0 && (
      <div className="px-3 py-3">
        <p className="text-xs uppercase tracking-wider font-bold text-ink-muted mb-1">Remasters</p>
        <CappedList items={game.remaster_names.map((n) => relatedName(n, game.title))} />
      </div>
    )}

    {game.expansion_names && game.expansion_names.length > 0 && (
      <div className="px-3 py-3">
        <p className="text-xs uppercase tracking-wider font-bold text-ink-muted mb-1">Expansions</p>
        <CappedList items={game.expansion_names.map((n) => relatedName(n, game.title))} />
      </div>
    )}

    {game.dlc_names && game.dlc_names.length > 0 && (
      <div className="px-3 py-3">
        <p className="text-xs uppercase tracking-wider font-bold text-ink-muted mb-1">DLC</p>
        <CappedList items={game.dlc_names.map((n) => relatedName(n, game.title))} />
      </div>
    )}

    {(game.esrb_rating || game.pegi_rating) && (
      <div className="px-3 py-3 text-center">
        <p className="text-sm text-ink-muted leading-relaxed">
          {[game.esrb_rating && `ESRB ${game.esrb_rating}`, game.pegi_rating && `PEGI ${game.pegi_rating}`]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
    )}

  </div>
</div>

          {/* CONTENT COLUMN: main + logbox, then Reviews + Similar below */}
          <div className="flex flex-col min-w-0">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_240px] gap-10 items-start">

              {/* COLUMN 2: Title, Ratings, Synopsis, Metadata */}
              <div className="flex flex-col pt-8">
                <h1 className="text-3xl md:text-4xl font-display font-semibold tracking-tight text-white drop-shadow-lg">{game.title}</h1>
                <div className="mt-2 flex items-center gap-4 text-sm font-medium text-white/80">
                  {game.release_date ? (
                    <Link
                      to={`/year/${year}`}
                      className="text-ink-muted font-medium hover:text-accent-green transition-colors"
                    >
                      {year}
                    </Link>
                  ) : (
                    <span className="text-ink-muted font-medium">—</span>
                  )}
                </div>

{/* Summary paragraph — always shown */}
<div className="mt-6">
  {game.description ? (
    <p className="text-ink leading-relaxed text-sm whitespace-pre-wrap drop-shadow-sm">
      {isExpanded || game.description.length <= 600
        ? game.description
        : `${game.description.slice(0, game.description.lastIndexOf(' ', 600))}...`}
      {game.description.length > 600 && (
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="block text-ink font-bold hover:text-accent-green transition-colors mt-1 focus:outline-none"
        >
          {isExpanded ? 'less' : 'more'}
        </button>
      )}
    </p>
  ) : (
    <p className="text-ink-muted text-sm italic">No summary available.</p>
  )}
</div>

{/* STUDIOS | STORY | GENRES | GAMEMODES tab bar */}
<div className="mt-8 flex border-b border-hairline">
  {([
    ['studios', 'Studios'],
    ['story', 'Story'],
    ['genres', 'Genres'],
    ['gamemodes', 'Modes'],
  ] as const).map(([key, label], i) => (
    <button
      key={key}
      onClick={() => setTab(key)}
      className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider transition-colors ${
        i < 3 ? 'border-r border-hairline' : ''
      } ${
        tab === key ? 'bg-surface text-white' : 'bg-transparent text-ink-muted hover:text-accent-green'
      }`}
    >
      {label}
    </button>
  ))}
</div>


<div className="mt-6 text-sm">

  {tab === 'studios' && (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
      {game.developers && game.developers.length > 0 && (
        <div>
          <h3 className="text-ink-muted mb-1 uppercase tracking-wider text-xs font-bold">Developer</h3>
          <div className="flex flex-col gap-1">
            {game.developers.map((dev) => (
              <Link key={dev} to={`/developer/${encodeURIComponent(dev)}`}
                className="text-ink font-medium hover:text-accent-green transition-colors">
                {dev}
              </Link>
            ))}
          </div>
        </div>
      )}

      {game.publishers && game.publishers.length > 0 && (
        <div>
          <h3 className="text-ink-muted mb-1 uppercase tracking-wider text-xs font-bold">Publisher</h3>
          <div className="flex flex-col gap-1">
            {game.publishers.map((pub) => (
              <Link key={pub} to={`/publisher/${encodeURIComponent(pub)}`}
                className="text-ink font-medium hover:text-accent-green transition-colors">
                {pub}
              </Link>
            ))}
          </div>
        </div>
      )}

      {game.game_engines && game.game_engines.length > 0 && (
        <div>
          <h3 className="text-ink-muted mb-1 uppercase tracking-wider text-xs font-bold">Engine</h3>
          <div className="flex flex-col gap-1">
            {game.game_engines.map((eng) => (
              <span key={eng} className="text-ink font-medium">{eng}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  )}

  {tab === 'story' && (
    game.storyline ? (
      <p className="text-ink leading-relaxed text-sm whitespace-pre-wrap">{game.storyline}</p>
    ) : (
      <p className="text-ink-muted text-sm italic">Story not available.</p>
    )
  )}

  {tab === 'genres' && (
    game.genres && game.genres.length > 0 ? (
      <div className="flex flex-col gap-1">
        {game.genres.map(g => (
          <Link key={g} to={`/genre/${encodeURIComponent(g)}`}
            className="text-ink font-medium hover:text-accent-green transition-colors">
            {genreLabel(g)}
          </Link>
        ))}
      </div>
    ) : (
      <p className="text-ink-muted text-sm italic">No genres listed.</p>
    )
  )}

{tab === 'gamemodes' && (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
    {/* Players */}
    <div>
      <h3 className="text-ink-muted mb-1 uppercase tracking-wider text-xs font-bold">Players</h3>
      {game.game_modes && game.game_modes.length > 0 ? (
        <div className="flex flex-col gap-1">
          {game.game_modes.map(m => (
            <span key={m} className="text-ink font-medium">{m}</span>
          ))}
        </div>
      ) : (
        <p className="text-ink-muted text-sm italic">Not available.</p>
      )}
      {game.multiplayer_modes && game.multiplayer_modes.length > 0 && (
        <div className="mt-2 flex flex-col gap-1 text-ink-muted text-xs">
          {describeMultiplayer(game.multiplayer_modes).map((line, i) => (
            <span key={i}>{line}</span>
          ))}
        </div>
      )}
    </div>

    {/* Perspectives */}
    <div>
      <h3 className="text-ink-muted mb-1 uppercase tracking-wider text-xs font-bold">Perspectives</h3>
      {game.player_perspectives && game.player_perspectives.length > 0 ? (
        <div className="flex flex-col gap-1">
          {game.player_perspectives.map(p => (
            <span key={p} className="text-ink font-medium">{p}</span>
          ))}
        </div>
      ) : (
        <p className="text-ink-muted text-sm italic">Not available.</p>
      )}
    </div>
  </div>
)}

</div>
</div>

              {/* COLUMN 3: The Log Box */}
              <GameLogBox
                game={game}
                user={user}
                myRating={myRating}
                hoverRating={hoverRating}
                setHoverRating={setHoverRating}
                isPlayed={isPlayed}
                isBeat={isBeat}
                isWishlisted={isWishlisted}
                ratingBusy={ratingBusy}
                handleRatingClick={handleRatingClick}
                handlePlayedToggle={handlePlayedToggle}
                handleBeatToggle={handleBeatToggle}
                handleWishlistToggle={handleWishlistToggle}
                setModalOpen={setModalOpen}
              />
            </div>

            {/* Reviews Section */}
            <section className="mt-16 pt-8 border-t border-hairline">
              <h2 className="text-2xl font-display font-medium mb-2">
                Reviews {logs.length > 0 && <span className="text-ink-muted text-lg">({logs.length})</span>}
              </h2>
              {logs.length === 0 ? (
                <p className="text-ink-muted text-sm mt-6">No reviews yet. Be the first to log this game.</p>
              ) : (
                <div>
                  {logs.map((log) => (
                    <ReviewListCard key={log.id} log={log as any} hideGame={true} />
                  ))}
                </div>
              )}
            </section>

            {/* Similar Games Section */}
            <section className="mt-16 pt-8 border-t border-hairline">
              <h2 className="text-2xl font-display font-medium mb-6">Similar Games</h2>
              <GameGrid games={similar} emptyMessage="No similar games found." />
            </section>
          </div>
        </div>
      </div>

      {modalOpen && (
        <LogModal
          gameId={game.id}
          gameTitle={game.title}
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            setModalOpen(false);
            reloadLogs(game.id);
          }}
        />
      )}

      {trailerOpen && game.trailer_url && (
        <TrailerModal
          url={game.trailer_url}
          onClose={() => setTrailerOpen(false)}
        />
      )}

      {/* Admin Floating Gear Icon */}
      {user?.is_admin && (
        <div className="fixed bottom-0 right-0 group z-40">
          <button
            onClick={() => setAdminModalOpen(true)}
            className="p-8 bg-transparent text-ink-muted hover:text-white transition-all duration-300 opacity-0 group-hover:opacity-100"
            title="Admin Edit"
          >
            <div className="p-3 rounded-full bg-surface border border-hairline shadow-xl">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
                <circle cx="12" cy="12" r="3"/>
              </svg>
            </div>
          </button>
        </div>
      )}

      {/* Admin Modal */}
      {adminModalOpen && (
        <AdminGameModal
          game={game}
          onClose={() => setAdminModalOpen(false)}
          onSaved={(updated) => {
            setGame(updated); // Instantly update the page
            setAdminModalOpen(false);
          }}
        />
      )}

    </main>
  );
}

export default GamePage;