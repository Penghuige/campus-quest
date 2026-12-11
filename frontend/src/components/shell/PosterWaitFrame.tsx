/**
 * Poster-shaped wait frame (owner 2026-11-27): the mint band + glass cards
 * the poster pages are about to paint. The authenticated shells render it
 * while /me is resolving, so a refresh on a poster route never flashes the
 * retired blue chrome or grey bars on the old cartoon wash.
 *
 * Purely presentational: the shells own the surrounding chrome, this owns
 * the shape of the page slot (band height matches the real `.page-head`
 * band: 19.3125rem from 48rem up, compact below).
 */
export function PosterWaitFrame() {
  return (
    <div className="poster-wait" aria-hidden="true">
      <div className="poster-wait-band skeleton" />
      <div className="poster-wait-grid">
        <span className="poster-wait-card skeleton" />
        <span className="poster-wait-card skeleton" />
        <span className="poster-wait-card skeleton" />
      </div>
    </div>
  );
}
