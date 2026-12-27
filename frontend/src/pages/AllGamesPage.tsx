import { useEffect, useRef, useState } from 'react';
import { fetchGames } from '../lib/api';
import type { Game } from '../lib/api';
import GameGrid from '../components/GameGrid';

function AllGamesPage() {
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sort, setSort] = useState('rating_count');
  const [year, setYear] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);

  const limit = 36;
  const offset = page * limit;

  const gridTopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    gridTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [page]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const filters: { year?: string; status?: string } = {};
    if (year) filters.year = year;
    if (status) filters.status = status;

    fetchGames(limit, offset, '', sort, Object.keys(filters).length ? filters : undefined, controller.signal)
      .then(setGames)
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [sort, offset, year, status]);

  function handleSortChange(value: string) {
    setSort(value);
    setPage(0);
  }
  function handleYearChange(value: string) {
    setYear(value);
    setPage(0);
  }
  function handleStatusChange(value: string) {
    setStatus(value);
    setPage(0);
  }

  return (
    <main className="px-8 py-8" ref={gridTopRef}>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-display font-medium">All games</h2>

        <div className="flex items-center gap-3">
          <label className="text-sm text-ink-muted">Year:</label>
          <select
            value={year}
            onChange={(e) => handleYearChange(e.target.value)}
            className="bg-surface border border-hairline text-ink text-sm rounded-md px-3 py-2 focus:outline-none focus:border-ps-blue transition-colors cursor-pointer appearance-none"
          >
            <option value="">All years</option>
            <option value="upcoming">Upcoming</option>
            {Array.from({ length: new Date().getFullYear() - 1990 + 1 }, (_, i) => {
              const y = new Date().getFullYear() - i;
              return <option key={y} value={String(y)}>{y}</option>;
            })}
          </select>

          <label className="text-sm text-ink-muted">Sort by:</label>
          <select
            value={sort}
            onChange={(e) => handleSortChange(e.target.value)}
            className="bg-surface border border-hairline text-ink text-sm rounded-md px-3 py-2 focus:outline-none focus:border-ps-blue transition-colors cursor-pointer appearance-none"
          >
            <option value="rating_count">Most Popular</option>
            <option value="average_rating">Highest Rated</option>
            <option value="release_date">Newest Release</option>
            <option value="title">Title (A-Z)</option>
          </select>

          <label className="text-sm text-ink-muted">Status:</label>
          <select
            value={status}
            onChange={(e) => handleStatusChange(e.target.value)}
            className="bg-surface border border-hairline text-ink text-sm rounded-md px-3 py-2 focus:outline-none focus:border-ps-blue transition-colors cursor-pointer appearance-none"
          >
            <option value="">All statuses</option>
            <option value="2">Alpha</option>
            <option value="3">Beta</option>
            <option value="4">Early Access</option>
            <option value="5">Offline</option>
            <option value="6">Cancelled</option>
            <option value="7">Rumored</option>
            <option value="8">Delisted</option>
          </select>
        </div>
      </div>

      {error && <p className="text-red-400">{error}</p>}

      {!error && (
        <div className={loading ? 'opacity-50 transition-opacity' : 'transition-opacity'}>
          <GameGrid
            games={games}
            emptyMessage={loading ? 'Loading…' : 'No games in the catalog yet.'}
          />
        </div>
      )}

      {/* Pagination Controls */}
      <div className="flex items-center justify-center gap-4 mt-12 pb-8">
        <button
          onClick={() => setPage((p) => Math.max(0, p - 1))}
          disabled={page === 0 || loading}
          className="px-5 py-2 rounded-md border border-hairline bg-surface text-ink font-medium hover:bg-surface-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Previous
        </button>

        <span className="text-ink-muted text-sm font-medium">
          Page {page + 1}
        </span>

        <button
          onClick={() => setPage((p) => p + 1)}
          disabled={games.length < limit || loading}
          className="px-5 py-2 rounded-md border border-hairline bg-surface text-ink font-medium hover:bg-surface-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Next
        </button>
      </div>
    </main>
  );
}

export default AllGamesPage;