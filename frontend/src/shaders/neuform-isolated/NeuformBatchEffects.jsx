import { useEffect, useMemo, useRef, useState } from "react";
import "../threeui.css";
import { BellFieldBackground } from "../bell-field/BellFieldBackground";
import matrixFieldSource from "./sources/matrix-field.html?raw";
import flowFieldSource from "./sources/flow-field.html?raw";
import topoFieldSource from "./sources/topo-field.html?raw";

export const NEUFORM_BATCH_DEFAULTS = {
  mode: "dark",
  speed: 1,
  size: 1,
  gap: 2,
  length: 1,
  density: 1,
  strokeWidth: 1,
  opacity: 1,
  hue: 0,
  saturation: 1,
  brightness: 1,
};

const LIGHT_PAPER = "#ffffff";

const LIGHT_INK_PALETTE = `[
    { r: 9, g: 9, b: 11 },
    { r: 24, g: 24, b: 27 },
    { r: 29, g: 29, b: 31 },
    { r: 39, g: 39, b: 42 },
    { r: 63, g: 63, b: 70 },
    { r: 82, g: 82, b: 91 },
    { r: 113, g: 113, b: 122 }
  ];`;

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function scaleCount(base, density, minimum = 1) {
  return Math.max(minimum, Math.round(base * density));
}

function glslFloat(value, digits = 3) {
  const fixed = Number(value).toFixed(digits);
  return fixed.includes(".") ? fixed : `${fixed}.0`;
}

function resolveMode(mode, fallback = "dark") {
  if (mode === undefined || mode === null) return fallback;
  if (mode === "light" || mode === 1 || mode === "1") return "light";
  return "dark";
}

function readAutomaticMode() {
  if (typeof document === "undefined" || typeof window === "undefined") return "dark";
  const root = document.documentElement;
  const declared = root.dataset.scheme ?? root.dataset.theme;
  if (declared === "light" || declared === "dark") return declared;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function useAutomaticMode(enabled) {
  const [mode, setMode] = useState(readAutomaticMode);

  useEffect(() => {
    if (!enabled || typeof document === "undefined" || typeof window === "undefined") return undefined;
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setMode(readAutomaticMode());
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ["data-scheme", "data-theme"] });
    media.addEventListener("change", update);
    update();
    return () => {
      observer.disconnect();
      media.removeEventListener("change", update);
    };
  }, [enabled]);

  return mode;
}

function resolveBackground(background, mode) {
  return typeof background === "function" ? background(mode) : background;
}

