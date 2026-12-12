// The lab's 3D line-up: each fox composed live from its traits. Drag to turn them, click one for its traits.
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FOX_H, disposeFox, skinColorOf, type Fox } from '../fox/compose';
import { pose } from '../fox/pose';
import type { Library } from './library';

const GAP = 1.05;

interface Props {
  library: Library;
  ids: number[];
  lod: boolean;
  selected: number | null;
  onSelect: (id: number | null) => void;
  onLoaded: (state: { loaded: number; failed: number[] }) => void;
}

function Environment() {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const { gl, scene } = get();
    // glossy lenses and metal show their colour only by reflection (docs/traits.md)
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    scene.environment = env;
    scene.environmentIntensity = 0.8;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [get]);
  return null;
}

/** Keeps the whole line-up in frame at any aspect ratio. */
function Framing({ count }: { count: number }) {
  const camera = useThree((s) => s.camera as THREE.PerspectiveCamera);
  const size = useThree((s) => s.size);
  useEffect(() => {
    const width = Math.max(3, count) * GAP + 0.4;
    const height = FOX_H + 0.6;
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * (size.width / size.height));
    const dist = Math.max(height / 2 / Math.tan(vfov / 2), width / 2 / Math.tan(hfov / 2)) + 1;
    camera.position.set(0, FOX_H * 0.55, dist);
    camera.lookAt(0, FOX_H * 0.5, 0);
    camera.updateProjectionMatrix();
  }, [camera, size, count]);
  return null;
}

function Slot({ library, id, x, lod, turn, selected, onSelect, onDone }: {
  library: Library; id: number; x: number; lod: boolean; turn: { current: number }; selected: boolean;
  onSelect: Props['onSelect']; onDone: (id: number, ok: boolean) => void;
}) {
  const [fox, setFox] = useState<Fox | null>(null);
  const holder = useRef<THREE.Group>(null);
  const color = useMemo(() => skinColorOf(library.manifest, library.composer.traitsOf(id)), [library, id]);

  useEffect(() => {
    let live = true;
    let made: Fox | null = null;
    library.composer.compose(id, { lod }).then(
      (f) => {
        if (!live) return disposeFox(f);
        made = f;
        pose(f);
        setFox(f);
        onDone(id, true);
      },
      () => { if (live) onDone(id, false); },
    );
    return () => {
      live = false;
      if (made) disposeFox(made);
      setFox(null); // show the placeholder, not an empty slot, while the next one composes
    };
  }, [library, id, lod, onDone]);

  useFrame(() => {
    if (holder.current) holder.current.rotation.y = turn.current;
  });

  const click = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return; // a drag, not a click
    e.stopPropagation();
    onSelect(selected ? null : id);
  };

  return (
    <group position={[x, 0, 0]}>
      <group ref={holder} onClick={click}>
        {fox ? (
          <primitive object={fox} />
        ) : (
          <mesh position={[0, FOX_H / 2, 0]}>
            <capsuleGeometry args={[0.22, FOX_H - 0.44, 6, 16]} />
            <meshStandardMaterial color={color} roughness={0.8} transparent opacity={0.45} />
          </mesh>
        )}
      </group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.002, 0]}>
        <ringGeometry args={[0.42, 0.47, 48]} />
        <meshBasicMaterial color={selected ? '#f2672a' : '#3a2f2a'} />
      </mesh>
    </group>
  );
}

function Lineup({ library, ids, lod, selected, onSelect, onLoaded }: Props) {
  const turn = useRef(0);
  const drag = useRef<{ x: number; t: number } | null>(null);
  const gl = useThree((s) => s.gl);
  // composed (true) or failed (false), per fox and part set; a fox that stays on screen keeps its entry
  const [status, setStatus] = useState<Record<string, boolean>>({});
  const onDone = useCallback((id: number, ok: boolean) => setStatus((s) => ({ ...s, [`${id}-${lod}`]: ok })), [lod]);

  useEffect(() => {
    const of = (id: number) => status[`${id}-${lod}`];
    onLoaded({ loaded: ids.filter((id) => of(id) === true).length, failed: ids.filter((id) => of(id) === false) });
  }, [ids, lod, status, onLoaded]);

  useEffect(() => {
    const el = gl.domElement;
    const down = (e: PointerEvent) => { drag.current = { x: e.clientX, t: turn.current }; };
    const move = (e: PointerEvent) => { if (drag.current) turn.current = drag.current.t + (e.clientX - drag.current.x) * 0.01; };
    const up = () => { drag.current = null; };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [gl]);

  const x0 = -((ids.length - 1) * GAP) / 2;
  return (
    <>
      <Framing count={ids.length} />
      {ids.map((id, i) => (
        <Slot key={`${id}-${lod}`} library={library} id={id} x={x0 + i * GAP} lod={lod} turn={turn} selected={selected === id} onSelect={onSelect} onDone={onDone} />
      ))}
      <mesh rotation-x={-Math.PI / 2} receiveShadow onClick={() => onSelect(null)}>
        <circleGeometry args={[Math.max(3, ids.length * GAP * 0.7), 64]} />
        <meshLambertMaterial color="#0b090c" />
      </mesh>
    </>
  );
}

export default function FoxStage(props: Props) {
  return (
    <Canvas
      className="lab-canvas"
      shadows
      dpr={[1, 2]}
      camera={{ fov: 30, near: 0.1, far: 100 }}
      gl={{ antialias: true, alpha: true }}
      onPointerMissed={() => props.onSelect(null)}
    >
      <Environment />
      <hemisphereLight args={['#ffe9d6', '#1a1014', 0.6]} />
      <directionalLight position={[2, 4, 3]} intensity={2} castShadow shadow-mapSize={[2048, 2048]} />
      <directionalLight position={[-3, 2, -2]} intensity={1} color="#ff8f5f" />
      <Lineup {...props} />
    </Canvas>
  );
}
