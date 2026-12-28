/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { GameHUD } from './components/GameHUD';
import { MobileControls } from './components/MobileControls';
import { GameEngine, HudSnapshot } from './engine/GameEngine';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  health: 100,
  maxHealth: 100,
  ammo: 30,
  magSize: 30,
  reserveAmmo: 120,
  isReloading: false,
  reloadProgress: 0,
  isAds: false,
  wave: 1,
  enemiesAlive: 0,
  kills: 0,
  bestWave: 1,
  zoneRadius: 66,
  outsideZone: false,
  hitmarkerType: 'none',
  damageFlash: 0,
  waveBanner: null,
  muted: false,
  crosshairSpread: 10,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new GameEngine(mount, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    return () => {
      engineRef.current = null;
      engine.dispose();
    };
  }, []);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#0b0f16]">
      {/* Isolated WebGL Canvas Mount — React state updates never tear down or recreate the canvas */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* Multi-touch Mobile Controls & Desktop Aim Surface */}
      {hud.phase === 'playing' && (
        <MobileControls
          engineRef={engineRef}
          isAds={hud.isAds}
          isReloading={hud.isReloading}
          reloadProgress={hud.reloadProgress}
        />
      )}

      {/* Minimalist Dark Translucent HUD & Game Shell Screens */}
      <GameHUD
        hud={hud}
        onStart={() => engineRef.current?.startGame()}
        onPause={() => engineRef.current?.pauseGame()}
        onResume={() => engineRef.current?.resumeGame()}
        onToggleMute={() => engineRef.current?.toggleMute()}
      />
    </main>
  );
}
