/** Draws pieces of strokes. Each pixel gets the share that the ink covers, from its distance. */
export const PIECE_VERTEX = `#version 300 es
layout(location = 0) in vec4 startAndControl;
layout(location = 1) in vec4 endWidthKind;
// Scale and offset from paper to pixels.
uniform vec3 view;
uniform float size;
out vec2 position;
flat out vec2 start, control, end;
flat out float radius, kind;

void main() {
  start = startAndControl.xy * view.x + view.yz;
  control = startAndControl.zw * view.x + view.yz;
  end = endWidthKind.xy * view.x + view.yz;
  radius = endWidthKind.z * view.x * 0.5;
  kind = endWidthKind.w;
  // A curve stays between its three points. The corners of a square end reach further out.
  float margin = radius * 1.5 + 1.5;
  vec2 low = min(min(start, control), end) - margin;
  vec2 high = max(max(start, control), end) + margin;
  position = mix(low, high, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  gl_Position = vec4(position.x / size * 2.0 - 1.0, 1.0 - position.y / size * 2.0, 0.0, 1.0);
}`

export const PIECE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 position;
flat in vec2 start, control, end;
flat in float radius, kind;
uniform vec4 color;
out vec4 result;

// The curve is start + 2 * a * t + b * t * t for t from 0 to 1.
float distanceAt(float t, vec2 a, vec2 b, vec2 toStart) {
  t = clamp(t, 0.0, 1.0);
  return length(toStart + (2.0 * a + b * t) * t);
}

// At the nearest point, the direction to the pixel is at a right angle to the curve. That is a
// cubic equation in t.
float distanceToCurve() {
  vec2 a = control - start;
  vec2 b = start - 2.0 * control + end;
  vec2 toStart = start - position;
  float aa = dot(a, a), bb = dot(b, b);

  if (bb <= 0.01 * aa) {
    // Almost straight. The formula below would divide by nearly nothing, so this starts at the
    // nearest point of the straight line and improves it.
    vec2 chord = end - start;
    float t = clamp(-dot(toStart, chord) / dot(chord, chord), 0.0, 1.0);
    for (int n = 0; n < 3; n++) {
      vec2 away = toStart + (2.0 * a + b * t) * t;
      vec2 direction = a + b * t;
      float slope = 2.0 * dot(direction, direction) + dot(away, b);
      if (slope > 0.0) t = clamp(t - dot(away, direction) / slope, 0.0, 1.0);
    }
    return distanceAt(t, a, b, toStart);
  }
  if (bb == 0.0) return length(toStart);

  float shift = dot(a, b) / bb;
  float linear = (2.0 * aa + dot(toStart, b)) / bb;
  float p = (linear - 3.0 * shift * shift) / 3.0;
  float q = (2.0 * shift * shift * shift - shift * linear + dot(toStart, a) / bb) / 2.0;
  float roots = q * q + p * p * p;
  if (roots >= 0.0) {
    // One solution. Adding numbers of the same sign first keeps it accurate.
    float larger = abs(q) + sqrt(roots);
    float u = larger > 0.0 ? -sign(q) * pow(larger, 1.0 / 3.0) : 0.0;
    if (q == 0.0) u = pow(larger, 1.0 / 3.0);
    return distanceAt((u == 0.0 ? 0.0 : u - p / u) - shift, a, b, toStart);
  }
  // Three solutions. The middle one is the farthest point, not the nearest.
  float r = sqrt(-p);
  float angle = acos(clamp(-q / (r * r * r), -1.0, 1.0)) / 3.0;
  return min(
    distanceAt(2.0 * r * cos(angle) - shift, a, b, toStart),
    distanceAt(2.0 * r * cos(angle + 2.0943951) - shift, a, b, toStart)
  );
}

float squareEnd() {
  vec2 along = end - start;
  float reach = length(along);
  if (reach == 0.0) return 0.0;
  along /= reach;
  vec2 fromMiddle = position - (start + end) * 0.5;
  float lengthwise = abs(dot(fromMiddle, along));
  float sideways = abs(dot(fromMiddle, vec2(-along.y, along.x)));
  return clamp(reach * 0.5 - lengthwise + 0.5, 0.0, 1.0) * clamp(radius - sideways + 0.5, 0.0, 1.0);
}

// Whether the pixel lies next to the piece and not beyond one of its ends.
bool isBeside() {
  vec2 first = control == start ? end - start : control - start;
  vec2 last = control == end ? end - start : end - control;
  return start == end || (dot(position - start, first) >= 0.0 && dot(position - end, last) < 0.0);
}

float roundLine() {
  float middle = distanceToCurve();
  float inside = clamp(radius - middle + 0.5, 0.0, 1.0);
  if (radius >= 0.5) return inside;
  // Thinner than a pixel, which then has both edges in it. Such pieces are pale. Their round ends
  // count only partly, because dark spots would show where two of them overlap.
  inside -= clamp(0.5 - radius - middle, 0.0, 1.0);
  return isBeside() ? inside : inside * 0.5;
}

void main() {
  float covered = kind > 0.5 ? squareEnd() : roundLine();
  result = color * covered;
}`

/** Fills a box with a color wherever the covered shares in a texture say so. */
export const FILL_VERTEX = `#version 300 es
uniform vec4 box;
uniform float size;

void main() {
  vec2 position = mix(box.xy, box.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  gl_Position = vec4(position.x / size * 2.0 - 1.0, 1.0 - position.y / size * 2.0, 0.0, 1.0);
}`

export const FILL_FRAGMENT = `#version 300 es
precision highp float;
uniform highp sampler2D covered;
uniform vec4 color;
// Gives the factor for the color below instead of the color itself.
uniform bool asFactor;
out vec4 result;

void main() {
  vec4 ink = color * texelFetch(covered, ivec2(gl_FragCoord.xy), 0).r;
  result = asFactor ? vec4(ink.rgb + 1.0 - ink.a, 1.0) : ink;
}`
