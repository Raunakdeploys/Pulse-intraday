export const BELL_FIELD_VERTEX_SHADER = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

export const BELL_FIELD_FRAGMENT_SHADER = `
precision highp float;
uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_mouse;
uniform float u_strike;

#define PI 3.14159265359

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(23.71, 91.37))) * 41537.1234);
}

float bess(float x) {
  return cos(x - 0.785398) / sqrt(1.0 + abs(x));
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  vec2 p = uv * 2.0 - 1.0;
  p.x *= u_resolution.x / u_resolution.y;
  p.y += 0.08;

  vec2 m = u_mouse / u_resolution.xy * 2.0 - 1.0;
  m.y = -m.y;
  m.x *= u_resolution.x / u_resolution.y;
  p -= m * 0.11;

  float t = u_time * 0.09;
  float r = length(p);
  float a = atan(p.y, p.x);

  float ang = 3.0 + 1.6 * sin(t * 0.37) + sin(t * 0.19 + 1.7);
  float k   = 3.1 + 1.0 * sin(t * 0.23 + 0.6);
  float amp = 1.0 + (1.0 - u_strike) * 0.65;

  float f1 = bess(r * k * PI - t * 2.2) * cos(ang * a + t * 0.5);
  float f2 = bess(r * k * 1.6 * PI + t * 1.4) * cos((ang * 2.0 + 1.0) * a - t * 0.31);
  float f = (f1 + f2 * 0.30) * amp;

  float node = 1.0 - smoothstep(0.0, 0.085 + 0.075 * r, abs(f));
  float anti = smoothstep(0.35, 0.95, abs(f));
  float open = smoothstep(0.12, 0.92, r);

  node *= open;
  anti *= open;

  vec3 deep   = vec3(0.075, 0.125, 0.115);
  vec3 patina = vec3(0.386, 0.728, 0.641);
  vec3 bronze = vec3(0.957, 0.708, 0.327);
  vec3 ash    = vec3(0.977, 0.944, 0.903);

  vec3 col = deep;
  col = mix(col, patina, node * 0.72);
  col = mix(col, bronze, anti * 0.38);
  col += ash * pow(node, 3.0) * 0.28;

  float ring = smoothstep(0.08, 0.0, abs(r - u_strike * 2.3)) * (1.0 - u_strike);
  col += mix(bronze, ash, 0.5) * ring * 0.95;
  col *= mix(0.24, 1.15, smoothstep(2.0, 0.22, r));
  col += (hash(gl_FragCoord.xy) - 0.5) * 0.03;

  gl_FragColor = vec4(col, 1.0);
}
`;
