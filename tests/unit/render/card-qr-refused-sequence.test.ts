import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageComposer } from "#lib/shared/render/services/image-composer.js";
import { IncompleteWordError } from "#lib/shared/foundation/services/word-deriver.js";
import { ShortCodeShareError } from "#lib/shared/qr/domain/short-code-error.js";

// A card for a sequence the short-code format cannot carry (a beat with no
// letter, or one that switches between one hand and two) renders without its
// QR. That is expected, so it must not reach console.error, which telemetry
// records as an exception on every save thumbnail and card preview.
function composerWithQr(generateAsImage: () => Promise<unknown>) {
  const none = {} as never;
  return new ImageComposer(none, none, none, none, none, undefined, {
    generateAsImage,
  } as never);
}

function renderQr(composer: ImageComposer, ctx: unknown) {
  return (
    composer as unknown as {
      renderQRCode: (...args: unknown[]) => Promise<void>;
    }
  ).renderQRCode(ctx, { id: "seq" }, { col: 1, row: 0 }, 240, 0, true);
}

describe("card QR for a sequence the short-code format refuses", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;
  const ctx = { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: "" };

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    ctx.fillRect.mockReset();
    ctx.drawImage.mockReset();
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it("leaves the cell without a QR and logs no error for an unlettered beat", async () => {
    const refusal = new IncompleteWordError({
      word: "",
      complete: false,
      stepCount: 4,
      tokenCount: 3,
      missingStepIndexes: [2],
      blankStepIndexes: [],
      source: "steps",
    });
    await renderQr(
      composerWithQr(() => Promise.reject(refusal)),
      ctx
    );
    expect(ctx.drawImage).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("logs no error for a mixed one-hand and two-hand sequence", async () => {
    const refusal = new ShortCodeShareError(
      "MIXED_CHOREOGRAPHY_UNSUPPORTED",
      "mixed"
    );
    await renderQr(
      composerWithQr(() => Promise.reject(refusal)),
      ctx
    );
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("still reports an unexpected QR failure", async () => {
    await renderQr(
      composerWithQr(() => Promise.reject(new Error("network down"))),
      ctx
    );
    expect(consoleError).toHaveBeenCalledTimes(1);
  });
});
