// Frame submission and atomic presentation for BlackHolePipeline.
import { recordGraphicsEvent } from "../utils/graphicsPolicy";
import { BLACK_HOLE_RENDER_SCHEDULES } from "./blackHoleSchedule";
import {
  readVisualRuntimeEvidenceRequest,
  VISUAL_RUNTIME_EVIDENCE_DARK,
} from "../utils/visualRuntimeGpuEvidence";

export const resolveBlackHoleBatchSize = ({
  search = "",
  scheduledTilesPerBatch = 1,
  remainingTiles = 1,
  popcanActive = false,
  popcanDrawing = false,
  mobile = false,
} = {}) => {
  const scheduled = Math.max(
    1,
    Math.floor(Number(scheduledTilesPerBatch) || 1),
  );
  const remaining = Math.max(
    1,
    Math.floor(Number(remainingTiles) || 1),
  );
  const darkEvidenceActive =
    readVisualRuntimeEvidenceRequest(search) ===
    VISUAL_RUNTIME_EVIDENCE_DARK;

  // During Popcan gestures the Canvas 2D renderer owns responsiveness.
  // Budget the WebGL work per RAF rather than freezing the scene or touching
  // its shader/resolution. Cap idle Popcan too, so paint starts with free GPU.
  const popcanLimit = !popcanActive ? scheduled
    : popcanDrawing ? (mobile ? 2 : 4) : (mobile ? 4 : 8);
  return Math.max(
    1,
    Math.min(darkEvidenceActive ? 1 : scheduled, popcanLimit, remaining),
  );
};

export const presentBlackHoleFrame = (pipeline) => {
  const {
    gl,
    canvas,
    presentProgram,
    presentVertexArray,
    presentFrameUniform,
    frontReady,
    frontTarget,
  } = pipeline;
  if (!gl || !presentProgram || !presentVertexArray) return;

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.disable(gl.SCISSOR_TEST);
  gl.useProgram(presentProgram);
  gl.bindVertexArray(presentVertexArray);
  if (!frontReady || !frontTarget) {
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return;
  }
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, frontTarget.texture);
  gl.uniform1i(presentFrameUniform, 0);
  if (pipeline.paired) {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, frontTarget.rightTexture);
    gl.uniform1i(pipeline.presentRightUniform, 1);
    gl.uniform1f(pipeline.presentTimeUniform, pipeline.frontSnapshot.time);
    gl.uniform2f(pipeline.presentSizeUniform, canvas.width, canvas.height);
  }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindTexture(gl.TEXTURE_2D, null);
  if (pipeline.paired) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
};

const beginFrame = (pipeline, timestamp) => {
  if (pipeline.frameIntervalMs > 0) {
    const interval = pipeline.frameIntervalMs;
    const next = pipeline.nextFrameEarliestAt;
    pipeline.nextFrameEarliestAt = next && !pipeline.frameDirty && timestamp - next < interval
      ? next + interval : timestamp + interval;
  }
  pipeline.frameSnapshot = pipeline.getFrameInput(timestamp, false);
  pipeline.frameDirty = false;
  pipeline.tileCursor = 0;
  pipeline.frameInProgress = true;
};

const completeBatch = (pipeline) => {
  const gl = pipeline.gl;
  if (pipeline.pendingSync && gl) gl.deleteSync(pipeline.pendingSync);
  pipeline.pendingSync = null;
  if (!pipeline.pendingCompletesFrame) return true;

  const completedTarget = pipeline.backTarget;
  pipeline.backTarget = pipeline.frontTarget;
  pipeline.frontTarget = completedTarget;
  pipeline.frontReady = true;
  pipeline.frontSnapshot = pipeline.frameSnapshot;
  pipeline.frameInProgress = false;
  pipeline.frameSnapshot = null;
  pipeline.tileCursor = 0;
  pipeline.completedFrames += 1;
  pipeline.canvas.dataset.completedFrames = String(pipeline.completedFrames);
  if (!pipeline.paired) {
    pipeline.nextFrameEarliestAt =
      performance.now() + pipeline.schedule.minCompletedFrameIntervalMs;
  }
  presentBlackHoleFrame(pipeline);

  if (pipeline.completedFrames === 1) {
    recordGraphicsEvent("black-hole-first-frame", {
      schedule: pipeline.schedule.id,
      width: pipeline.canvas.width,
      height: pipeline.canvas.height,
      tileCount: pipeline.tiles.length,
    });
  }
  return true;
};

