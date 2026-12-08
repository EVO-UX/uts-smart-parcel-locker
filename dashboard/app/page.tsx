'use client';
import { useRef, useState, type FormEvent } from 'react';
import { Header } from '@/components/Header';
import { LockerWall } from '@/components/LockerWall';
import { useNow, usePublicData } from '@/hooks/useCloud';
import { emptyState, isOnline, searchParcels, malaysiaTime } from '@/lib/model';
export default function StudentDashboard() {
  const { data, status } = usePublicData();
  const now = useNow();
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const lookupReady = status === 'ready' && data.initialized;
  const results = searchParcels(data, searched);
  const total = results.reduce((n, p) => n + p.quantity, 0);
  const groups = Array.from(new Set(results.map((x) => x.lookupId))).map((id) => ({
    id,
    name: results.find((x) => x.lookupId === id)!.displayName,
    parcels: results.filter((x) => x.lookupId === id),
  }));
  function search(e: FormEvent) {
    e.preventDefault();
    if (!lookupReady || !query.trim()) return;
    setSearched(query.trim());
    dialog.current?.showModal();
  }
  const lockers = Object.values(data.lockers ?? emptyState().public.lockers).sort(
    (a, b) => a.id - b.id,
  );
  return (
    <>
      <Header />
      <main id="main" className="student-main">
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">YOUR CAMPUS. YOUR PARCEL. READY WHEN YOU ARE.</span>
            <h2>
              Find and collect
              <br />
              your parcel.
            </h2>
            <p>A quick check online. A simple tap at the locker.</p>
            <form className="searchbar" onSubmit={search}>
              <label className="sr-only" htmlFor="parcel-search">
                Search your name
              </label>
              <input
                id="parcel-search"
                placeholder="Enter your name…"
                autoComplete="name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                required
                maxLength={100}
              />
              <button disabled={!lookupReady} aria-label="Search parcels">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <circle cx="10.5" cy="10.5" r="6.5" />
                  <path d="m16 16 5 5" />
                </svg>
                <span>Search</span>
              </button>
            </form>
            <small className="hero-hint">
              Collect in person using your registered student card.
            </small>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="mini-lockers">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i}>
                  <span>0{i + 1}</span>
                  <i />
                </div>
              ))}
            </div>
            <span className="art-label">SMART CAMPUS · UTS</span>
          </div>
        </section>
        <div aria-live="polite">
          {status === 'unconfigured' && (
            <div className="notice info">
              <b>Cloud connection has not been configured yet.</b>
              <span>
                Parcel information will appear when Firebase is connected. ESP connection is planned
                for the next phase.
              </span>
            </div>
          )}
          {status === 'loading' && <div className="notice">Connecting to parcel information…</div>}
          {status === 'ready' && !data.initialized && (
            <div className="notice info">
              <b>Parcel records are awaiting initial synchronization.</b>
              <span>
                Lookup will be available after the existing locker assignment has been confirmed.
              </span>
            </div>
          )}
          {status === 'error' && (
            <div className="notice error">
              <b>Parcel information is temporarily unavailable.</b>
              <span>We could not connect to the database. Please try again later.</span>
            </div>
          )}
        </div>
        <div className="section-heading">
          <div>
            <span className="eyebrow">CAMPUS PARCEL STATION</span>
            <h2>Locker wall</h2>
            <p>Six slots. One physical prototype. More room to grow.</p>
          </div>
          <span className={`connection ${status === 'ready' ? 'connected' : ''}`}>
            {status === 'ready' ? 'Cloud connected' : 'Cloud not connected'}
          </span>
        </div>
        <div className="legend" aria-label="Locker status legend">
          <span>
            <i className="occupied" />
            Occupied
          </span>
          <span>
            <i className="vacant" />
            Vacant
          </span>
          <span>
            <i className="busy" />
            In progress
          </span>
          <span>
            <i className="unavailable" />
            Not connected
          </span>
        </div>
        <LockerWall
          lockers={lockers}
          now={now}
          heartbeat={data.lastHeartbeatAt}
          highlight={results.map((x) => x.lockerId)}
        />
        <div className="station-meta">
          <span>
            Locker 01 ·{' '}
            {isOnline(data.lastHeartbeatAt, now)
              ? 'Device online'
              : 'Device offline / not connected'}
          </span>
          <span>Last cloud update: {malaysiaTime(data.updatedAt)}</span>
        </div>
        <section className="collection-guide">
          <div>
            <span className="guide-icon">1</span>
            <div>
              <h3>Find your parcel</h3>
              <p>Search your registered name above.</p>
            </div>
          </div>
          <div>
            <span className="guide-icon">2</span>
            <div>
              <h3>Visit your locker</h3>
              <p>Check the locker number in your result.</p>
            </div>
          </div>
          <div>
            <span className="guide-icon">3</span>
            <div>
              <h3>Tap and collect</h3>
              <p>Use your registered student card.</p>
            </div>
          </div>
        </section>
        <dialog
          ref={dialog}
          className="result-modal"
          aria-labelledby="result-title"
          onClick={(e) => {
            if (e.target === dialog.current) dialog.current.close();
          }}
        >
          <div className={`result-icon ${results.length ? 'found' : ''}`}>
            {results.length ? '✓' : '—'}
          </div>
          <span className="eyebrow">PARCEL LOOKUP</span>
          <h2 id="result-title">
            {status !== 'ready'
              ? 'Connection unavailable'
              : !data.initialized
                ? 'Parcel information pending'
                : results.length
                  ? 'Parcel found'
                  : 'No parcel found'}
          </h2>
          {!lookupReady ? (
            <p>We cannot verify parcel availability. Please reconnect and search again.</p>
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
              {groups.length > 1 && (
                <p>
                  Several registered identities match. Only your own registered card can authorize
                  collection.
                </p>
              )}
              <p>
                Please proceed to your locker
                <br />
                and tap your student card.
              </p>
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
