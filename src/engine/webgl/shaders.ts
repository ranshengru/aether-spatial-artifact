export const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const COMMON_GLSL = `
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uParallax;
uniform float uFireEnergy;
uniform float uStokeBurst;
uniform float uWindowOpen;
uniform float uLightning;
uniform float uSubLevel;
uniform float uWardPulse;
uniform float uRadioGlow;
uniform float uDevelop;
uniform float uWarmth;
uniform int uClimate;

uniform sampler2D uCampfireTex;
uniform float uHasCampfireTex;
uniform sampler2D uRainTex;
uniform float uHasRainTex;
uniform sampler2D uWindTex;
uniform float uHasWindTex;
uniform sampler2D uSeaTex;
uniform float uHasSeaTex;
uniform sampler2D uPhotoTex;
uniform float uHasPhoto;
uniform float uPhotoAspect;
uniform sampler2D uPrevTex;
uniform float uHasPrev;
uniform float uSceneMix;
uniform vec2 uTouchPos;
uniform float uTouchPulse;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

vec2 coverUv(vec2 uv, float texAspect) {
  float screenAspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 scaled = uv - 0.5;
  if (screenAspect > texAspect) {
    scaled.y *= texAspect / screenAspect;
  } else {
    scaled.x *= screenAspect / texAspect;
  }
  scaled *= 0.94;
  return scaled + 0.5;
}

float bokehDisc(vec2 p, vec2 c, float r, float softness) {
  float d = length(p - c);
  return smoothstep(r + softness, r - softness, d);
}

vec3 sampleBlur5(sampler2D tex, vec2 uv, float radius) {
  vec2 off = vec2(radius, radius * 1.4);
  vec3 c = texture(tex, clamp(uv, 0.002, 0.998)).rgb * 0.36;
  c += texture(tex, clamp(uv + vec2(off.x, 0.0), 0.002, 0.998)).rgb * 0.16;
  c += texture(tex, clamp(uv - vec2(off.x, 0.0), 0.002, 0.998)).rgb * 0.16;
  c += texture(tex, clamp(uv + vec2(0.0, off.y), 0.002, 0.998)).rgb * 0.16;
  c += texture(tex, clamp(uv - vec2(0.0, off.y), 0.002, 0.998)).rgb * 0.16;
  return c;
}

vec3 sampleDarkroomAdaptive(sampler2D tex, vec2 uv, vec2 shift, float texAspect) {
  float screenAspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 covUv = clamp(coverUv(uv, texAspect) + shift, 0.002, 0.998);
  vec3 covCol = texture(tex, covUv).rgb;

  // Scheme A: Landscape image on Portrait screen -> full-bleed darkroom bokeh + soft-feathered wide frame
  if (screenAspect < 0.85 && texAspect > 1.2) {
    vec3 ambient = sampleBlur5(tex, covUv, 0.038) * 0.44;
    vec2 boxUv = uv;
    // Slightly above vertical center to sit cleanly between top pills and bottom dial
    float frameCenterY = 0.55;
    float frameW = 0.94;
    float frameH = (frameW * screenAspect) / texAspect;
    vec2 fUv = vec2(
      (boxUv.x - 0.5) / frameW + 0.5,
      (boxUv.y - frameCenterY) / max(0.22, frameH) + 0.5
    );
    vec2 edgeX = smoothstep(0.0, 0.08, fUv) * smoothstep(1.0, 0.92, fUv);
    vec2 edgeY = smoothstep(0.0, 0.14, fUv) * smoothstep(1.0, 0.86, fUv);
    float mask = edgeX.x * edgeY.y;
    vec3 sharp = texture(tex, clamp(fUv + shift * 0.75, 0.002, 0.998)).rgb;
    return mix(ambient, sharp, mask);
  }
  return covCol;
}

vec3 applyWardFilament(vec3 col, vec2 uv, vec3 tint) {
  if (uWardPulse > 0.01) {
    float edgeDist = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    col += tint * exp(-edgeDist * 28.0) * uWardPulse * 0.44;
  }
  return col;
}

vec3 applyOpticalFinish(vec3 col, vec2 uv, float grainAmount) {
  vec2 centered = uv - 0.5;
  float dist = dot(centered, centered);
  float vig = smoothstep(0.76, 0.08, dist);
  col *= mix(0.42, 1.04, vig);

  float grain = (hash12(uv * uResolution + fract(uTime * 17.3) * 193.0) - 0.5) * grainAmount;
  col += grain;

  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  return clamp(col, 0.0, 1.0);
}
`;

