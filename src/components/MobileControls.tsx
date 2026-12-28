import React, { useRef, useState } from 'react';
import { Crosshair, RotateCw, ArrowUp, Disc } from 'lucide-react';
import { GameEngine } from '../engine/GameEngine';

interface MobileControlsProps {
  engineRef: React.RefObject<GameEngine | null>;
  isAds: boolean;
  isReloading: boolean;
  reloadProgress: number;
}

export const MobileControls: React.FC<MobileControlsProps> = ({
  engineRef,
  isAds,
  isReloading,
  reloadProgress,
}) => {
  // Left Virtual Joystick State
  const joyTouchId = useRef<number | null>(null);
  const joyCenter = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [joyOffset, setJoyOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [joyActive, setJoyActive] = useState(false);

  // Right Screen Aim Drag State
  const aimTouchId = useRef<number | null>(null);
  const lastAimPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const mouseDragging = useRef(false);

  // Shoot Touch State
  const [isShooting, setIsShooting] = useState(false);

  const MAX_JOY_RADIUS = 44;

  // --- Left Joystick Touch Handlers ---
  const handleJoyTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyTouchId.current !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const rect = e.currentTarget.getBoundingClientRect();
    joyTouchId.current = touch.identifier;
    joyCenter.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    setJoyActive(true);
    updateJoystick(touch.clientX, touch.clientY);
  };

  const handleJoyTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === joyTouchId.current) {
        updateJoystick(t.clientX, t.clientY);
        break;
      }
    }
  };

  const handleJoyTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === joyTouchId.current) {
        joyTouchId.current = null;
        setJoyActive(false);
        setJoyOffset({ x: 0, y: 0 });
        engineRef.current?.setTouchMove(0, 0, false);
        break;
      }
    }
  };

  const updateJoystick = (clientX: number, clientY: number) => {
    const dx = clientX - joyCenter.current.x;
    const dy = clientY - joyCenter.current.y;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, MAX_JOY_RADIUS);
    const angle = Math.atan2(dy, dx);
    const ox = Math.cos(angle) * clampedDist;
    const oy = Math.sin(angle) * clampedDist;

    setJoyOffset({ x: ox, y: oy });

    const normX = ox / MAX_JOY_RADIUS;
    const normY = -oy / MAX_JOY_RADIUS; // +1 forward (up)
    const sprint = clampedDist > MAX_JOY_RADIUS * 0.82 && normY > 0.35;
    engineRef.current?.setTouchMove(normX, normY, sprint);
  };

  // --- Right Screen Drag-to-Aim + Desktop Mouse Handlers ---
  const handleAimTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (aimTouchId.current !== null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier !== joyTouchId.current) {
        aimTouchId.current = t.identifier;
        lastAimPos.current = { x: t.clientX, y: t.clientY };
        break;
      }
    }
  };

  const handleAimTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (aimTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === aimTouchId.current) {
        const dx = t.clientX - lastAimPos.current.x;
        const dy = t.clientY - lastAimPos.current.y;
        lastAimPos.current = { x: t.clientX, y: t.clientY };
        engineRef.current?.addAimDelta(dx * 1.45, dy * 1.45);
        break;
      }
    }
  };

  const handleAimTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === aimTouchId.current) {
        aimTouchId.current = null;
        break;
      }
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button === 0) {
      if (document.pointerLockElement) {
        engineRef.current?.setMouseFiring(true);
      } else {
        engineRef.current?.requestDesktopPointerLock();
        mouseDragging.current = true;
        lastAimPos.current = { x: e.clientX, y: e.clientY };
      }
    } else if (e.button === 2) {
      engineRef.current?.setMouseAds(true);
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button === 0) {
      mouseDragging.current = false;
      engineRef.current?.setMouseFiring(false);
    } else if (e.button === 2) {
      engineRef.current?.setMouseAds(false);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (document.pointerLockElement) {
      engineRef.current?.addAimDelta(e.movementX, e.movementY);
    } else if (mouseDragging.current) {
      const dx = e.clientX - lastAimPos.current.x;
      const dy = e.clientY - lastAimPos.current.y;
      lastAimPos.current = { x: e.clientX, y: e.clientY };
      engineRef.current?.addAimDelta(dx * 1.35, dy * 1.35);
    }
  };

  return (
    <div className="absolute inset-0 z-10 select-none touch-none">
      {/* Full-screen Aim Surface (Desktop PointerLock / Drag + Mobile Right-Side Drag) */}
      <div
        className="absolute inset-0"
        onTouchStart={handleAimTouchStart}
        onTouchMove={handleAimTouchMove}
        onTouchEnd={handleAimTouchEnd}
        onTouchCancel={handleAimTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseMove={handleMouseMove}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* Left Virtual Movement Joystick */}
      <div
        onTouchStart={handleJoyTouchStart}
        onTouchMove={handleJoyTouchMove}
        onTouchEnd={handleJoyTouchEnd}
        onTouchCancel={handleJoyTouchEnd}
        className="absolute bottom-6 left-5 sm:bottom-8 sm:left-8 w-28 h-28 rounded-full flex items-center justify-center touch-none"
        style={{
          backgroundColor: joyActive ? 'rgba(14, 20, 29, 0.56)' : 'rgba(14, 20, 29, 0.36)',
          border: '1.5px solid rgba(255, 255, 255, 0.22)',
        }}
        aria-label="Movement Joystick"
      >
        {/* Inner Sprint Threshold Ring */}
        <div
          className="w-20 h-20 rounded-full pointer-events-none"
          style={{ border: '1px dashed rgba(255, 200, 130, 0.25)' }}
        />
        {/* Thumb Nub */}
        <div
          className="absolute w-11 h-11 rounded-full pointer-events-none transition-transform duration-75"
          style={{
            transform: `translate(${joyOffset.x}px, ${joyOffset.y}px)`,
            backgroundColor: joyActive
              ? 'rgba(251, 191, 114, 0.82)'
              : 'rgba(226, 232, 240, 0.55)',
            border: '2px solid rgba(255, 255, 255, 0.85)',
          }}
        />
      </div>

      {/* Right Translucent Tactical Action Cluster */}
      <div className="absolute bottom-6 right-5 sm:bottom-8 sm:right-8 w-44 h-44 pointer-events-none">
        {/* JUMP (Top Right above Shoot) */}
        <button
          type="button"
          onTouchStart={(e) => {
            e.stopPropagation();
            e.preventDefault();
            engineRef.current?.triggerJump();
          }}
          onClick={(e) => {
            e.stopPropagation();
            engineRef.current?.triggerJump();
          }}
          className="pointer-events-auto absolute top-0 right-2 w-12 h-12 rounded-full flex items-center justify-center active:scale-95 transition-transform"
          style={{
            backgroundColor: 'rgba(12, 16, 24, 0.58)',
            border: '1.5px solid rgba(255, 255, 255, 0.24)',
          }}
          aria-label="Jump"
        >
          <ArrowUp className="w-5 h-5 text-slate-100" />
        </button>

        {/* ADS / SCOPE Toggle (Top Left of cluster) */}
        <button
          type="button"
          onTouchStart={(e) => {
            e.stopPropagation();
            e.preventDefault();
            engineRef.current?.toggleTouchAds();
          }}
          onClick={(e) => {
            e.stopPropagation();
            engineRef.current?.toggleTouchAds();
          }}
          className="pointer-events-auto absolute top-3 left-4 w-13 h-13 rounded-full flex items-center justify-center active:scale-95 transition-transform"
          style={{
            backgroundColor: isAds
              ? 'rgba(245, 158, 11, 0.34)'
              : 'rgba(12, 16, 24, 0.58)',
            border: isAds
              ? '1.5px solid rgba(251, 191, 36, 0.9)'
              : '1.5px solid rgba(255, 255, 255, 0.24)',
          }}
          aria-label="Aim Down Sights"
        >
          <Crosshair
            className={`w-5 h-5 ${isAds ? 'text-amber-300' : 'text-slate-100'}`}
          />
        </button>

        {/* RELOAD (Bottom Left of Shoot) */}
        <button
          type="button"
          onTouchStart={(e) => {
            e.stopPropagation();
            e.preventDefault();
            engineRef.current?.triggerReload();
          }}
          onClick={(e) => {
            e.stopPropagation();
            engineRef.current?.triggerReload();
          }}
          className="pointer-events-auto absolute bottom-2 left-1 w-12 h-12 rounded-full flex items-center justify-center active:scale-95 transition-transform"
          style={{
            backgroundColor: isReloading
              ? 'rgba(245, 158, 11, 0.32)'
              : 'rgba(12, 16, 24, 0.58)',
            border: '1.5px solid rgba(255, 255, 255, 0.24)',
          }}
          aria-label="Reload"
        >
          <RotateCw
            className={`w-5 h-5 text-slate-100 ${isReloading ? 'animate-spin' : ''}`}
          />
          {isReloading && (
            <span className="sr-only">Reloading {Math.round(reloadProgress * 100)}%</span>
          )}
        </button>

        {/* SHOOT (Primary Ergonomic Thumb Trigger) */}
        <button
          type="button"
          onTouchStart={(e) => {
            e.stopPropagation();
            e.preventDefault();
            setIsShooting(true);
            engineRef.current?.setTouchFiring(true);
          }}
          onTouchEnd={(e) => {
            e.stopPropagation();
            setIsShooting(false);
            engineRef.current?.setTouchFiring(false);
          }}
          onTouchCancel={(e) => {
            e.stopPropagation();
            setIsShooting(false);
            engineRef.current?.setTouchFiring(false);
          }}
          onMouseDown={(e) => {
            e.stopPropagation();
            setIsShooting(true);
            engineRef.current?.setTouchFiring(true);
          }}
          onMouseUp={(e) => {
            e.stopPropagation();
            setIsShooting(false);
            engineRef.current?.setTouchFiring(false);
          }}
          onMouseLeave={() => {
            if (isShooting) {
              setIsShooting(false);
              engineRef.current?.setTouchFiring(false);
            }
          }}
          className="pointer-events-auto absolute bottom-1 right-1 w-20 h-20 rounded-full flex flex-col items-center justify-center active:scale-95 transition-transform"
          style={{
            backgroundColor: isShooting
              ? 'rgba(239, 68, 68, 0.52)'
              : 'rgba(18, 22, 30, 0.64)',
            border: isShooting
              ? '2px solid rgba(252, 165, 165, 0.95)'
              : '2px solid rgba(251, 191, 114, 0.65)',
          }}
          aria-label="Shoot"
        >
          <Disc
            className={`w-7 h-7 ${isShooting ? 'text-red-200' : 'text-amber-300'}`}
          />
          <span className="text-[9px] font-bold tracking-widest uppercase text-slate-200 mt-0.5">
            FIRE
          </span>
        </button>
      </div>
    </div>
  );
};
