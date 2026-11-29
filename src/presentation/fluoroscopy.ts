import * as THREE from 'three';

const lungNoise = `
  float hash(vec3 cell) {
    cell = fract(cell * vec3(0.1031, 0.11369, 0.13787));
    cell += dot(cell, cell.yzx + 19.19);
    return fract((cell.x + cell.y) * cell.z);
  }

  float softNoise(vec3 point) {
    vec3 cell = floor(point);
    vec3 t = smoothstep(0.0, 1.0, fract(point));
    float nearX = mix(hash(cell), hash(cell + vec3(1, 0, 0)), t.x);
    float nearY = mix(hash(cell + vec3(0, 1, 0)), hash(cell + vec3(1, 1, 0)), t.x);
    float farX = mix(hash(cell + vec3(0, 0, 1)), hash(cell + vec3(1, 0, 1)), t.x);
    float farY = mix(hash(cell + vec3(0, 1, 1)), hash(cell + vec3(1, 1, 1)), t.x);
    return mix(mix(nearX, nearY, t.y), mix(farX, farY, t.y), t.z);
  }
`;

/** Плоская проекция контраста в артериях и мягкие объёмные тени ориентиров. */
export function createFluoroMaterial(
  gray: string,
  opacity: number,
  { artery = false, lungBounds }: { artery?: boolean; lungBounds?: THREE.Box3 } = {},
) {
  return new THREE.ShaderMaterial({
    vertexColors: artery,
    defines: lungBounds ? { FLUORO_LUNG: 1 } : {},
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      tint: { value: new THREE.Color(gray) },
      opacity: { value: opacity },
      ...(artery && { stumpOpacity: { value: -1 } }),
      ...(lungBounds && {
        lungMin: { value: lungBounds.min },
        lungSize: { value: lungBounds.getSize(new THREE.Vector3()).max(new THREE.Vector3(0.001, 0.001, 0.001)) },
      }),
    },
    vertexShader: `
      varying vec3 surfaceNormal;
      varying vec3 toCamera;
      #ifdef USE_COLOR_ALPHA
        attribute float contrastDistance;
        attribute float stumpDistance;
        varying float stumpProgress;
        varying vec4 vessel;
      #endif
      #ifdef FLUORO_LUNG
        uniform vec3 lungMin;
        uniform vec3 lungSize;
        varying float lungTransmission;
        varying vec3 lungPosition;
        ${lungNoise}
      #endif
      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        surfaceNormal = normalize(normalMatrix * normal);
        toCamera = -viewPosition.xyz;
        #ifdef USE_COLOR_ALPHA
          // Медленные изменения привязаны к координатам дерева и сохраняются при повороте.
          float phase = dot(position, vec3(58.0, 72.0, -66.0));
          float density = 0.96 - 0.28 * contrastDistance + 0.10 * sin(phase);
          vessel = vec4(color.rgb, color.a * clamp(density, 0.60, 1.0));
          stumpProgress = stumpDistance;
        #endif
        #ifdef FLUORO_LUNG
          // Перепады оттенка вращаются вместе с лёгкими.
          vec3 p = (position - lungMin) / lungSize;
          lungPosition = p;
          float centralShadow = 1.0 - smoothstep(0.08, 0.85, length((p.xy - vec2(0.5, 0.47)) * vec2(3.8, 2.8)));
          float broad = softNoise(p * vec3(7.0, 5.0, 4.0) + vec3(11.0));
          float fine = softNoise(p * vec3(23.0, 17.0, 11.0) + vec3(29.0));
          lungTransmission = 0.82 - 0.31 * centralShadow + 0.46 * (broad - 0.5) + 0.16 * (fine - 0.5);
        #endif
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 tint;
      uniform float opacity;
      varying vec3 surfaceNormal;
      varying vec3 toCamera;
      #ifdef USE_COLOR_ALPHA
        varying vec4 vessel;
        varying float stumpProgress;
        uniform float stumpOpacity;
      #endif
      #ifdef FLUORO_LUNG
        varying float lungTransmission;
        varying vec3 lungPosition;
        ${lungNoise}

        float filteredNoise(vec3 p) {
          float pixelWidth = length(fwidth(p));
          return (softNoise(p) - 0.5) * (1.0 - smoothstep(0.4, 1.25, pixelWidth));
        }
      #endif
      void main() {
        #ifdef USE_COLOR_ALPHA
          float gray = dot(vessel.rgb, vec3(0.2126, 0.7152, 0.0722));
          gl_FragColor = vec4(vec3(gray), vessel.a);
          if (stumpOpacity >= 0.0) {
            // У краёв просвета контраст заканчивается чуть раньше, чем по центру.
            float facing = abs(dot(normalize(surfaceNormal), normalize(toCamera)));
            float roundedEnd = stumpProgress + 0.18 * (1.0 - facing);
            float edgeWidth = clamp(fwidth(roundedEnd) * 0.65, 0.015, 0.12);
            float stump = 1.0 - smoothstep(1.0 - edgeWidth, 1.0 + edgeWidth, roundedEnd);
            vec4 contrast = vec4(vec3(stumpOpacity > 0.5 ? 0.012 : 0.35), stumpOpacity);
            gl_FragColor = mix(gl_FragColor, contrast, stump);
          }
        #else
          float facing = abs(dot(normalize(surfaceNormal), normalize(toCamera)));
          float thickness = smoothstep(0.0, 0.88, facing);
          #ifdef FLUORO_LUNG
            // Зернистость рассчитывается на пиксель и смягчается при уменьшении проекции.
            float mottling = filteredNoise(lungPosition * vec3(30.0, 23.0, 12.0) + vec3(41.0));
            float grain = filteredNoise(lungPosition * vec3(66.0, 50.0, 26.0) + vec3(53.0));
            float texture = 0.40 * mottling + 0.24 * grain;
            float transmission = mix(0.28, 1.0, thickness) * clamp(lungTransmission + 0.58 * texture, 0.0, 1.0);
            vec3 lungTint = tint * (1.0 + 1.6 * min(texture, 0.0));
            gl_FragColor = vec4(lungTint, opacity * transmission);
          #else
            gl_FragColor = vec4(tint, opacity * mix(0.12, 1.0, thickness));
          #endif
        #endif
        #include <colorspace_fragment>
      }
    `,
  });
}
