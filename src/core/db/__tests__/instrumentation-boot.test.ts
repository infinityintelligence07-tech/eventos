import { afterEach, describe, expect, it, vi } from "vitest";

const subirBanco = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/core/db/boot", () => ({
  subirBanco,
}));

const anterior = {
  NEXT_RUNTIME: process.env.NEXT_RUNTIME,
  NEXT_PHASE: process.env.NEXT_PHASE,
};

afterEach(() => {
  if (anterior.NEXT_RUNTIME === undefined) delete process.env.NEXT_RUNTIME;
  else process.env.NEXT_RUNTIME = anterior.NEXT_RUNTIME;
  if (anterior.NEXT_PHASE === undefined) delete process.env.NEXT_PHASE;
  else process.env.NEXT_PHASE = anterior.NEXT_PHASE;
  subirBanco.mockClear();
});

describe("register no servidor", () => {
  it("NEXT_PHASE de build não pula o boot quando NEXT_RUNTIME é de servidor", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    process.env.NEXT_PHASE = "phase-production-build";
    const { register } = await import("@/instrumentation");
    await register();
    expect(subirBanco).toHaveBeenCalledTimes(1);
  });
});
