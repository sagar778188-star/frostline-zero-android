import React from 'react';
import { Volume2, VolumeX, Pause, Play, RotateCcw, ShieldAlert, Skull } from 'lucide-react';
import { HudSnapshot } from '../engine/GameEngine';

interface GameHUDProps {
  hud: HudSnapshot;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onToggleMute: () => void;
}

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  onStart,
  onPause,
  onResume,
  onToggleMute,
}) => {
  const healthPct = Math.max(0, Math.min(100, (hud.health / hud.maxHealth) * 100));
  const lowAmmo = hud.ammo <= 8 && !hud.isReloading;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between">
      {/* Screen-edge Damage Vignette Flash */}
      {hud.damageFlash > 0.02 && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 95px rgba(220, 38, 38, ${(hud.damageFlash * 0.72).toFixed(3)})`,
          }}
        />
      )}

      {/* TITLE SCREEN OVERLAY */}
      {hud.phase === 'title' && (
        <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-between px-6 py-10 sm:py-14">
          {/* Top-Right Audio Toggle on Title */}
          <div className="w-full flex justify-end max-w-5xl">
            <button
              type="button"
              onClick={onToggleMute}
              className="w-10 h-10 rounded-full flex items-center justify-center text-slate-100 hover:text-amber-300 transition-colors"
              style={{
                backgroundColor: 'rgba(10, 15, 22, 0.62)',
                border: '1px solid rgba(255, 255, 255, 0.16)',
              }}
              aria-label={hud.muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>

          {/* Center-Top Bespoke SVG Title Lockup over calm sky negative space */}
          <div className="flex flex-col items-center text-center max-w-xl -mt-8">
            <svg
              viewBox="0 0 420 96"
              className="w-72 sm:w-96 h-auto mb-3"
              aria-label="Frostline Zero"
            >
              <g fill="none" stroke="currentColor" strokeWidth="1.5" className="text-amber-300/80">
                <path d="M18 48 H74 M346 48 H402" />
                <polygon points="210,6 220,16 210,26 200,16" className="fill-amber-400/20" />
              </g>
              <text
                x="210"
                y="56"
                textAnchor="middle"
                className="fill-white font-black tracking-[0.2em] uppercase"
                style={{ fontSize: '34px' }}
              >
                FROSTLINE
              </text>
              <text
                x="210"
                y="82"
                textAnchor="middle"
                className="fill-amber-300 font-bold tracking-[0.42em] uppercase"
                style={{ fontSize: '15px' }}
              >
                ZERO // ARENA
              </text>
            </svg>

            <p className="text-xs sm:text-sm text-slate-200/85 tracking-wide max-w-md mb-6">
              Survive encroaching hostile squads through the golden-hour alpine mist as the safe zone closes.
            </p>

            {hud.bestWave > 1 && (
              <div
                className="mb-5 px-4 py-1.5 rounded-md text-xs font-semibold tracking-wider uppercase text-amber-200 tabular-nums"
                style={{
                  backgroundColor: 'rgba(10, 15, 22, 0.65)',
                  border: '1px solid rgba(251, 191, 36, 0.35)',
                }}
              >
                Best Survival Record · Wave {hud.bestWave}
              </div>
            )}

            <button
              type="button"
              onClick={onStart}
              className="px-8 py-3.5 rounded-md font-bold text-sm sm:text-base tracking-[0.18em] uppercase text-slate-950 bg-amber-400 hover:bg-amber-300 active:scale-95 transition-all shadow-lg cursor-pointer"
            >
              Deploy To Arena
            </button>
          </div>

          {/* Single Flat Control Hint Line */}
          <div
            className="px-4 py-2 rounded-md text-[11px] sm:text-xs text-slate-200/90 tracking-wider uppercase text-center"
            style={{
              backgroundColor: 'rgba(10, 15, 22, 0.58)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
            }}
          >
            Left Stick / WASD Move · Drag / Mouse Aim · Scope &amp; Fire · R Reload
          </div>
        </div>
      )}

      {/* ACTIVE PLAYING HUD */}
      {hud.phase === 'playing' && (
        <>
          {/* Top Bar: Minimalist Dark Translucent Telemetry */}
          <div className="flex items-start justify-between px-3 pt-3 sm:px-5 sm:pt-4">
            {/* Top-Left: Wave, Enemies Remaining, Zone */}
            <div
              className="flex items-center gap-3 sm:gap-4 px-3.5 py-2 rounded-md text-xs text-slate-100 tabular-nums"
              style={{
                backgroundColor: 'rgba(10, 15, 22, 0.66)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
              }}
            >
              <div className="flex flex-col">
                <span className="text-[10px] uppercase tracking-widest text-amber-300/85 font-semibold">
                  Wave
                </span>
                <span className="text-sm sm:text-base font-bold leading-tight">{hud.wave}</span>
              </div>

              <div className="w-px h-6 bg-white/15" />

              <div className="flex flex-col">
                <span className="text-[10px] uppercase tracking-widest text-slate-300/75 font-semibold">
                  Hostiles
                </span>
                <span className="text-sm sm:text-base font-bold leading-tight text-red-300">
                  {hud.enemiesAlive}
                </span>
              </div>

              <div className="w-px h-6 bg-white/15" />

              <div className="flex flex-col">
                <span className="text-[10px] uppercase tracking-widest text-slate-300/75 font-semibold">
                  Zone
                </span>
                <span
                  className={`text-sm sm:text-base font-bold leading-tight ${
                    hud.outsideZone ? 'text-red-400' : 'text-sky-200'
                  }`}
                >
                  {hud.zoneRadius}m
                </span>
              </div>
            </div>

            {/* Top-Right: Mute & Pause */}
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleMute}
                className="w-10 h-10 rounded-md flex items-center justify-center text-slate-100 active:scale-95 transition-transform"
                style={{
                  backgroundColor: 'rgba(10, 15, 22, 0.66)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                }}
                aria-label={hud.muted ? 'Unmute Audio' : 'Mute Audio'}
              >
                {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onPause}
                className="w-10 h-10 rounded-md flex items-center justify-center text-slate-100 active:scale-95 transition-transform"
                style={{
                  backgroundColor: 'rgba(10, 15, 22, 0.66)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                }}
                aria-label="Pause Game"
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Center Dynamic Crosshair & Hitmarker */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="relative flex items-center justify-center">
              {/* Outer 4-tick dynamic hipfire crosshair (fades in ADS to reveal scope reticle) */}
              {!hud.isAds && (
                <>
                  <div
                    className="absolute w-0.5 h-2.5 bg-white/85"
                    style={{ transform: `translateY(${-10 - hud.crosshairSpread}px)` }}
                  />
                  <div
                    className="absolute w-0.5 h-2.5 bg-white/85"
                    style={{ transform: `translateY(${10 + hud.crosshairSpread}px)` }}
                  />
                  <div
                    className="absolute h-0.5 w-2.5 bg-white/85"
                    style={{ transform: `translateX(${-10 - hud.crosshairSpread}px)` }}
                  />
                  <div
                    className="absolute h-0.5 w-2.5 bg-white/85"
                    style={{ transform: `translateX(${10 + hud.crosshairSpread}px)` }}
                  />
                  <div className="w-1 h-1 rounded-full bg-amber-300/90" />
                </>
              )}

              {/* Crisp ADS Scope Vignette Crosshair */}
              {hud.isAds && (
                <div className="relative flex items-center justify-center">
                  <div className="w-1.5 h-1.5 rounded-full bg-red-500" />
                  <div className="absolute w-8 h-px bg-red-400/50" />
                  <div className="absolute h-8 w-px bg-red-400/50" />
                </div>
              )}

              {/* Hitmarker X Confirmation */}
              {hud.hitmarkerType !== 'none' && (
                <svg
                  viewBox="0 0 32 32"
                  className={`absolute w-8 h-8 ${
                    hud.hitmarkerType === 'head' ? 'text-red-500 scale-110' : 'text-white'
                  }`}
                >
                  <path
                    d="M5 5 L12 12 M27 5 L20 12 M5 27 L12 20 M27 27 L20 20"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                </svg>
              )}
            </div>
          </div>

          {/* Wave Announcement / Storm Warning Banner */}
          <div className="flex flex-col items-center gap-1.5 pointer-events-none">
            {hud.outsideZone && (
              <div
                className="flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-bold uppercase tracking-wider text-red-200"
                style={{
                  backgroundColor: 'rgba(127, 29, 29, 0.78)',
                  border: '1px solid rgba(248, 113, 113, 0.6)',
                }}
              >
                <ShieldAlert className="w-4 h-4 text-red-300" />
                Outside Safe Zone — Return To Basin
              </div>
            )}

            {hud.waveBanner && (
              <div
                className="px-5 py-2 rounded-md text-xs sm:text-sm font-bold tracking-[0.2em] uppercase text-amber-200"
                style={{
                  backgroundColor: 'rgba(10, 15, 22, 0.72)',
                  border: '1px solid rgba(251, 191, 36, 0.4)',
                }}
              >
                {hud.waveBanner}
              </div>
            )}
          </div>

          {/* Bottom-Center Health & Ammo Cluster (clear of left joystick & right thumb buttons) */}
          <div className="flex justify-center pb-5 sm:pb-7 px-3">
            <div
              className="flex items-center gap-4 px-4 py-2.5 rounded-md tabular-nums"
              style={{
                backgroundColor: 'rgba(10, 15, 22, 0.7)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
              }}
            >
              {/* Health */}
              <div className="flex flex-col min-w-[96px] sm:min-w-[120px]">
                <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider uppercase mb-1">
                  <span className="text-slate-300">HP</span>
                  <span className={healthPct <= 30 ? 'text-red-400' : 'text-emerald-300'}>
                    {hud.health}
                  </span>
                </div>
                <div className="w-full h-2 rounded-sm bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      healthPct <= 30 ? 'bg-red-500' : 'bg-emerald-400'
                    }`}
                    style={{ width: `${healthPct}%` }}
                  />
                </div>
              </div>

              <div className="w-px h-7 bg-white/15" />

              {/* Ammo */}
              <div className="flex flex-col items-end min-w-[78px]">
                <span className="text-[10px] uppercase tracking-widest text-slate-400 font-semibold">
                  {hud.isReloading ? 'Reloading' : '5.56 NATO'}
                </span>
                <div className="flex items-baseline gap-1 leading-none mt-0.5">
                  <span
                    className={`text-lg sm:text-xl font-bold ${
                      lowAmmo ? 'text-amber-400' : 'text-white'
                    }`}
                  >
                    {hud.ammo}
                  </span>
                  <span className="text-xs text-slate-400 font-medium">/ {hud.reserveAmmo}</span>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* PAUSE MODAL */}
      {hud.phase === 'paused' && (
        <div
          className="pointer-events-auto absolute inset-0 flex items-center justify-center p-6"
          style={{ backgroundColor: 'rgba(6, 9, 14, 0.72)' }}
        >
          <div
            className="w-full max-w-xs rounded-lg p-6 flex flex-col items-center text-center"
            style={{
              backgroundColor: 'rgba(13, 18, 26, 0.94)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
            }}
          >
            <h2 className="text-lg font-bold tracking-[0.2em] uppercase text-white mb-1">
              Paused
            </h2>
            <p className="text-xs text-slate-400 mb-6 tabular-nums">
              Wave {hud.wave} · {hud.kills} Eliminations
            </p>
            <div className="w-full flex flex-col gap-3">
              <button
                type="button"
                onClick={onResume}
                className="w-full py-3 rounded-md font-bold text-xs tracking-[0.16em] uppercase bg-amber-400 text-slate-950 hover:bg-amber-300 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" /> Resume
              </button>
              <button
                type="button"
                onClick={onStart}
                className="w-full py-3 rounded-md font-semibold text-xs tracking-[0.16em] uppercase text-slate-200 hover:bg-white/10 flex items-center justify-center gap-2 cursor-pointer"
                style={{ border: '1px solid rgba(255, 255, 255, 0.18)' }}
              >
                <RotateCcw className="w-4 h-4" /> Restart Match
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER MODAL */}
      {hud.phase === 'gameover' && (
        <div
          className="pointer-events-auto absolute inset-0 flex items-center justify-center p-6"
          style={{ backgroundColor: 'rgba(14, 6, 8, 0.78)' }}
        >
          <div
            className="w-full max-w-sm rounded-lg p-7 flex flex-col items-center text-center"
            style={{
              backgroundColor: 'rgba(15, 19, 26, 0.95)',
              border: '1px solid rgba(248, 113, 113, 0.35)',
            }}
          >
            <Skull className="w-9 h-9 text-red-400 mb-2" />
            <h2 className="text-xl font-black tracking-[0.2em] uppercase text-white mb-1">
              KIA In Sector
            </h2>
            <p className="text-xs text-slate-400 mb-5">
              Overwhelmed in the alpine mist.
            </p>

            <div className="w-full grid grid-cols-3 gap-2 mb-6 tabular-nums">
              <div className="p-2.5 rounded bg-white/5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Wave</div>
                <div className="text-lg font-bold text-white">{hud.wave}</div>
              </div>
              <div className="p-2.5 rounded bg-white/5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Kills</div>
                <div className="text-lg font-bold text-amber-300">{hud.kills}</div>
              </div>
              <div className="p-2.5 rounded bg-white/5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Best</div>
                <div className="text-lg font-bold text-emerald-300">W{hud.bestWave}</div>
              </div>
            </div>

            <button
              type="button"
              onClick={onStart}
              className="w-full py-3.5 rounded-md font-bold text-xs tracking-[0.18em] uppercase bg-amber-400 text-slate-950 hover:bg-amber-300 flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" /> Redeploy
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
