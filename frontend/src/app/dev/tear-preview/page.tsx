/**
 * Dev-only preview for the login-success tear transition (owner
 * 2026-11-23). The real effect can only be seen after a successful
 * login, which needs the backend stack; this page drives the SAME
 * exported code path (`beginLoginReveal`) so the seam can be reviewed
 * and screenshotted without a session.
 *
 * Production gate: identical to dev/gallery — `notFound()` keyed on
 * NODE_ENV, so `next build` bakes the route's 404 into the artifact.
 */
import { notFound } from "next/navigation";

import { TearPreview } from "./TearPreview";

export default function DevTearPreviewPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  return <TearPreview />;
}
