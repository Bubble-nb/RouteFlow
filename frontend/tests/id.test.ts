import { describe, expect, it } from "vitest";

import { createId } from "../src/lib/id";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("createId", () => {
  it("uses randomUUID when the browser provides it", () => {
    expect(createId({ randomUUID: () => "secure-uuid" })).toBe("secure-uuid");
  });

  it("generates a v4-shaped id when randomUUID is unavailable on LAN HTTP", () => {
    const bytes = new Uint8Array(16);
    const id = createId({
      getRandomValues: (values) => {
        values.set(bytes.map((_, index) => index + 1));
        return values;
      },
    });

    expect(id).toMatch(UUID);
    expect(id[14]).toBe("4");
    expect(id[19]).toMatch(/[89ab]/);
  });

  it("falls back when randomUUID throws and getRandomValues is missing", () => {
    const first = createId({
      randomUUID: () => {
        throw new Error("not a secure context");
      },
    });
    const second = createId({});

    expect(first).toMatch(UUID);
    expect(second).toMatch(UUID);
    expect(first).not.toBe(second);
  });
});
