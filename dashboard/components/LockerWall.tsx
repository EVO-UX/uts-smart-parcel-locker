'use client';
import { isOnline, telemetryFresh, type Locker, type PublicLocker } from '@/lib/model';

export function LockerWall({
  lockers,
  now,
  heartbeat,
  highlight = [],
  onAction,
  canOperate = false,
  manualOnly = false,
  canDeposit = !manualOnly,
  previewOpen = false,
  onClose,
}: {
  lockers: (Locker | PublicLocker)[];
  now: number;
  heartbeat: number | null;
  highlight?: number[];
  onAction?: (type: 'DEPOSIT' | 'ADMIN_OPEN', id: number) => void;
  canOperate?: boolean;
  manualOnly?: boolean;
  canDeposit?: boolean;
  previewOpen?: boolean;
  onClose?: () => void;
}) {
  return (
    <div className="locker-grid">
      {lockers.map((locker) => {
        const privateLocker = 'busy' in locker ? locker : null;
        const status =
          locker.occupancy === 'OCCUPIED'
            ? 'Occupied'
            : locker.occupancy === 'VACANT'
              ? 'Vacant'
              : 'Not available';
        const fresh = telemetryFresh(locker.telemetryAt, now) && isOnline(heartbeat, now);
        const disabled =
          !canOperate ||
          !fresh ||
          !privateLocker ||
          privateLocker.busy ||
          privateLocker.operation !== 'IDLE' ||
          privateLocker.recoveryRequired ||
          Boolean(privateLocker.error) ||
          (manualOnly && locker.occupancy !== 'VACANT') ||
          !['VACANT', 'OCCUPIED'].includes(locker.occupancy);
        const number = String(locker.id).padStart(2, '0');
        return (
          <article
            className={`locker ${locker.physical ? 'physical' : 'placeholder'} ${highlight.includes(locker.id) ? 'match' : ''}`}
            key={locker.id}
            aria-label={`Locker ${number}, ${status}`}
          >
            <div className="locker-top">
              <span>Locker {number}</span>
              <span className={`badge ${locker.occupancy.toLowerCase()}`}>{status}</span>
            </div>
            <div
              className={`cavity ${['OPENING', 'OPEN_COMMANDED'].includes(locker.door) ? 'open' : ''}`}
            >
              <div className={`locker-door ${locker.occupancy.toLowerCase()}`}>
                <span className="vent" />
                <div className="door-label">
                  <span>LOCKER</span>
                  <strong>{number}</strong>
                  <span className="door-caption">
                    {privateLocker?.receiverName ??
                      (locker.occupancy === 'OCCUPIED' ? 'Ready for collection' : '')}
                  </span>
                </div>
                <span className="handle" />
                <span className="keyhole" />
              </div>
            </div>
            {onAction && (
              <div className="actions">
                {locker.physical && locker.occupancy === 'VACANT' && !previewOpen && canDeposit && (
                  <button disabled={disabled} onClick={() => onAction('DEPOSIT', locker.id)}>
                    Deposit parcel
                  </button>
                )}
                {locker.physical &&
                locker.operation === 'ADMIN_OPEN' &&
                locker.door === 'OPEN_COMMANDED' &&
                onClose ? (
                  <button disabled={!previewOpen && !canOperate} onClick={onClose}>
                    Close door
                  </button>
                ) : (
                  <button
                    disabled={!locker.physical || (disabled && !previewOpen)}
                    aria-label={`Open locker ${number}`}
                    onClick={() => onAction('ADMIN_OPEN', locker.id)}
                  >
                    Open locker
                  </button>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
