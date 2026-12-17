import 'server-only';

export function localPreviewEnabled() {
  return (
    process.env.NODE_ENV === 'development' &&
    process.env.LOCAL_UI_PREVIEW === 'true' &&
    !process.env.NEXT_PUBLIC_FIREBASE_API_KEY
  );
}
