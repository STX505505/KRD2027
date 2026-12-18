// Decorative only: CSS light blobs, no text or images with embedded content.
export function StageBackdrop() {
  return (
    <div className="stage" aria-hidden="true">
      <span className="stage__light stage__light--cyan" />
      <span className="stage__light stage__light--pink" />
      <span className="stage__beams" />
    </div>
  );
}
