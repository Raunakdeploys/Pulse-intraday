import { useMemo } from "react";
import "../threeui.css";
import nexusUnifiedFlowSource from "./sources/nexus-unified-flow.html?raw";

export const NEUFORM_CRAFT_DEFAULTS = {
  hue: 0,
  saturation: 1,
  brightness: 1,
};

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function replaceRequired(source, authored, focused) {
  if (!source.includes(authored)) {
    throw new Error(`Neuform source adapter could not find: ${authored}`);
  }
  return source.replace(authored, focused);
}

const EFFECTS = {
  nexusUnifiedFlow: {
    title: "Halftone Flow",
    source: nexusUnifiedFlowSource,
    background: (mode) => (mode === "light" ? "#ffffff" : "#000000"),
    targets: [{ selector: "#glcanvas", role: "background" }],
    patch(source, mode) {
      let next = source
        .replace(/<script src="https:\/\/cdn\.tailwindcss\.com"><\/script>/gi, "")
        .replace(/<script src="https:\/\/code\.iconify\.design\/[^"]*"><\/script>/gi, "")
        .replace(/<script src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/gsap\/[^"]*"><\/script>/gi, "");

      if (mode === "light") {
        const shaderPattern = /vec3 col_dark = [\s\S]*?final_color \+= fluid_color \* 0\.15;/;
        if (!shaderPattern.test(next)) {
          throw new Error("Neuform source adapter could not locate Halftone Flow color block");
        }
        next = next.replace(
          shaderPattern,
          `vec3 col_dark = vec3(0.92, 0.93, 0.95);
                    vec3 col_mid = vec3(0.22, 0.24, 0.28);
                    vec3 col_black = vec3(0.04, 0.05, 0.07);

                    vec3 dot_ink = mix(col_dark, col_mid, smoothstep(0.2, 0.6, intensity));
                    dot_ink = mix(dot_ink, col_black, smoothstep(0.7, 1.0, intensity));

                    float gridSize = 6.0;
                    vec2 grid_uv = gl_FragCoord.xy / gridSize;
                    vec2 cell_uv = fract(grid_uv) - 0.5;

                    float dist = length(cell_uv);
                    float radius = intensity * 0.45;
                    float dot_mask = smoothstep(radius, radius - 0.1, dist);

                    vec3 bg_white = vec3(1.0);
                    vec3 final_color = mix(bg_white, dot_ink, dot_mask * 0.16);`
        );
      }

      return next;
    },
  },
};

function resolveBackground(definition, mode) {
  return typeof definition.background === "function"
    ? definition.background(mode)
    : definition.background;
}

function buildFocusedDocument(definition, mode) {
  const targetJson = JSON.stringify(definition.targets).replace(/</g, "\\u003c");
  const background = resolveBackground(definition, mode);

  const focusStyle = `<style data-threeui-focus>html, body { width: 100% !important; height: 100% !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; background: ${background} !important; }body { position: relative !important; display: flex !important; align-items: center !important; justify-content: center !important; }body > * { visibility: hidden !important; }body[data-threeui-ready] > [data-threeui-role] { visibility: visible !important; }[data-threeui-residual] { display: none !important; }[data-threeui-role="background"] { position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important; max-width: none !important; max-height: none !important; z-index: 0 !important; opacity: 1 !important; pointer-events: none !important; }</style>`;

  const focusScript = `<script data-threeui-focus>(function () {  var isolated = false;  function isolate() {    if (isolated) return;    var specs = ${targetJson};    var roots = [];    specs.forEach(function (spec) {      var element = document.querySelector(spec.selector);      if (!element) return;      element.setAttribute('data-threeui-role', spec.role);      if (!roots.some(function (root) { return root.contains(element); })) roots.push(element);    });    if (!roots.length) return;    isolated = true;    roots.forEach(function (root) { document.body.appendChild(root); });    Array.from(document.body.children).forEach(function (element) {      if (roots.indexOf(element) !== -1) return;
      element.setAttribute('data-threeui-residual', '');
      element.setAttribute('aria-hidden', 'true');
      if ('inert' in element) element.inert = true;
    });
    document.body.setAttribute('data-threeui-ready', '');
    requestAnimationFrame(function () { window.dispatchEvent(new Event('resize')); });
  }  function scheduleIsolation() { setTimeout(isolate, 80); }  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scheduleIsolation, { once: true });  else scheduleIsolation();  window.addEventListener('load', isolate, { once: true });})();</script>`;

  const patched = definition.patch ? definition.patch(definition.source, mode) : definition.source;
  return patched
    .replace(/<\/head>/i, `${focusStyle}</head>`)
    .replace(/<\/body>/i, `${focusScript}</body>`);
}

function NeuformCraftEffect({
  definition,
  mode = "dark",
  hue = NEUFORM_CRAFT_DEFAULTS.hue,
  saturation = NEUFORM_CRAFT_DEFAULTS.saturation,
  brightness = NEUFORM_CRAFT_DEFAULTS.brightness,
  className,
  style,
}) {
  const safeMode = mode === "light" ? "light" : "dark";
  const background = resolveBackground(definition, safeMode);
  const source = useMemo(() => buildFocusedDocument(definition, safeMode), [definition, safeMode]);

  const safeHue = clamp(hue, -180, 180);
  const safeSaturation = clamp(saturation, 0, 2);
  const safeBrightness = clamp(brightness, 0.35, 1.65);

  const filter =
    safeHue === 0 && safeSaturation === 1 && safeBrightness === 1
      ? undefined
      : `hue-rotate(${safeHue}deg) saturate(${safeSaturation}) brightness(${safeBrightness})`;

  return (
    <iframe
      className={className}
      data-mode={safeMode}
      title={definition.title}
      srcDoc={source}
      sandbox="allow-scripts"
      loading="eager"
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

export const HalftoneFlow = (props) => (
  <NeuformCraftEffect {...props} definition={EFFECTS.nexusUnifiedFlow} />
);

export function PredictiveArcCanvas({ variant = "halftone-flow", ...props }) {
  if (variant === "halftone-flow") {
    return <HalftoneFlow {...props} />;
  }
  return <HalftoneFlow {...props} />;
}