const submitBatch = (pipeline, workload = {}) => {
  const {
    gl,
    backTarget,
    frameSnapshot,
    sceneProgram,
    sceneVertexArray,
  } = pipeline;
  if (!gl || !backTarget || !frameSnapshot || pipeline.pendingSync) {
    return false;
  }

  const batchSize = resolveBlackHoleBatchSize({
    search:
      typeof window === "undefined" ? "" : window.location.search,
    scheduledTilesPerBatch: pipeline.schedule.tilesPerBatch,
    remainingTiles: pipeline.tiles.length - pipeline.tileCursor,
    ...workload,
  });
  gl.bindFramebuffer(gl.FRAMEBUFFER, backTarget.framebuffer);
  gl.enable(gl.SCISSOR_TEST);
  gl.useProgram(sceneProgram);
  gl.bindVertexArray(sceneVertexArray);

  for (let index = 0; index < batchSize; index += 1) {
    pipeline.drawTile(
      pipeline.tiles[pipeline.tileCursor + index],
      frameSnapshot,
    );
  }

  pipeline.tileCursor += batchSize;
  pipeline.pendingCompletesFrame =
    pipeline.tileCursor >= pipeline.tiles.length;
  pipeline.pendingSync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  if (!pipeline.pendingSync) {
    if (pipeline.paired) return pipeline.fail("gpu-fence-unavailable");
    gl.finish();
    return completeBatch(pipeline);
  }
  return true;
};

// Only tune the immersive renderer. Wait for sustained headroom before
// growing a batch, and back off quickly if a fence misses two refreshes.
const adaptiveBatches = [
  BLACK_HOLE_RENDER_SCHEDULES.safe,
  BLACK_HOLE_RENDER_SCHEDULES.conservative,
  BLACK_HOLE_RENDER_SCHEDULES.balanced,
  BLACK_HOLE_RENDER_SCHEDULES.fast,
  BLACK_HOLE_RENDER_SCHEDULES.full,
];

const pollBatch = (pipeline) => {
  if (!pipeline.pendingSync || !pipeline.gl) return true;
  const gl = pipeline.gl;
  const status = gl.clientWaitSync(pipeline.pendingSync, 0, 0);
  if (status === gl.WAIT_FAILED) return pipeline.fail("gpu-sync-failed");
  if (
    status !== gl.ALREADY_SIGNALED &&
    status !== gl.CONDITION_SATISFIED
  ) {
    if (pipeline.paired) pipeline.waitedPolls += 1;
    return true;
  }
  if (pipeline.paired) {
    const index = adaptiveBatches.indexOf(pipeline.schedule);
    pipeline.readyBatches = pipeline.waitedPolls ? 0 : pipeline.readyBatches + 1;
    if (pipeline.waitedPolls >= 2 && index > 0) {
      pipeline.applySchedule(adaptiveBatches[index - 1]);
    } else if (pipeline.readyBatches >= 8 && index < adaptiveBatches.length - 1) {
      pipeline.applySchedule(adaptiveBatches[index + 1]);
      pipeline.readyBatches = 0;
    }
    pipeline.waitedPolls = 0;
  }
  return completeBatch(pipeline);
};

export const tickBlackHolePipeline = (
  pipeline,
  timestamp,
  reducedMotion = false,
  workload = {},
) => {
  if (!pipeline.gl) return false;
  if (!pollBatch(pipeline)) return false;
  if (pipeline.pendingSync) return true;
  if (pipeline.resizeDirty && !pipeline.resize()) return false;
  if (reducedMotion && pipeline.frontReady && !pipeline.frameInProgress && !pipeline.frameDirty) {
    return false;
  }
  if (!pipeline.frameInProgress) {
    if (!pipeline.frameDirty && timestamp + 0.5 < pipeline.nextFrameEarliestAt) return true;
    beginFrame(pipeline, timestamp);
  }
  if (!submitBatch(pipeline, workload)) return false;
  return (
    !reducedMotion ||
    pipeline.frameInProgress ||
    Boolean(pipeline.pendingSync) ||
    !pipeline.frontReady
  );
};
