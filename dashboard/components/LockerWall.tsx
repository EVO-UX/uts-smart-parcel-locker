'use client';
import { detected, isOnline, telemetryFresh, type Locker, type PublicLocker } from '@/lib/model';
const label = (text: string) => text.toLowerCase().replaceAll('_', ' ');
export function LockerWall({
  lockers,
  now,
  heartbeat,
  highlight = [],
  onAction,
  canOperate = false,
}: {
  lockers: (Locker | PublicLocker)[];
  now: number;
  heartbeat: number | null;
  highlight?: number[];
  onAction?: (type: 'DEPOSIT' | 'ADMIN_OPEN', id: number) => void;
  canOperate?: boolean;
}) {
  return (
    <div className="locker-grid">
      {lockers.map((locker) => {
        const privateLocker = 'busy' in locker ? locker : null;
        const opened = ['OPENING', 'OPEN_COMMANDED'].includes(locker.door);
        const fresh = telemetryFresh(locker.telemetryAt, now) && isOnline(heartbeat, now);
        const present = fresh
          ? privateLocker
            ? detected(privateLocker)
            : 'parcelDetected' in locker
              ? locker.parcelDetected
              : null
          : null;
        const disabled =
          !canOperate ||
          !fresh ||
          !privateLocker ||
          privateLocker.busy ||
          privateLocker.operation !== 'IDLE' ||
          privateLocker.recoveryRequired ||
          Boolean(privateLocker.error) ||
          !['VACANT', 'OCCUPIED'].includes(locker.occupancy);
        return (
          <article
            className={`locker ${locker.physical ? 'physical' : 'placeholder'} ${highlight.includes(locker.id) ? 'match' : ''}`}
            key={locker.id}
            aria-label={`Locker ${String(locker.id).padStart(2, '0')}, ${label(locker.occupancy)}`}
          >
            <div className="locker-top">
              <span>{locker.physical ? 'PHYSICAL LOCKER' : 'FUTURE EXPANSION'}</span>
              <span className={`badge ${locker.occupancy.toLowerCase()}`}>
                {label(locker.occupancy)}
              </span>
            </div>
            <div className={`cavity ${opened ? 'open' : ''}`}>
              <div className="cavity-inner">
                {present === true ? (
                  <div className="parcel">
                    <span>UTS</span>
                    <b>PARCEL</b>
                  </div>
                ) : (
                  <span className="cavity-empty">
                    {present === false ? 'No parcel detected' : 'Detection unknown'}
                  </span>
                )}
              </div>
              <div className={`locker-door ${locker.occupancy.toLowerCase()}`}>
                <span className="vent" />
                <div className="door-label">
                  <span>LOCKER</span>
                  <strong>{String(locker.id).padStart(2, '0')}</strong>
                  <span className="door-caption">
                    {locker.physical
                      ? (privateLocker?.receiverName ?? 'UTS Parcel Station')
                      : 'Not connected'}
                  </span>
                </div>
                <span className="handle" />
                <span className="keyhole" />
              </div>
            </div>
            <div className="locker-foot">
              <div>
                <b>
                  {locker.physical ? 'Locker 01' : 'Locker ' + String(locker.id).padStart(2, '0')}
                </b>
                <small>
                  {locker.physical
                    ? fresh
                      ? 'Hardware report current'
                      : 'Awaiting current hardware report'
                    : 'Demonstration placeholder'}
                </small>
              </div>
              {locker.physical && (
                <span className="door-command">
                  {locker.door === 'UNKNOWN' ? 'Door command unknown' : label(locker.door)}
                </span>
              )}
            </div>
            {privateLocker && locker.physical && (
              <div className="locker-assignment">
                <span>
                  Recorded parcels <b>{privateLocker.parcelCount}</b>
                </span>
                <span>{privateLocker.studentId ?? 'No receiver assigned'}</span>
              </div>
            )}
            {onAction && locker.physical && (
              <div className="actions">
                <button
                  disabled={disabled || locker.occupancy !== 'VACANT'}
                  onClick={() => onAction('DEPOSIT', locker.id)}
                >
                  Deposit parcel
                </button>
                <button
                  className="secondary"
                  disabled={disabled}
                  onClick={() => onAction('ADMIN_OPEN', locker.id)}
                >
                  Manual access
                </button>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
