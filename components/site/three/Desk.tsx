"use client";

import { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Environment, Lightformer, useGLTF, useTexture } from "@react-three/drei";
import * as THREE from "three";
import { keyFor, type DeskRig } from "@/lib/desk";
import { bakedMaterial, floorMaterial, glassMaterial, type DeskUniforms } from "./bakedMaterials";
import DeskScreen, { GLASS, type Box } from "./DeskScreen";

const MODEL = "/3d/puesto.glb";
const LIGHT = ["equipo-dia", "equipo-noche", "mesa-dia", "mesa-noche", "suelo-dia", "suelo-noche"].map((name) => `/3d/${name}.webp`);

/** The framing of the desk inside the hero's art box (whose proportion is set in globals.css). */
const VIEW = { position: new THREE.Vector3(-7, 6.2, 14), target: new THREE.Vector3(0.02, 2.18, 0.2), fov: 24 };
/** Where the glass sits in the model, facing +z. */
const SCREEN_AT = new THREE.Vector3(0, 2.02, 0.98);
const INSIDE_FOV = 32;
/** Share of the glass that fills the page once inside, so its rim stays out of sight. */
const INSIDE_FIT = 0.93;
const NEAR = 0.1;
const FAR = 60;

/** How far (radians) the pointer turns the desk, and how far a drag can. */
const LEAN = { x: 0.09, y: 0.045 };
const DRAG = { perPixel: 0.0045, max: 1.1 };
const KEY_TRAVEL = 0.05;
const KEY_HOLD = 90;

const UP = new THREE.Vector3(0, 1, 0);

interface DeskProps {
  rig: DeskRig;
  screen: DeskScreen;
  /** The box in the page that the desk must fill. */
  art: React.RefObject<HTMLElement | null>;
  onReady: () => void;
  onKey: (key: string) => void;
  onLight: () => void;
  onScreen: () => void;
}

/** Distance from the glass at which it covers a page of this proportion. */
function insideDistance(aspect: number) {
  const visible = Math.min(GLASS.height, GLASS.width / aspect) * INSIDE_FIT;
  return visible / 2 / Math.tan(THREE.MathUtils.degToRad(INSIDE_FOV) / 2);
}

/** Where a box of the page (in px, on a page of `width` × `height`) falls on the glass once inside. */
export function pageToGlass(box: DOMRect, width: number, height: number): Box {
  const perPixel = (Math.min(GLASS.height, (GLASS.width * height) / width) * INSIDE_FIT) / height;
  return {
    x: 0.5 + ((box.x - width / 2) * perPixel) / GLASS.width,
    y: 0.5 + ((box.y - height / 2) * perPixel) / GLASS.height,
    width: (box.width * perPixel) / GLASS.width,
    height: (box.height * perPixel) / GLASS.height,
  };
}

/**
 * One camera with two framings: the desk inside the art box and the page inside the monitor. Both
 * are off-axis windows of the full-page canvas, so going from one to the other is a single blend.
 */
