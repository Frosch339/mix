// Neues 2D/Neon-Zeitstrahl-Spielfeld (kompatibel zu allen bisherigen Board-Aufrufen)
let currentAnimFrameId = null;
let currentResizeHandler = null;
let currentArenaObserver = null;

window.init3DBoard = function (container) {
  if (!container) return;

  if (container._boardInstance && container._boardInstance.isConnected()) {
    container._boardInstance.resize();
    return;
  }

  if (currentAnimFrameId !== null) {
    cancelAnimationFrame(currentAnimFrameId);
    currentAnimFrameId = null;
  }
  if (currentResizeHandler) {
    window.removeEventListener("resize", currentResizeHandler);
  document.removeEventListener("fullscreenchange", currentResizeHandler);
  document.removeEventListener("webkitfullscreenchange", currentResizeHandler);
    currentResizeHandler = null;
  }

  if (currentArenaObserver) { currentArenaObserver.disconnect(); currentArenaObserver = null; }
  container.classList.add("copper", "decorated");
  let previousWidth = 0, previousHeight = 0;
  function fitArenaFrame() {
    if (!container.isConnected) return false;
    const w=container.clientWidth, h=container.clientHeight;
    if (!w || !h) return false;
    // F11, Vollbild-Button und Fensterwechsel ändern die nutzbare Fläche.
    const arenaAspect=w/h;
    // A compact room is needed on 4:3 / 3:2 surfaces. An iPad can initially
    // report a wider browser viewport because its browser controls occupy height.
    // Include the device's panel ratio so this mode stays stable in fullscreen.
    const screenWidth=Number(window.screen?.width)||0;
    const screenHeight=Number(window.screen?.height)||0;
    const screenAspect=Math.min(screenWidth,screenHeight)>0
      ? Math.max(screenWidth,screenHeight)/Math.min(screenWidth,screenHeight) : Infinity;
    const compactTouchPanel=Number(navigator.maxTouchPoints)>1 && screenAspect<=1.68;
    container.dataset.arenaLayout = arenaAspect>=1 &&
      (arenaAspect<=1.68 || (compactTouchPanel && arenaAspect<=1.90))
      ? "compact" : "wide";
    const changed = w !== previousWidth || h !== previousHeight;
    if (!changed) return false;
    previousWidth = w;
    previousHeight = h;
    const heightCss = h+"px";
    container.dataset.arenaAspect=String(arenaAspect);
    container.style.setProperty("--arena-h",heightCss);
    return changed;
  }
  fitArenaFrame();

  container.innerHTML = "";

  // Styles einmalig einfügen
  if (!document.getElementById("neon-timeline-board-styles")) {
    const style = document.createElement("style");
    style.id = "neon-timeline-board-styles";
    style.textContent = `
      .ntb-root {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 18px 24px 22px;
        box-sizing: border-box;
        font-family: 'Segoe UI', Roboto, Arial, sans-serif;
        color: #f8fafc;
        background:
          radial-gradient(circle at 50% 45%, rgba(16, 185, 129, 0.16) 0%, rgba(6, 11, 24, 0.92) 58%, #040812 100%);
        user-select: none;
      }
      .ntb-bg-wave {
        position: absolute;
        inset: 0;
        pointer-events: none;
        background:
          radial-gradient(ellipse 75% 28% at 20% 52%, rgba(52, 211, 153, 0.13), transparent 70%),
          radial-gradient(ellipse 75% 28% at 80% 48%, rgba(34, 211, 238, 0.12), transparent 70%);
        z-index: 0;
      }
      .ntb-top-bar {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        width: 100%;
      }
      .ntb-badge-box {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 18px;
        border-radius: 16px;
        background: rgba(15, 23, 42, 0.78);
        border: 1px solid rgba(148, 163, 184, 0.25);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
        flex-shrink: 0;
      }
      .ntb-badge-icon {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 18px;
        background: rgba(74, 222, 128, 0.16);
        color: #4ade80;
      }
      .ntb-badge-label {
        font-size: 12px;
        color: #94a3b8;
        line-height: 1.1;
      }
      .ntb-badge-value {
        font-size: 20px;
        font-weight: 800;
        color: #ffffff;
        line-height: 1.2;
      }
      .ntb-players-strip {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        flex: 1;
        flex-wrap: wrap;
      }
      .ntb-player-pill {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 14px;
        border-radius: 16px;
        background: rgba(15, 23, 42, 0.72);
        border: 1.5px solid rgba(148, 163, 184, 0.22);
        transition: all 0.28s ease;
        min-width: 155px;
      }
      .ntb-player-pill.active {
        background: rgba(20, 48, 38, 0.88);
        border-color: #4ade80;
        box-shadow: 0 0 22px rgba(74, 222, 128, 0.42);
        transform: translateY(-2px);
      }
      .ntb-avatar {
        width: 38px;
        height: 38px;
        border-radius: 11px;
        background: linear-gradient(135deg, #1e293b, #334155);
        border: 1.5px solid rgba(255, 255, 255, 0.2);
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 800;
        font-size: 15px;
        color: #e2e8f0;
        overflow: hidden;
        flex-shrink: 0;
      }
      .ntb-avatar img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .ntb-player-info {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .ntb-player-head {
        display: flex;
        align-items: baseline;
        gap: 8px;
      }
      .ntb-player-name {
        font-size: 14px;
        font-weight: 700;
        color: #ffffff;
      }
      .ntb-player-pts {
        font-size: 12px;
        color: #94a3b8;
        font-weight: 600;
      }
      .ntb-mini-slots {
        display: flex;
        gap: 4px;
      }
      .ntb-mini-slot {
        width: 12px;
        height: 14px;
        border-radius: 3px;
        border: 1px solid rgba(148, 163, 184, 0.35);
        background: rgba(15, 23, 42, 0.5);
      }
      .ntb-mini-slot.filled {
        background: linear-gradient(135deg, #4ade80, #22d3ee);
        border-color: #86efac;
      }

      /* Mitte: Equalizer links + verdeckte Karte + Equalizer rechts */
      .ntb-center-stage {
        position: relative;
        z-index: 2;
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 28px;
        min-height: 0;
        padding: 8px 0;
      }
      .ntb-eq-side {
        display: flex;
        align-items: center;
        gap: 6px;
        height: 170px;
      }
      .ntb-eq-bar {
        width: 6px;
        height: 18px;
        border-radius: 999px;
        background: linear-gradient(180deg, #86efac 0%, #4ade80 55%, #10b981 100%);
        box-shadow: 0 0 10px rgba(74, 222, 128, 0.55);
        transition: height 0.07s linear;
      }
      .ntb-center-card-wrap {
        perspective: 1100px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      @keyframes ntbCenterPulse {
        0%, 100% {
          box-shadow: 0 0 28px rgba(74, 222, 128, 0.42), 0 16px 36px rgba(0, 0, 0, 0.65);
        }
        50% {
          box-shadow: 0 0 46px rgba(74, 222, 128, 0.72), 0 18px 40px rgba(0, 0, 0, 0.72);
        }
      }
      .ntb-center-card {
        width: clamp(190px, 21vh, 240px);
        height: clamp(190px, 21vh, 240px);
        border-radius: 22px;
        position: relative;
        transform-style: preserve-3d;
        transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.3s ease;
        animation: ntbCenterPulse 2.2s ease-in-out infinite;
        border: 3px solid #4ade80;
        background: radial-gradient(circle at 30% 25%, #1e293b 0%, #0f172a 65%, #060b18 100%);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }
      .ntb-center-card.hidden-state {
        opacity: 0;
        transform: scale(0.76) translateY(14px);
        pointer-events: none;
        animation: none;
      }
      .ntb-center-card.flipping {
        transform: rotateY(90deg) scale(1.04);
        }
      .ntb-card-back-vinyl {
        width: 64%;
        height: 64%;
        border-radius: 50%;
        border: 3px solid rgba(74, 222, 128, 0.55);
        background:
          repeating-radial-gradient(circle, rgba(255,255,255,0.05) 0 2px, transparent 2px 7px),
          radial-gradient(circle, #4ade80 0 16%, #0f172a 18% 100%);
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: inset 0 0 18px rgba(0,0,0,0.7);
      }
      .ntb-card-back-q {
        font-size: 32px;
        font-weight: 900;
        color: #052e16;
      }
      .ntb-center-revealed {
        width: 100%;
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: space-between;
        padding: 12px;
        box-sizing: border-box;
        text-align: center;
        background: linear-gradient(180deg, #162238 0%, #090f1d 100%);
      }
      .ntb-center-revealed img {
        width: 96px;
        height: 96px;
        border-radius: 12px;
        object-fit: cover;
        border: 1.5px solid rgba(255,255,255,0.25);
      }
      .ntb-rev-year {
        font-size: 26px;
        font-weight: 900;
        color: #4ade80;
        line-height: 1;
      }
      .ntb-rev-title {
        font-size: 14px;
        font-weight: 800;
        color: #ffffff;
        max-width: 100%;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ntb-rev-artist {
        font-size: 12px;
        color: #cbd5e1;
        max-width: 100%;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* Unten: Zeitstrahl über die volle Breite */
     .ntb-timeline-dock {
        position: relative;
        z-index: 2;
        width: 100%;
        flex-shrink: 0;
        overflow: hidden;
        padding: 14px 18px;
        border-radius: 24px;
        background: rgba(10, 18, 32, 0.86);
        border: 2px solid #4ade80;
        box-shadow: 0 0 32px rgba(74, 222, 128, 0.32), inset 0 0 24px rgba(74, 222, 128, 0.08);
        box-sizing: border-box;
      }
     .ntb-timeline-row {
        display: flex;
        align-items: stretch;
        justify-content: center;
        gap: 10px;
        width: 100%;
        height: 360px;
        min-height: 360px;
        max-height: 360px;
        flex-shrink: 0;
        overflow-x: auto;
        padding: 4px 2px;
      }

      .ntb-tcard {
        flex: 1 1 0;
        max-width: 175px;
        min-width: 112px;
        min-height: 195px;
        border-radius: 16px;
        background: linear-gradient(180deg, #1b2842 0%, #0d1526 100%);
        border: 1.5px solid rgba(255, 255, 255, 0.24);
        padding: 9px;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: flex-start;
        gap: 6px;
        text-align: center;
        box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45);
        transition: transform 0.28s ease, border-color 0.28s ease, box-shadow 0.28s ease;
      }

      .ntb-tcard.inserted {
        border: 2.5px solid #86efac;
        box-shadow: 0 0 26px rgba(74, 222, 128, 0.72);
        transform: none;
      }

      .ntb-tcard-year {
        font-size: clamp(25px, 2.2vw, 32px);
        font-weight: 900;
        color: #b8f36b;
        line-height: 1.1;
        margin-bottom: 2px;
        text-shadow:
          0 0 5px rgba(184, 243, 107, 0.65),
          0 0 12px rgba(184, 243, 107, 0.4),
          0 0 22px rgba(184, 243, 107, 0.2);
      }

     .ntb-tcard-cover {
        width: 100%;
        aspect-ratio: 1 / 1;
        flex-shrink: 0;
        border-radius: 11px;
        background: linear-gradient(135deg, #1e293b, #0f172a);
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        border: 1px solid rgba(255, 255, 255, 0.16);
      }

      .ntb-tcard-cover img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }

     .ntb-tcard-title {
        font-size: 16px;
        font-weight: 800;
        color: #ffffff;
        width: 100%;
        min-height: 40px;
        display: flex;
        align-items: center;
        justify-content: center;
        line-height: 1.25;
        white-space: normal;
        overflow-wrap: anywhere;
        margin-top: 4px;
      }

     .ntb-tcard-artist {
        font-size: 14px;
        font-weight: 600;
        color: #cbd5e1;
        width: 100%;
        min-height: 37px;
        display: flex;
        align-items: center;
        justify-content: center;
        line-height: 1.3;
        white-space: normal;
        overflow-wrap: anywhere;
        margin-bottom: 4px;
      }

      /* Black & Copper – eigene Kartenrückseite für die gewählte Position. */
      .ntb-tcard.mystery {
        position: relative; overflow: hidden; isolation: isolate;
        justify-content: center; gap: 12px;
        border: 1.5px solid #dc8c59;
        color: #ffca9e;
        background: linear-gradient(145deg,#272125 0%,#090b10 54%,#181a20 100%);
        box-shadow: inset 0 0 20px #dc8c5919, 0 0 12px #dc8c5933;
        transition: border-color 1.5s ease, color 1.5s ease;
      }
      .ntb-preview-art {position:absolute;inset:0;pointer-events:none;transition:opacity 1.4s ease;}
      .ntb-preview-frame {position:absolute;inset:5px;border:1px solid #dc8c5955;border-radius:inherit;}
      .ntb-preview-disc,.ntb-preview-charge-disc {
        position:absolute;left:50%;top:50%;width:82%;aspect-ratio:1;
        transform:translate(-50%,-50%);border-radius:50%;
      }
      .ntb-preview-disc {
        border:1px solid #dc8c59;
        background:repeating-radial-gradient(circle,#080b11 0 3px,#dc8c596b 4px 5px,#101218 6px 9px);
        box-shadow:0 0 15px #dc8c593f;
      }
      .ntb-preview-ring {position:absolute;inset:0;border:1px solid #dc8c5933;border-top:2px solid #ffca9e;border-bottom-color:#dc8c59;border-radius:50%;animation:ntbCopperSpin 9s linear infinite;}
      .ntb-preview-ring:nth-child(2){inset:12%;animation-direction:reverse;animation-duration:7s;}
      .ntb-preview-ring:nth-child(3){inset:24%;animation-duration:6s;}
      .ntb-preview-icon {
        position:absolute;left:50%;top:50%;width:32%;aspect-ratio:1;
        display:grid;place-items:center;transform:translate(-50%,-50%);
        border-radius:50%;color:#191317;
        background:radial-gradient(circle at 35% 25%,#ffddb7,#dc8c59 65%,#99603f);
        font-size:clamp(10px,calc(var(--ntb-card-width) * .22),36px);line-height:1;font-weight:900;
        box-shadow:0 0 12px #dc8c5966;animation:ntbCopperPulse 4.5s ease-in-out infinite;
      }
      .ntb-preview-shine{position:absolute;inset:-40%;background:linear-gradient(115deg,transparent 40%,#ffe8d51a 49%,transparent 58%);animation:ntbCopperShine 8s ease-in-out infinite;}
      .ntb-preview-charge {
        position:absolute;inset:0;opacity:0;pointer-events:none;transition:opacity 1.35s ease;
        border-radius:inherit;
        background:
          radial-gradient(ellipse at 50% 72%, rgba(255, 202, 158, 0.30), transparent 58%),
          radial-gradient(ellipse at 50% 42%, rgba(220, 140, 89, 0.18), transparent 72%),
          linear-gradient(180deg, rgba(19, 12, 10, 0.20), rgba(53, 27, 18, 0.64));
        border:1px solid rgba(255, 202, 158, 0.55);
        box-shadow:inset 0 0 24px rgba(220, 140, 89, 0.34), 0 0 18px rgba(220, 140, 89, 0.16);
      }
      .ntb-preview-charge::before {
        content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:.95;
        background:linear-gradient(115deg, transparent 22%, rgba(255, 232, 213, 0.00) 38%, rgba(255, 232, 213, 0.16) 49%, rgba(255, 232, 213, 0.00) 61%, transparent 78%);
        animation:ntbCopperChargeSweep 2.6s ease-in-out infinite;
      }
      .ntb-preview-charge-disc{width:88%;border:1px solid rgba(255, 202, 158, 0.68);box-shadow:0 0 18px rgba(255, 202, 158, 0.28);}
      .ntb-preview-charge .ntb-preview-ring{border-color:rgba(255, 202, 158, 0.20);border-top-color:#ffe5cf;border-bottom-color:#dc8c59;animation-duration:5s;box-shadow:0 0 12px rgba(220, 140, 89, 0.22);}
      .ntb-preview-charge .ntb-preview-ring:nth-child(2){animation-duration:4s;}
      .ntb-preview-charge .ntb-preview-ring:nth-child(3){animation-duration:3s;}
      .ntb-tcard.mystery.ntb-preview-charging {border-color:#ffca9e;color:#ffe5cf;box-shadow:0 0 22px rgba(220, 140, 89, 0.26), inset 0 0 20px rgba(220, 140, 89, 0.12);}
      .ntb-preview-charging .ntb-preview-art{opacity:.14;}
      .ntb-preview-charging .ntb-preview-charge{opacity:1;}
      @keyframes ntbCopperSpin{to{transform:rotate(360deg);}}
      @keyframes ntbCopperPulse{0%,100%{transform:translate(-50%,-50%) scale(.97)}50%{transform:translate(-50%,-50%) scale(1.04)}}
      @keyframes ntbCopperShine{0%,15%{transform:translateX(-65%)}85%,100%{transform:translateX(65%)}}
      @keyframes ntbCopperChargeSweep{0%,100%{transform:translateX(-38%);opacity:.55}50%{transform:translateX(38%);opacity:1}}
      @media(prefers-reduced-motion:reduce){.ntb-preview-art *,.ntb-preview-charge *{animation:none!important}.ntb-preview-art,.ntb-preview-charge,.ntb-tcard.mystery{transition:none!important}}

      /* Auflösung: die Karte wächst tatsächlich im Flex-Layout.
         Dadurch weichen die Equalizer synchron nach außen. */
      .ntb-center-card-wrap, .ntb-eq-side { flex-shrink: 0; }
      .ntb-center-card { z-index: 6; box-sizing: border-box; }
      .ntb-center-card.ntb-resolving {
        animation: none;
        transition: width 750ms cubic-bezier(.22,1,.36,1),
                    height 750ms cubic-bezier(.22,1,.36,1),
                    border-color 200ms ease, box-shadow 250ms ease;
        transform: none;
      }
      .ntb-center-card.ntb-correct {
        border-color: #4ade80;
        box-shadow: 0 0 18px #4ade80, 0 0 48px rgba(74,222,128,.72);
      }
      .ntb-center-card.ntb-wrong {
        border-color: #ef4444;
        box-shadow: 0 0 18px #ef4444, 0 0 48px rgba(239,68,68,.72);
      }
      .ntb-center-revealed {
        gap: 5px;
        justify-content: center;
        overflow: hidden;
      }
      .ntb-center-revealed img {
        width: auto;
        height: 48%;
        max-width: 90%;
        aspect-ratio: 1;
        flex-shrink: 1;
        min-height: 0;
      }
      .ntb-rev-year { font-size: clamp(24px, 3.2vh, 38px); color: #b8f36b; }
      .ntb-rev-title, .ntb-rev-artist {
        white-space: normal;
        overflow-wrap: anywhere;
        line-height: 1.2;
      }
      .ntb-rev-title { font-size: clamp(14px, 1.9vh, 20px); }
      .ntb-rev-artist { font-size: clamp(12px, 1.5vh, 16px); }
      .ntb-teleport-particle {
        position: absolute;
        z-index: 8;
        pointer-events: none;
        border-radius: 50%;
        width: 4px;
        height: 4px;
        background: #d9ffbd;
        box-shadow: 0 0 8px #4ade80;
      }
      .ntb-tcard.mystery.ntb-preview-wrong {
        border-color: #ef4444;
        color: #fca5a5;
        background: rgba(239,68,68,.12);
        box-shadow: inset 0 0 24px rgba(239,68,68,.3);
      }
      .ntb-tcard.mystery.ntb-preview-wrong .ntb-preview-charge {
        opacity:0;
        transition:opacity 250ms ease;
      }
      .ntb-tcard.mystery.ntb-preview-wrong {transition:border-color 250ms ease,color 250ms ease;}

/* Nur Gestaltung, keine Eingriffe in Karten oder bestehende Animationen. */
.ntb-root{isolation:isolate;background:radial-gradient(ellipse at 50% 40%,#1d6c523b,transparent 65%),#080d18}
.ntb-root .ntb-bg-wave{background:radial-gradient(ellipse at 50% 56%,#32d3991c,transparent 56%),radial-gradient(ellipse at 80% 34%,#22d3ee0e,transparent 50%);overflow:hidden}
.ntb-design-atmosphere{position:absolute;inset:0;pointer-events:none;z-index:0;overflow:hidden}
.ntb-design-orb{position:absolute;inset:6% 12% 27%;background:radial-gradient(ellipse,#34d39929,transparent 68%);filter:blur(35px);animation:designBreathe 8s ease-in-out infinite alternate}
.ntb-design-grid{position:absolute;left:-30%;right:-30%;height:100%;top:43%;transform:perspective(450px) rotateX(58deg);transform-origin:top;background-image:linear-gradient(to right,#89f7cd13 1px,transparent 1px),linear-gradient(to bottom,#89f7cd13 1px,transparent 1px);background-size:70px 70px;mask-image:linear-gradient(transparent,#000 20%,#000 55%,transparent 90%)}
.ntb-design-ray{position:absolute;width:27%;height:84%;top:-22%;background:linear-gradient(to bottom,#5af9ae2a,transparent 87%);clip-path:polygon(47% 0,53% 0,100% 100%,0 100%);transform-origin:50% 0;opacity:.65;animation:designSweep 12s ease-in-out infinite alternate}.ntb-design-ray.left{left:10%;transform:rotate(-30deg)}.ntb-design-ray.right{right:10%;transform:rotate(30deg);animation-direction:alternate-reverse;background:linear-gradient(to bottom,#42d8f52a,transparent 87%)}
.ntb-design-shards{position:absolute;inset:0;width:100%;height:100%}.ntb-design-shards polygon{stroke:#65fba9;stroke-opacity:.19;stroke-width:1;fill:#3cdc9910;animation:designBreathe 9s infinite alternate}.ntb-design-shards polygon:nth-child(2n){animation-delay:-4s;stroke:#42d8f5;fill:#42d8f50b}
@keyframes designBreathe{from{opacity:.45}to{opacity:1}}@keyframes designSweep{from{rotate:-7deg}to{rotate:7deg}}
/* Kopf: bestehende Spielerleiste und Kartenfortschritte bleiben. */
.ntb-root .ntb-badge-box{background:rgba(12,21,34,.78);border:1px solid #c8f8e326;box-shadow:0 6px 24px #0004;border-radius:13px}
.ntb-root .ntb-badge-label{font-size:10px;letter-spacing:.15em;text-transform:uppercase;font-weight:700;color:#9eb0c4}
.ntb-root .ntb-badge-value{font-size:24px;font-weight:900}.ntb-root .ntb-badge-box:last-child{text-align:right}.ntb-root .ntb-badge-box:last-child .ntb-badge-icon{order:2}
.ntb-root .ntb-top-bar{padding-bottom:10px;border-bottom:1px solid #d8f6ff14}
/* Equalizer: andere Optik, originale Höhenberechnung und Bewegung bleiben. */
.ntb-root .ntb-eq-side{gap:clamp(3px,.5vw,7px);mask-image:linear-gradient(90deg,transparent,#000 13% 87%,transparent)}
.ntb-root .ntb-eq-bar{width:clamp(4px,.45vw,7px);background:linear-gradient(180deg,#38d6e9 0%,#65fba9 52%,#39d999 100%);box-shadow:0 0 11px #4ade8060}
.ntb-root .ntb-center-stage::before,.ntb-root .ntb-center-stage::after{content:'';position:absolute;left:50%;top:53%;width:clamp(240px,32vw,470px);aspect-ratio:1;border:1px solid #65fba933;border-radius:50%;transform:translate(-50%,-50%) rotateX(65deg);box-shadow:0 0 28px #34d39916,inset 0 0 22px #34d39912;pointer-events:none;z-index:-1}
.ntb-root .ntb-center-stage::after{width:clamp(270px,39vw,550px);border-style:dashed;opacity:.5;box-shadow:none}
.ntb-root .ntb-timeline-dock{border:2px solid #52736d80;background:rgba(10,18,32,.84);box-shadow:0 10px 35px #0006,inset 0 1px 0 #d9ffed0d,inset 0 0 24px #4ade800b}
.ntb-root .ntb-timeline-dock::before{content:'';position:absolute;left:25%;right:25%;top:0;height:2px;background:linear-gradient(90deg,transparent,#65fba9 50%,transparent);box-shadow:0 0 16px #65fba9bb;pointer-events:none}
@media(prefers-reduced-motion:reduce){.ntb-design-orb,.ntb-design-ray,.ntb-design-shards polygon{animation:none}}



/* Zeitstrahl als beleuchtete Projektionsfläche: nur vorhandene Neonfarben. */
.ntb-root .ntb-timeline-dock{isolation:isolate}
.ntb-dock-atmosphere,.ntb-dock-wave,.ntb-dock-energy{position:absolute;inset:0;pointer-events:none;border-radius:inherit}
.ntb-dock-atmosphere{z-index:-1;overflow:hidden;background:radial-gradient(ellipse at 50% 100%,#1d9a8b23,transparent 72%),linear-gradient(180deg,#0d233233,transparent 75%)}
.ntb-dock-atmosphere::before,.ntb-dock-atmosphere::after{content:'';position:absolute;inset:-25% -15%;background:radial-gradient(ellipse at 32% 65%,#35d9bd29,transparent 54%);animation:ntbDockDrift 12s ease-in-out infinite alternate;transform:translateX(-11%);opacity:.65}
.ntb-dock-atmosphere::after{background:radial-gradient(ellipse at 67% 30%,#3ad9eb20,transparent 52%);animation-direction:alternate-reverse;animation-duration:16s;opacity:.65}
@keyframes ntbDockDrift{from{transform:translateX(-11%) scale(1)}to{transform:translateX(11%) scale(1.09)}}
.ntb-dock-wave{z-index:-1;opacity:0;background:radial-gradient(ellipse at 50% 64%,#8affdd44,transparent 68%),radial-gradient(ellipse at 50% 100%,#42d8f52e,transparent 75%);transform-origin:center;}
.ntb-dock-energy{z-index:4;opacity:0;border:1px solid #aaffdf;box-shadow:inset 0 0 18px #65fba94d,inset 0 0 46px #42d8f51c}
@media(prefers-reduced-motion:reduce){.ntb-dock-atmosphere::before,.ntb-dock-atmosphere::after{animation:none}}

/* Freigegebene Kartenaufteilung: Jahreszahl, Interpret, Cover, Titel. */
.ntb-root {--ntb-card-width:180px;--ntb-cover-size:160px;--ntb-row-size:340px}
.ntb-root .ntb-timeline-row {justify-content:safe center;height:var(--ntb-row-size);min-height:var(--ntb-row-size);max-height:var(--ntb-row-size);gap:10px;align-items:stretch}
.ntb-root .ntb-tcard {flex:0 0 var(--ntb-card-width);width:var(--ntb-card-width);min-width:var(--ntb-card-width);max-width:var(--ntb-card-width);min-height:0;padding:8px;gap:4px;border-radius:14px}
.ntb-root .ntb-tcard:not(.mystery) {display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:34px 49px var(--ntb-cover-size) 53px;grid-template-areas:"year" "artist" "cover" "title";align-content:center;align-items:center;justify-items:center;overflow:hidden;background:linear-gradient(155deg,var(--ntb-card-tint,#163b57),#101827 54%,#0d1526);border-color:var(--ntb-card-accent,#43b4ba);}
.ntb-root .ntb-tcard:not(.mystery).inserted {border-color:#86efac}
.ntb-root .ntb-tcard-year {grid-area:year;font-size:30px;line-height:1.1;margin:0;color:var(--ntb-card-light,#b8f36b);text-shadow:0 0 12px var(--ntb-card-tint,#163b57)}
.ntb-root .ntb-tcard-cover {grid-area:cover;width:var(--ntb-cover-size);height:var(--ntb-cover-size);max-width:100%;aspect-ratio:1;margin:0;border:0;border-radius:8px;overflow:hidden;background-size:contain;background-position:center;background-repeat:no-repeat;}
.ntb-root .ntb-tcard-cover img {width:100%;height:100%;object-fit:contain;display:block}
.ntb-root .ntb-tcard-artist,.ntb-root .ntb-tcard-title {display:flex;align-items:center;justify-content:center;align-self:stretch;width:100%;min-height:0;margin:0;padding:0;white-space:normal;overflow-wrap:anywhere;line-height:1.18}
.ntb-root .ntb-tcard-artist {grid-area:artist;font-size:13px;font-weight:600}
.ntb-root .ntb-tcard-title {grid-area:title;font-size:14px;font-weight:800;border-top:0}
.ntb-root .ntb-tcard.mystery {gap:12px}
.ntb-root .ntb-center-revealed {background:linear-gradient(155deg,var(--ntb-card-tint,#163b57),#101827 54%,#0d1526)}
.ntb-root .ntb-rev-artist,.ntb-root .ntb-rev-title {white-space:normal;overflow-wrap:anywhere;text-overflow:clip;line-height:1.12}
.ntb-root .ntb-rev-cover {width:96px;height:96px;flex-shrink:0;border-radius:8px;background-size:contain;background-position:center;background-repeat:no-repeat;overflow:hidden;}
.ntb-root .ntb-rev-cover img {width:100%;height:100%;border:0;border-radius:0;object-fit:contain}
@media (min-height:950px) and (min-width:1250px){.ntb-root{--ntb-card-width:200px;--ntb-cover-size:180px;--ntb-row-size:360px}}
@media (max-height:740px){.ntb-root{padding:10px 16px 10px}.ntb-root .ntb-top-bar{gap:9px;padding-bottom:5px}.ntb-root .ntb-timeline-dock{padding:8px 10px}.ntb-root .ntb-center-card{width:clamp(135px,21vh,190px);height:clamp(135px,21vh,190px)}}


/* Einreihiger Zeitstrahl: automatisch gefuehrtes Sichtfenster, max. 10 Karten. */
.ntb-root {--ntb-gap:6px;--ntb-pad:6px;--ntb-inner-gap:4px;--ntb-year-h:30px;--ntb-artist-h:49px;--ntb-title-h:53px;--ntb-year-font:30px;--ntb-artist-font:13px;--ntb-title-font:14px}
.ntb-root .ntb-timeline-dock{padding:9px 10px 6px}
.ntb-root .ntb-timeline-row{overflow:hidden;overflow-anchor:none;scroll-behavior:auto;scrollbar-width:none;touch-action:pan-y;flex-wrap:nowrap;justify-content:center;gap:var(--ntb-gap);padding:0;box-sizing:border-box;margin:0 auto}
.ntb-root .ntb-timeline-row::-webkit-scrollbar{display:none}
.ntb-root .ntb-timeline-row[data-windowed="true"]{justify-content:flex-start}
.ntb-root .ntb-tcard{padding:var(--ntb-pad);gap:var(--ntb-inner-gap);border-radius:clamp(7px,1vw,14px)}
.ntb-root .ntb-tcard:not(.mystery){grid-template-rows:var(--ntb-year-h) var(--ntb-artist-h) var(--ntb-cover-size) var(--ntb-title-h)}
.ntb-root .ntb-tcard-year{font-size:var(--ntb-year-font)}
.ntb-root .ntb-tcard-artist{font-size:var(--ntb-artist-font)}
.ntb-root .ntb-tcard-title{font-size:var(--ntb-title-font)}
.ntb-root .ntb-tcard-artist span,.ntb-root .ntb-tcard-title span{display:block;width:100%;overflow-wrap:anywhere;white-space:normal}
.ntb-root .ntb-preview-icon{font-size:clamp(10px,calc(var(--ntb-card-width) * .22),36px)}
.ntb-window-info{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#a6b9c9;padding:5px 4px 0;min-height:18px;font-variant-numeric:tabular-nums}
.ntb-window-info[hidden]{display:none}
.ntb-root .ntb-badge-box.ntb-tiebreak{border-color:#e7c56e;background:linear-gradient(145deg,#45351d,#17202d);box-shadow:0 0 22px #e7c56e25}
.ntb-root .ntb-tiebreak .ntb-badge-label,.ntb-root .ntb-tiebreak .ntb-badge-value,.ntb-root .ntb-tiebreak .ntb-badge-icon{color:#ffe7a7}
@media(max-width:1150px){.ntb-root{padding-left:12px;padding-right:12px}.ntb-root .ntb-top-bar{gap:8px}.ntb-root .ntb-badge-box{padding:8px 10px;gap:7px}.ntb-root .ntb-badge-value{font-size:20px}.ntb-root .ntb-player-pill{min-width:0;padding:6px 9px;gap:6px}.ntb-root .ntb-avatar{width:28px;height:28px}.ntb-root .ntb-players-strip{gap:6px}.ntb-root .ntb-mini-slot{width:8px;height:10px}.ntb-root .ntb-mini-slots{gap:3px}}

   
/* Musikbühne: mehr Tiefe und Bewegung, ohne den Zeitstrahl zu verändern. */
.ntb-root .ntb-center-stage{isolation:isolate;gap:clamp(12px,2vw,32px)}
.ntb-root .ntb-center-stage::before{width:min(86%,1100px);top:60%;aspect-ratio:2.6;transform:translate(-50%,-50%) rotateX(54deg);border-color:#65fba94a;box-shadow:0 0 34px #34d39919,inset 0 0 40px #34d39915}
.ntb-root .ntb-center-stage::after{width:min(96%,1280px);top:60%;aspect-ratio:2.6;transform:translate(-50%,-50%) rotateX(54deg);border-color:#53d9e746;opacity:.65}
.ntb-stage-lighting{position:absolute;inset:0;pointer-events:none;z-index:-1;overflow:hidden;background:radial-gradient(ellipse at 50% 57%,#31da9b1d,transparent 58%)}
.ntb-stage-deck{position:absolute;top:50%;width:min(29vw,420px,76%);aspect-ratio:1;transform:translateY(-50%);border-radius:50%;background:repeating-radial-gradient(circle,transparent 0 14px,#51e5d014 15px 16px,transparent 17px 25px),radial-gradient(circle,#2cd0b00b,transparent 67%);border:1px solid #45e3c021;box-shadow:0 0 45px #2ce3bb0a,inset 0 0 35px #2ce3bb0c;opacity:.85}
.ntb-stage-deck.left{left:2%}.ntb-stage-deck.right{right:2%}
.ntb-stage-deck::before,.ntb-stage-deck::after{content:'';position:absolute;border-radius:50%;inset:9%;border:1px solid transparent;background:conic-gradient(from 25deg,transparent 0deg,#57e6cc80 35deg,transparent 75deg 175deg,#4ccde8aa 205deg,transparent 250deg 360deg) border-box;mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 1px));animation:ntbStageRotate 20s linear infinite}
.ntb-stage-deck::after{inset:19%;animation-duration:29s;animation-direction:reverse;opacity:.7}
.ntb-stage-deck.right::before{animation-direction:reverse;animation-delay:-8s}.ntb-stage-deck.right::after{animation-direction:normal;animation-delay:-12s}
.ntb-stage-ray{position:absolute;inset:0;background:linear-gradient(112deg,transparent 19%,#54e7d20b 25%,transparent 34%),linear-gradient(248deg,transparent 19%,#54e7d20b 25%,transparent 34%);animation:ntbStageGlow 7s ease-in-out infinite alternate}
@keyframes ntbStageRotate{to{transform:rotate(360deg)}}@keyframes ntbStageGlow{from{opacity:.35}to{opacity:1}}
.ntb-root .ntb-eq-side{flex:1 1 0;min-width:0;max-width:620px;justify-content:space-between;gap:clamp(2px,.35vw,6px);height:min(170px,65%);mask-image:linear-gradient(90deg,transparent,#000 10% 90%,transparent);position:relative}
.ntb-root .ntb-eq-bar{flex:1 1 0;min-width:0;max-width:10px;width:auto;max-height:100%}
.ntb-root .ntb-center-card{container-type:size}
/* Die aufgedeckte Karte skaliert ihren gesamten Inhalt mit der echten Kartengröße. */
.ntb-root .ntb-center-revealed{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:17% 14% 50% 19%;align-content:stretch;align-items:center;justify-items:center;gap:0;padding:5%;overflow:hidden}
.ntb-root .ntb-rev-year{font-size:clamp(23px,14.5cqw,90px);line-height:1;font-weight:900;color:var(--ntb-card-light,#b8f36b);text-shadow:0 0 12px var(--ntb-card-tint,#163b57)}
.ntb-root .ntb-rev-artist,.ntb-root .ntb-rev-title{display:flex;align-items:center;justify-content:center;align-self:stretch;width:100%;min-height:0;max-width:100%;margin:0;padding:0;white-space:normal;overflow-wrap:anywhere;line-height:1.13;text-align:center}
.ntb-root .ntb-rev-artist{font-size:clamp(12px,6.4cqw,40px);font-weight:600;color:#d9e2ed}
.ntb-root .ntb-rev-title{font-size:clamp(13px,7.3cqw,46px);font-weight:850;color:#fff}
.ntb-root .ntb-rev-artist span,.ntb-root .ntb-rev-title span{display:block;width:100%;white-space:normal;overflow-wrap:anywhere}
.ntb-root .ntb-rev-cover{height:100%;width:auto;max-width:100%;aspect-ratio:1;min-height:0;border-radius:clamp(7px,2.4cqw,14px);box-shadow:0 7px 22px #0005;background-size:contain;background-position:center;background-repeat:no-repeat;overflow:hidden}
.ntb-root .ntb-rev-cover img{width:100%;height:100%;max-width:100%;object-fit:contain;display:block;border:0;border-radius:0}
@media(max-width:750px){.ntb-stage-deck{width:33vw;opacity:.65}.ntb-root .ntb-eq-side{gap:2px}.ntb-root .ntb-eq-bar{max-width:6px}}
@media(prefers-reduced-motion:reduce){.ntb-stage-deck::before,.ntb-stage-deck::after,.ntb-stage-ray{animation:none}}

    #three-board .ntb-root.intro-build .ntb-bg-wave{animation:buildBg .95s ease both}
#three-board .ntb-root.intro-build .ntb-top-bar{animation:buildTop .65s .48s both}
#three-board .ntb-root.intro-build .ntb-timeline-dock{animation:buildBottom .75s .72s both}
#three-board .ntb-root.intro-build .ntb-stage-lighting{animation:buildLight .95s .25s both}
#three-board .ntb-root.intro-build .ntb-eq-side{animation:buildEQ .7s .86s both}
#three-board .ntb-root.intro-build .ntb-show-stat{animation:buildLight .55s 1.05s both}
@keyframes buildBg{from{opacity:0;filter:brightness(.2)}to{opacity:1;filter:brightness(1)}}
@keyframes buildTop{from{opacity:0;transform:translateY(-28px)}to{opacity:1;transform:translateY(0)}}
@keyframes buildBottom{from{opacity:0;transform:translateY(50px) scaleX(.55);filter:brightness(1.7)}to{opacity:1;transform:none;filter:none}}
@keyframes buildLight{from{opacity:0}to{opacity:1}}
@keyframes buildEQ{from{opacity:0;transform:scaleY(.04)}to{opacity:1;transform:scaleY(1)}}
.scene-overlay{position:absolute;inset:0;z-index:90;pointer-events:none;display:grid;place-items:center;overflow:hidden;text-align:center;color:#e5fff7}
.scene-overlay[hidden]{display:none}
.scene-overlay .scene-copy{position:relative;max-width:90%;padding:20px;}
.scene-overlay .scene-kicker{font-size:clamp(11px,1.3vw,20px);letter-spacing:.28em;color:#a6fff0;font-weight:800}
.scene-overlay h1{font-size:clamp(34px,6.6vw,112px);letter-spacing:.03em;line-height:1.04;margin:15px 0 12px;text-shadow:0 0 40px #41ddc68c;overflow-wrap:anywhere}
.scene-overlay p{font-size:clamp(13px,1.5vw,25px);color:#c9e6df;margin:0}
.scene-overlay.intro{background:radial-gradient(ellipse at center,#153a3be0, #061019f2 70%);animation:introCurtain 1.7s ease both}
.scene-overlay.intro .scene-copy{animation:introCopy 1.7s ease both}
@keyframes introCurtain{0%,30%{opacity:1}100%{opacity:0}}@keyframes introCopy{0%{opacity:0;transform:scale(.88)}20%,62%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.05)}}
.scene-overlay.start-call{background:radial-gradient(ellipse at center,#07141ece,transparent 65%);animation:call .95s both}
@keyframes call{0%{opacity:0;transform:scale(.95)}22%,65%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.02)}}
.scene-overlay.end{background:radial-gradient(ellipse at center,#291d0bde,#0b1425b0 60%,#061019d0);animation:endIn 2.8s both}
.scene-overlay.end h1{color:#ffe7a7;text-shadow:0 0 45px #f5bc4d8c}
.scene-overlay.end .scene-kicker{color:#f5bc4d}
@keyframes endIn{0%{opacity:0}20%,85%{opacity:1}100%{opacity:1}}
@media(prefers-reduced-motion:reduce){#three-board .intro-build *, .scene-overlay,.scene-overlay *, .scene-ranking,.scene-ranking *{animation:none!important}}

#three-board .ntb-root.start-dealing .ntb-show-stat{visibility:hidden}
#three-board .ntb-root.start-dealing .ntb-eq-side{opacity:.45}
#three-board .ntb-root.start-dealing .ntb-player-pill.active .ntb-mini-slot.filled{opacity:.25}
#three-board .ntb-root.start-dealing.start-received .ntb-player-pill.active .ntb-mini-slot.filled{opacity:1}
#three-board .ntb-root.start-dealing .ntb-round-text{opacity:.7}
.start-owner{position:absolute;z-index:75;left:4%;top:50%;transform:translateY(-50%);width:29%;text-align:center;pointer-events:none;padding:14px 6px;border-radius:16px;background:radial-gradient(ellipse,#091722f2,#091722b8 60%,transparent 100%);color:var(--owner);text-shadow:0 0 25px color-mix(in srgb,var(--owner),transparent 65%)}
.start-owner[hidden]{display:none}.start-owner small{display:block;color:#a8c6c8;font-size:clamp(10px,1.1vw,17px);letter-spacing:.18em;font-weight:800}.start-owner strong{display:block;font-size:clamp(22px,3.8vw,60px);line-height:1.12;margin:9px 0;overflow-wrap:anywhere}.start-owner span{display:inline-block;border:1px solid var(--owner);border-radius:100px;padding:5px 12px;color:var(--owner);font-size:clamp(10px,1.2vw,17px)}
.start-owner.pop{animation:ownerIn .45s both}@keyframes ownerIn{from{opacity:0;transform:translate(-15px,-50%)}to{opacity:1;transform:translate(0,-50%)}}
.ntb-root.start-dealing .ntb-player-pill.active{border-color:var(--owner,#65fba9)!important;box-shadow:0 0 24px color-mix(in srgb,var(--owner,#65fba9),transparent 60%)}
.start-flying{position:absolute;z-index:76;pointer-events:none;transform-origin:top left;will-change:transform,opacity}.start-flying .ntb-tcard{width:100%!important;max-width:none!important;min-width:0!important;height:100%!important;min-height:0!important;box-shadow:0 0 24px var(--owner),0 12px 25px #0008;border-color:var(--owner)!important;transition:none!important}
.start-landed{animation:landed .7s ease-out both}@keyframes landed{0%{box-shadow:0 0 25px var(--owner);border-color:var(--owner)}100%{box-shadow:0 8px 20px #0007}}

#three-board .ntb-root.start-dealing .ntb-timeline-dock{position:absolute;left:2%;bottom:12px;width:96%;visibility:hidden;pointer-events:none}
#three-board .ntb-root.start-dealing .ntb-center-card-wrap{width:var(--start-size,42vw)}
#three-board .ntb-root.start-dealing .ntb-eq-side{opacity:.68}
#three-board .ntb-root.start-dealing .ntb-show-event,#three-board .ntb-root.start-dealing .ntb-show-result{visibility:hidden}
#three-board .ntb-root.start-dealing .ntb-top-bar{z-index:78}
.start-owner{left:50%;width:min(90%,850px);padding:4px 12px;transform:translateX(-50%);background:transparent;display:flex;justify-content:center;align-items:center;gap:12px;flex-wrap:wrap;line-height:1.1}
.start-owner strong{font-size:clamp(23px,3.3vw,54px);margin:0;color:var(--owner)}
.start-owner small{font-size:clamp(12px,1.3vw,20px);letter-spacing:.11em}
.start-owner span{font-size:clamp(11px,1vw,15px);padding:4px 10px}
.start-owner.pop{animation:ownerTopIn .45s both}@keyframes ownerTopIn{from{opacity:0;transform:translate(-50%,-12px)}to{opacity:1;transform:translate(-50%,0)}}
.start-flying.start-feature{container-type:size;border:2px solid var(--owner);border-radius:clamp(16px,2vw,28px);overflow:hidden;background:#101b28;box-shadow:0 0 35px color-mix(in srgb,var(--owner),transparent 55%),0 18px 45px #0007;}
.start-feature .ntb-center-revealed{background:linear-gradient(150deg,var(--ntb-card-tint,#163b57),#101827 62%)}
.start-feature .ntb-rev-year{color:var(--owner);text-shadow:0 0 18px color-mix(in srgb,var(--owner),transparent 50%)}
.start-receive-pulse{animation:startReceivePulse .75s ease-out both}@keyframes startReceivePulse{0%{box-shadow:0 0 8px var(--owner)}35%{box-shadow:0 0 42px var(--owner);transform:translateY(-2px) scale(1.055)}100%{box-shadow:0 0 20px color-mix(in srgb,var(--owner),transparent 60%);transform:translateY(-2px)}}
#three-board .ntb-root.start-dock-in .ntb-timeline-dock{animation:buildBottom .8s both}


/* Neutrale Lichtstimmung während der Startkartenverteilung. */
#three-board .ntb-root.start-dealing{--show-rgb:100,142,225;--show-alt:147,164,255;--show-color:#91b5ff;--show-bright:#e1eaff}
#three-board .ntb-root.start-dealing .ntb-bg-wave{background:radial-gradient(ellipse at 50% 62%,#263d6a80,transparent 58%),linear-gradient(180deg,#0b1425,#101d36 75%,#080e1a)}
#three-board .ntb-root.start-dealing .ntb-design-ray{opacity:.55}
#three-board .ntb-root.start-dealing .ntb-player-pill{background:#101a2b;border-color:#53617b}
#three-board .ntb-root.start-dealing .ntb-player-pill.active{background:#142139;border-color:var(--owner,#91b5ff)!important;box-shadow:0 0 20px color-mix(in srgb,var(--owner,#91b5ff),transparent 65%)}
#three-board .ntb-root.start-dealing .ntb-player-name{color:#fff;text-shadow:none}
#three-board .ntb-root.start-dealing .ntb-player-pts{color:#d6e0ef}
#three-board .ntb-root.start-dealing .ntb-player-pill.active .ntb-avatar{border-color:var(--owner,#91b5ff);color:#fff;background:#24334c}
#three-board .ntb-root.start-dealing .ntb-player-pill.active .ntb-mini-slot.filled{background:var(--owner,#91b5ff);border-color:var(--owner,#91b5ff)}
#three-board .start-owner{width:max-content;max-width:90%;padding:5px 18px;background:#0a1323f5;border:1px solid color-mix(in srgb,var(--owner),transparent 35%);border-radius:14px;box-shadow:0 5px 25px #0006;text-shadow:none}
#three-board .start-owner strong{color:#fff;text-shadow:0 2px 6px #0008}
#three-board .start-owner small{color:#dce7f7}
#three-board .start-owner span{color:#fff;background:#172439;border-color:var(--owner)}
#three-board .ntb-root.start-dealing .ntb-outgoing-timeline,#three-board .ntb-root.start-dock-in .ntb-outgoing-timeline{display:none!important}


#three-board .start-owner{z-index:79} #three-board .start-owner strong{max-width:100%;overflow-wrap:anywhere} #three-board .scene-overlay.end .scene-copy{max-width:94%} #three-board .ntb-root.start-dealing .ntb-player-pts{color:#d6e0ef}
`;
    style.textContent += `

/* Konzertbühne – ausschließlich visuelle Effekte. */
.ntb-root{--show-rgb:47,218,191;--show-alt:58,220,246;--show-color:#41ddc6;--show-bright:#a6fff0}
.ntb-root[data-show-tone="correct"]{--show-rgb:58,239,111;--show-alt:174,255,86;--show-color:#3aef6f;--show-bright:#caffb1}
.ntb-root[data-show-tone="wrong"]{--show-rgb:245,75,105;--show-alt:255,118,98;--show-color:#f54b69;--show-bright:#ffb5b5}
.ntb-root[data-show-tone="tie"]{--show-rgb:245,188,77;--show-alt:255,224,132;--show-color:#f5bc4d;--show-bright:#ffedab}
.ntb-root .ntb-bg-wave{background:radial-gradient(ellipse at 50% 62%,rgba(var(--show-rgb),.19),transparent 58%),linear-gradient(180deg,#07141e,#071c23 75%,#060d18)}
.ntb-root .ntb-design-orb{background:radial-gradient(ellipse,rgba(var(--show-rgb),.22),transparent 68%)}
.ntb-root .ntb-design-ray{width:24%;height:90%;top:3%;opacity:.85;background:linear-gradient(to bottom,rgba(var(--show-rgb),.47),rgba(var(--show-rgb),.10) 48%,transparent 93%);filter:blur(2px);mask-image:radial-gradient(ellipse 75% 100% at 50% 4%,#000 8%,#000c 50%,transparent 100%);animation:designSweep 10s ease-in-out infinite alternate}
.ntb-root .ntb-design-ray.left{left:10%;transform:rotate(-25deg)}.ntb-root .ntb-design-ray.right{right:10%;transform:rotate(25deg);background:linear-gradient(to bottom,rgba(var(--show-alt),.44),transparent 86%);animation-direction:alternate-reverse}
.ntb-root .ntb-design-grid{top:48%;height:100%;background-image:linear-gradient(to right,rgba(var(--show-rgb),.22) 1px,transparent 1px),linear-gradient(to bottom,rgba(var(--show-rgb),.20) 1px,transparent 1px);background-size:80px 55px;mask-image:linear-gradient(transparent,#000 17%,#000 82%,transparent)}
.ntb-root .ntb-center-stage::before,.ntb-root .ntb-center-stage::after{display:none}
.ntb-root .ntb-stage-lighting{overflow:visible;background:radial-gradient(ellipse at 50% 78%,rgba(var(--show-rgb),.24),transparent 60%)}
.ntb-root .ntb-stage-deck,.ntb-root .ntb-stage-ray{display:none}
.ntb-show-halo{position:absolute;height:86%;max-height:590px;aspect-ratio:1;left:50%;top:50%;transform:translate(-50%,-50%);border:2px solid rgba(var(--show-rgb),.5);border-radius:50%;box-shadow:0 0 25px rgba(var(--show-rgb),.25),inset 0 0 42px rgba(var(--show-rgb),.12);background:radial-gradient(circle,rgba(var(--show-rgb),.13),transparent 68%)}
.ntb-show-halo::before,.ntb-show-halo::after{content:'';position:absolute;inset:9%;border-radius:50%;border:2px solid var(--show-color);box-shadow:0 0 18px rgba(var(--show-rgb),.50),inset 0 0 15px rgba(var(--show-rgb),.24);animation:ntbHalo 4s ease-in-out infinite alternate}
.ntb-show-halo::after{inset:-5%;border:1px dashed rgba(var(--show-alt),.6);box-shadow:none;animation:ntbStageRotate 28s linear infinite}
@keyframes ntbHalo{from{opacity:.55;transform:scale(.97)}to{opacity:1;transform:scale(1.02)}}
.ntb-show-floor{position:absolute;left:3%;right:3%;bottom:0;height:38%;background:radial-gradient(ellipse at 50% 42%,rgba(var(--show-rgb),.29),transparent 47%),radial-gradient(ellipse at 12% 72%,rgba(var(--show-alt),.18),transparent 12%),radial-gradient(ellipse at 88% 72%,rgba(var(--show-alt),.18),transparent 12%);filter:blur(6px)}
.ntb-show-particle{position:absolute;width:3px;height:3px;background:var(--show-bright);border-radius:50%;box-shadow:0 0 8px var(--show-color);opacity:.5;animation:ntbDust 7s ease-in-out infinite alternate}
@keyframes ntbDust{from{transform:translate(0,12px);opacity:.12}to{transform:translate(8px,-16px);opacity:.7}}
.ntb-root .ntb-center-card-wrap{position:relative;isolation:isolate;perspective:1100px;transform:none}
.ntb-root .ntb-center-card:not(.ntb-resolving){border-color:var(--show-color);animation:ntbShowCardGlow 2.8s ease-in-out infinite alternate}
.ntb-root .ntb-center-card.hidden-state{animation:none}
.ntb-root .ntb-center-card.ntb-resolving{border-color:var(--ntb-revealed-accent,var(--show-color))}
@keyframes ntbShowCardGlow{from{box-shadow:0 0 23px rgba(var(--show-rgb),.38),0 18px 30px #0009}to{box-shadow:0 0 42px rgba(var(--show-rgb),.65),0 19px 36px #0009}}
.ntb-root .ntb-card-back-vinyl{border-color:rgba(var(--show-rgb),.6);background:repeating-radial-gradient(circle,#ffffff0c 0 2px,transparent 2px 7px),radial-gradient(circle,var(--show-color) 0 16%,#0f172a 18% 100%)}
.ntb-root .ntb-eq-bar{background:linear-gradient(180deg,rgb(var(--show-alt)),var(--show-bright) 45%,var(--show-color));box-shadow:0 0 11px rgba(var(--show-rgb),.65);max-width:13px}
/* Neue Karte: Lichtscan und dezente konzentrische Impulse, ohne Podest. */
.ntb-show-wave{position:absolute;inset:0;pointer-events:none;z-index:7;opacity:0}
.ntb-show-wave.run{opacity:1}
.ntb-show-wave::before{content:'';position:absolute;inset:-10%;border-radius:50%;border:2px solid var(--show-color);box-shadow:0 0 16px var(--show-color);opacity:0;pointer-events:none}
.ntb-show-wave::after{content:'';position:absolute;left:-9%;right:-9%;top:0;height:3px;border-radius:50%;background:linear-gradient(90deg,transparent,var(--show-color) 20%,#f0fff9 50%,var(--show-color) 80%,transparent);box-shadow:0 0 11px 3px rgba(var(--show-rgb),.55);opacity:0;pointer-events:none}
.ntb-show-wave.run::before{animation:ntbEntryRing 820ms ease-out both}
.ntb-show-wave.run::after{animation:ntbEntryScan 820ms cubic-bezier(.22,.62,.22,1) both}
@keyframes ntbEntryRing{0%{opacity:0;transform:scale(1.65)}21%{opacity:.85}55%{opacity:.7;transform:scale(.9)}100%{opacity:0;transform:scale(1.35)}}
@keyframes ntbEntryScan{0%,12%{top:0;opacity:0}20%{opacity:1}72%{top:100%;opacity:1}100%{top:100%;opacity:0}}
.ntb-show-stat{position:absolute;bottom:5%;z-index:5;display:flex;align-items:center;gap:8px;padding:8px 14px;border:1px solid rgba(var(--show-rgb),.55);border-radius:999px;background:#091622e8;box-shadow:0 0 15px rgba(var(--show-rgb),.14);font-size:clamp(11px,1.05vw,19px);font-weight:750;color:#e3faf6;white-space:nowrap;pointer-events:none}
.ntb-show-stat b{color:var(--show-bright);font-size:1.2em}.ntb-show-stat.left{left:6%}.ntb-show-stat.right{right:6%}
.ntb-show-event{position:absolute;left:50%;top:3%;transform:translateX(-50%);z-index:7;color:#ffe7a4;background:linear-gradient(100deg,#191a22ee,#3b2b15ef,#191a22ee);border:1px solid #e8ba59;border-radius:999px;padding:8px 24px;text-align:center;box-shadow:0 0 23px #e8ba5944;font-weight:900;font-size:clamp(15px,1.8vw,32px);letter-spacing:.045em;white-space:nowrap;pointer-events:none}
.ntb-show-event[hidden],.ntb-show-result[hidden]{display:none}
.ntb-show-event.run{animation:ntbEvent 2.2s ease both}
@keyframes ntbEvent{0%{opacity:0;transform:translate(-50%,-8px) scale(.9)}12%,83%{opacity:1;transform:translate(-50%,0) scale(1)}100%{opacity:0;transform:translate(-50%,-5px)}}
.ntb-show-result{position:absolute;z-index:6;left:3%;right:3%;top:8%;display:flex;justify-content:space-between;align-items:flex-start;pointer-events:none;gap:10px}
.ntb-show-result>div{width:25%;text-align:center;text-shadow:0 0 20px rgba(var(--show-rgb),.60);color:var(--show-bright);font-size:clamp(16px,2.4vw,42px);line-height:1.08;font-weight:900;overflow-wrap:anywhere}
.ntb-show-result small{display:block;color:#e4e9ef;font-size:clamp(10px,1.1vw,18px);font-weight:650;margin-top:8px;text-shadow:0 2px 6px #000}
@media(max-width:1100px){.ntb-show-stat{bottom:3%;padding:5px 9px}.ntb-show-stat.left{left:1%}.ntb-show-stat.right{right:1%}.ntb-show-result{left:1%;right:1%;top:4%}.ntb-show-result>div{width:23%}.ntb-show-event{padding:5px 12px}}
@media(max-height:650px){.ntb-show-event{top:0;font-size:15px}.ntb-show-stat{bottom:0;font-size:11px}.ntb-show-result{top:0}}
@media(prefers-reduced-motion:reduce){.ntb-show-halo::before,.ntb-show-halo::after,.ntb-show-particle,.ntb-show-wave.run::before,.ntb-show-wave.run::after,.ntb-show-event.run,.ntb-root .ntb-center-card:not(.ntb-resolving),.ntb-root .ntb-design-ray{animation:none}}


/* Mittelkarte – Black Copper (Variante 2). Nur die verdeckte Seite. */
.ntb-root .ntb-center-card.ntb-copper-back {
  background:radial-gradient(circle at 30% 20%,#35262a,#100e15 70%);
  border-color:#dc8c59;
  color:#ffca9e;
}
.ntb-root .ntb-center-card.ntb-copper-back:not(.ntb-resolving):not(.hidden-state){
  animation:ntbCenterCopperGlow 3.6s ease-in-out infinite alternate;
}
.ntb-center-copper-art{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden;border-radius:inherit;pointer-events:none;isolation:isolate}
.ntb-center-copper-frame{position:absolute;inset:5%;border:1px solid #dc8c5955;border-radius:10%}
.ntb-center-copper-disc{position:absolute;width:60%;aspect-ratio:1;border:1px solid #dc8c59;border-radius:50%;background:repeating-radial-gradient(circle,#0c0b10 0 4px,#dc8c5944 5px 6px,#151219 7px 9px);box-shadow:0 0 15px #dc8c5933,inset 0 0 12px #0008}
.ntb-center-copper-ring{position:absolute;inset:-1%;border:2px solid transparent;border-top-color:#ffca9e;border-bottom-color:#dc8c59;border-radius:50%;animation:ntbCopperSpin 8s linear infinite}
.ntb-center-copper-ring:nth-child(2){inset:13%;border-width:1px;animation-direction:reverse;animation-duration:6s}
.ntb-center-copper-note{position:absolute;left:50%;top:50%;width:30%;aspect-ratio:1;display:grid;place-items:center;border-radius:50%;color:#21131b;background:radial-gradient(circle at 30% 25%,#ffddb7,#dc8c59 65%,#99603f);font-size:clamp(20px,19cqw,64px);font-weight:900;line-height:1;box-shadow:0 0 15px #dc8c5955;transform:translate(-50%,-50%);animation:ntbCopperPulse 4.5s ease-in-out infinite}
.ntb-center-copper-shine{position:absolute;inset:-60%;background:linear-gradient(115deg,transparent 44%,#ffe8d51a 50%,transparent 56%);animation:ntbCopperShine 7s ease-in-out infinite}
@keyframes ntbCenterCopperGlow{from{box-shadow:0 0 18px #dc8c5933,0 18px 30px #0009}to{box-shadow:0 0 30px #dc8c5955,0 19px 36px #0009}}
@media(prefers-reduced-motion:reduce){.ntb-root .ntb-center-card.ntb-copper-back:not(.ntb-resolving),.ntb-center-copper-art *{animation:none!important}}

/* Spielerfokus: Variante 3. Nur visuelle Ebene, keine neuen Wartezeiten. */
.ntb-root:not(.start-dealing) .ntb-player-pill:not(.active){opacity:.72;background:rgba(12,21,34,.76);transform:none;box-shadow:none}
.ntb-root:not(.start-dealing) .ntb-player-pill.active{border-color:var(--player-focus-color,#6df5c3);background:#17263a;background:linear-gradient(145deg,color-mix(in srgb,var(--player-focus-color,#6df5c3) 18%,#132034),#132034 85%);box-shadow:0 0 18px color-mix(in srgb,var(--player-focus-color,#6df5c3) 36%,transparent),inset 0 0 12px color-mix(in srgb,var(--player-focus-color,#6df5c3) 10%,transparent);transform:none}
.ntb-root:not(.start-dealing) .ntb-player-pill.active .ntb-player-name{color:#fff;text-shadow:0 0 9px color-mix(in srgb,var(--player-focus-color,#6df5c3) 65%,transparent)}
.ntb-root:not(.start-dealing) .ntb-player-pill.active .ntb-avatar{border-color:var(--player-focus-color,#6df5c3)}
.ntb-root:not(.start-dealing) .ntb-player-pill.active .ntb-player-pts{color:#e1eaf3}
.ntb-turn-indicator{display:none;width:7px;height:7px;border-radius:50%;background:var(--player-focus-color,#6df5c3);box-shadow:0 0 9px var(--player-focus-color,#6df5c3);flex:0 0 7px;align-self:center}
.ntb-root:not(.start-dealing) .ntb-turn-indicator{display:inline-block;opacity:0;transition:opacity .28s ease}
.ntb-root:not(.start-dealing) .ntb-player-pill.active .ntb-turn-indicator{opacity:1}
.ntb-root .ntb-player-head{align-items:center;line-height:1.25}
.ntb-root .ntb-player-name{line-height:1.25;padding-block:2px}
.ntb-root .ntb-player-pts{white-space:nowrap}
.ntb-turn-focus{position:absolute;z-index:8;top:0;left:50%;transform:translateX(-50%);width:max-content;max-width:85%;overflow:visible;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:4px 18px 8px;gap:2px;pointer-events:none;color:#f8fafc;background:radial-gradient(ellipse,#09131eeb 25%,#09131e90 70%,transparent 100%);border-radius:16px;opacity:0}
.ntb-turn-focus small{color:#e5edf5;font-size:clamp(10px,1vw,15px);font-weight:750;line-height:1.25;letter-spacing:.18em;flex-shrink:0}
.ntb-turn-focus strong{font-size:clamp(25px,3.8vw,52px);font-weight:900;line-height:1.25;flex-shrink:0;min-width:0;padding:0 3px 3px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;letter-spacing:.025em;color:var(--turn-focus-color,#6df5c3);text-shadow:0 0 15px color-mix(in srgb,var(--turn-focus-color,#6df5c3) 50%,transparent),0 2px 8px #000}
.ntb-turn-focus.compact{flex-direction:row;gap:10px;padding:3px 12px 5px;max-width:90%;border-radius:8px}
.ntb-turn-focus.side{left:24%;top:3px;max-width:39%;padding:4px 10px 6px}
.ntb-turn-focus.side strong{font-size:clamp(20px,3vw,34px)}
.ntb-turn-focus.compact small{font-size:10px;flex-shrink:0;letter-spacing:.09em}
.ntb-turn-focus.compact strong{font-size:clamp(17px,2.4vw,30px);line-height:1.25}
.ntb-turn-focus-wave{position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none;opacity:0;border-radius:16px;background:radial-gradient(ellipse at 50% 40%,color-mix(in srgb,var(--turn-focus-color,#6df5c3) 23%,transparent),transparent 58%)}
.ntb-turn-focus-wave::before{content:"";position:absolute;inset:-22% 10%;border-radius:50%;border:2px solid color-mix(in srgb,var(--turn-focus-color,#6df5c3) 40%,transparent);box-shadow:0 0 45px color-mix(in srgb,var(--turn-focus-color,#6df5c3) 25%,transparent);opacity:0}
.ntb-turn-focus[hidden],.ntb-turn-focus-wave[hidden]{display:none}
.ntb-root.turn-focus-running .ntb-turn-focus{animation:ntbTurnName 2.7s ease both}
.ntb-root.turn-focus-running .ntb-turn-focus-wave{animation:ntbTurnWash 2.7s ease both}
.ntb-root.turn-focus-running .ntb-turn-focus-wave::before{animation:ntbTurnRipple 2.7s ease-out both}
.ntb-root.turn-focus-running .ntb-player-pill.active{animation:ntbTurnPill 1.65s ease-out both}
/* Match-Point/Stechrunden-Banner bleibt sichtbar, getrennt vom Spielernamen. */
.ntb-root.turn-focus-running .ntb-show-event{top:auto;bottom:0}
@keyframes ntbTurnName{0%{opacity:0;translate:0 5px}12%,72%{opacity:1;translate:0 0}100%{opacity:0;translate:0 -4px}}
@keyframes ntbTurnWash{0%,100%{opacity:0}32%{opacity:.95}65%{opacity:.5}}
@keyframes ntbTurnRipple{0%{opacity:0;transform:scale(.22)}20%{opacity:.85}75%{opacity:.35}100%{opacity:0;transform:scale(1.35)}}
@keyframes ntbTurnPill{0%{box-shadow:0 0 4px var(--player-focus-color,#6df5c3)}28%{box-shadow:0 0 30px color-mix(in srgb,var(--player-focus-color,#6df5c3) 65%,transparent)}100%{box-shadow:0 0 18px color-mix(in srgb,var(--player-focus-color,#6df5c3) 36%,transparent)}}
@media(prefers-reduced-motion:reduce){.ntb-root.turn-focus-running .ntb-turn-focus,.ntb-root.turn-focus-running .ntb-turn-focus-wave,.ntb-root.turn-focus-running .ntb-turn-focus-wave::before,.ntb-root.turn-focus-running .ntb-player-pill.active{animation:none}}


/* Schwarz-Kupfer-Test: nur die Hintergrundebenen, keine Karten oder Spiellogik. */
.ntb-root{background:radial-gradient(ellipse at 50% 40%,#50302055,transparent 65%),#0b0c11}
.ntb-root .ntb-bg-wave{background:radial-gradient(ellipse at 50% 62%,rgba(var(--show-rgb),.19),transparent 58%),linear-gradient(180deg,#100f15,#1c1517 75%,#0a0a10)}
.ntb-root:not([data-show-tone="correct"]):not([data-show-tone="wrong"]):not([data-show-tone="tie"]) .ntb-bg-wave,
.ntb-root:not([data-show-tone="correct"]):not([data-show-tone="wrong"]):not([data-show-tone="tie"]) .ntb-stage-lighting{--show-rgb:220,140,89;--show-alt:255,202,158;--show-color:#dc8c59;--show-bright:#ffca9e}
#three-board .ntb-root.start-dealing .ntb-bg-wave{background:radial-gradient(ellipse at 50% 62%,#85533355,transparent 58%),linear-gradient(180deg,#100f15,#24191a 75%,#0a0a10)}
.ntb-root .ntb-design-shards polygon{stroke:#dc8c59;fill:#dc8c5910}
.ntb-root .ntb-design-shards polygon:nth-child(2n){stroke:#ffca9e;fill:#ffca9e0b}
.ntb-root .ntb-timeline-dock{border-color:#9c735780;background:rgba(22,17,21,.84);box-shadow:0 10px 35px #0006,inset 0 1px 0 #ffe4cd0d,inset 0 0 24px #dc8c590b}
.ntb-root .ntb-timeline-dock::before{background:linear-gradient(90deg,transparent,#dc8c59 50%,transparent);box-shadow:0 0 16px #dc8c59bb}
.ntb-dock-atmosphere{background:radial-gradient(ellipse at 50% 100%,#b5774523,transparent 72%),linear-gradient(180deg,#39251d33,transparent 75%)}
.ntb-dock-atmosphere::before{background:radial-gradient(ellipse at 32% 65%,#dc8c5929,transparent 54%)}
.ntb-dock-atmosphere::after{background:radial-gradient(ellipse at 67% 30%,#ffca9e20,transparent 52%)}

.ntb-root[data-show-tone="correct"] .ntb-bg-wave,.ntb-root[data-show-tone="wrong"] .ntb-bg-wave,.ntb-root[data-show-tone="tie"] .ntb-bg-wave{background:radial-gradient(ellipse at 50% 62%,rgba(var(--show-rgb),.19),transparent 58%),linear-gradient(180deg,#07141e,#071c23 75%,#060d18)}
`;
    document.head.appendChild(style);
    window.HitsterCardQR.raiseTheme();
  }

  // Grundstruktur aufbauen
  const root = document.createElement("div");
  root.className = "ntb-root";
  root.innerHTML = `
    <div class="ntb-bg-wave"><div class="ntb-design-atmosphere"><div class="ntb-design-orb"></div><div class="ntb-design-grid"></div><div class="ntb-design-ray left"></div><div class="ntb-design-ray right"></div><svg class="ntb-design-shards" viewBox="0 0 1400 800" preserveAspectRatio="none"><polygon points="0,0 330,0 0,270"/><polygon points="0,270 330,0 200,380"/><polygon points="1400,0 1090,0 1400,260"/><polygon points="1400,260 1090,0 1170,410"/><polygon points="0,570 200,380 310,800 0,800"/><polygon points="1400,570 1170,410 1110,800 1400,800"/></svg></div></div>

    <div class="ntb-top-bar">
      <div class="ntb-badge-box">
        <div class="ntb-badge-icon">♫</div>
        <div>
          <div class="ntb-badge-label">Runde</div>
          <div class="ntb-badge-value" id="ntb-round-text">1</div>
        </div>
      </div>

      <div class="ntb-players-strip" id="ntb-players-strip"></div>

      <div class="ntb-badge-box">
        <div class="ntb-badge-icon">★</div>
        <div>
          <div class="ntb-badge-label">Ziel</div>
          <div class="ntb-badge-value" id="ntb-goal-text">10 Karten</div>
        </div>
      </div>
    </div>

    <div class="ntb-center-stage">
      <div class="ntb-stage-lighting" aria-hidden="true"><div class="ntb-show-floor"></div><div class="ntb-show-halo"></div></div>
      <div class="ntb-turn-focus-wave" aria-hidden="true" hidden></div>
      <div class="ntb-turn-focus" role="status" aria-live="polite" hidden><small>DU BIST DRAN</small><strong></strong></div>
      <div class="ntb-show-event" hidden></div>
      <div class="ntb-show-result" hidden><div></div><div></div></div>
      <div class="ntb-show-stat left"><b>0 / 10</b> Karten</div>
      <div class="ntb-show-stat right"><b>0</b> richtige in Folge</div>
      <div class="ntb-eq-side" id="ntb-eq-left"></div>
      <div class="ntb-center-card-wrap"><div class="ntb-show-wave" aria-hidden="true"></div>
        <div class="ntb-center-card hidden-state" id="ntb-center-card"></div>
      </div>
      <div class="ntb-eq-side" id="ntb-eq-right"></div>
    </div>

    <div class="ntb-timeline-dock">
      <div class="ntb-dock-atmosphere" aria-hidden="true"></div>
      <div class="ntb-dock-wave" aria-hidden="true"></div>
      <div class="ntb-dock-energy" aria-hidden="true"></div>
      <div class="ntb-timeline-row" id="ntb-timeline-row"></div>
      <div class="arena-markers" aria-hidden="true"></div>
      <div class="ntb-window-info" hidden><span></span><span></span><span></span></div>
    </div>
  `;
  container.appendChild(root);

  const playersStripEl = root.querySelector("#ntb-players-strip");
  const roundTextEl = root.querySelector("#ntb-round-text");
  const goalTextEl = root.querySelector("#ntb-goal-text");
  const roundBadge = roundTextEl.closest(".ntb-badge-box");
  const windowInfo = root.querySelector(".ntb-window-info");
  const eqLeftEl = root.querySelector("#ntb-eq-left");
  const eqRightEl = root.querySelector("#ntb-eq-right");
  const centerCardEl = root.querySelector("#ntb-center-card");
  const timelineRowEl = root.querySelector("#ntb-timeline-row");

  const showEvent = root.querySelector(".ntb-show-event");
  const showResult = root.querySelector(".ntb-show-result");
  const showScore = root.querySelector(".ntb-show-stat.left b");
  const showStreak = root.querySelector(".ntb-show-stat.right b");
  const showWave = root.querySelector(".ntb-show-wave");
  const lightLayer = root.querySelector(".ntb-stage-lighting");
  for (let i=0;i<24;i++) {
    const dot=document.createElement("i"); dot.className="ntb-show-particle";
    dot.style.left=`${7+(i*37%86)}%`; dot.style.top=`${8+(i*23%79)}%`;
    dot.style.animationDelay=`-${i%7}s`; lightLayer.appendChild(dot);
  }
  const sceneColors = ["#6df5c3", "#b7a3ff", "#ffc17d", "#7ecaff", "#f39bce", "#f5db88", "#a4e18a", "#e8a3ff"];
  let showEventTimer, entryAnimation, lastShowTurn, lastShowPhase;
  let turnFocusTimer = null;
  const turnFocus = root.querySelector(".ntb-turn-focus");
  const turnFocusName = turnFocus.querySelector("strong");
  const turnFocusWave = root.querySelector(".ntb-turn-focus-wave");
  const centerStage = root.querySelector(".ntb-center-stage");
  const centerWrap = centerCardEl.closest(".ntb-center-card-wrap");
  function fitTurnFocus() {
    if (turnFocus.hidden) return;
    const free = Math.max(0, centerWrap.getBoundingClientRect().top - centerStage.getBoundingClientRect().top);
    turnFocus.classList.remove("compact", "side");
    // Erst die echte Texthöhe messen, nicht abschneiden. Bei wenig Platz
    // einzeilig oberhalb, sonst seitlich neben der Karte.
    if (turnFocus.offsetHeight + 6 > free) turnFocus.classList.add("compact");
    if (turnFocus.offsetHeight + 6 > free) {
      turnFocus.classList.remove("compact");
      turnFocus.classList.add("side");
    }
  }
  function stopTurnFocus() {
    clearTimeout(turnFocusTimer); turnFocusTimer = null;
    root.classList.remove("turn-focus-running");
    turnFocus.hidden = true;
    turnFocusWave.hidden = true;
  }
  window.announceBoardTurn = function () {
    stopTurnFocus();
    if (isDealingStartCards || isResolving || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.style.setProperty("--turn-focus-color", sceneColors[currentActivePlayerIndex % sceneColors.length]);
    turnFocusName.textContent = playerProfiles[currentActivePlayerIndex]?.name || `Spieler ${currentActivePlayerIndex + 1}`;
    turnFocus.hidden = false;
    turnFocusWave.hidden = false;
    fitTurnFocus();
    void turnFocus.offsetWidth;
    root.classList.add("turn-focus-running");
    turnFocusTimer = setTimeout(stopTurnFocus, 2700);
  };
  // Visuelle Huelle passend zum unveraenderten Audio Helper / music.js.
  // Zeiten relativ zum neuen Spielzug; Spotify meldet keinen echten Songstart.
  const EQ_FADE_MS = 1600;
  const EQ_CENTER_ENTRY_MS = 900;
  const EQ_SONG_DELAY_MS = 1750;
  const EQ_FIRST_SONG_DELAY_MS = 500;
  const EQ_REST = .15;
  const EQ_READY = .25;
  const EQ_ATTACK_MS = 350;
  let eqEnvelope = 0, eqPhase = "idle", eqPhaseAt = performance.now();
  let eqFadeFrom = 0, eqHasSong = false, eqFirstDelay = EQ_FIRST_SONG_DELAY_MS;
  let eqDirectTiming = null, eqEarlySongAt = 0;
  let eqLastFrame = performance.now();
  const eqMotionPreference = matchMedia("(prefers-reduced-motion: reduce)");
  const eqEase = value => {
    const p = Math.max(0, Math.min(1, value));
    return p * p * (3 - 2 * p);
  };
  function beginEqualizerTurn(timing) {
    eqDirectTiming = timing?.directSwitch ? timing : null;
    eqPhaseAt = performance.now();
    eqFadeFrom = eqEnvelope;
    if (isDealingStartCards) {
      eqPhase = "idle";
      eqHasSong = false;
    } else if (Number.isFinite(timing?.earlySongAt) && eqHasSong) {
      eqEarlySongAt = timing.earlySongAt;
      eqPhase = "early-window-ready";
    } else if (timing?.songAlreadyRequested && eqHasSong) {
      // iPad: neuer Link wurde bereits während der alten Kartenanzeige gesendet.
      // Nach der Restbewegung beim Teleport wieder auf volle Dynamik.
      eqPhase = "direct-ready";
    } else if (eqHasSong) {
      eqPhase = eqDirectTiming ? "direct-switch" : "switch";
    } else {
      eqPhase = "first";
      eqFirstDelay = EQ_FIRST_SONG_DELAY_MS;
    }
  }
  function cueEqualizer() {
    // Der Auftritt der Mittelkarte darf den bereits laufenden Wechsel nicht neu starten.
    if (eqPhase === "idle") {
      eqPhase = "first";
      eqPhaseAt = performance.now();
      eqFirstDelay = 850; // kompatibel mit direkten Board-Aufrufen ohne clearBoardGuess
      eqFadeFrom = eqEnvelope;
    }
    eqHasSong = true;
  }
  function equalizerIntensity(now) {
    const elapsed = Math.max(0, now - eqPhaseAt);
    if (eqPhase === "early-window-fade") {
      return eqFadeFrom + (EQ_REST - eqFadeFrom) * eqEase(elapsed / EQ_FADE_MS);
    }
    if (eqPhase === "early-window-ready") {
      const remaining = Math.max(0, eqEarlySongAt - eqPhaseAt);
      if (elapsed < remaining) return eqFadeFrom + (EQ_READY - eqFadeFrom) * eqEase(elapsed / Math.max(1, remaining));
      const from = remaining > 0 ? EQ_READY : eqFadeFrom;
      return from + (1 - from) * eqEase((elapsed - remaining) / EQ_ATTACK_MS);
    }
    if (eqPhase === "direct-handoff") {
      // Nur iPad: nach Übergabe des neuen Links sanft auf Restbewegung absenken.
      // Bis zum neuen visuellen Zug halten; direct-ready hebt die Intensität wieder an.
      return eqFadeFrom + (EQ_REST - eqFadeFrom) * eqEase(elapsed / 250);
    }
    if (eqPhase === "direct-ready") return eqFadeFrom + (1 - eqFadeFrom) * eqEase(elapsed / EQ_ATTACK_MS);
    if (eqPhase === "direct-switch") {
      // Kein Windows-Fade: bis zum Titelbefehl weiterbewegen, dann kurzer
      // visueller Wechsel. Nur geschätztes Timing, keine Audiosignalanalyse.
      const switchAt = eqDirectTiming.trackDelay;
      const readyAt = eqDirectTiming.centerDelay;
      const dipMs = 250;
      if (elapsed < switchAt) return eqFadeFrom + (1 - eqFadeFrom) * eqEase(elapsed / 150);
      if (elapsed < switchAt + dipMs) return 1 + (EQ_READY - 1) * eqEase((elapsed - switchAt) / dipMs);
      return EQ_READY + (1 - EQ_READY) * eqEase((elapsed - switchAt - dipMs) / Math.max(1, readyAt - switchAt - dipMs));
    }
    if (eqPhase === "switch") {
      if (elapsed < EQ_FADE_MS) return eqFadeFrom + (EQ_REST - eqFadeFrom) * eqEase(elapsed / EQ_FADE_MS);
      // Die Mittelkarte erscheint bereits im Fade-out; der Equalizer
      // darf erst nach dessen Ende wieder etwas an Intensität gewinnen.
      const readyAt = Math.max(EQ_FADE_MS, EQ_CENTER_ENTRY_MS);
      if (elapsed < readyAt) return EQ_REST;
      if (elapsed < EQ_SONG_DELAY_MS) return EQ_REST + (EQ_READY - EQ_REST) * eqEase((elapsed - readyAt) / (EQ_SONG_DELAY_MS - readyAt));
      return EQ_READY + (1 - EQ_READY) * eqEase((elapsed - EQ_SONG_DELAY_MS) / EQ_ATTACK_MS);
    }
    if (eqPhase === "first") {
      if (elapsed < eqFirstDelay) return eqFadeFrom + (EQ_READY - eqFadeFrom) * eqEase(elapsed / eqFirstDelay);
      return EQ_READY + (1 - EQ_READY) * eqEase((elapsed - eqFirstDelay) / EQ_ATTACK_MS);
    }
    if (eqPhase === "end") return eqFadeFrom * (1 - eqEase(elapsed / 500));
    return 0;
  }
  let streakByPlayer = {};
  function playerKey() { return playerProfiles[currentActivePlayerIndex]?.id ?? String(currentActivePlayerIndex); }
  function tone(value) { root.dataset.showTone=value || (currentPhase==="tiebreak"?"tie":"guess"); }
  function banner(text) {
    clearTimeout(showEventTimer); showEvent.hidden=false; showEvent.textContent=text;
    showEvent.classList.remove("run"); void showEvent.offsetWidth; showEvent.classList.add("run");
    showEventTimer=setTimeout(()=>{showEvent.hidden=true;},2200);
  }
  function stats(score, streak) {
    const profile=playerProfiles[currentActivePlayerIndex] || {};
    const n=score ?? profile.score ?? allCards.filter(c=>Number(c.playerIndex ?? c.sideIndex ?? 0)===currentActivePlayerIndex).length;
    showScore.textContent=`${n} / ${maxGoalCards}`;
    showStreak.textContent=String(streak ?? streakByPlayer[playerKey()] ?? 0);
  }
  function entrance() {
    cueEqualizer();
    entryAnimation?.cancel();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches && centerCardEl.animate) {
      entryAnimation=centerCardEl.animate([
        {opacity:0,transform:"scale(.96)",clipPath:"inset(0 0 100% 0)",filter:"brightness(2.2)",offset:0},
        {opacity:0,transform:"scale(.96)",clipPath:"inset(0 0 100% 0)",filter:"brightness(2.2)",offset:.12},
        {opacity:1,transform:"scale(.98)",clipPath:"inset(0 0 72% 0)",filter:"brightness(1.6)",offset:.33},
        {opacity:1,transform:"scale(1.015)",clipPath:"inset(0 0 0 0)",filter:"brightness(1.15)",offset:.72},
        {opacity:1,transform:"scale(1)",clipPath:"inset(0 0 0 0)",filter:"brightness(1)"}
      ],{duration:820,easing:"cubic-bezier(.22,.62,.22,1)"});
      showWave.classList.remove("run"); void showWave.offsetWidth; showWave.classList.add("run");
    }
  }

  // Equalizer-Balken erzeugen
  const barsPerSide = 32;
  const eqLevels = new Float32Array(barsPerSide);
  const leftBars = [];
  const rightBars = [];
  for (let i = 0; i < barsPerSide; i++) {
    const bL = document.createElement("div");
    bL.className = "ntb-eq-bar";
    const slotL=document.createElement("div");
    slotL.className="ntb-wall-slot";
    slotL.appendChild(bL); eqLeftEl.appendChild(slotL);
    leftBars.push(bL);

    const bR = document.createElement("div");
    bR.className = "ntb-eq-bar";
    const slotR=document.createElement("div");
    slotR.className="ntb-wall-slot";
    slotR.appendChild(bR); eqRightEl.appendChild(slotR);
    rightBars.push(bR);
  }

  // Spielzustand
  let allCards = [];
  let currentPlayerCount = 1;
  let currentActivePlayerIndex = 0;
  let playerProfiles = [];
  let maxGoalCards = 10;
  let currentRound = 1;
  let currentPhase = "normal";
  let currentTiebreakRound = 1;
  let currentTiebreakPlacement = "", lastTiebreakPlacement = "";
  const timelineFocus = new Map();

  let currentGuessCard = null;
  let guessCardVisible = false;
  let guessCardRevealed = false;
  let placedInsertIndex = null;
  let placedCardData = null;
  let placedCardRevealed = false;
  let isResolving = false;

  // Audio-Anbindung für die Equalizer-Balken
  let externalAudioLevels = null;
  let lastExternalUpdate = 0;
  let audioCtx = null;
  let analyser = null;
  let freqData = null;

  window.setBoardAudioLevels = function (levels) {
    if (Array.isArray(levels) && levels.length > 0) {
      externalAudioLevels = levels;
      lastExternalUpdate = performance.now();
    }
  };

  window.connectBoardAudioElement = function (audioElement) {
    if (!audioElement) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!audioCtx) {
        audioCtx = new AudioContextClass();
        const source = audioCtx.createMediaElementSource(audioElement);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        freqData = new Uint8Array(analyser.frequencyBinCount);
        source.connect(analyser);
        analyser.connect(audioCtx.destination);
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume();
      }
    } catch (_) {}
  };

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderTopBar() {
    const tie = currentPhase === "tiebreak";
    roundBadge.classList.toggle("ntb-tiebreak", tie);
    roundBadge.querySelector(".ntb-badge-label").textContent = tie ? "Stechen" : "Runde";
    roundBadge.querySelector(".ntb-badge-icon").textContent = tie ? "★" : "♫";
    roundTextEl.textContent = tie ? (currentTiebreakPlacement||String(currentTiebreakRound)) : String(currentRound);
    goalTextEl.textContent = `${maxGoalCards} Karten`;

    const count = Math.max(1, currentPlayerCount);
    const htmlParts = [];

    for (let p = 0; p < count; p++) {
      const profile = playerProfiles[p] || {};
      const playerCards = allCards.filter(
        (c) => Number(c?.playerIndex ?? c?.sideIndex ?? 0) === p
      );
      const name = profile.name || `Spieler ${p + 1}`;
      const points = profile.score ?? profile.cardsCount ?? profile.points ?? playerCards.length;
      const isActive = p === currentActivePlayerIndex;
      const initial = name.trim().charAt(0).toUpperCase() || "S";

      const slotCount = Math.min(Math.max(maxGoalCards, 5), 10);
      let miniSlotsHtml = "";
      for (let s = 0; s < slotCount; s++) {
        miniSlotsHtml += `<span class="ntb-mini-slot ${s < playerCards.length ? "filled" : ""}"></span>`;
      }

      htmlParts.push(`
        <div class="ntb-player-pill ${isActive ? "active" : ""}" style="--player-focus-color:${sceneColors[p % sceneColors.length]}" ${isActive ? 'aria-current="true"' : ''}>
          <div class="ntb-avatar">
            ${profile.avatarUrl ? `<img src="${escapeHtml(profile.avatarUrl)}" alt="">` : escapeHtml(initial)}
          </div>
          <div class="ntb-player-info">
            <div class="ntb-player-head">
              <span class="ntb-turn-indicator" aria-hidden="true"></span><span class="ntb-player-name">${escapeHtml(name)}</span>
              <span class="ntb-player-pts">${points} Pkt.</span>${profile.tokens!=null?`<span class="ntb-token-balance" style="font-size:11px;color:#ffca9e;white-space:nowrap" aria-label="${profile.tokens} Tokens">♫ ${profile.tokens}</span>`:""}
            </div>
            <div class="ntb-mini-slots">${miniSlotsHtml}</div>
          </div>
        </div>
      `);
    }

    const markup = htmlParts.join("");
    if (playersStripEl._ntbMarkup !== markup) {
      playersStripEl._ntbMarkup = markup;
      playersStripEl.innerHTML = markup;
    }
  }

  function renderCenterCard() {
    if (isResolving) return;
    if (!guessCardVisible || !currentGuessCard) {
      centerCardEl.classList.add("hidden-state");
      return;
    }
    const entering = centerCardEl.classList.contains("hidden-state");
    centerCardEl.classList.remove("hidden-state");
    centerCardEl.classList.add("ntb-copper-back");
    const html = `<div class="ntb-center-copper-art" role="img" aria-label="Verdeckte Musikkarte">
      <div class="ntb-center-copper-frame"></div>
      <div class="ntb-center-copper-disc"><span class="ntb-center-copper-ring"></span><span class="ntb-center-copper-ring"></span></div>
      <div class="ntb-center-copper-note">♫</div>
      <div class="ntb-center-copper-shine"></div>
    </div>`;
    if (!centerCardEl.querySelector(".ntb-center-copper-art")) {
      centerCardEl.innerHTML = html;
    }
    alignPlateau();
    if (entering) entrance();
    fitTurnFocus();
  }

  // Stabile Farbpalette; unabhängig von Jahr, Spieler und Cover-Verfügbarkeit.
  const cardPalettes = [
    ["#163b57", "#43b4ba", "#a5eff2"],
    ["#53334f", "#ed9b69", "#ffd0b6"],
    ["#26365d", "#9e94e9", "#d8d0ff"],
    ["#22483d", "#80bd86", "#c2f4c4"],
    ["#574233", "#e7c56e", "#ffe7a7"]
  ];
  function getCardPalette(card) {
    const id = Number(card.id);
    if (card.id != null && Number.isSafeInteger(id)) return cardPalettes[Math.abs(id) % cardPalettes.length];
    let hash = 0;
    for (const ch of String(card.spotifyId || `${card.artist || ""}|${card.title || ""}`)) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) | 0;
    return cardPalettes[Math.abs(hash) % cardPalettes.length];
  }
  function cardColorStyle(card) {
    const [a,b,c] = ["#5b3826","#e8a36f","#ffcf9f"];
    return `--ntb-card-tint:${a};--ntb-card-accent:${b};--ntb-card-light:${c};--texture-hue:0deg`;
  }
  function cardCoverHtml(card, className) {
    return window.HitsterCardQR.markup(card, className);
  }

  function renderRevealedCenter(card) {
    centerCardEl.classList.remove("ntb-copper-back");
    centerCardEl.style.setProperty("--ntb-revealed-accent", "#e8a36f");
    centerCardEl.innerHTML = `
      <div class="ntb-center-revealed" style="${cardColorStyle(card)}">
        <div class="ntb-rev-year">${escapeHtml(card.year || "")}</div>
        <div class="ntb-rev-artist"><span>${escapeHtml(card.artist || "")}</span></div>
        ${cardCoverHtml(card,"ntb-rev-cover")}
        <div class="ntb-qr-label">AUF SPOTIFY</div>
        <div class="ntb-rev-title"><span>${escapeHtml(card.title || "")}</span></div>
      </div>`;
  }

  function fitRevealedCenterText() {
    for (const el of centerCardEl.querySelectorAll(".ntb-rev-artist,.ntb-rev-title")) {
      const span = el.firstElementChild;
      if (!span) continue;
      span.style.fontSize = "";
      let size = parseFloat(getComputedStyle(span).fontSize);
      while (size > 8 && (span.scrollHeight > el.clientHeight + 1 || span.scrollWidth > el.clientWidth + 1)) {
        size -= .5;
        span.style.fontSize = `${size}px`;
      }
    }
  }

  function buildTimelineCardHtml(card, isInserted = false, isMystery = false) {
    if (isMystery) {
      return `
        <div class="ntb-tcard mystery">
          <div class="ntb-preview-art" aria-hidden="true">
            <div class="ntb-preview-frame"></div>
            <div class="ntb-preview-shine"></div>
            <div class="ntb-preview-disc"><span class="ntb-preview-ring"></span><span class="ntb-preview-ring"></span></div>
            <div class="ntb-preview-icon">♫</div>
          </div>
          <div class="ntb-preview-charge" aria-hidden="true"><div class="ntb-preview-charge-disc"><span class="ntb-preview-ring"></span><span class="ntb-preview-ring"></span><span class="ntb-preview-ring"></span></div></div>
        </div>
      `;
    }
    return `
      <div class="ntb-tcard ${isInserted ? "inserted" : ""}" style="${cardColorStyle(card)}">
        <div class="ntb-tcard-year">${escapeHtml(card.year || "")}</div>
        <div class="ntb-tcard-artist"><span>${escapeHtml(card.artist || "")}</span></div>
        ${cardCoverHtml(card,"ntb-tcard-cover")}
        <div class="ntb-tcard-title"><span>${escapeHtml(card.title || "Unbekannt")}</span></div>
      </div>`;
  }

  // Spielerwechsel: ruhiges Hologramm ohne seitliche Bewegung und ohne Gitter.
  // Die alte Reihe bleibt als visuelle Kopie erhalten, bis sie sich auflöst.
  let lastTimelinePlayerIndex = null;
  let timelineTransitionAnimations = [];
  let outgoingTimeline = null;
  let outgoingTimelineInfo = null;

  function finishTimelineTransition() {
    const running = timelineTransitionAnimations;
    timelineTransitionAnimations = [];
    running.forEach(animation => animation.cancel());
    outgoingTimeline?.remove();
    outgoingTimelineInfo?.remove();
    outgoingTimeline = null;
    outgoingTimelineInfo = null;
  }

  function captureOutgoingTimeline() {
    finishTimelineTransition();

    const dock = timelineRowEl.closest(".ntb-timeline-dock");
    if (!dock || !timelineRowEl.children.length ||
        typeof timelineRowEl.animate !== "function" ||
        matchMedia("(prefers-reduced-motion: reduce)").matches) return null;

    const dockRect = dock.getBoundingClientRect();
    const rowRect = timelineRowEl.getBoundingClientRect();
    const oldHeight = dock.offsetHeight;
    const oldInfo = windowInfo.hidden ? null : windowInfo.cloneNode(true);
    const copy = timelineRowEl.cloneNode(true);
    copy.removeAttribute("id");
    copy.setAttribute("aria-hidden", "true");
    copy.querySelectorAll("button[data-hitster-track]").forEach(button=>button.tabIndex=-1);
    copy.classList.add("ntb-outgoing-timeline");
    Object.assign(copy.style, {
      position: "absolute",
      left: `${rowRect.left - dockRect.left - dock.clientLeft}px`,
      top: `${rowRect.top - dockRect.top - dock.clientTop}px`,
      width: `${timelineRowEl.offsetWidth}px`,
      height: `${timelineRowEl.offsetHeight}px`,
      minHeight: `${timelineRowEl.offsetHeight}px`,
      maxHeight: `${timelineRowEl.offsetHeight}px`,
      boxSizing: "border-box",
      margin: "0",
      pointerEvents: "none",
      zIndex: "3"
    });
    for (const prop of ["--ntb-card-width","--ntb-cover-size","--ntb-row-size","--ntb-gap","--ntb-pad","--ntb-inner-gap","--ntb-year-h","--ntb-artist-h","--ntb-title-h","--ntb-year-font","--ntb-artist-font","--ntb-title-font"]) {
      copy.style.setProperty(prop,getComputedStyle(timelineRowEl).getPropertyValue(prop));
    }
    dock.appendChild(copy);
    copy.scrollLeft = timelineRowEl.scrollLeft;
    if (oldInfo) {
      const infoRect = windowInfo.getBoundingClientRect();
      oldInfo.setAttribute("aria-hidden", "true");
      Object.assign(oldInfo.style, {
        position: "absolute", left: `${infoRect.left - dockRect.left - dock.clientLeft}px`,
        top: `${infoRect.top - dockRect.top - dock.clientTop}px`,
        width: `${infoRect.width}px`, boxSizing: "border-box", zIndex: "3", pointerEvents: "none"
      });
      dock.appendChild(oldInfo);
    }
    outgoingTimeline = copy;
    outgoingTimelineInfo = oldInfo;
    return { copy, dock, oldHeight, oldInfo };
  }

  function playTimelinePlayerChange(outgoing) {
    const { copy, dock, oldHeight, oldInfo } = outgoing;
    const newHeight = dock.offsetHeight;
    const wave = dock.querySelector(".ntb-dock-wave");
    const energy = dock.querySelector(".ntb-dock-energy");
    const running = [];
    timelineTransitionAnimations = running;
    const total = 2700;
    const animate = (element, frames, duration, delay = 0) => {
      const animation = element.animate(frames, {
        duration, delay, fill: "both", easing: "ease-in-out"
      });
      running.push(animation);
      return animation;
    };

    // Keine Farbänderung im normalen Spiel: nur kurz weißliches Licht.
    const dissolve = [
      { opacity: 1, filter: "brightness(1) saturate(1)", clipPath: "inset(0 0 0 0)" },
      { opacity: .82, filter: "brightness(1.65) saturate(.15)", clipPath: "inset(0 0 0 0)", offset: .40 },
      { opacity: 0, filter: "brightness(1.5) saturate(0)", clipPath: "inset(100% 0 0 0)" }
    ];
    const materialize = [
      { opacity: 0, filter: "brightness(1.6) saturate(0)", clipPath: "inset(0 0 100% 0)" },
      { opacity: .88, filter: "brightness(1.4) saturate(.35)", clipPath: "inset(0 0 35% 0)", offset: .60 },
      { opacity: 1, filter: "brightness(1) saturate(1)", clipPath: "inset(0 0 0 0)" }
    ];
    animate(copy, dissolve, 1050);
    animate(timelineRowEl, materialize, 1250, 1120);
    if (oldInfo) animate(oldInfo, [{ opacity: 1 }, { opacity: 0 }], 850);
    animate(windowInfo, [{ opacity: 0 }, { opacity: 1 }], 700, 1600);

    // Größenwechsel erst während der kurzen holografischen Auflösungsphase.
    // Die natürliche Kartengröße und das 10-Karten-Sichtfenster bleiben unverändert.
    if (Math.abs(oldHeight - newHeight) > 1) {
      animate(dock, [
        { height: `${oldHeight}px`, offset: 0 },
        { height: `${oldHeight}px`, offset: 1050 / total },
        { height: `${newHeight}px`, offset: 1500 / total },
        { height: `${newHeight}px`, offset: 1 }
      ], total);
    }

    // Nur frei schwebende Lichtwellen, kein sichtbarer Rahmen am Zeitstrahl.
    if (wave) animate(wave, [
      { opacity: 0, transform: "scaleX(.22)" },
      { opacity: .20, transform: "scaleX(.36)", offset: .24 },
      { opacity: .80, transform: "scaleX(.85)", offset: .47 },
      { opacity: .64, transform: "scaleX(1.24)", offset: .73 },
      { opacity: 0, transform: "scaleX(1.55)" }
    ], total);
    if (energy) animate(energy, [
      { opacity: 0 },
      { opacity: .04, offset: .26 },
      { opacity: .32, offset: .43 },
      { opacity: .75, offset: .67 },
      { opacity: .30, offset: .85 },
      { opacity: 0 }
    ], total);

    Promise.allSettled(running.map(animation => animation.finished)).then(() => {
      if (timelineTransitionAnimations === running) finishTimelineTransition();
    });
  }

  function layoutTimeline(count, focus) {
    const dock = timelineRowEl.closest(".ntb-timeline-dock");
    const ds = getComputedStyle(dock);
    const rs = getComputedStyle(root);
    const available = Math.max(100, dock.clientWidth - parseFloat(ds.paddingLeft) - parseFloat(ds.paddingRight));
    const n = Math.min(10, Math.max(1,count));
    const gap = 6;
    const topH = root.querySelector(".ntb-top-bar").offsetHeight;
    const vertical = root.clientHeight - topH - parseFloat(rs.paddingTop) - parseFloat(rs.paddingBottom) - 205 - 42;
    const compact = container.dataset.arenaLayout === "compact";
    const maxH = compact
      ? Math.max(138,Math.floor(Math.min(268,root.clientHeight*.31,vertical)))
      : Math.max(150,Math.min(340,vertical));
    const maxW = compact ? Math.min(148,Math.floor(maxH*.59)) : Math.min(180,maxH-135);
    const w = Math.max(20,Math.floor(Math.min(maxW,(available-(n-1)*gap)/n)));
    const pad = compact ? (w < 105 ? 4 : 6) : (w < 105 ? 4 : 8);
    const innerGap = compact ? 3 : (w < 105 ? 3 : 4);
    // Preserve the full square QR, but leave more height for long artist/title
    // names instead of letting the QR dominate a small tablet card.
    const cover = Math.max(12,Math.min(w-2*pad-4,compact ? Math.floor(maxH*.45) : Infinity));
    const yearH = compact ? Math.max(20,Math.min(30,Math.floor(maxH*.13))) : (w < 105 ? 26 : 34);
    const rowH = compact ? maxH : Math.min(maxH,Math.max(190,cover+175));
    const textH = Math.max(24,rowH-cover-yearH-2*pad-3*innerGap-6);
    const artistH = Math.floor(textH/2);
    const titleH = textH-artistH;
    const props = {"--ntb-card-width":w,"--ntb-cover-size":cover,"--ntb-row-size":rowH,"--ntb-gap":gap,"--ntb-pad":pad,"--ntb-inner-gap":innerGap,"--ntb-year-h":yearH,"--ntb-artist-h":artistH,"--ntb-title-h":titleH,"--ntb-year-font":Math.max(15,Math.min(compact?27:30,w*.25)),"--ntb-artist-font":Math.max(9,Math.min(compact?12:13,w*.12)),"--ntb-title-font":Math.max(9,Math.min(compact?13:14,w*.13))};
    for (const [k,v] of Object.entries(props)) root.style.setProperty(k,`${v}px`);
    const markers=dock.querySelector(".arena-markers");
    if (markers) {
      markers.style.gridTemplateColumns=`repeat(${n}, ${w}px)`;
      markers.style.gap=gap+"px";
      if (markers.children.length!==n) markers.innerHTML="<i></i>".repeat(n);
      markers.hidden=count===0;
    }
    timelineRowEl.dataset.windowed = String(count>10);
    timelineRowEl.style.width = count>10 ? `${10*w+9*gap}px` : "100%";
    const start = Math.max(0, Math.min(count-10, Math.max(0,focus-4)));
    timelineRowEl.scrollLeft = start*(w+gap);
    windowInfo.hidden = count<=10;
    windowInfo.children[0].textContent = start ? `← ${start} davor` : "";
    windowInfo.children[1].textContent = count>10 ? `${start+1}–${Math.min(count,start+10)} von ${count}` : "";
    windowInfo.children[2].textContent = count-start-10>0 ? `${count-start-10} danach →` : "";
  }

  function fitTimelineText() {
    for (const el of timelineRowEl.querySelectorAll(".ntb-tcard-artist,.ntb-tcard-title")) {
      const span = el.firstElementChild;
      if (!span) continue;
      span.style.fontSize = "";
      let font = parseFloat(getComputedStyle(span).fontSize);
      while ((span.offsetHeight > el.clientHeight + 1 || span.scrollWidth > el.clientWidth + 1) && font > 7.5) {
        font -= .5;
        span.style.fontSize = `${font}px`;
      }
    }
  }

  function renderTimeline() {
    const activeCards = allCards.filter(
      (c) => Number(c?.playerIndex ?? c?.sideIndex ?? 0) === currentActivePlayerIndex
    );

    const hasPlaced = placedInsertIndex !== null && placedCardData !== null;
    const clampedIdx = hasPlaced
      ? Math.max(0, Math.min(placedInsertIndex, activeCards.length))
      : -1;

    const entries = [];
    const occurrences = new Map();
    for (let i = 0; i <= activeCards.length; i++) {
      if (hasPlaced && i === clampedIdx) {
        entries.push({
          key: `preview-${currentActivePlayerIndex}`,
          html: buildTimelineCardHtml(placedCardData, true, !placedCardRevealed),
          preview: !placedCardRevealed
        });
      }

      if (i < activeCards.length) {
        const card = activeCards[i];
        const identity = JSON.stringify([card.spotifyId || "",card.id ?? "",card.artist || "",card.title || "",card.year ?? ""]);
        const occurrence = occurrences.get(identity) || 0;
        occurrences.set(identity, occurrence + 1);
        entries.push({
          key: `card-${currentActivePlayerIndex}-${identity}-${occurrence}`,
          html: buildTimelineCardHtml(card, false, false),
          preview: false
        });
      }
    }

    if (hasPlaced) timelineFocus.set(currentActivePlayerIndex, clampedIdx);
    const focus = Math.max(0,Math.min(entries.length-1,timelineFocus.get(currentActivePlayerIndex) ?? 0));

    // Nur ein echter Wechsel des aktiven Spielers loest den Uebergang aus.
    const playerChanged = lastTimelinePlayerIndex !== null &&
      lastTimelinePlayerIndex !== currentActivePlayerIndex;
    lastTimelinePlayerIndex = currentActivePlayerIndex;
    const outgoing = playerChanged && !isDealingStartCards && !root.classList.contains("start-dealing") && !root.classList.contains("start-dock-in") && entries.length
      ? captureOutgoingTimeline()
      : null;

    // Vorhandene Karten und ihre aktuelle Bildschirmposition merken.
    const previous = new Map();
    for (const node of Array.from(timelineRowEl.children)) {
      if (!node.dataset.cardKey) continue;
      previous.set(node.dataset.cardKey, {
        node,
        rect: node.getBoundingClientRect()
      });
    }

    // Wenn sich nichts geändert hat, laufende Animationen nicht unterbrechen.
    const currentNodes = Array.from(timelineRowEl.children);
    if (
      currentNodes.length === entries.length &&
      entries.every((entry, i) =>
        currentNodes[i].dataset.cardKey === entry.key &&
        currentNodes[i]._ntbHtml === entry.html
      )
    ) {
      layoutTimeline(entries.length,focus);
      fitTimelineText();
      return;
    }

    // Bestehende Kartenelemente wiederverwenden statt neu aufzubauen.
    const nextNodes = entries.map((entry) => {
      const old = previous.get(entry.key)?.node;
      if (old && old._ntbHtml === entry.html) return old;

      const template = document.createElement("template");
      template.innerHTML = entry.html.trim();
      const node = template.content.firstElementChild;
      node.dataset.cardKey = entry.key;
      node._ntbHtml = entry.html;
      return node;
    });

    for (const { node } of previous.values()) {
      if (node._ntbMove) node._ntbMove.cancel();
    }

    const wanted = new Set(nextNodes);
    for (const node of Array.from(timelineRowEl.children)) {
      if (!wanted.has(node)) node.remove();
    }

    nextNodes.forEach((node, i) => {
      if (timelineRowEl.children[i] !== node) {
        timelineRowEl.insertBefore(node, timelineRowEl.children[i] || null);
      }
    });

    layoutTimeline(entries.length,focus);
    fitTimelineText();

    if (outgoing) {
      playTimelinePlayerChange(outgoing);
      return;
    }

    // Karten sanft von der bisherigen zur neuen Position bewegen.
    nextNodes.forEach((node, i) => {
      if (typeof node.animate !== "function") return;
      const old = previous.get(entries[i].key);
      const rect = node.getBoundingClientRect();

      if (old) {
        const dx = old.rect.left - rect.left;
        const dy = old.rect.top - rect.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          node._ntbMove = node.animate(
            [
              { transform: `translate(${dx}px, ${dy}px)` },
              { transform: "translate(0, 0)" }
            ],
            { duration: 450, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
          );
        }
      } else if (entries[i].preview) {
        node._ntbMove = node.animate(
          [
            { opacity: 0, transform: "scale(0.96)" },
            { opacity: 1, transform: "scale(1)" }
          ],
          { duration: 400, easing: "ease-out" }
        );
      }
    });
  }


  // Contact point on the 1672 x 941 room photograph. The front rim
  // stays visible below the card, including when "cover" crops the room.
  function alignPlateau() {
    const room = root.getBoundingClientRect();
    const stage = centerStage.getBoundingClientRect();
    const height = centerWrap.getBoundingClientRect().height;
    if (!room.width || !room.height || !height || !stage.height) return;
    const scaleY = container.dataset.arenaLayout === "compact"
      ? room.height / 941 : Math.max(room.width / 1672, room.height / 941);
    const contact = room.top + room.height / 2 + (495 - 941 / 2) * scaleY;
    // Keep room for the header and timeline when the reveal enlarges the card.
    const limit = Math.max(0, (stage.height - height) / 2 - 8);
    const offset = contact - (stage.top + (stage.height + height) / 2);
    const shift = Math.max(-limit, Math.min(limit, offset));
    // Relative positioning leaves the flex layout and the card flip untouched.
    const top = shift.toFixed(2) + "px";
    if (centerWrap.style.top !== top) centerWrap.style.top = top;
  }

  function positionWallEqualizers() {
    // All coordinates refer to the real 1672×941 arena graphic.
    const r=root.getBoundingClientRect(), stage=centerStage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const compact = container.dataset.arenaLayout === "compact";
    const coverScale=Math.max(r.width/1672,r.height/941);
    // On wide screens retain the original cover crop. On tablets keep the
    // whole image visible: the wall, floor and props use the same projection.
    const scaleX=compact ? r.width/1672 : coverScale;
    const scaleY=compact ? r.height/941 : coverScale;
    const ox=(r.width-1672*scaleX)/2-(stage.left-r.left);
    const oy=(r.height-941*scaleY)/2-(stage.top-r.top);
    const leftSlots=[...eqLeftEl.children], rightSlots=[...eqRightEl.children];
    // The safe wall panel is x=.167… .43 on the left and its mirror on the right.
    // Uniform angular spacing projected onto a curved wall, not a straight row.
    const thetaOuter=.825, thetaInner=.154, radius=.454;
    const project=u=>.5-radius*Math.sin(thetaOuter+(thetaInner-thetaOuter)*u);
    for(let i=0;i<barsPerSide;i++){
      const u=i/(barsPerSide-1), x=project(u);
      const nearOuter=1-u;
      const previous=project(Math.max(0,u-1/(barsPerSide-1)));
      const next=project(Math.min(1,u+1/(barsPerSide-1)));
      const pitch=1672*(next-previous)/((i===0||i===barsPerSide-1)?1:2);
      const slotWidth=Math.min(13,pitch*.76)*scaleX;
      // The top edge of the copper floor trim is curved in the image.
      // Keep every column safely above that edge; never cross a side pillar.
      const wallEdge=348+80*Math.pow(x-.5,2);
      const baseline=wallEdge-(14+3*u);
      const height=(109+21*nearOuter)*scaleY;
      const segment=(9.5+1.3*nearOuter)*scaleY;
      const opacity=Math.min(1,.15+Math.min(i,barsPerSide-1-i)/3);
      for(const [slot,normX] of [[leftSlots[i],x],[rightSlots[barsPerSide-1-i],1-x]]){
        if(!slot)continue;
        slot.style.left=(ox+1672*scaleX*normX)+"px";
        slot.style.top=(oy+baseline*scaleY)+"px";
        slot.style.width=slotWidth+"px";
        slot.style.height=height+"px";
        slot.style.opacity=opacity;
        slot.style.setProperty("--segment",segment+"px");
        slot.style.setProperty("--lit",(segment*.76)+"px");
        // Prevent crop-induced leakage at the visible margins on narrower screens.
        const localX=ox+1672*scaleX*normX;
        slot.style.visibility=localX-slotWidth/2<5||localX+slotWidth/2>stage.width-5?"hidden":"visible";
      }
    }
  }
  function renderAll() {
    renderTopBar();
    renderCenterCard();
    renderTimeline();
    positionWallEqualizers();
    alignPlateau();
  }

  // Öffentliche API (kompatibel zu bestehenden Aufrufen)
  window.setBoardCards = function (cards = [], _activeIndex = -1, playerCount = currentPlayerCount) {
    allCards = Array.isArray(cards) ? [...cards] : [];
    if (playerCount) currentPlayerCount = Math.max(1, Number(playerCount) || 1);
    renderAll();
  };

  window.setBoardTurnState = function (state = {}) {
    currentPlayerCount = Math.max(1, Number(state.playerCount) || 1);
    currentActivePlayerIndex = Math.max(0, Math.min(currentPlayerCount - 1, Number(state.activePlayerIndex) || 0));
    playerProfiles = Array.isArray(state.players) ? state.players : [];
    currentRound = Number(state.roundNumber) || 1;
    currentPhase = state.phase || "normal";
    currentTiebreakRound = Number(state.tiebreakRound) || 1;
    currentTiebreakPlacement = currentPhase==="tiebreak"?String(state.tiebreakPlacement||""):"";
    maxGoalCards = Number(state.targetCards) || 10;
    streakByPlayer = state.streaks && typeof state.streaks === "object" ? {...state.streaks} : streakByPlayer;
    const showTurn = state.turnKey ?? `${currentRound}/${currentActivePlayerIndex}/${currentTiebreakRound}`;
    if (!isResolving) {
      tone(); stats();
      const score=Number(playerProfiles[currentActivePlayerIndex]?.score ?? 0);
      if (currentPhase === "tiebreak" && (lastShowPhase !== "tiebreak"||currentTiebreakPlacement!==lastTiebreakPlacement)) banner(currentTiebreakPlacement?("STECHEN UM "+currentTiebreakPlacement.toUpperCase()):"STECHRUNDE BEGINNT");
      else if (showTurn !== lastShowTurn && currentPhase === "normal" && score === maxGoalCards-1) banner("MATCH POINT");
    }
    lastShowTurn=showTurn; lastShowPhase=currentPhase; lastTiebreakPlacement=currentTiebreakPlacement;
    renderTopBar();
  };

  window.clearBoardGuess = function (timing) {
    stopTurnFocus();
    beginEqualizerTurn(timing);
    entryAnimation?.cancel(); showResult.hidden=true; tone();
    placedInsertIndex = null;
    placedCardData = null;
    placedCardRevealed = false;
    currentGuessCard = null;
    guessCardVisible = false;
    guessCardRevealed = false;
    renderAll();
  };

  window.showGuessCardOnTable = function (cardData = {}) {
    placedInsertIndex = null;
    placedCardData = null;
    placedCardRevealed = false;
    currentGuessCard = cardData || {};
    guessCardVisible = true;
    guessCardRevealed = false;
    renderAll();
  };

 window.dealCardFromCenter = function (cardData = {}, targetPlayerIndex = 0) {
    currentActivePlayerIndex = (((Number(targetPlayerIndex) || 0) % currentPlayerCount) + currentPlayerCount) % currentPlayerCount;
    currentGuessCard = cardData || {};
    guessCardVisible = false;
    guessCardRevealed = false;
    renderTopBar();

    if (typeof window.slideCardFromLeftToTimeline === "function") {
      window.slideCardFromLeftToTimeline(cardData, currentActivePlayerIndex, null);
    } else {
      renderTimeline();
    }
  };

    window.slideCardFromLeftToTimeline = function (
    cardData = {},
    targetPlayerIndex = 0,
    slotPosition = null,
    onComplete = null
  ) {
    currentActivePlayerIndex =
      (((Number(targetPlayerIndex) || 0) % currentPlayerCount)
      + currentPlayerCount) % currentPlayerCount;

    const dockEl = timelineRowEl.closest(".ntb-timeline-dock");

    if (!dockEl) {
      if (typeof onComplete === "function") onComplete();
      else renderAll();
      return;
    }

    const oldCard = dockEl.querySelector(".ntb-slide-from-left");
    if (oldCard) oldCard.remove();

    const rowRect = timelineRowEl.getBoundingClientRect();
    const dockRect = dockEl.getBoundingClientRect();
    const dockStyle = getComputedStyle(dockEl);

    const cardEl = document.createElement("div");
    cardEl.className = "ntb-slide-from-left";
    cardEl.style.position = "absolute";
    cardEl.style.zIndex = "45";
    cardEl.style.pointerEvents = "none";

    cardEl.innerHTML = buildTimelineCardHtml(
      cardData || {}, false, false
    );

    const innerCard = cardEl.firstElementChild;
    cardEl.querySelectorAll("button[data-hitster-track]").forEach(button=>button.tabIndex=-1);

    // Tatsächliche Kartengröße im Zeitstrahl ermitteln
    const testCard = innerCard.cloneNode(true);
    testCard.style.visibility = "hidden";

    timelineRowEl.appendChild(testCard);

    const cardRect = testCard.getBoundingClientRect();
    const cardWidth = cardRect.width;
    const cardHeight = cardRect.height;

    testCard.remove();

    const borderLeft = parseFloat(dockStyle.borderLeftWidth) || 0;
    const borderTop = parseFloat(dockStyle.borderTopWidth) || 0;

    const startLeft = -cardWidth - 30;

    const targetLeft =
      rowRect.left - dockRect.left - borderLeft
      + rowRect.width / 2 - cardWidth / 2;

    cardEl.style.left = `${startLeft}px`;
    cardEl.style.top = `${cardRect.top - dockRect.top - borderTop}px`;
    cardEl.style.width = `${cardWidth}px`;
    cardEl.style.height = `${cardHeight}px`;

    innerCard.style.width = "100%";
    innerCard.style.height = "100%";
    innerCard.style.maxWidth = "none";
    innerCard.style.transform = "none";

    cardEl.style.transition =
      "transform 650ms cubic-bezier(0.22, 1, 0.36, 1)";

    dockEl.appendChild(cardEl);

    cardEl.getBoundingClientRect();

    let finished = false;

    function finishAnimation() {
      if (finished) return;
      finished = true;

      cardEl.remove();

      if (typeof onComplete === "function") {
        onComplete();
      } else {
        renderTopBar();
        renderTimeline();
      }
    }

    cardEl.addEventListener(
      "transitionend",
      finishAnimation,
      { once: true }
    );

    requestAnimationFrame(() => {
      cardEl.style.transform =
        `translate3d(${targetLeft - startLeft}px, 0, 0)`;
    });

    setTimeout(finishAnimation, 750);
  };

  window.openHandFocusWithGuessCard = function (cardData = null) {
    if (cardData) {
      window.showGuessCardOnTable(cardData);
    } else if (currentGuessCard) {
      guessCardVisible = true;
      renderCenterCard();
    }
  };

  window.placeGuessCardInSlot = function (insertIndex = 0, cardData = null) {
    placedCardData = cardData || currentGuessCard || {};
    placedInsertIndex = Math.max(0, Number(insertIndex) || 0);
    placedCardRevealed = false;

    // Die verdeckte Karte bleibt bis zur Auflösung in der Mitte.
    currentGuessCard = placedCardData;
    guessCardVisible = true;
    guessCardRevealed = false;
    renderAll();
  };

  // 750 ms Drehung, 3500 ms Ergebnis, 850 ms Teleport.
  // Die endgültige Kartenliste wird erst beim Teleport übernommen.
  window.playTokenAward = async function(playerIndex,balance){
    if(!root.isConnected)return;
    const host=root.getBoundingClientRect(), target=playersStripEl.children[playerIndex]?.querySelector('.ntb-token-balance')||playersStripEl.children[playerIndex];
    const tr=target?.getBoundingClientRect();
    const x=host.width/2,y=host.height*.43;
    const token=document.createElement('div');token.setAttribute('aria-hidden','true');token.style.cssText=`position:absolute;z-index:200;pointer-events:none;left:${x}px;top:${y}px;width:76px;height:76px;display:grid;place-items:center;transform:translate(-50%,-50%);border-radius:50%;border:5px double #ffca9e;background:radial-gradient(circle at 30% 20%,#ffddb7,#c78959 50%,#784b32);box-shadow:0 0 35px #dc8c59aa;color:#38251e;font-size:36px;font-weight:bold`;token.textContent='♫';
    const label=document.createElement('div');label.textContent='+1 Token';label.style.cssText=`position:absolute;z-index:201;pointer-events:none;left:0;right:0;top:${y+45}px;text-align:center;color:#ffca9e;text-shadow:0 0 18px #dc8c59;font:900 23px Arial`;
    root.append(token,label);
    try{
      if(matchMedia('(prefers-reduced-motion: reduce)').matches){await new Promise(r=>setTimeout(r,550));return;}
      const dx=tr?tr.left+tr.width/2-host.left-x:0,dy=tr?tr.top+tr.height/2-host.top-y:-100;
      label.animate([{opacity:0},{opacity:1,offset:.25},{opacity:1,offset:.65},{opacity:0}],{duration:1600,fill:'both'});
      await token.animate([{opacity:0,transform:'translate(-50%,-50%) scale(.25) rotateY(90deg)'},{opacity:1,transform:'translate(-50%,-50%) scale(1)',offset:.28},{opacity:1,transform:'translate(-50%,-50%) scale(1)',offset:.60},{opacity:0,transform:`translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) scale(.22)`}],{duration:1600,easing:'ease-in-out',fill:'both'}).finished;
      if(target?.isConnected){if(Number.isFinite(balance)&&target.classList.contains('ntb-token-balance'))target.textContent='♫ '+balance;target.animate([{filter:'brightness(2)'},{filter:'none'}],{duration:450});}
    }catch(e){console.warn('Tokenanimation',e);}finally{token.remove();label.remove();}
  };

  window.resolvePlacedCard = function (
    isCorrect = true, revealedCardData = null, onComplete = null, finalCards = null, beforeTeleport = null, beginEarlyFade = null, beforeFade = null
  ) {
    if (isResolving) return;
    finishTimelineTransition();
    stopTurnFocus();
    const finalCard = revealedCardData || placedCardData || currentGuessCard || {};
    const slot = placedInsertIndex;
    const stage = centerCardEl.closest(".ntb-center-stage");
    entryAnimation?.cancel();
    const startSize = centerCardEl.offsetHeight;
    const startWidth = centerCardEl.offsetWidth;
    const availableWidth = stage.clientWidth - 2 * Math.min(120, stage.clientWidth * .12) - 2 * parseFloat(getComputedStyle(stage).columnGap || "0");
    const availableHeight = stage.clientHeight - 24;
    const targetSize = Math.max(startSize, Math.min(startSize * 1.85, availableWidth, availableHeight));
    const preview = timelineRowEl.querySelector(".ntb-tcard.mystery");
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const play = (el, frames, options) => {
      if (!el || typeof el.animate !== "function") return null;
      return el.animate(frames, options);
    };

    currentGuessCard = finalCard;
    guessCardVisible = true;
    renderCenterCard();
    entryAnimation?.cancel();
    showWave.classList.remove("run");
    isResolving = true;
    showEvent.hidden=true; clearTimeout(showEventTimer);
    const scores=Array.from({length:currentPlayerCount},(_,i)=>allCards.filter(c=>Number(c.playerIndex ?? c.sideIndex ?? 0)===i).length);
    const beforeScore=scores[currentActivePlayerIndex] || 0;
    const otherBest=Math.max(-1,...scores.filter((_,i)=>i!==currentActivePlayerIndex));
    const newLeader=currentPhase!=="tiebreak" && isCorrect && currentPlayerCount>1 && beforeScore<=otherBest && beforeScore+1>otherBest;
    const nextStreak=isCorrect ? Number(streakByPlayer[playerKey()] || 0)+1 : 0;
    centerCardEl.classList.add("ntb-resolving");
    // Startgröße fixieren, dann den echten Layout-Platz vergrößern.
    centerCardEl.style.width = `${startWidth}px`;
    centerCardEl.style.height = `${startSize}px`;
    centerCardEl.getBoundingClientRect();
    centerCardEl.style.width = `${Math.round(targetSize * .77)}px`;
    centerCardEl.style.height = `${targetSize}px`;

    function particles(el, parent) {
      const r = el.getBoundingClientRect();
      const pr = parent.getBoundingClientRect();
      for (let i = 0; i < 36; i++) {
        const dot = document.createElement("span");
        dot.className = "ntb-teleport-particle";
        const x = Math.random() * r.width;
        const y = Math.random() * r.height;
        dot.style.left = `${r.left - pr.left + x}px`;
        dot.style.top = `${r.top - pr.top + y}px`;
        parent.appendChild(dot);
        const dx = (x - r.width / 2) * .75 + (Math.random() - .5) * 70;
        const dy = (y - r.height / 2) * .65 - 25;
        const anim = play(dot, [
          { opacity: 1, transform: "scale(1.3)" },
          { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(0)` }
        ], { duration: 550 + Math.random() * 250, easing: "ease-out", fill: "forwards" });
        if (anim) anim.onfinish = () => dot.remove();
        setTimeout(() => dot.remove(), 850);
      }
    }

    async function reveal() {
      // Gleicher Energieaufbau bei beiden Ergebnissen, parallel zur bestehenden Auflösung.
      if (preview) {
        preview.classList.add("ntb-preview-charging");
      }
      let flip = play(centerCardEl, [
        { transform: "rotateY(0deg)" }, { transform: "rotateY(90deg)" }
      ], { duration: 375, easing: "ease-in", fill: "forwards" });
      await wait(375);
      renderRevealedCenter(finalCard);
      fitRevealedCenterText();
      if (flip) flip.cancel();
      flip = play(centerCardEl, [
        { transform: "rotateY(-90deg)" }, { transform: "rotateY(0deg)" }
      ], { duration: 375, easing: "ease-out" });
      await wait(375);
      fitRevealedCenterText();
      centerCardEl.classList.add(isCorrect ? "ntb-correct" : "ntb-wrong");
      tone(isCorrect ? "correct" : "wrong");
      stats(beforeScore+(isCorrect?1:0),nextStreak);
      const resultLeft=showResult.children[0], resultRight=showResult.children[1];
      resultLeft.textContent=isCorrect?"RICHTIG!":"FALSCH!";
      const sub=document.createElement("small"); sub.textContent=isCorrect?"+1 Karte":"Keine neue Karte"; resultLeft.appendChild(sub);
      const remaining=maxGoalCards-beforeScore-(isCorrect?1:0);
      resultRight.textContent=newLeader?"NEUE FÜHRUNG":isCorrect && currentPhase!=="tiebreak" && remaining===0?"ZIEL ERREICHT":isCorrect && currentPhase!=="tiebreak" && remaining>0?`${remaining} bis zum Ziel`:"";
      showResult.hidden=false;
      await wait(1900);
      if(typeof beforeFade === "function")await beforeFade();
      let earlyFadeAt = null;
      if (typeof beginEarlyFade === "function") {
        try { earlyFadeAt = beginEarlyFade(); } catch (error) { console.warn("Fade-out:", error); }
      }
      if (Number.isFinite(earlyFadeAt)) {
        eqFadeFrom = eqEnvelope;
        eqPhaseAt = earlyFadeAt;
        eqPhase = "early-window-fade";
      }
      await wait(1600);
      showResult.hidden=true;
      // Den bisherigen Titel nach dem Ausklang beenden, bevor der nächste Zug beginnt.
      if (typeof beforeTeleport === "function") {
        try {
          if (await beforeTeleport() === true) {
            eqFadeFrom = eqEnvelope;
            eqPhaseAt = performance.now();
            eqPhase = "direct-handoff";
          }
        } catch (error) { console.warn("Musikwechsel vor Teleport:", error); }
      }

      // Beide Effekte beginnen im selben Bild: Mitte verschwindet,
      // und die Karte materialisiert sich an der gewählten Stelle.
      const vanish = play(centerCardEl, [
        { opacity: 1, filter: "brightness(1)", clipPath: "inset(0 0 0 0)" },
        { opacity: .8, filter: "brightness(2)", clipPath: "inset(0 0 0 0)", offset: .18 },
        { opacity: 0, filter: "brightness(2.5)", clipPath: "inset(100% 0 0 0)" }
      ], { duration: 850, easing: "ease-in-out", fill: "forwards" });
      if (isCorrect) {
        particles(centerCardEl, stage);
        if (Array.isArray(finalCards)) allCards = [...finalCards];
        else if (slot !== null) {
          const indices = allCards.map((c, i) => Number(c.playerIndex ?? c.sideIndex ?? 0) === currentActivePlayerIndex ? i : -1).filter(i => i >= 0);
          const at = indices[slot] ?? (indices.length ? indices[indices.length - 1] + 1 : allCards.length);
          allCards.splice(at, 0, { ...finalCard, playerIndex: currentActivePlayerIndex, sideIndex: currentActivePlayerIndex });
        }
        placedInsertIndex = null;
        placedCardData = null;
        placedCardRevealed = false;
        renderTimeline();
        const target = timelineRowEl.children[slot ?? 0];
        play(target, [
          { opacity: 0, filter: "brightness(3)", clipPath: "inset(100% 0 0 0)" },
          { opacity: 1, filter: "brightness(1.8)", clipPath: "inset(0 0 0 0)", offset: .68 },
          { opacity: 1, filter: "brightness(1)", clipPath: "inset(0 0 0 0)" }
        ], { duration: 850, easing: "ease-out" });
        if (target) {
          play(target, [ { borderColor: "#86efac", boxShadow: "0 0 24px #4ade80" },
            { borderColor: "rgba(255,255,255,.24)", boxShadow: "0 8px 20px rgba(0,0,0,.45)" } ], { duration: 1200 });
        }
      } else if (preview) {
        preview.classList.add("ntb-preview-wrong");
        play(preview, [ { opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.92)" } ],
          { duration: 550, fill: "forwards" });
        await wait(550);
        placedInsertIndex = null;
        placedCardData = null;
        placedCardRevealed = false;
        renderTimeline();
        await wait(300);
      } else {
        await wait(850);
      }
      if (isCorrect) await wait(850);
      // Mitte verstecken; der Equalizer bleibt bis zum Musik-Fade aktiv.
      centerCardEl.classList.add("hidden-state");
      centerCardEl.style.opacity = "0";
      if (vanish) vanish.cancel();
      centerCardEl.style.width = "";
      centerCardEl.style.height = "";
      if (!Number.isFinite(earlyFadeAt)) await wait(150);
    }

    reveal().catch(error => console.error("Auflösungsanimation:", error)).finally(() => {
      if (Array.isArray(finalCards)) allCards = [...finalCards];
      placedInsertIndex = null;
      placedCardData = null;
      placedCardRevealed = false;
      currentGuessCard = null;
      guessCardVisible = false;
      guessCardRevealed = false;
      centerCardEl.classList.remove("ntb-resolving", "ntb-correct", "ntb-wrong", "flipping", "ntb-copper-back");
      centerCardEl.style.removeProperty("--ntb-revealed-accent");
      centerCardEl.style.width = "";
      centerCardEl.style.height = "";
      centerCardEl.style.opacity = "";
      isResolving = false;
      streakByPlayer[playerKey()]=nextStreak;
      showResult.hidden=true; tone();
      renderAll();
      if (typeof onComplete === "function") onComplete();
    });
  };

  window.setBoardHandFocus = function () {};

  // Inszenierung von Spielbeginn und Finale, pro Spielfeldinstanz.
  let isDealingStartCards = false;
  const sceneWait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const sceneAlive = () => container.isConnected && container.contains(root);
  const sceneOverlay = document.createElement("div");
  sceneOverlay.className = "scene-overlay"; sceneOverlay.hidden = true; root.appendChild(sceneOverlay);
  function scene(kind, kicker, title, sub) {
    sceneOverlay.className = "scene-overlay " + kind;
    sceneOverlay.innerHTML = `<div class="scene-copy"><div class="scene-kicker">${escapeHtml(kicker)}</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(sub)}</p></div>`;
    sceneOverlay.hidden = false;
  }
  // Alle Startkarten bleiben in der gemeinsamen Übersicht sichtbar.
  window.playBoardIntro = async function (starters, state) {
    if (isDealingStartCards) return;
    isDealingStartCards = true;
    const profiles = state.players || [];
    const first = state.activePlayerIndex || 0;
    const received = [];
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const name = i => profiles[i]?.name || `Spieler ${i+1}`;
    const rows = starters.length > 4 ? 2 : 1;
    const cols = Math.max(1, Math.ceil(starters.length / rows));
    let observer, grid, exitAnimation;
    function update(index) {
      allCards = [...received];
      window.setBoardTurnState({...state,activePlayerIndex:index,players:profiles.map((p,i)=>({...p,score:received.filter(c=>c.playerIndex===i).length,cardsCount:received.filter(c=>c.playerIndex===i).length}))});
      renderAll();
    }
    function layoutGallery() {
      if (!grid || !sceneAlive()) return;
      const style=getComputedStyle(grid), gapX=parseFloat(style.columnGap)||0, gapY=parseFloat(style.rowGap)||0;
      const rowH=(grid.clientHeight-gapY*(rows-1))/rows;
      const colW=(grid.clientWidth-gapX*(cols-1))/cols;
      if(rowH<=0||colW<=0)return;
      const h=Math.max(60,Math.floor(Math.min(rows===1?448:268,rowH-46,(colW-10)/.77)));
      sceneOverlay.style.setProperty("--deal-card-h",h+"px");
      sceneOverlay.style.setProperty("--deal-card-w",Math.floor(h*.77)+"px");
      for(const el of grid.querySelectorAll(".ntb-rev-artist,.ntb-rev-title")){
        const span=el.firstElementChild;if(!span)continue;
        span.style.fontSize="";
        let fs=parseFloat(getComputedStyle(span).fontSize);
        while(fs>7&&(span.scrollHeight>el.clientHeight+1||span.scrollWidth>el.clientWidth+1)){
          fs-=.5;span.style.fontSize=fs+"px";
        }
      }
    }
    try {
      root.classList.add("start-dealing","start-gallery-running");
      window.clearBoardGuess(); update(first);
      sceneOverlay.className="scene-overlay start-gallery";
      sceneOverlay.style.setProperty("--deal-cols",cols);
      sceneOverlay.style.setProperty("--deal-rows",rows);
      sceneOverlay.innerHTML=`<header class="start-deal-header"><h1>Startkarten</h1><p class="start-deal-progress">0 / ${starters.length} verteilt</p></header>
        <div class="start-deal-grid"></div><footer class="start-deal-footer" aria-live="polite">Die Karten werden verteilt</footer>`;
      sceneOverlay.hidden=false;
      grid=sceneOverlay.querySelector(".start-deal-grid");
      const progress=sceneOverlay.querySelector(".start-deal-progress");
      const footer=sceneOverlay.querySelector(".start-deal-footer");
      const slots=starters.map(card=>{
        const slot=document.createElement("div");
        slot.className="start-deal-slot";
        slot.innerHTML=`<div class="start-deal-name" title="${escapeHtml(name(card.playerIndex))}">${escapeHtml(name(card.playerIndex))}</div>
          <div class="start-deal-card"><div class="start-deal-flip">
            <div class="start-deal-back"></div>
            <div class="start-deal-front" aria-hidden="true"><div class="ntb-center-revealed" style="${cardColorStyle(card)}">
              <div class="ntb-rev-year">${escapeHtml(card.year||"")}</div><div class="ntb-rev-artist"><span>${escapeHtml(card.artist||"")}</span></div>
              ${cardCoverHtml(card,"ntb-rev-cover")}<div class="ntb-qr-label">AUF SPOTIFY</div><div class="ntb-rev-title"><span>${escapeHtml(card.title||"")}</span></div>
            </div></div></div></div>`;
        slot.querySelectorAll("button[data-hitster-track]").forEach(button=>button.tabIndex=-1);
        grid.appendChild(slot);return slot;
      });
      layoutGallery();
      if(typeof ResizeObserver==="function"){observer=new ResizeObserver(layoutGallery);observer.observe(grid);}
      window.addEventListener("resize",layoutGallery);
      await sceneWait(reduced?400:1100);
      for(let i=0;i<starters.length;i++){
        if(!sceneAlive())return;
        const card=starters[i], slot=slots[i];
        footer.textContent=`Startkarte für ${name(card.playerIndex)}`;
        slot.classList.add("dealing");
        await sceneWait(reduced?120:320);if(!sceneAlive())return;
        slot.classList.add("revealed");
        await sceneWait(reduced?100:680);if(!sceneAlive())return;
        slot.querySelector(".start-deal-front").setAttribute("aria-hidden","false");
        received.push(card);update(card.playerIndex);
        progress.textContent=`${received.length} / ${starters.length} verteilt`;
        await sceneWait(reduced?650:1500);
        slot.classList.remove("dealing");
      }
      if(!sceneAlive())return;
      slots[starters.findIndex(c=>c.playerIndex===first)]?.classList.add("next-player");
      footer.textContent=`${name(first)} beginnt`;
      await sceneWait(reduced?1000:2700);if(!sceneAlive())return;
      update(first);
      root.classList.add("start-dock-in");
      root.classList.remove("start-dealing","start-gallery-running");
      renderAll();
      if(!reduced&&sceneOverlay.animate){
        exitAnimation=sceneOverlay.animate([{opacity:1},{opacity:0}],{duration:700,easing:"ease-in-out",fill:"forwards"});
        await exitAnimation.finished.catch(()=>{});
      }
    } finally {
      observer?.disconnect();window.removeEventListener("resize",layoutGallery);
      sceneOverlay.hidden=true;exitAnimation?.cancel();
      sceneOverlay.className="scene-overlay";sceneOverlay.replaceChildren();
      for(const prop of ["--deal-cols","--deal-rows","--deal-card-h","--deal-card-w"])sceneOverlay.style.removeProperty(prop);
      root.classList.remove("start-dealing","start-gallery-running","start-dock-in");
      isDealingStartCards=false;
      if(sceneAlive()){allCards=[...starters];window.setBoardTurnState({...state,activePlayerIndex:first});renderAll();}
    }
  };
  window.playBoardFinale = async function(winners, score) {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    stopTurnFocus();
    clearTimeout(showEventTimer);showEvent.hidden=true;showResult.hidden=true;tone("tie");
    eqPhase = "end"; eqPhaseAt = performance.now(); eqFadeFrom = eqEnvelope; eqHasSong = false;
    await sceneWait(reduced?100:750);if(!sceneAlive())return;
    const names = winners.map(w=>w.name || "Spieler");
    scene("end","SPIEL BEENDET",names.length>1?names.join(" & ").toUpperCase()+" GEWINNEN!":names.length?names[0].toUpperCase()+" GEWINNT!":"SPIEL BEENDET!",`${score} ${score===1?"Karte":"Karten"} · Herzlichen Glückwunsch`);
    await sceneWait(reduced?300:2800);
  };
  // Kompatibilität für ältere App-Versionen.
  window.dealStartingCardsFromCenter = function(cardsList,playerCount,onComplete){
    window.playBoardIntro(cardsList,{playerCount,activePlayerIndex:0,players:Array.from({length:playerCount},(_,i)=>playerProfiles[i]||{name:`Spieler ${i+1}`}),roundNumber:1,targetCards:maxGoalCards}).catch(console.error).finally(()=>onComplete?.());
  };

  // Equalizer: echte Pegel, falls vorhanden; andernfalls nur Rhythmus-Simulation.
  // Die Huelle folgt dem Fade-out ab Zugwechsel; kein Stillstand zwischen Songs.
  let startTime = performance.now();
  function animateEqualizer(now) {
    if (!root.isConnected) { currentAnimFrameId = null; return; }
    currentAnimFrameId = requestAnimationFrame(animateEqualizer);
    const dt = Math.max(0, Math.min(64, now - eqLastFrame));
    eqLastFrame = now;
    const t = (now - startTime) * .001;
    eqEnvelope = root.closest("#three-board")?.classList.contains("game-paused") ? 0 : equalizerIntensity(now);
    const reduced = eqMotionPreference.matches;
    const hasLiveAudio = Boolean(analyser && freqData);
    if (hasLiveAudio) analyser.getByteFrequencyData(freqData);
    const hasExternal = externalAudioLevels && now - lastExternalUpdate < 1500;
    // Dezente Bühne statt abruptem Ein- und Ausschalten; Farben bleiben bestehen.
    lightLayer.style.opacity = String(isDealingStartCards ? 1 : .42 + .58 * eqEnvelope);
    const beatPhase = (t * 1.85) % 1; // künstlicher Puls, keine Spotify-BPM
    const kick = Math.exp(-beatPhase * 8);
    const offbeat = Math.exp(-((beatPhase + .5) % 1) * 11);
    for (let i = 0; i < barsPerSide; i++) {
      const x = (i + .5) / barsPerSide;
      const centerWeight = Math.sin(x * Math.PI);
      let level;
      if (hasLiveAudio) {
        const bin = Math.min(Math.floor(x * freqData.length * .7), freqData.length - 1);
        level = (freqData[bin] / 255) * (.45 + .65 * centerWeight);
      } else if (hasExternal) {
        const idx = Math.min(externalAudioLevels.length - 1, Math.floor(x * externalAudioLevels.length));
        level = Math.max(0, Math.min(1, Number(externalAudioLevels[idx]) || 0)) * (.45 + .65 * centerWeight);
      } else {
        const rhythm = .13 + .47 * kick * (1 - x * .55) + .21 * offbeat * x;
        const detail = .10 + .14 * Math.sin(t * (6 + x * 7) + i * 1.53) + .07 * Math.sin(t * 3.9 - i * .73);
        level = Math.max(0, Math.min(1, (rhythm + detail) * (.32 + .68 * centerWeight)));
      }
      if (reduced) level = .23 * centerWeight;
      const desired = eqEnvelope * level;
      const smooth = desired > eqLevels[i] ? 65 : 145;
      eqLevels[i] += (desired - eqLevels[i]) * (1 - Math.exp(-dt / smooth));
      const heightPercent=2.5+Math.pow(Math.min(1,Math.max(0,eqLevels[i])),.66)*97.5;
      leftBars[i].style.height=`${heightPercent}%`;
      rightBars[barsPerSide - 1 - i].style.height=`${heightPercent}%`;
    }
  }
  currentAnimFrameId = requestAnimationFrame(animateEqualizer);

  currentResizeHandler = function () {
    if (!container.isConnected) return;
    fitArenaFrame();
    finishTimelineTransition();
    renderAll();
    fitTurnFocus();
    if (isResolving) fitRevealedCenterText();
  };
  window.addEventListener("resize", currentResizeHandler);
  document.addEventListener("fullscreenchange", currentResizeHandler);
  document.addEventListener("webkitfullscreenchange", currentResizeHandler);
  if (typeof ResizeObserver === "function") {
    currentArenaObserver = new ResizeObserver(() => {
      if (!container.isConnected) { currentArenaObserver?.disconnect(); return; }
      if (fitArenaFrame()) currentResizeHandler();
      else {
        alignPlateau();
        if (!isResolving) fitTurnFocus();
      }
    });
    currentArenaObserver.observe(container);
    currentArenaObserver.observe(centerStage);
    currentArenaObserver.observe(centerWrap);
  }
  fitArenaFrame();
  renderAll();

  container._boardInstance = {
    isConnected: () => container.isConnected && container.contains(root),
    resize: () => { fitArenaFrame(); renderAll(); fitTurnFocus(); }
  };
};
