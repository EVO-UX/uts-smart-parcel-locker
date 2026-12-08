'use client';
import { ADMIN_USERNAME } from '@/lib/admin-identity';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Header } from './Header';
import { LockerWall } from './LockerWall';
import { adminApi, logout, useSession } from './Providers';
import { useNow, usePrivateData } from '@/hooks/useCloud';
import {
  DEVICE_ID,
  detected,
  emptyLocker,
  isOnline,
  lockerKey,
  malaysiaTime,
  telemetryFresh,
  type CommandType,
  type PrivateData,
  type Student,
} from '@/lib/model';
type Operation = { type: CommandType; requestId: string };
export function AdminDashboard({ tab }: { tab: string }) {
  const session = useSession(),
    router = useRouter(),
    { data, status } = usePrivateData(session.admin),
    now = useNow();
  const [operation, setOperation] = useState<Operation | null>(null),
    [receiverQuery, setReceiverQuery] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [areaClear, setAreaClear] = useState(false),
    [historyQuery, setHistoryQuery] = useState(''),
    [activityQuery, setActivityQuery] = useState('');
  const operationDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!session.loading && !session.admin) router.replace('/admin/login');
  }, [session.loading, session.admin, router]);
  const l = data.lockers[lockerKey(1)] ?? emptyLocker(1);
  const online = isOnline(data.device.lastHeartbeatAt, now);
  const fresh = telemetryFresh(l.telemetryAt, now);
  const connected = online && fresh && status === 'ready';
  const allow = session.integrationEnabled && connected;
  const students = Object.values(data.students ?? {}),
    commands = Object.values(data.commands ?? {}).sort((a, b) => b.createdAt - a.createdAt);
  function choose(type: CommandType) {
    setOperation({ type, requestId: crypto.randomUUID() });
    setReceiverQuery('');
    setError('');
    operationDialog.current?.showModal();
  }
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!operation) return;
    setBusy(true);
    setError('');
    const f = new FormData(event.currentTarget);
    try {
      const result = await adminApi('commands', {
        ...operation,
        lockerId: 1,
        ...(operation.type === 'DEPOSIT'
          ? { studentId: f.get('studentId') }
          : { reason: f.get('reason') }),
      });
      setMessage(
        `Request ${result.id.slice(0, 8)}: ${result.status.toLowerCase()}. Waiting for the device; no hardware result has been confirmed.`,
      );
      operationDialog.current?.close();
      setOperation(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to submit request.');
    } finally {
      setBusy(false);
    }
  }
  async function closeDoor() {
    setBusy(true);
    setError('');
    try {
      const result = await adminApi('commands', {
        requestId: crypto.randomUUID(),
        type: 'ADMIN_CLOSE',
        lockerId: 1,
        areaClear,
      });
      setMessage(`Close request ${result.id.slice(0, 8)} queued. Waiting for ESP confirmation.`);
      setAreaClear(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to request closure.');
    } finally {
      setBusy(false);
    }
  }
  async function syncStudents() {
    setBusy(true);
    setError('');
    try {
      await adminApi('commands', {
        requestId: crypto.randomUUID(),
        type: 'SYNC_STUDENTS',
        lockerId: 1,
      });
      setMessage(
        'Student synchronization requested. Registrations remain pending until the device confirms their versions.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to synchronize.');
    } finally {
      setBusy(false);
    }
  }
  if (!session.admin)
    return (
      <>
        <Header admin />
        <main id="main">
          <div className="panel" role="status">
            {session.loading
              ? 'Verifying administrator session…'
              : 'Redirecting to administrator login…'}
          </div>
        </main>
      </>
    );
  return (
    <>
      <Header admin />
      <main id="main" className="admin-main">
        <section className="admin-head">
          <div className="admin-brand">
            <div>
              <span className="eyebrow">UTS PARCEL MANAGEMENT</span>
              <h2>Admin Dashboard</h2>
              <p>Welcome, {ADMIN_USERNAME}</p>
            </div>
            <div className="admin-account">
              <span className={`connection ${online ? 'connected' : ''}`}>
                {online ? 'Device online' : 'Device offline'}
              </span>
              <button
                className="light-button"
                onClick={() => {
                  void logout().then(() => router.replace('/admin/login'));
                }}
              >
                Log out
              </button>
            </div>
          </div>
          <nav className="admin-tabs" aria-label="Administrator navigation">
            {['lockers', 'students', 'history', 'settings'].map((t) => (
              <Link
                href={`/admin/${t}`}
                key={t}
                className={t === tab ? 'active' : ''}
                aria-current={t === tab ? 'page' : undefined}
              >
                {t[0].toUpperCase() + t.slice(1)}
              </Link>
            ))}
          </nav>
        </section>
        {!session.integrationEnabled && (
          <div className="notice info">
            <b>Dashboard development phase</b>
            <span>
              ESP connection is reserved for the later phase. Hardware controls stay disabled until
              commissioning is complete.
            </span>
          </div>
        )}
        {status === 'error' && (
          <div className="notice error" role="alert">
            The protected database connection failed. Displayed values may be stale. Check Firebase
            setup and administrator authorization.
          </div>
        )}
        {status === 'loading' && (
          <div className="notice" role="status">
            Loading protected cloud records…
          </div>
        )}
        {message && (
          <div className="notice" role="status">
            {message}
            <button className="text-button" onClick={() => setMessage('')}>
              Dismiss
            </button>
          </div>
        )}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {tab === 'lockers' && (
          <>
            <div className="section-heading">
              <div>
                <span className="eyebrow">LIVE PARCEL OPERATIONS</span>
                <h2>Locker management</h2>
                <p>Manage assignments and monitor reported hardware state.</p>
              </div>
            </div>
            <div className="summary-grid">
              <Summary value="6" label="Locker slots" />
              <Summary value="1" label="Physical locker" />
              <Summary value={l.occupancy === 'VACANT' ? '1' : '0'} label="Vacant physical" />
              <Summary value={l.occupancy === 'OCCUPIED' ? '1' : '0'} label="Occupied physical" />
              <Summary value={String(l.parcelCount)} label="Recorded active parcels" />
            </div>
            <LockerWall
              lockers={Object.values(data.lockers).sort((a, b) => a.id - b.id)}
              now={now}
              heartbeat={data.device.lastHeartbeatAt}
              canOperate={allow}
              onAction={(type) => choose(type)}
            />
            <LivePanel data={data} now={now} />
            {l.operation === 'ADMIN_OPEN' && (
              <section className="panel">
                <h3>Manual access</h3>
                <p>
                  Existing parcel ownership remains recorded. Finish your inspection before
                  requesting closure.
                </p>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={areaClear}
                    onChange={(e) => setAreaClear(e.target.checked)}
                  />
                  I confirm the closing area is clear.
                </label>
                <button disabled={!allow || !areaClear || busy} onClick={() => void closeDoor()}>
                  Request door closure
                </button>
              </section>
            )}
            {(l.occupancy === 'DISCREPANCY' || l.occupancy === 'UNKNOWN' || l.recoveryRequired) && (
              <section className="panel">
                <h3>Reconciliation required</h3>
                <p>
                  Confirm the local assignment and sensor reading at the physical locker.
                  Reconciliation preserves recorded ownership and requires matching device evidence.
                </p>
                <button
                  className="secondary"
                  disabled={!allow || l.busy}
                  onClick={() => choose('RECONCILE')}
                >
                  Request reconciliation
                </button>
              </section>
            )}
            <section className="panel">
              <h3>Command requests</h3>
              <p className="muted">
                Latest 50 requests. Acceptance and completion are separate states.
              </p>
              {commands.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Request</th>
                        <th>Operation</th>
                        <th>Status</th>
                        <th>Requested (MYT)</th>
                        <th>Device result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {commands.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <code title={c.id}>{c.id.slice(0, 8)}</code>
                          </td>
                          <td>{c.type.replaceAll('_', ' ')}</td>
                          <td>
                            <span className="badge">
                              {c.status === 'PENDING' && now >= c.expiresAt
                                ? 'Expired — awaiting cloud update'
                                : c.status}
                            </span>
                          </td>
                          <td>{malaysiaTime(c.createdAt)}</td>
                          <td>
                            {c.error ??
                              (c.completedAt ? malaysiaTime(c.completedAt) : 'Not confirmed')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty text="No command requests yet." />
              )}
            </section>
          </>
        )}
        {tab === 'students' && (
          <>
            <div className="section-heading">
              <div>
                <span className="eyebrow">REGISTERED IDENTITIES</span>
                <h2>Student management</h2>
                <p>
                  Card credentials are private. The device must confirm each authorization update.
                </p>
              </div>
              <button
                className="secondary"
                disabled={!allow || busy || l.busy}
                onClick={() => void syncStudents()}
              >
                Sync device cache
              </button>
            </div>
            <StudentRegistration onMessage={setMessage} />
            <section className="panel">
              <h3>Student directory</h3>
              {students.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Student ID</th>
                        <th>Card UID</th>
                        <th>Status</th>
                        <th>Active parcels</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {students.map((s) => (
                        <StudentRow
                          key={s.studentId}
                          student={s}
                          count={l.studentId === s.studentId ? l.parcelCount : 0}
                          busy={l.busy}
                          onMessage={setMessage}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty text="No students imported. Import Law's confirmed firmware identity during setup; no RFID UID has been invented." />
              )}
            </section>
          </>
        )}
        {tab === 'history' && (
          <>
            <div className="section-heading">
              <div>
                <span className="eyebrow">SYSTEM RECORDS</span>
                <h2>History and activity</h2>
                <p>Actual cloud requests and device-confirmed transactions.</p>
              </div>
            </div>
            <section className="panel">
              <h3>Collection history</h3>
              <label htmlFor="history-search">Search the latest 50 completed collections</label>
              <input
                id="history-search"
                placeholder="Name, student ID, parcel ID or locker"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
              />
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Student ID</th>
                      <th>Parcel</th>
                      <th>Locker</th>
                      <th>Collected (MYT)</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.values(data.collectionHistory ?? {})
                      .sort((a, b) => b.at - a.at)
                      .filter((h) =>
                        [
                          h.fullName,
                          h.studentId,
                          h.parcelId,
                          `Locker ${String(h.lockerId).padStart(2, '0')}`,
                        ]
                          .join(' ')
                          .toLowerCase()
                          .includes(historyQuery.toLowerCase()),
                      )
                      .map((h) => (
                        <tr key={h.id}>
                          <td>{h.fullName}</td>
                          <td>{h.studentId}</td>
                          <td>
                            <code>{h.parcelId}</code>
                          </td>
                          <td>{String(h.lockerId).padStart(2, '0')}</td>
                          <td>
                            {malaysiaTime(h.at)}
                            {h.deviceOccurredAt && (
                              <small>Device time: {malaysiaTime(h.deviceOccurredAt)}</small>
                            )}
                          </td>
                          <td>
                            <span className="badge vacant">Collected</span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              {!Object.values(data.collectionHistory ?? {}).some((h) =>
                [
                  h.fullName,
                  h.studentId,
                  h.parcelId,
                  `Locker ${String(h.lockerId).padStart(2, '0')}`,
                ]
                  .join(' ')
                  .toLowerCase()
                  .includes(historyQuery.toLowerCase()),
              ) && <Empty text="No collection records found." />}
            </section>
            <section className="panel">
              <h3>Activity log</h3>
              <label htmlFor="activity-search">Filter the latest 50 events</label>
              <input
                id="activity-search"
                placeholder="Activity, reason or actor"
                value={activityQuery}
                onChange={(e) => setActivityQuery(e.target.value)}
              />
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Time (MYT)</th>
                      <th>Activity</th>
                      <th>Actor</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.values(data.activityLogs ?? {})
                      .sort((a, b) => b.at - a.at)
                      .filter((a) =>
                        [a.type, a.actor, a.detail]
                          .join(' ')
                          .toLowerCase()
                          .includes(activityQuery.toLowerCase()),
                      )
                      .map((a) => (
                        <tr key={a.id}>
                          <td>{malaysiaTime(a.at)}</td>
                          <td>{a.type.replaceAll('_', ' ')}</td>
                          <td>{a.actor}</td>
                          <td>{a.detail}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              {!Object.values(data.activityLogs ?? {}).length && (
                <Empty text="No activity records yet." />
              )}
            </section>
          </>
        )}
        {tab === 'settings' && (
          <>
            <div className="section-heading">
              <div>
                <span className="eyebrow">SYSTEM INFORMATION</span>
                <h2>Settings and device status</h2>
                <p>Read-only configuration for the supervised prototype.</p>
              </div>
            </div>
            <div className="settings-grid">
              <section className="panel">
                <h3>Device information</h3>
                <dl className="detail-list">
                  <Detail label="Device ID" value={DEVICE_ID} />
                  <Detail label="ESP32 board" value={data.device.boardModel ?? 'Not reported'} />
                  <Detail
                    label="Firmware version"
                    value={data.device.firmwareVersion ?? 'Not reported'}
                  />
                  <Detail
                    label="Connectivity"
                    value={online ? 'Online' : 'Offline / not connected'}
                  />
                  <Detail
                    label="Last heartbeat"
                    value={malaysiaTime(data.device.lastHeartbeatAt)}
                  />
                  <Detail
                    label="Last synchronization"
                    value={malaysiaTime(data.device.lastSyncAt)}
                  />
                  <Detail
                    label="Recovery"
                    value={
                      data.device.recoveryRequired ? 'Required' : 'No device recovery reported'
                    }
                  />
                  <Detail
                    label="Wi-Fi signal"
                    value={
                      data.device.wifiRssi !== undefined
                        ? `${data.device.wifiRssi} dBm`
                        : 'Not reported'
                    }
                  />
                  <Detail label="Current operation" value={l.operation} />
                </dl>
              </section>
              <section className="panel">
                <h3>Specified hardware settings</h3>
                <dl className="detail-list">
                  <Detail label="Physical locker" value="Locker 01" />
                  <Detail label="Closed / open target" value="0° / 100°" />
                  <Detail label="Parcel threshold" value="≤ 8 cm present; > 8 cm absent" />
                  <Detail label="Continuous confirmation" value="5 seconds, controlled by ESP32" />
                  <Detail label="Collection reminder" value="30 seconds" />
                  <Detail label="Invalid card / success message" value="3 seconds / 5 seconds" />
                  <Detail label="Door position sensor" value="Not present; commands only" />
                </dl>
                <p className="muted">
                  These values come from the project specification. Hardware confirmation is
                  pending.
                </p>
              </section>
              <section className="panel">
                <h3>Cloud information</h3>
                <dl className="detail-list">
                  <Detail
                    label="Database connection"
                    value={status === 'ready' ? 'Connected' : status}
                  />
                  <Detail
                    label="Hardware integration"
                    value={session.integrationEnabled ? 'Enabled on server' : 'Deferred'}
                  />
                  <Detail
                    label="Pending commands (latest 50)"
                    value={String(
                      commands.filter((c) =>
                        ['PENDING', 'ACCEPTED', 'IN_PROGRESS'].includes(c.status),
                      ).length,
                    )}
                  />
                  <Detail
                    label="Hosting"
                    value={
                      process.env.NEXT_PUBLIC_VERCEL_ENV === 'production'
                        ? 'Vercel production'
                        : process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview'
                          ? 'Vercel preview'
                          : 'Local development'
                    }
                  />
                  <Detail label="Device HTTPS port" value="443 (reserved)" />
                  <Detail label="Local website port" value="3000" />
                  <Detail label="USB COM port" value="Unassigned; later firmware phase" />
                </dl>
              </section>
            </div>
            <div className="notice">
              <b>Physical supervision is required.</b>
              <span>
                Servo command state does not verify physical closure. The ultrasonic sensor is a
                parcel detector, with no dedicated hand or obstruction detection.
              </span>
            </div>
          </>
        )}
        <dialog
          ref={operationDialog}
          className="operation-modal"
          aria-labelledby="operation-title"
          onCancel={() => setOperation(null)}
        >
          <form onSubmit={send}>
            <span className="eyebrow">LOCKER 01</span>
            <h2 id="operation-title">
              {operation?.type === 'DEPOSIT'
                ? 'Deposit parcel'
                : operation?.type === 'RECONCILE'
                  ? 'Reconcile locker'
                  : 'Manual access'}
            </h2>
            {operation?.type === 'DEPOSIT' ? (
              <>
                <label htmlFor="receiver-query">Receiver name</label>
                <input
                  id="receiver-query"
                  value={receiverQuery}
                  onChange={(e) => setReceiverQuery(e.target.value)}
                  placeholder="Type receiver name"
                />
                <label htmlFor="receiver">Confirm student name and ID</label>
                <select id="receiver" name="studentId" required defaultValue="">
                  <option value="">Select a synchronized student</option>
                  {students
                    .filter(
                      (s) =>
                        s.registrationStatus === 'ACTIVE' &&
                        s.fullName.toLowerCase().includes(receiverQuery.toLowerCase()),
                    )
                    .map((s) => (
                      <option key={s.studentId} value={s.studentId}>
                        {s.fullName} — {s.studentId}
                      </option>
                    ))}
                </select>
              </>
            ) : (
              <>
                <label htmlFor="operation-reason">
                  Reason for {operation?.type === 'RECONCILE' ? 'reconciliation' : 'opening locker'}
                </label>
                <textarea
                  id="operation-reason"
                  name="reason"
                  required
                  minLength={3}
                  maxLength={500}
                  placeholder="e.g. Maintenance inspection"
                />
                <p className="muted">
                  Recorded ownership remains unchanged until a validated transaction is completed.
                </p>
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              <button disabled={busy || !allow}>
                {busy
                  ? 'Submitting…'
                  : operation?.type === 'RECONCILE'
                    ? 'Request reconciliation'
                    : 'Confirm & open door'}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  operationDialog.current?.close();
                  setOperation(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </dialog>
      </main>
    </>
  );
}
function Summary({ value, label }: { value: string; label: string }) {
  return (
    <div className="summary-card">
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}
function Empty({ text }: { text: string }) {
  return <p className="empty-state">{text}</p>;
}
function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
function LivePanel({ data, now }: { data: PrivateData; now: number }) {
  const l = data.lockers[lockerKey(1)] ?? emptyLocker(1);
  const fresh = isOnline(data.device.lastHeartbeatAt, now) && telemetryFresh(l.telemetryAt, now);
  const presence = fresh ? detected(l) : null;
  return (
    <section className="panel live-panel">
      <div className="section-heading">
        <div>
          <span className="eyebrow">ESP32-REPORTED INFORMATION</span>
          <h3>Locker 01 · Hardware monitor</h3>
        </div>
        <span className={`badge ${fresh ? 'vacant' : 'unavailable'}`}>
          {fresh ? 'Current telemetry' : 'Stale / not connected'}
        </span>
      </div>
      <div className="telemetry-grid">
        <div>
          <small>Ultrasonic distance</small>
          <strong>
            {l.distanceValid && l.distanceCm !== null ? `${l.distanceCm} cm` : 'Unavailable'}
          </strong>
          <span>{fresh ? 'Current reading' : 'Last known information'}</span>
        </div>
        <div>
          <small>Parcel detection</small>
          <strong>{presence === null ? 'Unknown' : presence ? 'Present' : 'Absent'}</strong>
          <span>8 cm threshold</span>
        </div>
        <div>
          <small>Servo target</small>
          <strong>{l.servoTargetAngle !== null ? `${l.servoTargetAngle}°` : 'Unknown'}</strong>
          <span>{l.door.replaceAll('_', ' ')}</span>
        </div>
      </div>
      <dl className="detail-list compact">
        <Detail label="Operation" value={l.operation} />
        <Detail label="Receiver" value={l.receiverName ?? 'No receiver recorded'} />
        <Detail label="Sensor updated" value={malaysiaTime(l.telemetryAt)} />
      </dl>
      <label htmlFor="confirmation-progress">
        Device confirmation: {fresh ? (l.confirmationElapsedMs / 1000).toFixed(1) : '—'} / 5 seconds
      </label>
      <progress id="confirmation-progress" max={5000} value={fresh ? l.confirmationElapsedMs : 0} />
      {!fresh && (
        <p className="muted">
          Device not connected or information is stale. No physical result can be confirmed.
        </p>
      )}
      {fresh && !l.distanceValid && (
        <p className="error">
          Sensor reading unavailable. Automatic closing must remain suspended.
        </p>
      )}
      {l.error && (
        <p className="error" role="alert">
          {l.error}
        </p>
      )}
      <small>
        Door visualization represents commanded servo state. No independent door-position sensor is
        installed.
      </small>
    </section>
  );
}
function StudentRegistration({ onMessage }: { onMessage: (text: string) => void }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function register(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError('');
    try {
      await adminApi('register', Object.fromEntries(new FormData(form)));
      form.reset();
      onMessage(
        'Student registered in the cloud. Physical card authorization is pending device synchronization.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel" onSubmit={register}>
      <h3>Register student card</h3>
      <p className="muted">
        Use the actual registered card UID. New registrations remain pending until confirmed by
        ESP32.
      </p>
      <div className="form-grid">
        <div>
          <label htmlFor="full-name">Student name</label>
          <input id="full-name" name="fullName" required minLength={2} maxLength={100} />
        </div>
        <div>
          <label htmlFor="student-id">Student ID</label>
          <input id="student-id" name="studentId" required minLength={3} maxLength={40} />
        </div>
        <div>
          <label htmlFor="card-uid">Card UID</label>
          <input
            id="card-uid"
            name="uid"
            required
            maxLength={30}
            autoComplete="off"
            placeholder="Actual hexadecimal UID"
          />
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button disabled={busy}>{busy ? 'Registering…' : 'Register student'}</button>
    </form>
  );
}
function StudentRow({
  student: s,
  count,
  busy,
  onMessage,
}: {
  student: Student;
  count: number;
  busy: boolean;
  onMessage: (text: string) => void;
}) {
  const [editing, setEditing] = useState(false),
    [name, setName] = useState(s.fullName),
    [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  async function update(disable = false) {
    if (
      disable &&
      !confirm(
        `Disable ${s.fullName}? The ESP32 authorization cache must synchronize before this takes effect on hardware.`,
      )
    )
      return;
    setSaving(true);
    setError('');
    try {
      await adminApi('students', {
        studentId: s.studentId,
        ...(disable ? { disable: true } : { fullName: name }),
      });
      setEditing(false);
      onMessage('Student updated. Synchronize the device authorization cache before physical use.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <tr>
      <td>
        {editing ? (
          <input
            aria-label={`New name for ${s.fullName}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
          />
        ) : (
          s.fullName
        )}
        {error && (
          <small className="error" role="alert">
            {error}
          </small>
        )}
      </td>
      <td>{s.studentId}</td>
      <td>{s.cardMask}</td>
      <td>
        <span className="badge">{s.registrationStatus.replaceAll('_', ' ')}</span>
        <small>Version {s.version}</small>
      </td>
      <td>{count}</td>
      <td>
        <div className="actions">
          {editing ? (
            <>
              <button
                disabled={saving || busy || name.trim().length < 2}
                onClick={() => void update()}
              >
                Save
              </button>
              <button className="secondary" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button
                className="secondary"
                disabled={saving || busy}
                onClick={() => setEditing(true)}
              >
                Edit name
              </button>
              <button
                className="secondary"
                disabled={saving || busy || s.registrationStatus === 'DISABLED'}
                onClick={() => void update(true)}
              >
                Disable
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}
