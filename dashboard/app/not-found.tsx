import Link from 'next/link';
import { Header } from '@/components/Header';
export default function NotFound() {
  return (
    <>
      <Header />
      <main id="main">
        <section className="panel">
          <h2>Page not found</h2>
          <p>
            Return to the <Link href="/">Student Dashboard</Link> or{' '}
            <Link href="/admin">Admin Dashboard</Link>.
          </p>
        </section>
      </main>
    </>
  );
}
