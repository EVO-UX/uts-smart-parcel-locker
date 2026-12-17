import { emptyState, projectPublic } from './model';

// Example data for local UI review only. Never imported into Firebase.
export function previewState() {
  const state = emptyState();
  state.private.initialized = true;
  state.private.students.preview = {
    studentId: 'PREVIEW',
    lookupId: 'preview-law',
    fullName: 'Law Chee Yew',
    registrationStatus: 'PENDING_DEVICE_SYNC',
    cardMask: 'Not connected',
    createdAt: 0,
    version: 1,
  };
  Object.assign(state.private.lockers.locker_01, {
    occupancy: 'OCCUPIED',
    receiverName: 'Law Chee Yew',
    studentId: 'PREVIEW',
    parcelCount: 1,
    parcelId: 'preview-parcel',
  });
  state.private.parcels['preview-parcel'] = {
    id: 'preview-parcel',
    studentId: 'PREVIEW',
    receiverName: 'Law Chee Yew',
    lockerId: 1,
    quantity: 1,
    status: 'AWAITING_COLLECTION',
    createdAt: 0,
  };
  return projectPublic(state, null);
}
