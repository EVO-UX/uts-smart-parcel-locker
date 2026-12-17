import type { Metadata } from 'next';
import { Providers } from '@/components/Providers';
import { localPreviewEnabled } from '@/lib/preview-server';
import './globals.css';
export const metadata: Metadata = {
  title: 'UTS Smart Parcel Locker',
  icons: { icon: '/parcel-locker-logo.png' },
  description:
    'Find your parcel at the University of Technology Sarawak. Secure collection with your registered student card.',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  const preview = localPreviewEnabled();
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Providers preview={preview}>{children}</Providers>
        <footer className="site-footer">
          <b>UTS Smart Parcel Locker System</b>
          <span>University of Technology Sarawak</span>
        </footer>
      </body>
    </html>
  );
}
