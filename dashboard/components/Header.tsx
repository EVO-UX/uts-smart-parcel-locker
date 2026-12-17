import Image from 'next/image';
import Link from 'next/link';
export function Header({ admin = false }: { admin?: boolean }) {
  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/" className="brand" aria-label="UTS Smart Parcel Locker home">
          <Image
            src="/parcel-locker-logo.png"
            alt="UTS Smart Parcel Locker"
            width={958}
            height={910}
            priority
            unoptimized
          />
          <div>
            <span className="eyebrow">UNIVERSITY OF TECHNOLOGY SARAWAK</span>
            <h1>Smart Parcel Locker</h1>
          </div>
        </Link>
        <nav aria-label="Main navigation">
          <Link href="/" className={!admin ? 'nav-link active' : 'nav-link'}>
            Student Dashboard
          </Link>
          <Link href="/admin" className={admin ? 'nav-link active' : 'nav-link'}>
            Admin Dashboard
          </Link>
        </nav>
      </div>
    </header>
  );
}