export const CAMPFIRE_FRAG = `#version 300 es
${COMMON_GLSL}

void main() {
  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  vec2 uv = vUv;
  vec2 plateUv = coverUv(uv, max(0.35, uPhotoAspect));

  vec2 bgShift = uParallax * vec2(-0.018, -0.011);
  vec2 fgShift = uParallax * vec2(-0.14, -0.085);

  float energy = clamp(uFireEnergy + uStokeBurst * 0.52 + uWardPulse * 0.30, 0.14, 1.38);

  vec2 hearthPos = vec2(0.61, 0.31);
  vec2 radioPos = vec2(0.205, 0.605);

  vec2 toFire = (plateUv + bgShift) - vec2(0.61, 0.50);
  float heatZone = exp(-pow(toFire.x * 5.2, 2.0)) * smoothstep(-0.22, 0.02, toFire.y) * smoothstep(0.38, 0.05, toFire.y);
  vec2 heatWarp = vec2(
    fbm(plateUv * 12.0 - vec2(0.0, uTime * 2.4)) - 0.5,
    fbm(plateUv * 14.0 - vec2(2.7, uTime * 3.1)) - 0.5
  ) * 0.016 * heatZone * energy;

  vec2 sampleUv = clamp(plateUv + bgShift + heatWarp, 0.002, 0.998);
  vec3 col = uHasCampfireTex > 0.5
    ? texture(uCampfireTex, sampleUv).rgb
    : vec3(0.02, 0.015, 0.012);

  float hearthDist = length((sampleUv - hearthPos) * vec2(1.1, 1.45));
  float coalGlow = exp(-hearthDist * 4.5);
  float roomBounce = exp(-hearthDist * 1.8);
  col *= 0.72 + energy * 0.38;
  col += vec3(0.95, 0.34, 0.06) * coalGlow * (energy - 0.28) * 0.52;
  col += vec3(0.32, 0.11, 0.03) * roomBounce * (uStokeBurst * 0.45 + uWardPulse * 0.42);

  // 左后方角落 1970s 电子管老收音机呼吸微光
  float radioDist = length((sampleUv - radioPos) * vec2(1.0, 1.7));
  float radioHalo = exp(-radioDist * 15.5);
  float radioWall = exp(-radioDist * 5.2);
  float radioFlicker = 0.88 + 0.12 * sin(uTime * 3.4) * sin(uTime * 1.1);
  col += vec3(1.15, 0.62, 0.18) * radioHalo * uRadioGlow * 0.58 * radioFlicker;
  col += vec3(0.45, 0.22, 0.07) * radioWall * uRadioGlow * 0.18;

  // 微炭档位 (energy < 0.26) 时火舌几乎隐退只剩红炭，旺火/烈焰档位显著升高
  float flamePresence = smoothstep(0.16, 0.36, energy);
  vec2 q = (plateUv + bgShift * 1.15 + heatWarp * 0.8) - hearthPos;
  q.x *= 1.35;
  float flameHeight = 0.08 + energy * 0.27;
  float widthProfile = mix(0.15, 0.02, clamp(q.y / flameHeight, 0.0, 1.0));
  float n1 = fbm(vec2(q.x * 11.0, q.y * 8.5 - uTime * (1.85 + energy * 1.1)));
  float n2 = fbm(vec2(q.x * 20.0 + 3.8, q.y * 15.0 - uTime * (2.9 + energy * 1.3)));
  float shape = (1.0 - smoothstep(0.0, widthProfile + n1 * 0.065, abs(q.x + (n1 - 0.5) * 0.065)))
              * smoothstep(-0.025, 0.035, q.y)
              * (1.0 - smoothstep(flameHeight * 0.3, flameHeight + n2 * 0.09, q.y));

  float core = smoothstep(0.28, 0.92, shape * (0.72 + 0.55 * n2));
  vec3 flameCol = mix(vec3(0.92, 0.24, 0.03), vec3(1.42, 0.66, 0.16), core);
  flameCol = mix(flameCol, vec3(1.55, 1.28, 0.84), pow(core, 2.5) * energy);
  vec3 flameAdd = flameCol * shape * (0.55 + 0.55 * energy) * flamePresence;
  col = col + flameAdd * (1.0 - col * 0.35);

  vec2 pMid = (uv - 0.5) * aspect + uParallax * vec2(-0.055, -0.035);
  float sparkAccum = 0.0;
  for (int i = 0; i < 20; i++) {
    float fi = float(i);
    float activeMask = step(fi, 4.0 + energy * 14.0);
    float speed = 0.18 + 0.16 * hash12(vec2(fi, 1.3)) + uStokeBurst * 0.36;
    float t = fract(uTime * speed + hash12(vec2(fi, 4.7)));
    float sx = 0.17 + (hash12(vec2(fi, 8.1)) - 0.5) * (0.18 + t * 0.34);
    sx += sin(uTime * 3.1 + fi * 2.1 + t * 6.0) * 0.04;
    float sy = -0.21 + t * (0.48 + energy * 0.38);
    float life = sin(t * 3.14159);
    float rad = mix(0.0038, 0.0014, t);
    sparkAccum += activeMask * bokehDisc(pMid, vec2(sx, sy), rad, 0.0035) * life * (0.45 + 0.95 * energy);
  }
  col += vec3(1.45, 0.68, 0.20) * sparkAccum;

  vec2 pFg = (uv - 0.5) * aspect + fgShift;
  float fgAccum = 0.0;
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float speed = 0.10 + 0.07 * hash12(vec2(fi, 19.3));
    float t = fract(uTime * speed + hash12(vec2(fi, 27.1)));
    float bx = (hash12(vec2(fi, 33.4)) - 0.35) * 1.25 + sin(uTime * 0.8 + fi) * 0.08;
    float by = -0.55 + t * 1.22;
    float r = 0.032 + 0.048 * hash12(vec2(fi, 41.2));
    float alpha = sin(t * 3.14159) * (0.06 + 0.12 * energy + uStokeBurst * 0.16);
    fgAccum += bokehDisc(pFg, vec2(bx, by), r, r * 0.7) * alpha;
  }
  col += vec3(1.18, 0.48, 0.14) * fgAccum;

  col = applyWardFilament(col, uv, vec3(0.95, 0.48, 0.16));
  col = applyOpticalFinish(col, uv, 0.022);
  fragColor = vec4(col, 1.0);
}
`;

