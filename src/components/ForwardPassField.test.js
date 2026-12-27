const fs = require("fs");
const path = require("path");
const { specializeCreatorOSFieldFragmentShader } = require("./CreatorOSFieldCanvas");
const {
  CREATOROS_FIELD_FRAGMENT_SHADER,
} = require("./CreatorOSFieldShader");

describe("Forward Pass field", () => {
  const start = CREATOROS_FIELD_FRAGMENT_SHADER.indexOf(
    "vec4 sceneForwardPass",
  );
  const end = CREATOROS_FIELD_FRAGMENT_SHADER.indexOf(
    "vec4 sampleScene",
    start,
  );
  const scene = CREATOROS_FIELD_FRAGMENT_SHADER.slice(start, end);

  test("maps the decoder-only transformer stages into one continuous field", () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(scene).toContain("float causalLookback");
    expect(scene).toContain("float attentionMix");
    expect(scene).toContain("float hiddenExpansion");
    expect(scene).toContain("float swigluGate");
    expect(scene).toContain("float projectionFunnel");
    expect(scene).toContain("float residualBypass");
    expect(scene).toContain("float promptFront");
  });

  test("expresses the architecture through the CreatorOS material language", () => {
  expect(scene).toContain("vec2 responsiveUv = pointerFlow");
  expect(scene).toContain("viscousWarp(");
  expect(scene).toContain("float streamGlow");
  expect(scene).toContain("float attentionGlow");
  expect(scene).toContain("float activationBloom");
  expect(scene).toContain("float chamberMembrane");
  expect(scene).toContain("float activationEcho");
  expect(scene).toContain(
    "fluidMaterial(field, tint, 0.30, 0.24, 0.88)",
  );
});

  test("keeps the new field inside the existing renderer and performance budget", () => {
    const shader = specializeCreatorOSFieldFragmentShader(CREATOROS_FIELD_FRAGMENT_SHADER, 7);
    const sampleStart = shader.indexOf("vec4 sampleScene");
    const page = fs.readFileSync(
      path.join(__dirname, "DitherCanvasPage.js"),
      "utf8",
    );
    const css = fs.readFileSync(
      path.join(__dirname, "CreatorOSFieldCanvas.css"),
      "utf8",
    );

    expect(sampleStart).toBeGreaterThanOrEqual(0);
    expect(shader.slice(sampleStart, shader.indexOf("\n\nvoid main()", sampleStart)))
      .toContain("return sceneForwardPass(uv, time)");
    expect(page).toContain('id: "forward-pass"');
    expect(page).toContain("mode: 7");
    expect(css).toContain(".creatoros-field-mode-7");
    expect(CREATOROS_FIELD_FRAGMENT_SHADER).toContain(
      "if (u_modeA != u_modeB && u_modeMix > 0.001)",
    );
    expect(CREATOROS_FIELD_FRAGMENT_SHADER).toContain(
      "return sceneForwardPass(uv, time)",
    );
  });
});
