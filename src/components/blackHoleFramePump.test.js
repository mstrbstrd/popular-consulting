import { resolveBlackHoleBatchSize } from "./blackHoleFramePump";
import { BlackHolePipeline } from "./blackHolePipeline";
import { BLACK_HOLE_RENDER_SCHEDULES } from "./blackHoleSchedule";

const pairedPipeline = () => {
  const pipeline = new BlackHolePipeline({
    canvas: document.createElement("canvas"),
    immersive: true,
    frameIntervalMs: 1000 / 30,
    getFrameInput: jest.fn(time => ({ time })),
  });
  const gl = {
    ALREADY_SIGNALED: 1,
    CONDITION_SATISFIED: 2,
    WAIT_FAILED: 3,
    fenceSync: jest.fn(() => ({})),
    clientWaitSync: jest.fn(() => 1),
    deleteSync: jest.fn(), flush: jest.fn(), finish: jest.fn(),
    bindFramebuffer: jest.fn(), enable: jest.fn(), disable: jest.fn(),
    useProgram: jest.fn(), bindVertexArray: jest.fn(), viewport: jest.fn(),
    activeTexture: jest.fn(), bindTexture: jest.fn(), drawArrays: jest.fn(),
    uniform1i: jest.fn(), uniform1f: jest.fn(), uniform2f: jest.fn(),
  };
  return Object.assign(pipeline, {
    gl, drawTile: jest.fn(), resizeDirty: false,
    frontTarget: { texture: "front", rightTexture: "front-right" },
    backTarget: { texture: "back", rightTexture: "back-right" },
    tiles: Array.from({ length: 16 }, (_, i) => i),
    presentProgram: {}, presentVertexArray: {}, presentTimeUniform: "time",
  });
};

describe("paired black-hole frames", () => {
  test("paces new frames without delaying tiles, fences or the matching colour pass", () => {
    const p = pairedPipeline();
    for (const now of [100, 105, 110, 115]) p.tick(now);
    expect(p.drawTile).toHaveBeenCalledTimes(16);
    expect(p.gl.drawArrays).not.toHaveBeenCalled();
    p.tick(120);
    expect(p.gl.drawArrays).toHaveBeenCalledTimes(1);
    expect(p.gl.uniform1f).toHaveBeenCalledWith("time", 100);
    expect(p.frontTarget.rightTexture).toBe("back-right");
    expect(p.getFrameInput).toHaveBeenCalledTimes(1);
    p.tick(133.33);
    expect(p.getFrameInput).toHaveBeenCalledTimes(2);
  });

  test("retains navigation during a pending static frame, then sleeps", () => {
    const p = pairedPipeline();
    p.schedule = BLACK_HOLE_RENDER_SCHEDULES.full;
    expect(p.tick(100, true)).toBe(true);
    p.frameDirty = true;
    expect(p.tick(110, true)).toBe(true);
    expect(p.tick(120, true)).toBe(false);
    expect(p.tick(300, true)).toBe(false);
    expect(p.completedFrames).toBe(2);
    expect(p.frontSnapshot.time).toBe(110);
    expect(p.getFrameInput).toHaveBeenCalledTimes(2);
  });

  test("backs off after slow fences and grows only after sustained readiness", () => {
    const p = pairedPipeline();
    p.gl.clientWaitSync.mockReturnValueOnce(0).mockReturnValueOnce(0);
    for (const now of [0, 16, 32]) p.tick(now);
    expect(p.drawTile).toHaveBeenCalledTimes(4);
    p.tick(48);
    expect(p.schedule.tilesPerBatch).toBe(2);
    for (let i = 1; i <= 7; i++) p.tick(48 + i * 16);
    expect(p.schedule.tilesPerBatch).toBe(2);
    p.tick(176);
    expect(p.schedule.tilesPerBatch).toBe(4);
    expect(p.gl.finish).not.toHaveBeenCalled();
  });

  test("never stalls the UI or shows a partial frame when fence creation fails", () => {
    const p = pairedPipeline();
    p.gl.fenceSync.mockReturnValue(null);
    expect(p.tick(0)).toBe(false);
    expect(p.lastError).toBe("gpu-fence-unavailable");
    expect(p.gl.drawArrays).not.toHaveBeenCalled();
    expect(p.gl.finish).not.toHaveBeenCalled();
  });
});

describe("black-hole frame-pump evidence scheduling", () => {
  test("keeps the authored batch size outside evidence capture", () => {
    expect(
      resolveBlackHoleBatchSize({
        search: "",
        scheduledTilesPerBatch: 16,
        remainingTiles: 12,
      }),
    ).toBe(12);
  });

  test("yields after one tile during strict dark evidence", () => {
    expect(
      resolveBlackHoleBatchSize({
        search: "?visual-runtime-evidence=dark",
        scheduledTilesPerBatch: 16,
        remainingTiles: 16,
      }),
    ).toBe(1);
  });

  test("uses the canonical evidence-request normalization", () => {
    expect(
      resolveBlackHoleBatchSize({
        search: "?visual-runtime-evidence=%20DARK%20",
        scheduledTilesPerBatch: 16,
        remainingTiles: 16,
      }),
    ).toBe(1);
  });

  test("does not alter unrelated evidence modes", () => {
    expect(
      resolveBlackHoleBatchSize({
        search: "?visual-runtime-evidence=light",
        scheduledTilesPerBatch: 4,
        remainingTiles: 9,
      }),
    ).toBe(4);
  });

  test("never exceeds the remaining tile count", () => {
    expect(
      resolveBlackHoleBatchSize({
        search: "",
        scheduledTilesPerBatch: 8,
        remainingTiles: 2,
      }),
    ).toBe(2);
  });

  test.each([
    { mobile: true, popcanDrawing: false, expected: 4 },
    { mobile: true, popcanDrawing: true, expected: 2 },
    { mobile: false, popcanDrawing: false, expected: 8 },
    { mobile: false, popcanDrawing: true, expected: 4 },
  ])("caps Popcan GPU tiles without ever pausing the renderer: %p", ({
    mobile, popcanDrawing, expected,
  }) => {
    expect(resolveBlackHoleBatchSize({
      scheduledTilesPerBatch: 16,
      remainingTiles: 16,
      popcanActive: true,
      popcanDrawing,
      mobile,
    })).toBe(expected);
    expect(resolveBlackHoleBatchSize({
      scheduledTilesPerBatch: 1,
      remainingTiles: 16,
      popcanActive: true,
      popcanDrawing,
      mobile,
    })).toBe(1);
    expect(resolveBlackHoleBatchSize({
      scheduledTilesPerBatch: 16,
      remainingTiles: 1,
      popcanActive: true,
      popcanDrawing,
      mobile,
    })).toBe(1);
  });

  test("Popcan gesture status has no effect on other routes or strict evidence", () => {
    expect(resolveBlackHoleBatchSize({
      scheduledTilesPerBatch: 16,
      remainingTiles: 16,
      popcanDrawing: true,
      mobile: true,
    })).toBe(16);
    expect(resolveBlackHoleBatchSize({
      search: "?visual-runtime-evidence=dark",
      scheduledTilesPerBatch: 16,
      remainingTiles: 16,
      popcanActive: true,
      popcanDrawing: true,
      mobile: false,
    })).toBe(1);
  });
});