export const RAIN_FRAG = `#version 300 es
${COMMON_GLSL}

vec3 rainDrops(vec2 uv, float scale, float t) {
  vec2 st = uv * vec2(scale, scale * 0.52);
  vec2 id = floor(st);
  vec2 gv = fract(st) - 0.5;
  vec2 rnd = hash22(id);

  float dropTime = t * (0.42 + rnd.y * 0.52) + rnd.x * 6.2831;
  float ySlide = sin(dropTime + sin(dropTime) * 0.48) * 0.34;
  float xWiggle = sin(uv.y * 16.0 + rnd.x * 10.0) * 0.055 * (0.5 - abs(gv.x));

  vec2 dropPos = vec2((rnd.x - 0.5) * 0.58 + xWiggle, ySlide);
  vec2 delta = gv - dropPos;
  delta.y *= 0.65;
  float d = length(delta);

  float r = 0.135 + 0.065 * rnd.y;
  float mask = smoothstep(r, r * 0.52, d);

  float trailMask = smoothstep(0.055, 0.01, abs(gv.x - dropPos.x))
                  * smoothstep(dropPos.y, dropPos.y + 0.42, gv.y)
                  * smoothstep(0.5, 0.15, gv.y);

  vec2 normal = delta * mask * 3.8;
  return vec3(normal, max(mask, trailMask * 0.48));
}

void main() {
  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  vec2 uv = vUv;
  vec2 plateUv = coverUv(uv, max(0.35, uPhotoAspect));

  // 雨势等级 0=小雨, 1=中雨, 2=大雨, 3=雷阵雨
  float tier = clamp(uSubLevel / 3.0, 0.0, 1.0);
  vec2 bgShift = uParallax * vec2(-0.022, -0.014);
  vec2 glassShift = uParallax * vec2(-0.052, -0.032);

  float slitEdge = mix(1.04, 0.30, uWindowOpen);
  float glassMask = smoothstep(slitEdge + 0.02, slitEdge - 0.02, uv.y);

  float dropSpeed = mix(0.65, 1.65, tier);
  float dropDensity = mix(0.45, 1.25, tier);

  vec2 pGlass = (uv - 0.5) * aspect + glassShift;
  vec3 r1 = rainDrops(pGlass + vec2(0.0, uTime * 0.035 * dropSpeed), 9.5, uTime * dropSpeed) * dropDensity;
  vec3 r2 = rainDrops(pGlass + vec2(1.7, uTime * 0.065 * dropSpeed), 17.5, uTime * 1.25 * dropSpeed) * dropDensity;

  vec2 refractOffset = (r1.xy + r2.xy * 0.65) * 0.055 * glassMask;
  vec2 sampleUv = clamp(plateUv + bgShift - refractOffset, 0.002, 0.998);

  vec3 sharpCol = uHasRainTex > 0.5 ? texture(uRainTex, sampleUv).rgb : vec3(0.02, 0.03, 0.05);
  float blurRadius = mix(0.008, 0.016, tier) * mix(1.0, 0.25, uWindowOpen) * glassMask * (1.0 - clamp(r1.z * 0.85, 0.0, 0.85));
  vec3 mistyCol = uHasRainTex > 0.5 ? sampleBlur5(uRainTex, sampleUv, blurRadius) : sharpCol;

  float condensation = (fbm(pGlass * 3.4 + vec2(0.0, uTime * 0.015)) * 0.35 + 0.65) * (1.0 - r1.z * 0.68);
  vec3 glassCol = mix(mistyCol, mistyCol * 0.82 + vec3(0.022, 0.032, 0.048), glassMask * condensation * (0.28 + tier * 0.25));
  vec3 col = mix(sharpCol, glassCol, glassMask);

  // 大雨/雷雨冷暗调与闪电暴晒反光
  vec3 stormGrade = mix(vec3(1.04, 1.0, 0.97), vec3(0.84, 0.92, 1.08), tier);
  col *= stormGrade;
  col += vec3(0.62, 0.72, 0.86) * (r1.z * 0.14 + r2.z * 0.08) * glassMask;

  // 闪电瞬间照亮夜空与水珠边缘
  if (uLightning > 0.005) {
    float skyFlash = smoothstep(0.15, 0.95, uv.y) * 0.65 + 0.35;
    col += vec3(0.72, 0.84, 1.05) * uLightning * (0.48 * skyFlash + r1.z * 0.38 * glassMask);
  }

  float sash = exp(-abs(uv.y - slitEdge) * 190.0) * smoothstep(0.02, 0.12, uWindowOpen);
  col += vec3(0.28, 0.32, 0.38) * sash;

  // 雨丝数量与倾斜度随小雨->雷阵雨递进 (8 -> 34 条)
  vec2 pRain = (uv - 0.5) * aspect + bgShift;
  float maxStreaks = mix(8.0, 34.0, tier);
  float slant = mix(0.05, 0.18, tier);
  for (int i = 0; i < 34; i++) {
    float fi = float(i);
    float activeMask = step(fi, maxStreaks);
    float speed = mix(1.0, 2.2, tier) + hash12(vec2(fi, 2.0)) * 0.85;
    float t = fract(uTime * speed + hash12(vec2(fi, 7.0)));
    float rx = (hash12(vec2(fi, 5.0)) - 0.5) * 1.9 - t * slant;
    float ry = 0.68 - t * 1.38;
    vec2 d = pRain - vec2(rx, ry);
    d.x += d.y * slant;
    float streakLen = mix(0.05, 0.12, tier);
    float streak = exp(-abs(d.x) * 430.0) * smoothstep(streakLen, 0.0, abs(d.y));
    col += activeMask * vec3(0.54, 0.65, 0.82) * streak * mix(0.14, 0.52, 1.0 - glassMask * 0.62) * (0.65 + tier * 0.55 + uLightning * 0.9);
  }

  col = applyWardFilament(col, uv, vec3(0.75, 0.55, 0.32));
  col = applyOpticalFinish(col, uv, 0.020);
  fragColor = vec4(col, 1.0);
}
`;

