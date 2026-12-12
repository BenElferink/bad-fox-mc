// The live 3D badge on a full-screen transparent canvas. The show itself lives in show.ts.
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useState, type RefObject } from 'react';
import type * as THREE from 'three';
import { BadgeShow } from './show';

interface Props {
  /** the element whose box the badge is framed into */
  stage: RefObject<HTMLElement | null>;
  onReady: () => void;
  onAssembled: () => void;
}

function Show({ stage, onReady, onAssembled }: Props) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const [show] = useState(() => new BadgeShow());

  useEffect(() => show.setCallbacks(onReady, onAssembled), [show, onReady, onAssembled]);
  useEffect(() => show.attachEnvironment(gl, scene), [show, gl, scene]);
  useEffect(() => show.trackStage(stage.current), [show, stage]);
  useEffect(() => show.listen(window), [show]);

  useFrame((state, dt) => {
    show.frame({ dt, width: state.size.width, height: state.size.height, dpr: state.viewport.dpr, camera: state.camera as THREE.PerspectiveCamera });
  });

  return (
    <>
      <directionalLight color={0xffffff} intensity={2.2} position={[0.5, 0.7, 1]} />
      <directionalLight color={0xff5fa8} intensity={1.4} position={[-1, 0.6, -0.6]} />
      <directionalLight color={0xffc890} intensity={0.7} position={[0.8, -0.5, 0.6]} />
      <primitive object={show.group} />
    </>
  );
}

export default function BadgeCanvas({ onError, ...props }: Props & { onError: () => void }) {
  return (
    <Canvas
      className="badge-canvas"
      dpr={[1, 2]}
      camera={{ fov: 20, position: [0, 0, 26], near: 1, far: 80 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMappingExposure = 1.05;
        gl.domElement.addEventListener('webglcontextlost', onError, { once: true });
      }}
      style={{ position: 'fixed', inset: 0 }}
    >
      <Show {...props} />
    </Canvas>
  );
}
