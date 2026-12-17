'use client';
import { useRef, useState, type FormEvent } from 'react';
import { Header } from '@/components/Header';
import { LockerWall } from '@/components/LockerWall';
import { useSession } from '@/components/Providers';
import { useNow, usePublicData } from '@/hooks/useCloud';
import { emptyState, searchParcels } from '@/lib/model';

export default function StudentDashboard() {
  const { preview } = useSession();
  const { data, status } = usePublicData(preview);
  const now = useNow();
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [selectedLookup, setSelectedLookup] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [active, setActive] = useState(-1);
  const dialog = useRef<HTMLDialogElement>(null);
  const lookupReady = status === 'ready' && data.initialized;
  const matches = lookupReady ? searchParcels(data, query) : [];
  const suggestions = Array.from(new Map(matches.map((p) => [p.lookupId, p])).values()).slice(0, 8);
  const expanded = suggesting && suggestions.length > 0;
  const results = lookupReady
    ? searchParcels(data, searched).filter((p) => !selectedLookup || p.lookupId === selectedLookup)
    : [];
  const total = results.reduce((n, p) => n + p.quantity, 0);
  const groups = Array.from(new Set(results.map((p) => p.lookupId))).map((id) => ({
    id,
    name: results.find((p) => p.lookupId === id)!.displayName,
    parcels: results.filter((p) => p.lookupId === id),
  }));
  function choose(name: string, lookupId: string) {
    setQuery(name);
    setSearched(name);
    setSelectedLookup(lookupId);
    setSuggesting(false);
    setActive(-1);
    dialog.current?.showModal();
  }
  function search(e: FormEvent) {
    e.preventDefault();
    if (!lookupReady || !query.trim()) return;
    setSearched(query.trim());
    setSelectedLookup(null);
    setSuggesting(false);
    dialog.current?.showModal();
  }
  return (
    <>
      <Header />
      <main id="main" className="student-main">
        {preview && <div className="preview-note">Preview · Example parcel data</div>}
        <section className="collection-guide compact-guide" aria-label="How to collect your parcel">
          {[
            ['Find your parcel', 'Search your name.'],
            ['Visit your locker', 'Check your locker number.'],
            ['Tap and collect', 'Tap your card at the locker.'],
          ].map(([title, description], i) => (
            <div key={title}>
              <span className="guide-icon">{i + 1}</span>
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
            </div>
          ))}
        </section>
        <section className="parcel-search" aria-labelledby="search-title">
          <h2 id="search-title">Find your parcel</h2>
          <form className="searchbar" onSubmit={search}>
            <div
              className="search-input-wrap"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setSuggesting(false);
              }}
            >
              <label className="sr-only" htmlFor="parcel-search">
                Search your name
              </label>
              <input
                id="parcel-search"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={expanded}
                aria-controls={expanded ? 'name-suggestions' : undefined}
                aria-activedescendant={
                  expanded && active >= 0 ? `name-option-${active}` : undefined
                }
                placeholder="Enter your name"
                autoComplete="off"
                value={query}
                required
                maxLength={100}
                onFocus={() => setSuggesting(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSearched('');
                  setSelectedLookup(null);
                  setSuggesting(true);
                  setActive(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSuggesting(false);
                    setActive(-1);
                  }
                  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && suggestions.length) {
                    e.preventDefault();
                    setSuggesting(true);
                    setActive(
                      e.key === 'ArrowDown'
                        ? (active + 1) % suggestions.length
                        : active <= 0
                          ? suggestions.length - 1
                          : active - 1,
                    );
                  }
                  if (e.key === 'Enter' && expanded && suggestions[active]) {
                    e.preventDefault();
                    choose(suggestions[active].displayName, suggestions[active].lookupId);
                  }
                }}
              />
              {expanded && (
                <ul
                  id="name-suggestions"
                  className="name-suggestions"
                  role="listbox"
                  aria-label="Matching parcel recipients"
                >
                  {suggestions.map((p, i) => (
                    <li key={p.lookupId} role="presentation">
                      <button
                        type="button"
                        role="option"
                        id={`name-option-${i}`}
                        aria-selected={active === i}
                        tabIndex={-1}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => choose(p.displayName, p.lookupId)}
                      >
                        <span>{p.displayName}</span>
                        <small>Locker {String(p.lockerId).padStart(2, '0')}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button disabled={!lookupReady} aria-label="Search parcels">
              Search
            </button>
          </form>
          {!lookupReady && (
            <p className="search-availability" role="status">
              {status === 'loading'
                ? 'Loading parcels…'
                : 'Parcel search is currently unavailable. Please check again later.'}
            </p>
          )}
        </section>
        <div className="section-heading student-locker-heading">
          <h2>Lockers</h2>
        </div>
        <LockerWall
          lockers={Object.values(data.lockers ?? emptyState().public.lockers).sort(
            (a, b) => a.id - b.id,
          )}
          now={now}
          heartbeat={data.lastHeartbeatAt}
          highlight={matches.map((p) => p.lockerId)}
        />
        <dialog
          ref={dialog}
          className="result-modal"
          aria-labelledby="result-title"
          onClick={(e) => {
            if (e.target === dialog.current) dialog.current.close();
          }}
        >
          {preview && <span className="preview-note">Example parcel</span>}
          <div className={`result-icon ${results.length ? 'found' : ''}`}>
            {results.length ? '✓' : '—'}
          </div>
          <h2 id="result-title">
            {!lookupReady
              ? 'Search unavailable'
              : results.length
                ? 'Parcel found'
                : 'No parcel found'}
          </h2>
          {!lookupReady ? (
            <p>Please check again later.</p>
          ) : results.length ? (
            <>
              <p className="muted">
                {total} parcel{total !== 1 ? 's' : ''} ready for collection.
              </p>
              {groups.map((g) => (
                <div className="result-card" key={g.id}>
                  <h3>{g.name}</h3>
                  {g.parcels.map((p, i) => (
                    <p key={i}>
                      <b>Locker {String(p.lockerId).padStart(2, '0')}</b>
                      <span>
                        {p.quantity} parcel{p.quantity !== 1 ? 's' : ''}
                      </span>
                    </p>
                  ))}
                </div>
              ))}
              <p>Visit your locker and tap your registered student card.</p>
            </>
          ) : (
            <p>
              No pending parcel matches this name.
              <br />
              Please check again later.
            </p>
          )}
          <form method="dialog">
            <button>Close</button>
          </form>
        </dialog>
      </main>
    </>
  );
}
