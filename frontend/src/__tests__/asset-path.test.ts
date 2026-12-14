import assert from "node:assert/strict";
import test from "node:test";

import { assetPath } from "../lib/assetPath";

test("assetPath prefixes public assets only when a mount base is configured", () => {
  const previous = process.env.NEXT_PUBLIC_BASE_PATH;
  try {
    delete process.env.NEXT_PUBLIC_BASE_PATH;
    assert.equal(assetPath("/brand/scnu-logo.svg"), "/brand/scnu-logo.svg");

    process.env.NEXT_PUBLIC_BASE_PATH = "/campus";
    assert.equal(assetPath("/brand/scnu-logo.svg"), "/campus/brand/scnu-logo.svg");
    assert.equal(assetPath("/welcome/trail/F149.jpg"), "/campus/welcome/trail/F149.jpg");
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_BASE_PATH;
    else process.env.NEXT_PUBLIC_BASE_PATH = previous;
  }
});