export const WIND_FRAG = `#version 300 es
${COMMON_GLSL}

void main() {
  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  vec2 uv = vUv;
  vec2 plateUv = coverUv(uv, max(0.35, uPhotoAspect));
  float tier = clamp(uSubLevel / 3.0, 0.0, 1.0);

  vec2 bgShift = uParallax * vec2(-0.020, -0.012);
  // 树冠轻微随风摇曳
  float windGust = sin(uTime * (0.7 + tier * 1.2) + plateUv.y * 4.0) * 0.0022 * (0.3 + tier * 1.2) * smoothstep(0.25, 0.9, plateUv.y);
  vec2 sampleUv = clamp(plateUv + bgShift + vec2(windGust, 0.0), 0.002, 0.998);

  vec3 col = uHasWindTex > 0.5 ? texture(uWindTex, sampleUv).rgb : vec3(0.02, 0.03, 0.05);

  // 远方左林小屋孤灯暖光呼吸 (约 plateUv = 0.275, 0.435)
  float cabinDist = length((sampleUv - vec2(0.275, 0.435)) * vec2(1.0, 1.4));
  float cabinPulse = 0.86 + 0.14 * sin(uTime * 2.1);
  col += vec3(1.15, 0.62, 0.18) * exp(-cabinDist * 18.0) * (0.32 + uWardPulse * 0.4) * cabinPulse;

  // 林间流动夜雾
  float mistSpeed = mix(0.03, 0.18, tier);
  float fog = fbm(vec2(plateUv.x * 3.2 - uTime * mistSpeed, plateUv.y * 4.5));
  col = mix(col, col + vec3(0.14, 0.18, 0.25) * fog, 0.18 + tier * 0.26);

  // 暴雪时稍微冷化暗调
  col *= mix(vec3(1.0), vec3(0.88, 0.94, 1.08), smoothstep(0.45, 1.0, tier));

  // 初雪(tier=0.66)与暴雪(tier=1.0)雪花层
  float snowAmt = smoothstep(0.35, 1.0, tier);
  if (snowAmt > 0.01) {
    vec2 pSnow = (uv - 0.5) * aspect + uParallax * vec2(-0.09, -0.06);
    float maxFlakes = mix(8.0, 32.0, snowAmt);
    float windSlant = mix(0.08, 0.48, snowAmt);
    for (int i = 0; i < 32; i++) {
      float fi = float(i);
      float activeMask = step(fi, maxFlakes);
      float spd = mix(0.08, 0.28, snowAmt) + 0.07 * hash12(vec2(fi, 5.0));
      float t = fract(uTime * spd + hash12(vec2(fi, 11.0)));
      float sx = (hash12(vec2(fi, 14.0)) - 0.5) * 1.9 + t * windSlant + sin(uTime * 1.4 + fi) * 0.04;
      sx = fract(sx + 0.9) * 1.8 - 0.9;
      float sy = 0.58 - t * 1.22;
      float r = mix(0.008, 0.022, hash12(vec2(fi, 17.0)));
      col += activeMask * vec3(0.82, 0.88, 0.98) * bokehDisc(pSnow, vec2(sx, sy), r, r * 0.72) * sin(t * 3.14159) * (0.22 + snowAmt * 0.24);
    }
  }

  col = applyWardFilament(col, uv, vec3(0.62, 0.76, 0.95));
  col = applyOpticalFinish(col, uv, 0.021);
  fragColor = vec4(col, 1.0);
}
`;