const EFFECTS = {
  matrixField: {
    title: "Matrix Field",
    source: matrixFieldSource,
    background: "#000000",
    targets: [{ selector: "#glcanvas", role: "background" }],
    patch(source, { size, length }) {
      return source.replace(
        "float intensity = 0.006;",
        `float intensity = ${glslFloat(0.006 * size * length, 5)};`,
      );
    },
  },
  flowField: {
    title: "Flow Field",
    source: flowFieldSource,
    supportsMode: true,
    background: (mode) => (mode === "light" ? LIGHT_PAPER : "#0a0a0a"),
    targets: [{ selector: "#canvas", role: "background" }],
    patch(source, { size, length, density, mode }) {
      let next = source
        .replace(/<script defer src="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js[^>]*><\/script>/, "")
        .replace("const PARTICLE_COUNT = 2500;", `const PARTICLE_COUNT = ${scaleCount(2500, density, 300)};`)
        .replace("let NOISE_SCALE = 0.0025;", `let NOISE_SCALE = ${Number((0.0025 / length).toFixed(6))};`)
        .replace("time += 0.0008;", "time += 0.0008 * ((window.__SF_CONTROLS&&window.__SF_CONTROLS.speed)||0);")
        .replace(
          "let vx = Math.cos(angle) * p.speed * SPEED;",
          "let vx = Math.cos(angle) * p.speed * SPEED * ((window.__SF_CONTROLS&&window.__SF_CONTROLS.speed)||0);",
        )
        .replace(
          "let vy = Math.sin(angle) * p.speed * SPEED;",
          "let vy = Math.sin(angle) * p.speed * SPEED * ((window.__SF_CONTROLS&&window.__SF_CONTROLS.speed)||0);",
        )
        .replace("ctx.lineWidth = p.size;", `ctx.lineWidth = p.size * ${Number(size.toFixed(3))};`)
        .replace(
          "if (e.data && e.data.type === 'param') {",
          "if (e.data && e.data.type === 'threeui-pointer') { mouse.x = e.data.x; mouse.y = e.data.y; mouse.active = !!e.data.active; } else if (e.data && e.data.type === 'param') {",
        );

      if (mode === "light") {
        next = next
          .replace("background: #0a0a0a;", `background: ${LIGHT_PAPER};`)
          .replace("rgba(200, 149, 108, 0.5)", "rgba(29, 29, 31, 0.35)")
          .replaceAll("ctx.fillStyle = '#0a0a0a';", `ctx.fillStyle = '${LIGHT_PAPER}';`)
          .replace("ctx.fillStyle = 'rgba(10, 10, 10, 0.03)';", "ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';")
          .replace(/const palette = \[[\s\S]*?\];/, `const palette = ${LIGHT_INK_PALETTE}`)
          .replace("alpha: 0.15 + Math.random() * 0.55,", "alpha: 0.07 + Math.random() * 0.21,");
      }

      return next;
    },
  },
  topoField: {
    title: "Topo Field",
    source: topoFieldSource,
    supportsMode: true,
    background: (mode) => (mode === "light" ? LIGHT_PAPER : "#000000"),
    targets: [{ selector: "#topo-canvas", role: "background" }],
    patch(source, { length, density, mode }) {
      let next = source
        .replace("float noiseScale = 1.4;", `float noiseScale = ${glslFloat(1.4 * length, 3)};`)
        .replace("float numBands = 10.0;", `float numBands = ${glslFloat(10 * density, 2)};`);
      if (mode === "light") {
        // Additive white-on-black does not invert cleanly — mix paper toward ink by line strength.
        next = next
          .replace("gridLines = clamp(gridLines, 0.0, 1.0) * 0.12;", "gridLines = clamp(gridLines, 0.0, 1.0) * 0.55;")
          .replace(
            "float topoLines = smoothstep(0.02, 0.00, triangleWave) * 0.45;",
            "float topoLines = smoothstep(0.03, 0.00, triangleWave) * 0.95;",
          )
          .replace(
            "vec3 color = vec3(0.0);\n                    color += vec3(1.0) * gridLines;\n                    color += vec3(1.0) * topoLines;",
            "vec3 paper = vec3(0.933, 0.945, 0.965);\n                    vec3 ink = vec3(0.12, 0.14, 0.18);\n                    float lines = clamp(gridLines + topoLines, 0.0, 1.0);\n                    vec3 color = mix(paper, ink, lines);",
          );
      }
      return next;
    },
  },
};

function buildFocusedDocument(definition, knobs) {
  const mode = knobs.mode;
  const background = resolveBackground(definition.background, mode);
  const targetJson = JSON.stringify(definition.targets).replace(/</g, "\\u003c");
  const controlsJson = JSON.stringify({
    mode,
    speed: knobs.speed,
    size: knobs.size,
    gap: knobs.gap,
    length: knobs.length,
    density: knobs.density,
    strokeWidth: knobs.strokeWidth,
    opacity: knobs.opacity,
  }).replace(/</g, "\\u003c");

  const patchedSource = definition.patch
    ? definition.patch(definition.source, {
        variant: knobs.variant,
        size: knobs.size,
        gap: knobs.gap,
        length: knobs.length,
        density: knobs.density,
        strokeWidth: knobs.strokeWidth,
        mode,
      })
    : definition.source;

  const focusStyle = `<style data-threeui-focus>html, body { width: 100% !important; height: 100% !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; background: ${background} !important; }body { position: relative !important; display: flex !important; align-items: center !important; justify-content: center !important; }body > * { visibility: hidden !important; }body[data-threeui-ready] > [data-threeui-role] { visibility: visible !important; }[data-threeui-residual] { display: none !important; }[data-threeui-role="background"] { position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important; max-width: none !important; max-height: none !important; z-index: 0 !important; opacity: 1 !important; pointer-events: none !important; }[data-threeui-role="ui"] { position: relative !important; z-index: 1 !important; width: min(calc(100% - 32px), var(--threeui-target-width, 1040px)) !important; max-width: none !important; max-height: calc(100% - 32px) !important; margin: auto !important; overflow: auto !important; opacity: 1 !important; transform: none !important; filter: none !important; flex: none !important; box-sizing: border-box !important; }${definition.focusCss ?? ""}</style>`;

  const controlScript = `<script data-threeui-controls>(function () {  var controls = ${controlsJson};  window.__SF_CONTROLS = controls;  var origin = performance.now();  var virtual = 0;  var last = origin;  var performanceNow = performance.now.bind(performance);  var dateNow = Date.now.bind(Date);  var dateOrigin = dateNow();  performance.now = function () {    var real = performanceNow();    virtual += (real - last) * (controls.speed || 1);    last = real;    return origin + virtual;  };  Date.now = function () {    return dateOrigin + (performance.now() - origin);  };  var raf = window.requestAnimationFrame.bind(window);  window.requestAnimationFrame = function (callback) {    return raf(function () {      callback(performance.now());    });  };  function applyVisual() {    var opacity = controls.opacity == null ? 1 : controls.opacity;    var size = controls.size == null ? 1 : controls.size;    Array.prototype.forEach.call(document.querySelectorAll('[data-threeui-role]'), function (element) {      element.style.opacity = String(opacity);      if (element.getAttribute('data-threeui-role') === 'ui') {        element.style.transform = 'scale(' + size + ')';        element.style.transformOrigin = 'center center';      }    });  }  window.addEventListener('message', function (event) {    if (!event.data || event.data.type !== 'threeui-controls') return;    var next = event.data.controls || {};    Object.keys(next).forEach(function (key) { controls[key] = next[key]; });    applyVisual();  });  window.__SF_APPLY_CONTROLS = applyVisual;})();</script>`;

  const focusScript = `<script data-threeui-focus>(function () {  var isolated = false;  function isolate() {    if (isolated) return;    var specs = ${targetJson};    var roots = [];    specs.forEach(function (spec) {      var element = document.querySelector(spec.selector);      if (!element) return;      element.setAttribute('data-threeui-role', spec.role);      if (spec.width) element.style.setProperty('--threeui-target-width', spec.width);      if (!roots.some(function (root) { return root.contains(element); })) roots.push(element);    });    if (!roots.length) return;    isolated = true;    roots.forEach(function (root) { document.body.appendChild(root); });    Array.from(document.body.children).forEach(function (element) {      if (roots.indexOf(element) !== -1) return;      element.setAttribute('data-threeui-residual', '');      element.setAttribute('aria-hidden', 'true');      if ('inert' in element) element.inert = true;    });    document.body.setAttribute('data-threeui-ready', '');    if (window.__SF_APPLY_CONTROLS) window.__SF_APPLY_CONTROLS();    requestAnimationFrame(function () { window.dispatchEvent(new Event('resize')); });  }  function scheduleIsolation() { setTimeout(isolate, 100); }  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scheduleIsolation, { once: true });  else scheduleIsolation();  window.addEventListener('load', isolate, { once: true });})();</script>`;

  return patchedSource
    .replace(/<head([^>]*)>/i, `<head$1>${controlScript}${focusStyle}`)
    .replace(/<\/body>/i, `${focusScript}</body>`);
}

function NeuformBatchEffect({
  definition,
  variant = "cube",
  mode,
  speed = NEUFORM_BATCH_DEFAULTS.speed,
  size = NEUFORM_BATCH_DEFAULTS.size,
  gap = NEUFORM_BATCH_DEFAULTS.gap,
  length = NEUFORM_BATCH_DEFAULTS.length,
  density = NEUFORM_BATCH_DEFAULTS.density,
  strokeWidth = NEUFORM_BATCH_DEFAULTS.strokeWidth,
  opacity = NEUFORM_BATCH_DEFAULTS.opacity,
  hue = NEUFORM_BATCH_DEFAULTS.hue,
  saturation = NEUFORM_BATCH_DEFAULTS.saturation,
  brightness = NEUFORM_BATCH_DEFAULTS.brightness,
  className,
  style,
}) {
  const iframeRef = useRef(null);
  const requestedMode = mode ?? definition.defaultMode ?? NEUFORM_BATCH_DEFAULTS.mode;
  const automaticMode = useAutomaticMode(requestedMode === "auto");
  const resolvedMode = requestedMode === "auto"
    ? automaticMode
    : resolveMode(requestedMode, NEUFORM_BATCH_DEFAULTS.mode);
  const background = resolveBackground(definition.background, resolvedMode);

  const safeSpeed = clamp(speed, 0, 3);
  const safeSize = clamp(size, 0.05, 200);
  const safeGap = clamp(gap, 0, 64);
  const safeLength = clamp(length, 0.35, 2.5);
  const safeDensity = clamp(density, 0.25, 2.5);
  const safeStrokeWidth = clamp(strokeWidth, 0.25, 8);
  const safeOpacity = clamp(opacity, 0.05, 1);
  const safeHue = clamp(hue, -180, 180);
  const safeSaturation = clamp(saturation, 0, 2);
  const safeBrightness = clamp(brightness, 0.35, 1.65);

  const source = useMemo(
    () =>
      buildFocusedDocument(definition, {
        variant,
        mode: resolvedMode,
        speed: NEUFORM_BATCH_DEFAULTS.speed,
        size: safeSize,
        gap: safeGap,
        length: safeLength,
        density: safeDensity,
        strokeWidth: safeStrokeWidth,
        opacity: NEUFORM_BATCH_DEFAULTS.opacity,
      }),
    [definition, resolvedMode, safeDensity, safeGap, safeLength, safeSize, safeStrokeWidth, variant],
  );

  const syncControls = () => {
    const frame = iframeRef.current?.contentWindow;
    if (!frame) return;
    frame.postMessage(
      {
        type: "threeui-controls",
        controls: {
          mode: resolvedMode,
          speed: safeSpeed,
          size: safeSize,
          gap: safeGap,
          length: safeLength,
          density: safeDensity,
          strokeWidth: safeStrokeWidth,
          opacity: safeOpacity,
        },
      },
      "*",
    );
  };

  useEffect(() => {
    syncControls();
  }, [resolvedMode, safeDensity, safeGap, safeLength, safeOpacity, safeSize, safeSpeed, safeStrokeWidth, source]);

  const filter =
    safeHue === 0 && safeSaturation === 1 && safeBrightness === 1
      ? undefined
      : `hue-rotate(${safeHue}deg) saturate(${safeSaturation}) brightness(${safeBrightness})`;

  return (
    <iframe
      ref={iframeRef}
      className={className}
      title={definition.title}
      srcDoc={source}
      sandbox="allow-scripts"
      loading="eager"
      onLoad={syncControls}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        border: 0,
        background,
        filter,
        ...style,
      }}
    />
  );
}

function createEffectComponent(definition) {
  return function EffectComponent(props) {
    return <NeuformBatchEffect {...props} definition={definition} />;
  };
}

export const MatrixField = createEffectComponent(EFFECTS.matrixField);
export const FlowField = createEffectComponent(EFFECTS.flowField);
export const TopoField = createEffectComponent(EFFECTS.topoField);

const PORTAL_FIELD_VARIANTS = {
  "flow-field": EFFECTS.flowField,
  "matrix-field": EFFECTS.matrixField,
};

export function PortalFieldCollection({ variant = "flow-field", ...props }) {
  if (variant === "bell-field") {
    return <BellFieldBackground {...props} />;
  }
  const definition = PORTAL_FIELD_VARIANTS[variant] ?? EFFECTS.flowField;
  return <NeuformBatchEffect {...props} variant={variant} definition={definition} />;
}

export { BellFieldBackground };

const CONSTELLATION_FIELD_VARIANTS = {
  "topo-field": EFFECTS.topoField,
};

export function ConstellationField({ variant = "topo-field", ...props }) {
  const definition = CONSTELLATION_FIELD_VARIANTS[variant] ?? EFFECTS.topoField;
  return <NeuformBatchEffect {...props} variant={variant} definition={definition} />;
}
