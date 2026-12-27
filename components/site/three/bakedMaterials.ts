import * as THREE from "three";
import { NIGHT, PAPER } from "@/lib/palette";

/** Uniforms every material on the desk shares, so one write changes them all. */
export interface DeskUniforms {
  uNight: THREE.IUniform<number>;
  /** How far each key is pushed down, 0–1. */
  uPress: THREE.IUniform<Float32Array>;
}

/**
 * The light was computed once in Blender, by day and by night (tools/puesto-3d), so the surface
 * only mixes two textures. The one thing a bake can't hold is what changes with the point of view:
 * the shine, which the standard material adds from the environment over the baked colour.
 */
export function bakedMaterial(day: THREE.Texture, night: THREE.Texture, uniforms: DeskUniforms, roughness: number, keys?: { travel: number }) {
  const material = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: day, roughness, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uniforms.uNight;
    shader.uniforms.uNightMap = { value: night };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uNight;\nuniform sampler2D uNightMap;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance = mix(texture2D(emissiveMap, vEmissiveMapUv).rgb, texture2D(uNightMap, vEmissiveMapUv).rgb, uNight);")
      // Corners that get no light don't shine either.
      .replace("#include <aomap_fragment>", "reflectedLight.indirectSpecular *= clamp(dot(totalEmissiveRadiance, vec3(0.6)), 0.0, 1.0);");
    if (!keys) return;
    shader.uniforms.uPress = uniforms.uPress;
    shader.uniforms.uTravel = { value: keys.travel };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 uv1;\nuniform float uPress[64];\nuniform float uTravel;")
      // The second UV holds the key's number (see puesto.py).
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.y -= uPress[int(uv1.x * 64.0)] * uTravel;");
  };
  material.customProgramCacheKey = () => (keys ? "baked-keys" : "baked");
  return material;
}

/** The floor is the page itself: by day only the shadows on it, by night the pool of lamp light. */
export function floorMaterial(day: THREE.Texture, night: THREE.Texture, uniforms: DeskUniforms, uShown: THREE.IUniform<number>) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uNight: uniforms.uNight, uShown, uDay: { value: day }, uNightMap: { value: night }, uPaper: { value: new THREE.Color(PAPER) }, uDark: { value: new THREE.Color(NIGHT) } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D uDay, uNightMap;
      uniform vec3 uPaper, uDark;
      uniform float uNight, uShown;
      void main() {
        vec3 colour = mix(uPaper * texture2D(uDay, vUv).rgb, uDark + texture2D(uNightMap, vUv).rgb, uNight);
        gl_FragColor = vec4(colour, uShown * (1.0 - smoothstep(0.22, 0.46, distance(vUv, vec2(0.5)))));
        #include <colorspace_fragment>
      }`,
  });
}

/** The CRT: the 2D canvas glows through a curved glass that flattens as the camera reaches it. */
export function glassMaterial(picture: THREE.Texture, uFlat: THREE.IUniform<number>) {
  const material = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: picture, roughness: 0.16, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFlat = uFlat;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uFlat;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.z *= 1.0 - uFlat;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uFlat;")
      .replace("#include <aomap_fragment>", "reflectedLight.indirectSpecular *= 1.0 - uFlat;");
  };
  return material;
}