export const SEA_FRAG = `#version 300 es
${COMMON_GLSL}

void main() {
  vec2 uv = vUv;
  vec2 plateUv = coverUv(uv, max(0.35, uPhotoAspect));
  float tier = clamp(uSubLevel / 3.0, 0.0, 1.0);

  vec2 bgShift = uParallax * vec2(-0.020, -0.012);

  // 海平面 y < 0.48 动态水波起伏折射，随 静港 -> 轻潮 -> 夜涛 -> 狂澜 增强
  float waterMask = smoothstep(0.49, 0.43, plateUv.y);
  float waveAmp = mix(0.0025, 0.013, tier);
  float waveSpeed = mix(0.75, 2.1, tier);
  vec2 waveOffset = vec2(
    sin(plateUv.y * 42.0 - uTime * waveSpeed + fbm(plateUv * 8.0) * 4.0) * waveAmp,
    cos(plateUv.x * 22.0 + uTime * waveSpeed * 0.8) * waveAmp * 0.45
  ) * waterMask;

  vec2 sampleUv = clamp(plateUv + bgShift + waveOffset, 0.002, 0.998);
  vec3 col = uHasSeaTex > 0.5 ? texture(uSeaTex, sampleUv).rgb : vec3(0.01, 0.02, 0.04);

  // 远方灯塔节奏闪烁与水平光晕 (约 plateUv = 0.642, 0.483)
  float beaconDist = length((sampleUv - vec2(0.642, 0.483)) * vec2(1.0, 1.6));
  float sweep = pow(0.5 + 0.5 * sin(uTime * mix(1.1, 2.4, tier)), 4.0);
  col += vec3(1.3, 0.72, 0.25) * exp(-beaconDist * 28.0) * (0.25 + sweep * 0.85);
  col += vec3(0.65, 0.42, 0.20) * exp(-beaconDist * 7.5) * sweep * 0.16;

  // 海面月光碎银微烁
  float shimmer = pow(max(0.0, sin(sampleUv.x * 90.0 + uTime * 1.8) * cos(sampleUv.y * 120.0 - uTime * 2.4)), 6.0);
  float moonPath = exp(-pow((sampleUv.x - 0.56) * 4.2, 2.0)) * waterMask;
  col += vec3(0.65, 0.78, 0.95) * shimmer * moonPath * (0.18 + tier * 0.22);

  // 海雾随夜涛与狂澜变浓
  float seaMist = fbm(vec2(plateUv.x * 2.8 - uTime * (0.04 + tier * 0.10), plateUv.y * 3.5));
  col = mix(col, col + vec3(0.12, 0.16, 0.22) * seaMist, (0.08 + tier * 0.22) * smoothstep(0.1, 0.7, plateUv.y));

  col = applyWardFilament(col, uv, vec3(0.55, 0.72, 0.92));
  col = applyOpticalFinish(col, uv, 0.021);
  fragColor = vec4(col, 1.0);
}
`;