function CameraRig({ rig, art }: Pick<DeskProps, "rig" | "art">) {
  const { camera, gl, size, invalidate } = useThree();
  const lean = useRef({ x: 0, y: 0, toX: 0, toY: 0 });
  const box = useRef({ x: 0, y: 0, height: 1 });

  useEffect(() => {
    const el = art.current;
    if (!el) return;
    const measure = () => {
      const a = el.getBoundingClientRect();
      const c = gl.domElement.getBoundingClientRect();
      if (!a.height) return;
      box.current = { x: a.x - c.x + a.width / 2, y: a.y - c.y + a.height / 2, height: a.height };
      invalidate();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(gl.domElement);
    return () => observer.disconnect();
  }, [art, gl, invalidate]);

  // The desk leans with the pointer, and turns when it is dragged sideways.
  useEffect(() => {
    let from: { x: number; turned: number } | null = null;
    let turned = 0;
    let hover = { x: 0, y: 0 };
    const aim = () => {
      lean.current.toX = hover.x * LEAN.x + turned;
      lean.current.toY = hover.y * LEAN.y;
      invalidate();
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "mouse") hover = { x: (e.clientX / window.innerWidth - 0.5) * -2, y: (e.clientY / window.innerHeight - 0.5) * 2 };
      if (from) turned = THREE.MathUtils.clamp(from.turned - (e.clientX - from.x) * DRAG.perPixel, -DRAG.max, DRAG.max);
      aim();
    };
    const onDown = (e: PointerEvent) => (from = { x: e.clientX, turned });
    const onUp = () => {
      if (!from) return;
      from = null;
      turned = 0;
      aim();
    };
    const canvas = gl.domElement;
    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [gl, invalidate]);

  const scratch = useMemo(() => ({ out: new THREE.Vector3(), inside: new THREE.Vector3(), look: new THREE.Matrix4(), q: new THREE.Quaternion() }), []);

  useFrame((_, delta) => {
    const l = lean.current;
    const dt = Math.min(delta, 1 / 30);
    l.x = THREE.MathUtils.damp(l.x, l.toX, 5, dt);
    l.y = THREE.MathUtils.damp(l.y, l.toY, 5, dt);
    if (Math.abs(l.x - l.toX) + Math.abs(l.y - l.toY) > 0.0005) invalidate();

    const { zoom, arrival } = rig;
    const { out, inside, look, q } = scratch;
    // Around the desk: the pointer's lean, plus the turn it arrives from.
    out.copy(VIEW.position).sub(VIEW.target);
    out.applyAxisAngle(UP, l.x - (1 - arrival) * 0.7);
    out.y += l.y * out.length();
    out.multiplyScalar(1 + (1 - arrival) * 0.12).add(VIEW.target);
    look.lookAt(out, VIEW.target, UP);
    q.setFromRotationMatrix(look);

    inside.copy(SCREEN_AT);
    inside.z += insideDistance(size.width / size.height);
    camera.position.lerpVectors(out, inside, zoom);
    camera.quaternion.copy(q).slerp(scratch.q.identity(), zoom);

    // Off-axis projection: `perPixel` is the size of a page pixel on the near plane.
    const b = box.current;
    const deskPixel = (2 * NEAR * Math.tan(THREE.MathUtils.degToRad(VIEW.fov) / 2)) / b.height;
    const insidePixel = (2 * NEAR * Math.tan(THREE.MathUtils.degToRad(INSIDE_FOV) / 2)) / size.height;
    // Sizes blend by ratio, so the approach keeps an even pace.
    const perPixel = deskPixel * Math.pow(insidePixel / deskPixel, zoom);
    const cx = THREE.MathUtils.lerp(b.x, size.width / 2, zoom);
    const cy = THREE.MathUtils.lerp(b.y, size.height / 2, zoom);
    camera.projectionMatrix.makePerspective(-cx * perPixel, (size.width - cx) * perPixel, cy * perPixel, -(size.height - cy) * perPixel, NEAR, FAR);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  });

  return null;
}

/** A box nobody sees that makes part of the scene clickable. */
function Hit({ at, size, onPress }: { at: [number, number, number]; size: [number, number, number]; onPress: () => void }) {
  const gl = useThree((state) => state.gl);
  const cursor = (value: string) => (gl.domElement.style.cursor = value);
  return (
    <mesh
      visible={false}
      position={at}
      onClick={(e) => {
        e.stopPropagation();
        // A drag that ends here isn't a click.
        if (e.delta < 6) onPress();
      }}
      onPointerOver={() => cursor("pointer")}
      onPointerOut={() => cursor("")}
    >
      <boxGeometry args={size} />
    </mesh>
  );
}

function Model({ rig, screen, onReady, onKey, onLight, onScreen }: Omit<DeskProps, "art">) {
  const { nodes } = useGLTF(MODEL, false, true) as unknown as { nodes: Record<string, THREE.Mesh> };
  const light = useTexture(LIGHT);
  const { gl, scene, camera, invalidate } = useThree();

  const uniforms = useMemo<DeskUniforms>(() => ({ uNight: { value: 0 }, uPress: { value: new Float32Array(64) } }), []);
  const uFlat = useMemo(() => ({ value: 0 }), []);
  /** The floor goes before the page changes colour under it (Hero.dive and Hero.surface). */
  const uFloor = useMemo(() => ({ value: 1 }), []);

  const picture = useMemo(() => {
    const texture = new THREE.CanvasTexture(screen.canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }, [screen]);

  const materials = useMemo(() => {
    light.forEach((texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
    });
    const [computerDay, computerNight, deskDay, deskNight, floorDay, floorNight] = light;
    return {
      computer: bakedMaterial(computerDay, computerNight, uniforms, 0.42),
      // Compressing the model rescales its nodes, so the travel is converted to the key mesh's own units.
      keys: bakedMaterial(computerDay, computerNight, uniforms, 0.5, { travel: KEY_TRAVEL / nodes.teclas.scale.y }),
      desk: bakedMaterial(deskDay, deskNight, uniforms, 0.4),
      floor: floorMaterial(floorDay, floorNight, uniforms, uFloor),
      glass: glassMaterial(picture, uFlat),
    };
  }, [light, nodes, picture, uFlat, uFloor, uniforms]);

  const glass = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(GLASS.width, GLASS.height, 32, 24);
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.09 * (1 - (p.getX(i) / (GLASS.width / 2)) ** 2) * (1 - (p.getY(i) / (GLASS.height / 2)) ** 2));
    geometry.computeVertexNormals();
    return geometry;
  }, []);

  useEffect(
    () => () => {
      Object.values(materials).forEach((material) => material.dispose());
      picture.dispose();
      glass.dispose();
    },
    [glass, materials, picture]
  );

  // Keys: where each one is going; the frame loop takes them there.
  const pressed = useRef(new Set<number>());
  useEffect(() => {
    const timers = new Set<number>();
    rig.press = (key) => {
      if (key < 0) return;
      pressed.current.add(key);
      invalidate();
      const timer = window.setTimeout(() => {
        pressed.current.delete(key);
        timers.delete(timer);
        invalidate();
      }, KEY_HOLD);
      timers.add(timer);
    };
    rig.invalidate = () => invalidate();
    rig.repaint = () => {
      picture.needsUpdate = true;
      invalidate();
    };
    rig.repaint();
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      rig.press = () => {};
      rig.invalidate = () => {};
      rig.repaint = () => {};
    };
  }, [invalidate, picture, rig]);

  // Shaders and textures reach the GPU before the scene is shown, so its first frame doesn't stall.
  useEffect(() => {
    let live = true;
    light.forEach((texture) => gl.initTexture(texture));
    gl.compileAsync(scene, camera).then(() => {
      if (!live) return;
      invalidate();
      requestAnimationFrame(() => live && onReady());
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per loaded model
  }, [materials]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 1 / 30);
    uniforms.uNight.value = rig.night;
    uFlat.value = THREE.MathUtils.smoothstep(rig.zoom, 0.3, 1);
    uFloor.value = 1 - THREE.MathUtils.smoothstep(rig.zoom, 0.02, 0.35);
    state.scene.environmentIntensity = THREE.MathUtils.lerp(0.75, 0.3, rig.night);
    const down = uniforms.uPress.value;
    let moving = false;
    for (let i = 0; i < down.length; i++) {
      const to = pressed.current.has(i) ? 1 : 0;
      if (down[i] === to) continue;
      down[i] = Math.abs(down[i] - to) < 0.01 ? to : THREE.MathUtils.damp(down[i], to, 32, dt);
      moving = true;
    }
    if (moving) invalidate();
  });

  const onKeyDown = (e: ThreeEvent<PointerEvent>) => {
    const uv1 = e.object instanceof THREE.Mesh ? e.object.geometry.attributes.uv1 : null;
    if (!uv1 || !e.face) return;
    e.stopPropagation();
    const index = Math.floor(uv1.getX(e.face.a) * 64);
    rig.press(index);
    const key = keyFor(index);
    if (key) onKey(key);
  };

  const part = (name: string, material: THREE.Material) => {
    const { geometry, position, quaternion, scale } = nodes[name];
    return { geometry, position, quaternion, scale, material };
  };

  return (
    <>
      <mesh {...part("suelo", materials.floor)} renderOrder={-1} />
      <mesh {...part("equipo", materials.computer)} />
      <mesh {...part("mesa", materials.desk)} />
      <mesh {...part("boton", materials.desk)} />
      <mesh {...part("teclas", materials.keys)} onPointerDown={onKeyDown} />
      <mesh geometry={glass} material={materials.glass} position={SCREEN_AT} />
      <Hit at={[0, 2.02, 1.05]} size={[2.2, 1.66, 0.1]} onPress={onScreen} />
      <Hit at={[2.84, 2.3, 0.9]} size={[0.42, 0.42, 0.2]} onPress={onLight} />
      <Hit at={[-1.8, 4.1, 0.1]} size={[1.5, 1.4, 1.5]} onPress={onLight} />
    </>
  );
}

/**
 * The hero's desk. It draws on demand: a frame is rendered when the pointer, a key, the terminal or
 * a transition changes something, and never while the visitor is elsewhere.
 */
export default function Desk(props: DeskProps) {
  return (
    <Canvas
      flat
      frameloop="demand"
      dpr={[1, 1.5]}
      camera={{ manual: true, near: NEAR, far: FAR, position: VIEW.position.toArray() }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      aria-hidden="true"
    >
      <CameraRig rig={props.rig} art={props.art} />
      <Suspense fallback={null}>
        <Model {...props} />
      </Suspense>
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={2.4} position={[-5, 5, 4]} scale={[4, 3, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1} position={[6, 2, 3]} scale={[2, 5, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={0.8} position={[0, 6, -4]} scale={[8, 2, 1]} target={[0, 0, 0]} />
      </Environment>
    </Canvas>
  );
}
