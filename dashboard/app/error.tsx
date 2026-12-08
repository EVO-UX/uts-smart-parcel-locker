'use client';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main">
      <section className="panel">
        <h2>Unable to load the dashboard</h2>
        <p>Please try again. Hardware operations have not been confirmed.</p>
        <div className="actions">
          <button onClick={reset}>Try again</button>
        </div>
      </section>
    </main>
  );
}