export const PHOTO_FRAG = `#version 300 es
${COMMON_GLSL}

void main() {
  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  vec2 uv = vUv;
  vec2 p = (uv - 0.5) * aspect;
  float texAspect = max(0.35, uPhotoAspect);
  vec2 plateUv = coverUv(uv, texAspect);

  // 有机呼吸感微推镜 (Ken Burns slow breathing drift)
  float breath = 1.0 - 0.022 * (0.5 + 0.5 * sin(uTime * 0.16));
  vec2 drift = vec2(sin(uTime * 0.11) * 0.008, cos(uTime * 0.09) * 0.006);
  vec2 driftUv = (plateUv - 0.5) * breath + 0.5 + drift;

  vec3 baseSample = uHasPhoto > 0.5 ? texture(uPhotoTex, clamp(driftUv, 0.002, 0.998)).rgb : vec3(0.03, 0.03, 0.04);
  float luma = dot(baseSample, vec3(0.299, 0.587, 0.114));
  vec2 depthParallax = uParallax * mix(0.012, 0.042, luma);

  // 声学水波模式 (uClimate == 4) 或点击涟漪时的极轻微光学折射
  vec2 rippleOffset = vec2(0.0);
  if (uClimate == 4) {
    float rDist = length(p * vec2(1.0, 1.35));
    float ring = sin(rDist * 26.0 - uTime * 1.45) * exp(-rDist * 2.4);
    rippleOffset += normalize(p + 0.0001) * ring * 0.0032;
  }
  if (uTouchPulse > 0.005) {
    vec2 td = p - (uTouchPos - 0.5) * aspect;
    float tDist = length(td);
    float wavePos = (1.0 - uTouchPulse) * 0.48;
    float tRing = exp(-pow((tDist - wavePos) * 28.0, 2.0)) * uTouchPulse;
    rippleOffset += normalize(td + 0.0001) * tRing * 0.008;
  }

  vec2 shift = (driftUv - plateUv) + depthParallax * vec2(-1.0, 0.7) + rippleOffset;
  vec2 sampleUv = clamp(plateUv + shift, 0.002, 0.998);
  vec3 currCol = uHasPhoto > 0.5 ? sampleDarkroomAdaptive(uPhotoTex, uv, shift, texAspect) : baseSample;

  // 双纹理平滑光学叠化 (Crossfade + 极克制暗房曝光呼吸)
  vec3 col = currCol;
  if (uHasPrev > 0.5 && uSceneMix < 0.999) {
    vec3 prevCol = sampleDarkroomAdaptive(uPrevTex, uv, shift, texAspect);
    float mixT = smoothstep(0.0, 1.0, uSceneMix);
    float dip = 1.0 - 0.14 * sin(mixT * 3.14159);
    col = mix(prevCol, currCol, mixT) * dip;
  }

  vec3 silverTone = vec3(dot(col, vec3(0.3, 0.59, 0.11))) * vec3(1.06, 0.96, 0.86);
  col = mix(silverTone * 0.42, col, smoothstep(0.0, 1.0, uDevelop));

  float tier = clamp(uSubLevel / 3.0, 0.0, 1.0);

  if (uClimate == 0) {
    // 0: 暖光火星 / 萤火与微弱炉火明灭
    float flicker = 0.96 + 0.04 * sin(uTime * 3.7) * cos(uTime * 2.3);
    col *= mix(1.0, flicker, 0.45 + tier * 0.35);
    for (int i = 0; i < 16; i++) {
      float fi = float(i);
      float t = fract(uTime * (0.10 + 0.08 * hash12(vec2(fi, 2.0))) + hash12(vec2(fi, 9.0)));
      float bx = (hash12(vec2(fi, 4.0)) - 0.5) * 1.55 + sin(uTime * 0.9 + fi) * 0.07;
      float by = -0.52 + t * 1.15;
      float r = 0.014 + 0.028 * hash12(vec2(fi, 13.0));
      col += vec3(1.30, 0.58, 0.16) * bokehDisc(p - uParallax * 0.09, vec2(bx, by), r, r * 0.65) * sin(t * 3.14159) * (0.20 + tier * 0.16);
    }
  } else if (uClimate == 1) {
    // 1: 斜落细雨 + 湿润散景 + 闪电瞬态
    for (int i = 0; i < 26; i++) {
      float fi = float(i);
      float t = fract(uTime * (1.1 + hash12(vec2(fi, 3.0)) * 0.85) + hash12(vec2(fi, 8.0)));
      float rx = (hash12(vec2(fi, 6.0)) - 0.5) * 1.80 - t * 0.12;
      float ry = 0.65 - t * 1.38;
      vec2 d = p - vec2(rx, ry) - uParallax * 0.06;
      d.x += d.y * 0.09;
      float streak = exp(-abs(d.x) * 360.0) * smoothstep(0.085, 0.0, abs(d.y));
      col += vec3(0.58, 0.68, 0.84) * streak * (0.26 + tier * 0.18);
    }
    col += vec3(0.55, 0.68, 0.92) * uLightning * 0.35;
  } else if (uClimate == 2) {
    // 2: 寒夜飞雪与林间微雾
    float mist = fbm(vec2(plateUv.x * 2.4 - uTime * 0.04, plateUv.y * 2.8));
    col += vec3(0.10, 0.14, 0.19) * mist * (0.14 + tier * 0.12);
    for (int i = 0; i < 22; i++) {
      float fi = float(i);
      float t = fract(uTime * (0.07 + 0.06 * hash12(vec2(fi, 5.0))) + hash12(vec2(fi, 11.0)));
      float sx = (hash12(vec2(fi, 14.0)) - 0.5) * 1.70 + sin(uTime * 0.75 + fi * 1.7) * 0.08;
      float sy = 0.58 - t * 1.22;
      float r = 0.008 + 0.020 * hash12(vec2(fi, 17.0));
      col += vec3(0.86, 0.92, 0.99) * bokehDisc(p - uParallax * 0.1, vec2(sx, sy), r, r * 0.7) * sin(t * 3.14159) * (0.20 + tier * 0.14);
    }
  } else if (uClimate == 4) {
    // 4: 声学同心水波涟漪与流动微光 (颂钵 / 手碟 / 溪流 / 深空)
    float rDist = length(p * vec2(1.0, 1.3));
    float ring1 = pow(max(0.0, sin(rDist * 22.0 - uTime * 1.2)), 6.0) * exp(-rDist * 2.2);
    float ring2 = pow(max(0.0, sin(rDist * 34.0 - uTime * 0.85 + 1.5)), 8.0) * exp(-rDist * 2.8);
    vec3 rippleCol = mix(vec3(0.55, 0.72, 0.92), vec3(1.15, 0.78, 0.36), uWarmth);
    col += rippleCol * (ring1 * 0.11 + ring2 * 0.07) * (0.7 + tier * 0.5);
    for (int i = 0; i < 12; i++) {
      float fi = float(i);
      float t = uTime * (0.08 + 0.04 * hash12(vec2(fi, 23.0)));
      vec2 pos = vec2(sin(t + fi * 2.1) * 0.6, cos(t * 0.65 + fi * 1.7) * 0.36);
      float r = 0.015 + 0.028 * hash12(vec2(fi, 31.0));
      col += rippleCol * bokehDisc(p - uParallax * 0.07, pos, r, r * 0.8) * 0.12;
    }
  } else {
    // 3: 体积暖光尘埃与书房/室内静谧光束
    float beam = exp(-pow((uv.x - 0.52 + (1.0 - uv.y) * 0.18) * 2.6, 2.0)) * smoothstep(0.0, 0.85, uv.y);
    col += vec3(1.0, 0.76, 0.44) * beam * 0.055 * uWarmth;
    for (int i = 0; i < 18; i++) {
      float fi = float(i);
      float t = uTime * (0.07 + 0.04 * hash12(vec2(fi, 21.0)));
      vec2 pos = vec2(
        sin(t + fi * 2.3) * 0.62 + (hash12(vec2(fi, 1.0)) - 0.5) * 0.38,
        cos(t * 0.68 + fi * 1.9) * 0.40
      );
      float r = 0.010 + 0.022 * hash12(vec2(fi, 29.0));
      col += vec3(1.0, 0.84, 0.58) * bokehDisc(p - uParallax * 0.08, pos, r, r * 0.78) * 0.15;
    }
  }

  // 交互触控/采耳拖拽光晕脉冲
  if (uTouchPulse > 0.005) {
    vec2 td = p - (uTouchPos - 0.5) * aspect;
    float tDist = length(td);
    float wavePos = (1.0 - uTouchPulse) * 0.42;
    float ring = exp(-pow((tDist - wavePos) * 26.0, 2.0)) * uTouchPulse;
    float halo = exp(-tDist * 7.5) * uTouchPulse * 0.35;
    col += vec3(1.15, 0.78, 0.42) * (ring * 0.24 + halo);
  }

  vec3 tint = mix(vec3(0.92, 0.97, 1.06), vec3(1.06, 0.96, 0.88), uWarmth);
  col *= tint;
  col = applyWardFilament(col, uv, vec3(0.85, 0.65, 0.42));
  col = applyOpticalFinish(col, uv, 0.020);
  fragColor = vec4(col, 1.0);
}
`;
