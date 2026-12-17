'use client';
import { ADMIN_USERNAME } from '@/lib/admin-identity';
import { newRequestId } from '@/lib/request-id';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Header } from './Header';
import { LockerWall } from './LockerWall';
import { adminApi, logout, useSession } from './Providers';
import { useNow, usePrivateData } from '@/hooks/useCloud';
import {
  DEVICE_ID,
  canReceiveDeposit,
  detected,
  emptyLocker,
  isOnline,
  lockerKey,
  malaysiaTime,
  telemetryFresh,
  type CommandType,
  type HardwareCommandType,
  type PrivateData,
  type Student,
} from '@/lib/model';
type Operation = { type: CommandType; requestId: string };
const hardwareActions = [
  ['TEST_RFID', 'Test RFID (10 minutes)'],
  ['TEST_LED', 'Test LED'],
  ['TEST_TFT', 'Preview TFT'],
  ['TEST_SERVO', 'Test Servo'],
  ['RESET_SERVO', 'Reset Servo'],
] as const satisfies readonly (readonly [HardwareCommandType, string])[];
export function AdminDashboard({ tab }: { tab: string }) {
  const session = useSession(),
    router = useRouter(),
    { data, status, refreshPreviewLogs } = usePrivateData(session.admin, session.preview),
    now = useNow();
  const [operation, setOperation] = useState<Operation | null>(null),
    [receiverQuery, setReceiverQuery] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [areaClear, setAreaClear] = useState(false),
    [servoAreaClear, setServoAreaClear] = useState(false),
    [recoveryClosed, setRecoveryClosed] = useState(false),
    [lastTestId, setLastTestId] = useState<string>(),
    [historyQuery, setHistoryQuery] = useState(''),
    [activityQuery, setActivityQuery] = useState('');
  const operationDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!session.loading && !session.admin && !session.preview) router.replace('/admin/login');
  }, [session.loading, session.admin, session.preview, router]);
  const l = data.lockers[lockerKey(1)] ?? emptyLocker(1);
  const online = isOnline(data.device.lastHeartbeatAt, now);
  const fresh = telemetryFresh(l.telemetryAt, now);
  const connected = online && fresh && status === 'ready';
  const allow = session.integrationEnabled && connected;
  const manualOnly = data.device.manualControlOnly === true;
  const students = Object.values(data.students ?? {}),
    commands = Object.values(data.commands ?? {}).sort((a, b) => b.createdAt - a.createdAt);
  const depositRecipients = students.filter((student) => canReceiveDeposit(student, data.device));
  const testReady = allow && !session.preview && data.device.hardwareDiagnostics === true &&
    !l.busy && !l.recoveryRequired && !data.device.recoveryRequired && !l.error &&
    l.door === 'CLOSED_COMMANDED' && l.operation === 'IDLE' && l.occupancy === 'VACANT' &&
    detected(l) === false;
  const lastTest = lastTestId ? data.commands?.[lastTestId] : undefined;
  const latestRecovery = commands.find((c) => c.type === 'RECONCILE');
  const activeRecovery = latestRecovery &&
    ['PENDING', 'ACCEPTED', 'IN_PROGRESS'].includes(latestRecovery.status);
  async function clearLockerError() {
    setBusy(true);
    setError('');
    try {
      await adminApi('commands', {
        requestId: newRequestId(), type: 'RECONCILE', lockerId: 1,
        areaClear: recoveryClosed, reason: 'Operator confirmed the physical door is closed.',
      });
      setRecoveryClosed(false);
      setMessage('Recovery requested. Waiting for locker confirmation.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not clear the locker error.');
    } finally {
      setBusy(false);
    }
  }
  async function runHardwareTest(type: HardwareCommandType) {
    setBusy(true);
    setError('');
    try {
      const needsConfirmation = type === 'TEST_SERVO' || type === 'RESET_SERVO';
      const result = await adminApi('commands', {
        requestId: newRequestId(),
        type,
        lockerId: 1,
        ...(needsConfirmation ? { areaClear: servoAreaClear } : {}),
      });
      setLastTestId(result.id);
      setServoAreaClear(false);
      setMessage('Request sent. Waiting for the locker.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to request the hardware test.');
    } finally {
      setBusy(false);
    }
  }
  function choose(type: CommandType) {
    if (manualOnly && !['ADMIN_OPEN', 'ADMIN_CLOSE', 'DEPOSIT'].includes(type)) {
      setError('This firmware currently supports manual access and deposits for the configured recipient.');
      return;
    }
    setOperation({ type, requestId: newRequestId() });
    setReceiverQuery('');
    setAreaClear(false);
    setError('');
    operationDialog.current?.querySelector('form')?.reset();
    operationDialog.current?.showModal();
  }
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!operation) return;
    setBusy(true);
    setError('');
    const f = new FormData(event.currentTarget);
    try {
      if (session.preview) {
        const reason = String(f.get('reason') ?? '').trim();
        if (operation.type === 'ADMIN_OPEN' && reason.length < 3)
          throw new Error('Enter a reason of at least 3 characters.');
        if (!['ADMIN_OPEN', 'ADMIN_CLOSE'].includes(operation.type))
          throw new Error('This action needs a connected device.');
        const response = await fetch('/api/preview/open', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: operation.requestId,
            type: operation.type,
            ...(operation.type === 'ADMIN_CLOSE' ? { areaClear } : { reason }),
          }),
        });
        const entry = await response.json();
        if (!response.ok) throw new Error(entry.error ?? 'Could not save the reason.');
        await refreshPreviewLogs();
        setMessage(
          operation.type === 'ADMIN_CLOSE'
            ? 'Close recorded in the local preview. Parcel assignment preserved.'
            : 'Reason saved to the activity log. Preview request only.',
        );
        operationDialog.current?.close();
        setOperation(null);
        return;
      }
      const result = await adminApi('commands', {
        ...operation,
        lockerId: 1,
        ...(operation.type === 'DEPOSIT'
          ? { studentId: f.get('studentId') }
          : operation.type === 'ADMIN_CLOSE'
            ? { areaClear }
            : { reason: f.get('reason') }),
      });
      setMessage(
        result.status === 'COMPLETED'
          ? 'Operation completed.'
          : 'Request sent. Waiting for the locker.',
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
        requestId: newRequestId(),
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
  if (!session.admin && !session.preview)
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
              <h2>Admin Dashboard</h2>
              {!session.preview && <p>Welcome, {ADMIN_USERNAME}</p>}
            </div>
            <div className="admin-account">
              {session.preview && <span className="badge">Local preview</span>}
              {!session.preview && (
                <button
                  className="light-button"
                  onClick={() => {
                    void logout().then(() => router.replace('/admin/login'));
                  }}
                >
                  Log out
                </button>
              )}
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
        {status === 'error' && (
          <div className="notice error" role="alert">
            {session.preview
              ? 'Could not load the local activity log. Please refresh.'
              : 'Could not load the latest records. Please refresh.'}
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
            <div className="summary-grid">
              <Summary value={String(Object.keys(data.lockers).length)} label="Slots" />
              <Summary
                value={String(
                  Object.values(data.lockers).filter((locker) => locker.occupancy === 'VACANT')
                    .length,
                )}
                label="Vacant"
              />
              <Summary
                value={String(
                  Object.values(data.lockers).filter((locker) => locker.occupancy === 'OCCUPIED')
                    .length,
                )}
                label="Occupied"
              />
            </div>
            <LockerWall
              lockers={Object.values(data.lockers).sort((a, b) => a.id - b.id)}
              now={now}
              heartbeat={data.device.lastHeartbeatAt}
              canOperate={allow}
              manualOnly={manualOnly}
              canDeposit={depositRecipients.length > 0}
              previewOpen={session.preview}
              onClose={() => choose('ADMIN_CLOSE')}
              onAction={(type) => choose(type)}
            />
            {manualOnly && (
              <p>
                {data.device.depositStudentId
                  ? data.device.cloudRfidCollection
                    ? 'Use Deposit for the configured recipient. Students collect by tapping their card at Locker 01.'
                    : 'Remote deposits are available for the configured recipient.'
                  : 'Remote testing supports opening and closing an empty Locker 01.'}
              </p>
            )}
          </>
        )}
        {tab === 'students' && (
          <>
            <div className="section-heading">
              <h2>Students</h2>
            </div>
            <details className="student-registration">
              <summary>Register student card</summary>
              <fieldset className="preview-fieldset" disabled={session.preview}>
                <StudentRegistration onMessage={setMessage} />
              </fieldset>
            </details>
            <section className="panel student-directory">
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
                          busy={l.busy || session.preview}
                          onMessage={setMessage}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty text="No students registered yet." />
              )}
            </section>
          </>
        )}
        {tab === 'history' && (
          <>
            <div className="section-heading">
              <h2>History</h2>
            </div>
            <section className="panel">
              <h3>Collection history</h3>
              <label htmlFor="history-search">Search collections</label>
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
              <label htmlFor="activity-search">Search activity</label>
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
            <section className="panel">
              <h3>Card access</h3>
              <button
                disabled={!allow || busy || l.busy || session.preview || manualOnly}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  try {
                    await adminApi('commands', {
                      requestId: newRequestId(),
                      type: 'SYNC_STUDENTS',
                      lockerId: 1,
                    });
                    setMessage('Card access update requested. Waiting for the device.');
                  } catch (e) {
                    setError(e instanceof Error ? e.message : 'Could not update card access.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Update card access
              </button>
            </section>
            <div className="section-heading">
              <h2>Settings</h2>
            </div>
            <LivePanel data={data} now={now} />
            <section className="panel">
              <h3>Hardware tests</h3>
              <dl className="detail-list">
                <Detail label="RFID reader" value={
                  connected && data.device.readerOnline !== undefined
                    ? data.device.readerOnline ? 'Online' : 'Offline'
                    : 'No live reading'
                } />
                <Detail label="Ultrasonic distance" value={
                  !connected ? 'No live reading' : l.distanceValid && l.distanceCm !== null
                    ? `${l.distanceCm.toFixed(2)} cm` : 'Invalid echo'
                } />
                <Detail label="Servo" value={
                  connected && data.device.servoCalibrated !== undefined
                    ? data.device.servoMoving ? 'Moving' : data.device.servoCalibrated ? 'Ready' : 'Calibration required'
                    : 'No live reading'
                } />
                <Detail label="Servo error" value={
                  connected && data.device.hardwareDiagnostics
                    ? (data.device.servoFault?.replaceAll('_', ' ') ?? 'None reported')
                    : 'No live reading'
                } />
                {connected && data.device.rfidTestScans !== undefined && (
                  <Detail label={data.device.rfidTestActive ? 'RFID test running' : 'Last RFID test'}
                    value={`${data.device.rfidTestScans} scans${data.device.rfidTestLastVerified === undefined
                      ? '' : data.device.rfidTestLastVerified ? ' · Last card verified' : ' · Last card unverified'}`} />
                )}
              </dl>
              <p>Tests require Locker 01 to be closed and empty. RFID test scans are read-only.</p>
              <label className="checkbox">
                <input type="checkbox" checked={servoAreaClear}
                  onChange={(e) => setServoAreaClear(e.target.checked)} />
                I confirm the door is closed, the locker is empty and the door area is clear.
              </label>
              <div className="actions">
                {hardwareActions.map(([type, label]) => {
                  const servo = type === 'TEST_SERVO' || type === 'RESET_SERVO';
                  return <button key={type} className="secondary"
                    disabled={!testReady || busy || (servo && (!servoAreaClear ||
                      !data.device.servoCalibrated || data.device.servoMoving))}
                    onClick={() => void runHardwareTest(type)}>{label}</button>;
                })}
              </div>
              <p className="muted">Reset Servo stops PWM and restores the calibrated closed reference after your confirmation.</p>
              {lastTest && (
                <p role="status">{hardwareActions.find(([type]) => type === lastTest.type)?.[1]}{' '}
                  {lastTest.status.replaceAll('_', ' ').toLowerCase()}
                  {lastTest.error ? `. ${lastTest.error}` : ''}</p>
              )}
            </section>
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
            {(l.recoveryRequired || l.error || latestRecovery) && (
              <section className="panel">
                <h3>Locker recovery</h3>
                <Detail label="Locker error" value={l.error ?? 'None reported'} />
                <p>Clear Error preserves the parcel record and keeps the servo stopped. The locker checks that the sensor agrees with the recorded contents.</p>
                <label className="checkbox">
                  <input type="checkbox" checked={recoveryClosed}
                    onChange={(e) => setRecoveryClosed(e.target.checked)} />
                  I checked that the physical door is fully closed.
                </label>
                <button className="secondary"
                  disabled={!allow || !data.device.recoveryAvailable || l.operation !== 'RECOVERY_REQUIRED' ||
                    !recoveryClosed || activeRecovery || busy}
                  onClick={() => void clearLockerError()}>Clear Error</button>
                {l.recoveryRequired && !data.device.recoveryAvailable &&
                  <p>Check the reader and sensor, or inspect the interrupted operation at the locker.</p>}
                {latestRecovery && <p role="status">Recovery {latestRecovery.status.toLowerCase()}
                  {latestRecovery.error ? `. ${latestRecovery.error}` : ''}</p>}
              </section>
            )}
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
                    value={
                      session.preview ? 'Not connected' : status === 'ready' ? 'Connected' : status
                    }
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
                  : operation?.type === 'ADMIN_CLOSE'
                    ? 'Close door'
                    : 'Open locker'}
            </h2>
            {operation?.type === 'ADMIN_CLOSE' ? (
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={areaClear}
                  onChange={(e) => setAreaClear(e.target.checked)}
                  required
                />
                I confirm the closing area is clear.
              </label>
            ) : operation?.type === 'DEPOSIT' ? (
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
                  <option value="">Select a recipient</option>
                  {depositRecipients
                    .filter(
                      (s) => s.fullName.toLowerCase().includes(receiverQuery.toLowerCase()),
                    )
                    .map((s) => (
                      <option key={s.studentId} value={s.studentId}>
                        {s.fullName} — {s.studentId}
                      </option>
                    ))}
                </select>
                <small className="muted">
                  When the door opens, place the parcel within 8 cm of the sensor.
                  The door closes after five seconds of continuous detection.
                </small>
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
                {session.preview && (
                  <small className="muted">
                    Records a local request only. No hardware is connected.
                  </small>
                )}
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              <button
                disabled={
                  busy ||
                  (operation?.type === 'ADMIN_CLOSE' && !areaClear) ||
                  (!allow &&
                    !(
                      session.preview &&
                      ['ADMIN_OPEN', 'ADMIN_CLOSE'].includes(operation?.type ?? '')
                    ))
                }
              >
                {busy
                  ? 'Submitting…'
                  : operation?.type === 'RECONCILE'
                    ? 'Request reconciliation'
                    : operation?.type === 'ADMIN_CLOSE'
                      ? 'Close door'
                      : operation?.type === 'ADMIN_OPEN'
                        ? session.preview
                          ? 'Record request'
                          : 'Open locker'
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
      <h3>New student</h3>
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
      <td data-label="Student">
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
      <td data-label="Student ID">{s.studentId}</td>
      <td data-label="Card UID">{s.cardMask}</td>
      <td data-label="Status">
        <span className="badge">
          {s.registrationStatus === 'PENDING_DEVICE_SYNC'
            ? 'Pending'
            : s.registrationStatus === 'ACTIVE'
              ? 'Active'
              : 'Disabled'}
        </span>
      </td>
      <td data-label="Active parcels">{count}</td>
      <td data-label="Actions">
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
