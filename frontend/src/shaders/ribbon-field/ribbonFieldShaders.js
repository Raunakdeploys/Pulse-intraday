export const RIBBON_FIELD_VERTEX_SHADER = `
  attribute vec2 position;
  void main() {
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

export const RIBBON_FIELD_FRAGMENT_SHADER = `
  precision highp float;
  uniform vec2 resolution;
  uniform float time;
  uniform vec2 pointer;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float ribbon(vec2 uv, float offset, float width, float phase) {
    float y = 0.55 + 0.20 * sin((uv.x * 2.15) + phase) + 0.045 * sin((uv.x * 7.0) - phase * 0.7);
    float d = abs(uv.y - y - offset);
    return exp(-(d * d) / width);
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec2 p = uv;
    p.x *= resolution.x / resolution.y;
    float t = time * 0.22;
    float drift = (pointer.x - 0.5) * 0.06;
    float rightFade = smoothstep(0.12, 0.72, uv.x);
    float centerDark = 1.0 - smoothstep(0.0, 0.88, distance(uv, vec2(0.18, 0.48)));
    float r1 = ribbon(vec2(uv.x + drift, uv.y), 0.03, 0.0065, t + 0.9);
    float r2 = ribbon(vec2(uv.x - drift * 0.7, uv.y), -0.23, 0.0085, t + 3.25);
    float r3 = ribbon(vec2(uv.x + drift * 0.4, uv.y), 0.25, 0.014, t + 1.85);
    float glow = r1 * 1.14 + r2 * 1.05 + r3 * 0.48;

    float bloom = exp(-pow(distance(uv, vec2(0.76, 0.40 + 0.035 * sin(t))), 2.0) / 0.050);
    bloom += exp(-pow(distance(uv, vec2(0.71, 0.75 + 0.025 * cos(t))), 2.0) / 0.030);

    vec2 grid = fract(gl_FragCoord.xy / 7.0) - 0.5;
    float dotShape = smoothstep(0.29, 0.11, length(grid));
    float noise = hash(floor(gl_FragCoord.xy / 7.0));
    float scan = 0.72 + 0.28 * sin((uv.x + uv.y) * 38.0 + time * 1.3);
    float dots = dotShape * (0.48 + 0.52 * noise) * scan;
    float micro = hash(gl_FragCoord.xy + time) * 0.015;

    float alpha = clamp((glow * 1.55 + bloom * 0.45) * dots * (0.28 + 0.72 * rightFade), 0.0, 1.0);
    alpha *= 1.0 - centerDark * 0.42;

    // Pure white canvas with soft charcoal dot-matrix ribbons
    vec3 base = vec3(1.0, 1.0, 1.0);
    vec3 ink = vec3(0.07, 0.07, 0.09);
    vec3 finalColor = mix(base, ink, clamp(alpha * 0.34, 0.0, 0.28));
    finalColor -= micro * rightFade;
    gl_FragColor = vec4(finalColor, 1.0);
  }
`;
