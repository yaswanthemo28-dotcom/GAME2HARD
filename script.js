(() => {
  "use strict";

  const WIDTH = 1280;
  const HEIGHT = 720;
  const STRING_START = 180;
  const STRING_END = 1100;
  const STRING_LENGTH = STRING_END - STRING_START;
  const MAX_TENSION_BLOCKS = 8;
  const RULER_MARKS = [
    { value: 1 / 5, label: "1/5" },
    { value: 1 / 4, label: "1/4" },
    { value: 1 / 3, label: "1/3" },
    { value: 2 / 5, label: "2/5" },
    { value: 1 / 2, label: "1/2" },
    { value: 3 / 5, label: "3/5" },
    { value: 2 / 3, label: "2/3" },
    { value: 3 / 4, label: "3/4" },
    { value: 4 / 5, label: "4/5" }
  ];
  const RATIOS = [
    { num: 2, den: 1, label: "Octave" },
    { num: 3, den: 2, label: "Fifth" },
    { num: 4, den: 3, label: "Fourth" },
    { num: 5, den: 4, label: "Major Third" },
    { num: 5, den: 3, label: "Major Sixth" },
    { num: 6, den: 5, label: "Minor Third" },
    { num: 3, den: 1, label: "Twelfth" }
  ];
  const COMPLEX_RATIOS = [
    { num: 7, den: 4, label: "Harmonic Seventh" },
    { num: 8, den: 5, label: "Minor Sixth" },
    { num: 9, den: 8, label: "Whole Tone" }
  ];
  const BASE_FREQUENCIES = [110, 146.83, 196];
  const gameState = {
    status: "START",
    score: 0,
    combo: 0,
    maxCombo: 0,
    timeLeft: 45.0,
    activeRigIndex: 0,
    targetRatio: { num: 3, den: 2, label: "Fifth", tolerance: 0.028 },
    targetPos: 2 / 5,
    tolerance: 0.028,
    difficultyLevel: 0,
    totalCleanPasses: 0,
    totalPlucks: 0,
    finalAccuracy: 0,
    earnedTitle: "Apprentice",
    newRecord: false,
    scoreSaved: false,
    highScores: [],
    tuningForkCharges: 0,
    recentRigIds: [],
    timeOnRig: 0,
    bonusBannerTimer: 0,
    cameraShake: 0,
    hitStopTimer: 0,
    rigs: [0, 1, 2].map((index) => ({
      y: 154 + index * 172,
      baseFreq: BASE_FREQUENCIES[index],
      bridgePos: 0.5,
      bridgeVelocity: 0,
      dragTarget: null,
      snapTarget: null,
      snapGlint: null,
      snapGlintTimer: 0,
      autoGlideTarget: null,
      vibrationAmp: 0,
      vibrationTime: 0,
      vibrationPhase: 0,
      tensionBlocks: [],
      nodes: [],
      stress: 0,
      jammedTimer: 0,
      bumpCooldown: 0,
      dustCooldown: 0
    })),
    particles: [],
    floatingTexts: [],
    chimes: []
  };

  class AudioEngine {
    constructor() {
      this.context = null;
      this.masterGain = null;
      this.noiseBuffer = null;
      this.activeSources = new Set();
      this.rub = null;
      this.muted = false;
    }

    initialize() {
      const AudioContextType = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextType) {
        liveStatus.textContent = "Web Audio is not available in this browser.";
        return false;
      }
      if (!this.context) {
        this.context = new AudioContextType();
        this.masterGain = this.context.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 1;
        this.masterGain.connect(this.context.destination);
      }
      if (this.context.state === "suspended") {
        this.context.resume().catch(() => {
          liveStatus.textContent = "Audio could not start. Check the browser's audio permissions.";
        });
      }
      return true;
    }

    trackSource(source, onEnded) {
      this.activeSources.add(source);
      source.addEventListener("ended", () => {
        this.activeSources.delete(source);
        source.disconnect();
        if (onEnded) onEnded();
      }, { once: true });
    }

    playPluck(freqLeft, freqRight, isClean) {
      if (!this.initialize() || this.muted) return;
      const now = this.context.currentTime;
      const filter = this.context.createBiquadFilter();
      const gain = this.context.createGain();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(isClean ? 3600 : 2100, now);
      filter.Q.setValueAtTime(0.65, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(isClean ? 0.2 : 0.14, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);
      filter.connect(gain);
      gain.connect(this.masterGain);

      let activeTones = 2;
      const cleanup = () => {
        activeTones -= 1;
        if (activeTones === 0) {
          filter.disconnect();
          gain.disconnect();
        }
      };
      [
        { type: "triangle", frequency: freqLeft },
        { type: "sine", frequency: freqRight }
      ].forEach((tone) => {
        const oscillator = this.context.createOscillator();
        oscillator.type = tone.type;
        oscillator.frequency.setValueAtTime(tone.frequency, now);
        oscillator.connect(filter);
        this.trackSource(oscillator, cleanup);
        oscillator.start(now);
        oscillator.stop(now + 1.4);
      });
    }

    playTensionBump() {
      if (!this.initialize() || this.muted) return;
      const now = this.context.currentTime;
      const oscillator = this.context.createOscillator();
      const filter = this.context.createBiquadFilter();
      const gain = this.context.createGain();
      oscillator.type = "sawtooth";
      oscillator.frequency.setValueAtTime(92, now);
      oscillator.frequency.exponentialRampToValueAtTime(43, now + 0.13);
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(260, now);
      filter.Q.setValueAtTime(4.5, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
      oscillator.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      this.trackSource(oscillator, () => {
        filter.disconnect();
        gain.disconnect();
      });
      oscillator.start(now);
      oscillator.stop(now + 0.2);
    }

    playDampenerRub() {
      if (!this.initialize() || this.muted || this.rub) return;
      if (!this.noiseBuffer) {
        this.noiseBuffer = this.context.createBuffer(1, this.context.sampleRate, this.context.sampleRate);
        const samples = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
      }

      const now = this.context.currentTime;
      const source = this.context.createBufferSource();
      const filter = this.context.createBiquadFilter();
      const gain = this.context.createGain();
      const lfo = this.context.createOscillator();
      const lfoGain = this.context.createGain();
      source.buffer = this.noiseBuffer;
      source.loop = true;
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(760, now);
      filter.Q.setValueAtTime(0.8, now);
      gain.gain.setValueAtTime(0.035, now);
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(6.5, now);
      lfoGain.gain.setValueAtTime(0.018, now);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      let activeSources = 2;
      const cleanup = () => {
        activeSources -= 1;
        if (activeSources === 0) {
          filter.disconnect();
          gain.disconnect();
          lfoGain.disconnect();
        }
      };
      this.trackSource(source, cleanup);
      this.trackSource(lfo, cleanup);
      source.start(now);
      lfo.start(now);
      this.rub = { source, lfo, gain };
    }

    stopDampenerRub() {
      if (!this.rub || !this.context) return;
      const { source, lfo, gain } = this.rub;
      const now = this.context.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, 0.018);
      source.stop(now + 0.09);
      lfo.stop(now + 0.09);
      this.rub = null;
    }

    playChime() {
      if (!this.initialize() || this.muted) return;
      const now = this.context.currentTime;
      [880, 1320].forEach((frequency, index) => {
        const oscillator = this.context.createOscillator();
        const gain = this.context.createGain();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(index === 0 ? 0.12 : 0.065, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);
        oscillator.connect(gain);
        gain.connect(this.masterGain);
        this.trackSource(oscillator, () => gain.disconnect());
        oscillator.start(now);
        oscillator.stop(now + 0.85);
      });
    }

    setMuted(muted) {
      this.muted = muted;
      if (!this.initialize() || !this.masterGain) return;
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, this.context.currentTime, 0.025);
      if (muted) this.stopDampenerRub();
    }

    reset() {
      this.stopDampenerRub();
      if (!this.context) return;
      this.activeSources.forEach((source) => source.stop(this.context.currentTime));
    }
  }

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const startButton = document.getElementById("startButton");
  const pauseButton = document.getElementById("pauseButton");
  const dampenerButton = document.getElementById("dampenerButton");
  const shareButton = document.getElementById("shareButton");
  const pluckButton = document.getElementById("pluckButton");
  const muteButton = document.getElementById("muteButton");
  const liveStatus = document.getElementById("liveStatus");
  const accessibleHighScores = document.getElementById("accessibleHighScores");
  const HIGH_SCORE_KEY = "monochord-workshop-high-scores-v1";
  const MUTE_PREFERENCE_KEY = "monochord-workshop-muted-v1";
  const reducedMotionQuery = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  const background = document.createElement("canvas");
  background.width = WIDTH;
  background.height = HEIGHT;
  const backgroundCtx = background.getContext("2d");
  const keysDown = new Set();
  const audioEngine = new AudioEngine();
  let pointerRigIndex = null;
  let dampenerMouseHeld = false;
  let lastFrameTime = 0;
  let nextTimeAnnouncement = 40;
  audioEngine.muted = loadMutePreference();
  gameState.highScores = loadHighScores();
  updateAccessibleHighScores();

  function loadMutePreference() {
    try {
      return localStorage.getItem(MUTE_PREFERENCE_KEY) === "true";
    } catch (error) {
      console.error("Could not load audio preference.", error);
      liveStatus.textContent = "Audio preference could not be loaded from this browser.";
      return false;
    }
  }

  function saveMutePreference() {
    try {
      localStorage.setItem(MUTE_PREFERENCE_KEY, String(audioEngine.muted));
    } catch (error) {
      console.error("Could not save audio preference.", error);
      liveStatus.textContent = "Audio preference could not be saved in this browser.";
    }
  }

  function loadHighScores() {
    try {
      const saved = localStorage.getItem(HIGH_SCORE_KEY);
      if (saved === null) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) throw new TypeError("Saved score data is not a list.");
      return parsed
        .filter((entry) => entry && Number.isFinite(entry.score) && typeof entry.title === "string")
        .map((entry) => ({
          score: Math.max(0, Math.floor(entry.score)),
          maxCombo: Math.max(0, Math.floor(Number(entry.maxCombo) || 0)),
          title: entry.title,
          date: typeof entry.date === "string" ? entry.date : ""
        }))
        .sort((a, b) => b.score - a.score || b.maxCombo - a.maxCombo)
        .slice(0, 5);
    } catch (error) {
      console.error("Could not load workshop high scores.", error);
      liveStatus.textContent = "Saved scores could not be loaded from this browser.";
      return [];
    }
  }

  function saveHighScores() {
    try {
      localStorage.setItem(HIGH_SCORE_KEY, JSON.stringify(gameState.highScores));
    } catch (error) {
      console.error("Could not save workshop high scores.", error);
      liveStatus.textContent = "High scores could not be saved in this browser.";
    }
  }

  function updateAccessibleHighScores() {
    accessibleHighScores.replaceChildren();
    if (gameState.highScores.length === 0) {
      const emptyEntry = document.createElement("li");
      emptyEntry.textContent = "No saved scores yet.";
      accessibleHighScores.appendChild(emptyEntry);
      return;
    }
    gameState.highScores.forEach((entry, index) => {
      const scoreEntry = document.createElement("li");
      scoreEntry.textContent = `Place ${index + 1}: ${entry.score} points, ${entry.title}, best streak ${entry.maxCombo}.`;
      accessibleHighScores.appendChild(scoreEntry);
    });
  }

  function makeBackground() {
    const bg = backgroundCtx;
    bg.fillStyle = "#392316";
    bg.fillRect(0, 0, WIDTH, HEIGHT);

    const wood = bg.createLinearGradient(0, 0, WIDTH, HEIGHT);
    wood.addColorStop(0, "#654027");
    wood.addColorStop(0.42, "#482c1b");
    wood.addColorStop(1, "#28180f");
    bg.fillStyle = wood;
    bg.fillRect(22, 22, WIDTH - 44, HEIGHT - 44);

    for (let i = 0; i < 95; i += 1) {
      const y = 28 + i * 7.1;
      const sway = Math.sin(i * 1.73) * 18;
      bg.beginPath();
      bg.moveTo(27, y);
      bg.bezierCurveTo(320, y + sway, 790, y - sway * 0.45, 1253, y + Math.sin(i) * 8);
      bg.strokeStyle = i % 4 === 0 ? "rgba(228, 172, 103, 0.075)" : "rgba(15, 8, 4, 0.11)";
      bg.lineWidth = i % 4 === 0 ? 1.4 : 1;
      bg.stroke();
    }

    for (let i = 0; i < 18; i += 1) {
      const x = 70 + ((i * 193) % 1140);
      const y = 80 + ((i * 127) % 550);
      bg.beginPath();
      bg.ellipse(x, y, 18 + (i % 5) * 4, 5 + (i % 3), Math.sin(i) * 0.2, 0, Math.PI * 2);
      bg.strokeStyle = "rgba(14, 8, 4, 0.16)";
      bg.lineWidth = 1;
      bg.stroke();
    }

    const vignette = bg.createRadialGradient(640, 345, 160, 640, 360, 760);
    vignette.addColorStop(0, "rgba(255, 213, 139, 0.12)");
    vignette.addColorStop(0.58, "rgba(42, 20, 10, 0.1)");
    vignette.addColorStop(1, "rgba(10, 6, 4, 0.78)");
    bg.fillStyle = vignette;
    bg.fillRect(0, 0, WIDTH, HEIGHT);

    bg.strokeStyle = "rgba(224, 179, 97, 0.78)";
    bg.lineWidth = 2;
    bg.strokeRect(17, 17, WIDTH - 34, HEIGHT - 34);
    bg.strokeStyle = "rgba(242, 210, 146, 0.28)";
    bg.lineWidth = 1;
    bg.strokeRect(23, 23, WIDTH - 46, HEIGHT - 46);
    drawEngravedCorners(bg);
  }

  function drawEngravedCorners(targetCtx) {
    const corners = [
      [30, 30, 1, 1],
      [WIDTH - 30, 30, -1, 1],
      [30, HEIGHT - 30, 1, -1],
      [WIDTH - 30, HEIGHT - 30, -1, -1]
    ];
    corners.forEach(([x, y, sx, sy]) => {
      targetCtx.save();
      targetCtx.translate(x, y);
      targetCtx.scale(sx, sy);
      targetCtx.strokeStyle = "rgba(232, 190, 111, 0.78)";
      targetCtx.lineWidth = 1;
      targetCtx.beginPath();
      targetCtx.moveTo(0, 24);
      targetCtx.lineTo(0, 0);
      targetCtx.lineTo(24, 0);
      targetCtx.moveTo(5, 15);
      targetCtx.quadraticCurveTo(12, 12, 15, 5);
      targetCtx.stroke();
      targetCtx.beginPath();
      targetCtx.arc(0, 0, 3, 0, Math.PI * 2);
      targetCtx.fillStyle = "#d6ac5f";
      targetCtx.fill();
      targetCtx.restore();
    });
  }

  function roundedRect(targetCtx, x, y, width, height, radius) {
    const corner = Math.max(0, Math.min(radius, width / 2, height / 2));
    targetCtx.beginPath();
    targetCtx.moveTo(x + corner, y);
    targetCtx.lineTo(x + width - corner, y);
    targetCtx.quadraticCurveTo(x + width, y, x + width, y + corner);
    targetCtx.lineTo(x + width, y + height - corner);
    targetCtx.quadraticCurveTo(x + width, y + height, x + width - corner, y + height);
    targetCtx.lineTo(x + corner, y + height);
    targetCtx.quadraticCurveTo(x, y + height, x, y + height - corner);
    targetCtx.lineTo(x, y + corner);
    targetCtx.quadraticCurveTo(x, y, x + corner, y);
    targetCtx.closePath();
  }

  function drawBoard(targetCtx, rig, index, active) {
    const x = 94;
    const y = rig.y;
    const width = 1092;
    const height = 132;

    if (active) {
      const glow = targetCtx.createRadialGradient(640, y + 66, 70, 640, y + 66, 630);
      glow.addColorStop(0, "rgba(249, 194, 93, 0.19)");
      glow.addColorStop(1, "rgba(249, 194, 93, 0)");
      targetCtx.fillStyle = glow;
      targetCtx.fillRect(24, y - 22, 1232, height + 44);
    }

    targetCtx.save();
    targetCtx.shadowColor = "rgba(0, 0, 0, 0.65)";
    targetCtx.shadowBlur = 17;
    targetCtx.shadowOffsetY = 8;
    const body = targetCtx.createLinearGradient(0, y, 0, y + height);
    body.addColorStop(0, active ? "#95572f" : "#75452a");
    body.addColorStop(0.12, "#633b25");
    body.addColorStop(0.55, "#482919");
    body.addColorStop(0.9, "#352014");
    body.addColorStop(1, "#21130d");
    roundedRect(targetCtx, x, y, width, height, 8);
    targetCtx.fillStyle = body;
    targetCtx.fill();
    targetCtx.restore();

    roundedRect(targetCtx, x, y, width, height, 8);
    targetCtx.strokeStyle = active ? "rgba(232, 184, 95, 0.9)" : "rgba(211, 166, 101, 0.43)";
    targetCtx.lineWidth = active ? 2 : 1.2;
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.moveTo(x + 13, y + 8);
    targetCtx.lineTo(x + width - 13, y + 8);
    targetCtx.strokeStyle = "rgba(255, 214, 148, 0.2)";
    targetCtx.lineWidth = 1;
    targetCtx.stroke();

    for (let line = 0; line < 6; line += 1) {
      const grainY = y + 15 + line * 20 + Math.sin(index * 2 + line) * 3;
      targetCtx.beginPath();
      targetCtx.moveTo(x + 28, grainY);
      targetCtx.bezierCurveTo(430, grainY + 4, 830, grainY - 5, x + width - 25, grainY + 1);
      targetCtx.strokeStyle = line % 2 ? "rgba(16, 8, 4, 0.16)" : "rgba(215, 164, 99, 0.1)";
      targetCtx.lineWidth = 1;
      targetCtx.stroke();
    }

    drawCornerBrackets(targetCtx, x + 7, y + 7, width - 14, height - 14, active);
    drawRigLabel(targetCtx, index, x + 34, y + 24, active);
    drawPeg(targetCtx, 180, y + 48);
    drawAnchor(targetCtx, 1100, y + 48);
    drawRail(targetCtx, y + 77);
    drawString(targetCtx, rig, y + 48);
    drawStandingNodes(targetCtx, rig);
    drawRuler(targetCtx, rig, y + 83, active);
    drawBridge(targetCtx, rig, y + 48);
    drawTensionBlocks(targetCtx, rig);
    if (active && isDampenerActive()) drawFeltDampener(targetCtx, rig);

    if (active) {
      targetCtx.fillStyle = "#f0c46d";
      targetCtx.beginPath();
      targetCtx.moveTo(57, y + 66);
      targetCtx.lineTo(72, y + 57);
      targetCtx.lineTo(72, y + 75);
      targetCtx.closePath();
      targetCtx.fill();
      targetCtx.shadowColor = "rgba(248, 191, 92, 0.9)";
      targetCtx.shadowBlur = 12;
      targetCtx.fill();
      targetCtx.shadowBlur = 0;
    }
  }

  function drawCornerBrackets(targetCtx, x, y, width, height, active) {
    const length = 15;
    targetCtx.strokeStyle = active ? "rgba(247, 202, 112, 0.94)" : "rgba(209, 171, 106, 0.4)";
    targetCtx.lineWidth = active ? 2 : 1;
    [
      [x, y, 1, 1],
      [x + width, y, -1, 1],
      [x, y + height, 1, -1],
      [x + width, y + height, -1, -1]
    ].forEach(([cx, cy, sx, sy]) => {
      targetCtx.beginPath();
      targetCtx.moveTo(cx + sx * length, cy);
      targetCtx.lineTo(cx, cy);
      targetCtx.lineTo(cx, cy + sy * length);
      targetCtx.stroke();
    });
  }

  function drawRigLabel(targetCtx, index, x, y, active) {
    targetCtx.font = "11px 'DM Mono', monospace";
    targetCtx.textAlign = "left";
    targetCtx.fillStyle = active ? "#f5d28f" : "rgba(235, 206, 160, 0.7)";
    targetCtx.fillText(`MONOCHORD 0${index + 1}`, x, y);
    targetCtx.textAlign = "right";
    targetCtx.fillStyle = rigStressColor(index);
    targetCtx.fillText(`STRESS ${Math.round(gameState.rigs[index].stress)}%`, 1160, y);
  }

  function rigStressColor(index) {
    const stress = gameState.rigs[index].stress;
    return stress >= 65 ? "#f09570" : "rgba(235, 206, 160, 0.63)";
  }

  function drawPeg(targetCtx, x, y) {
    targetCtx.save();
    targetCtx.shadowColor = "rgba(0, 0, 0, 0.65)";
    targetCtx.shadowBlur = 7;
    const brass = targetCtx.createRadialGradient(x - 6, y - 7, 2, x, y, 19);
    brass.addColorStop(0, "#f5d88c");
    brass.addColorStop(0.35, "#c39648");
    brass.addColorStop(0.75, "#775126");
    brass.addColorStop(1, "#3e2a18");
    targetCtx.beginPath();
    targetCtx.arc(x, y, 17, 0, Math.PI * 2);
    targetCtx.fillStyle = brass;
    targetCtx.fill();
    targetCtx.shadowBlur = 0;
    targetCtx.strokeStyle = "#e8c67b";
    targetCtx.lineWidth = 1;
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.arc(x, y, 8, 0, Math.PI * 2);
    targetCtx.strokeStyle = "rgba(59, 38, 19, 0.78)";
    targetCtx.lineWidth = 2;
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.moveTo(x - 5, y);
    targetCtx.lineTo(x + 5, y);
    targetCtx.moveTo(x, y - 5);
    targetCtx.lineTo(x, y + 5);
    targetCtx.strokeStyle = "rgba(58, 38, 19, 0.8)";
    targetCtx.lineWidth = 1;
    targetCtx.stroke();
    targetCtx.restore();
  }

  function drawAnchor(targetCtx, x, y) {
    targetCtx.save();
    targetCtx.beginPath();
    targetCtx.arc(x, y, 7, 0, Math.PI * 2);
    targetCtx.fillStyle = "#d4b16a";
    targetCtx.fill();
    targetCtx.strokeStyle = "#624528";
    targetCtx.lineWidth = 2;
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.arc(x, y, 2, 0, Math.PI * 2);
    targetCtx.fillStyle = "#382719";
    targetCtx.fill();
    targetCtx.restore();
  }

  function drawRail(targetCtx, y) {
    const rail = targetCtx.createLinearGradient(0, y - 7, 0, y + 9);
    rail.addColorStop(0, "#1c120d");
    rail.addColorStop(0.42, "#322015");
    rail.addColorStop(1, "#17100b");
    roundedRect(targetCtx, STRING_START - 10, y - 7, STRING_LENGTH + 20, 16, 4);
    targetCtx.fillStyle = rail;
    targetCtx.fill();
    targetCtx.strokeStyle = "rgba(212, 169, 91, 0.37)";
    targetCtx.lineWidth = 1;
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.moveTo(STRING_START, y + 1);
    targetCtx.lineTo(STRING_END, y + 1);
    targetCtx.strokeStyle = "rgba(226, 186, 111, 0.18)";
    targetCtx.stroke();
  }

  function drawString(targetCtx, rig, baseY) {
    const bridgeX = STRING_START + rig.bridgePos * STRING_LENGTH;
    const notchY = baseY - 7;
    const leftLength = (bridgeX - STRING_START) / STRING_LENGTH;
    const rightLength = (STRING_END - bridgeX) / STRING_LENGTH;
    const amp = rig.vibrationAmp;

    targetCtx.save();
    targetCtx.lineCap = "round";
    targetCtx.shadowColor = rig.jammedTimer > 0 ? "rgba(165, 169, 174, 0.24)" : "rgba(245, 204, 111, 0.65)";
    targetCtx.shadowBlur = amp > 0.7 ? 8 : 3;
    targetCtx.strokeStyle = rig.jammedTimer > 0 ? "#92969b" : "#e0bd72";
    targetCtx.lineWidth = 2.2;

    drawStringSegment(targetCtx, STRING_START, bridgeX, baseY, notchY, amp, rig, leftLength, 1);
    drawStringSegment(targetCtx, bridgeX, STRING_END, notchY, baseY, amp, rig, rightLength, -1);

    targetCtx.restore();
  }

  function drawStringSegment(targetCtx, x1, x2, y1, y2, amplitude, rig, segmentLength, direction) {
    const points = 34;
    const frequency = 9 + 12 / Math.max(segmentLength, 0.1);
    const phase = rig.vibrationPhase * frequency * (direction < 0 ? 1.32 : 1);
    targetCtx.beginPath();
    for (let i = 0; i <= points; i += 1) {
      const t = i / points;
      const x = x1 + (x2 - x1) * t;
      const baseline = y1 + (y2 - y1) * t;
      const wave = Math.sin(Math.PI * t) * Math.sin(t * Math.PI * 2 + phase) * amplitude;
      const y = baseline + wave;
      if (i === 0) targetCtx.moveTo(x, y);
      else targetCtx.lineTo(x, y);
    }
    targetCtx.stroke();
  }

  function drawRuler(targetCtx, rig, y, active) {
    targetCtx.fillStyle = "rgba(189, 145, 75, 0.12)";
    targetCtx.fillRect(STRING_START, y - 5, STRING_LENGTH, 24);
    targetCtx.strokeStyle = "rgba(224, 185, 112, 0.6)";
    targetCtx.lineWidth = 1;
    targetCtx.beginPath();
    targetCtx.moveTo(STRING_START, y - 3);
    targetCtx.lineTo(STRING_END, y - 3);
    targetCtx.stroke();

    RULER_MARKS.forEach((mark) => {
      const x = STRING_START + mark.value * STRING_LENGTH;
      const glintActive = rig.snapGlint === mark.value && rig.snapGlintTimer > 0;
      if (glintActive) {
        const glow = targetCtx.createRadialGradient(x, y - 2, 1, x, y - 2, 13);
        glow.addColorStop(0, `rgba(255, 221, 130, ${Math.min(0.7, rig.snapGlintTimer * 0.7)})`);
        glow.addColorStop(1, "rgba(255, 221, 130, 0)");
        targetCtx.fillStyle = glow;
        targetCtx.fillRect(x - 14, y - 16, 28, 28);
      }
      targetCtx.beginPath();
      targetCtx.moveTo(x, y - 6);
      targetCtx.lineTo(x, y + (mark.value === 0.5 ? 7 : 4));
      targetCtx.strokeStyle = glintActive ? "#fff0b2" : mark.value === 0.5 ? "#e5bd70" : "rgba(223, 190, 129, 0.68)";
      targetCtx.lineWidth = glintActive || mark.value === 0.5 ? 1.5 : 1;
      targetCtx.stroke();
      targetCtx.font = "10px 'DM Mono', monospace";
      targetCtx.textAlign = "center";
      targetCtx.fillStyle = "rgba(244, 221, 175, 0.88)";
      targetCtx.fillText(mark.label, x, y + 18);
    });

    if (active) {
      const positions = [gameState.targetPos, 1 - gameState.targetPos];
      positions.forEach((position) => {
        const x = STRING_START + position * STRING_LENGTH;
        targetCtx.beginPath();
        targetCtx.moveTo(x, y - 11);
        targetCtx.lineTo(x - 5, y - 18);
        targetCtx.lineTo(x + 5, y - 18);
        targetCtx.closePath();
        targetCtx.fillStyle = "#f2cb72";
        targetCtx.fill();
      });
    }
  }

  function drawBridge(targetCtx, rig, baseY) {
    const x = STRING_START + rig.bridgePos * STRING_LENGTH;
    const bottom = baseY + 2;
    const top = baseY - 19;
    targetCtx.save();
    targetCtx.shadowColor = "rgba(0, 0, 0, 0.65)";
    targetCtx.shadowBlur = 5;
    targetCtx.shadowOffsetY = 3;
    targetCtx.beginPath();
    targetCtx.moveTo(x - 15, bottom);
    targetCtx.lineTo(x - 11, top + 8);
    targetCtx.quadraticCurveTo(x, top - 1, x + 11, top + 8);
    targetCtx.lineTo(x + 15, bottom);
    targetCtx.closePath();
    const wood = targetCtx.createLinearGradient(x - 13, top, x + 13, bottom);
    wood.addColorStop(0, "#d5a45e");
    wood.addColorStop(0.35, "#754426");
    wood.addColorStop(0.7, "#4a2918");
    wood.addColorStop(1, "#a9783f");
    targetCtx.fillStyle = wood;
    targetCtx.fill();
    targetCtx.restore();

    targetCtx.strokeStyle = "#e3bf77";
    targetCtx.lineWidth = 1;
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.moveTo(x - 7, top + 7);
    targetCtx.lineTo(x - 3, top + 2);
    targetCtx.lineTo(x + 3, top + 2);
    targetCtx.lineTo(x + 7, top + 7);
    targetCtx.strokeStyle = "#edcf8b";
    targetCtx.lineWidth = 2;
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.ellipse(x, bottom - 2, 11, 3, 0, 0, Math.PI * 2);
    targetCtx.fillStyle = "rgba(29, 17, 10, 0.55)";
    targetCtx.fill();

    targetCtx.fillStyle = "#d9b66f";
    [-10, 10].forEach((offset) => {
      targetCtx.beginPath();
      targetCtx.arc(x + offset, bottom - 3, 1.7, 0, Math.PI * 2);
      targetCtx.fill();
    });
  }

  function drawTensionBlocks(targetCtx, rig) {
    rig.tensionBlocks.forEach((block) => {
      const x = STRING_START + block.pos * STRING_LENGTH;
      const y = rig.y + 77;
      const width = Math.max(8, block.width * STRING_LENGTH);
      const pulse = 0.72 + Math.sin(block.phase) * 0.28;
      const half = width / 2;
      targetCtx.save();
      targetCtx.globalAlpha = pulse;
      targetCtx.shadowColor = "#ff3d38";
      targetCtx.shadowBlur = 10 + pulse * 8;
      targetCtx.beginPath();
      targetCtx.moveTo(x - half, y - 10);
      targetCtx.lineTo(x - half * 0.68, y - 14);
      targetCtx.lineTo(x - half * 0.38, y - 9);
      targetCtx.lineTo(x - half * 0.12, y - 16);
      targetCtx.lineTo(x + half * 0.12, y - 10);
      targetCtx.lineTo(x + half * 0.42, y - 15);
      targetCtx.lineTo(x + half * 0.7, y - 9);
      targetCtx.lineTo(x + half, y - 12);
      targetCtx.lineTo(x + half, y + 10);
      targetCtx.lineTo(x + half * 0.55, y + 8);
      targetCtx.lineTo(x, y + 13);
      targetCtx.lineTo(x - half * 0.55, y + 8);
      targetCtx.closePath();
      targetCtx.fillStyle = "#9f2522";
      targetCtx.fill();
      targetCtx.strokeStyle = "#ff7863";
      targetCtx.lineWidth = 1.5;
      targetCtx.stroke();
      targetCtx.restore();
    });
  }

  function drawFeltDampener(targetCtx, rig) {
    const x = STRING_START + rig.bridgePos * STRING_LENGTH;
    const y = rig.y + 36;
    targetCtx.save();
    targetCtx.shadowColor = "rgba(88, 225, 148, 0.75)";
    targetCtx.shadowBlur = 14;
    targetCtx.beginPath();
    targetCtx.ellipse(x, y, 23, 9, 0, 0, Math.PI * 2);
    targetCtx.fillStyle = "#3e9363";
    targetCtx.fill();
    targetCtx.strokeStyle = "#e2c47d";
    targetCtx.lineWidth = 2;
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.moveTo(x - 8, y - 6);
    targetCtx.lineTo(x - 5, y - 18);
    targetCtx.lineTo(x + 5, y - 18);
    targetCtx.lineTo(x + 8, y - 6);
    targetCtx.fillStyle = "#b68c4e";
    targetCtx.fill();
    targetCtx.restore();
  }

  function drawHud(targetCtx) {
    const parchment = targetCtx.createLinearGradient(0, 8, 0, 110);
    parchment.addColorStop(0, "#e5d1a5");
    parchment.addColorStop(0.52, "#c8a875");
    parchment.addColorStop(1, "#9d7344");
    roundedRect(targetCtx, 42, 8, WIDTH - 84, 102, 8);
    targetCtx.fillStyle = parchment;
    targetCtx.fill();
    targetCtx.strokeStyle = "#e0bd79";
    targetCtx.lineWidth = 2;
    targetCtx.stroke();
    roundedRect(targetCtx, 48, 14, WIDTH - 96, 90, 5);
    targetCtx.strokeStyle = "rgba(74, 44, 21, 0.56)";
    targetCtx.lineWidth = 1;
    targetCtx.stroke();

    targetCtx.textAlign = "left";
    targetCtx.fillStyle = "#4a301b";
    targetCtx.font = "bold 9px 'DM Mono', monospace";
    targetCtx.fillText("SHIFT TIME", 70, 29);
    targetCtx.beginPath();
    targetCtx.arc(111, 68, 27, 0, Math.PI * 2);
    targetCtx.fillStyle = "#ead9ae";
    targetCtx.fill();
    targetCtx.strokeStyle = "#77532d";
    targetCtx.lineWidth = 2;
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.arc(111, 68, 21, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, gameState.timeLeft / 60)));
    targetCtx.strokeStyle = gameState.timeLeft <= 10 && gameState.status === "PLAYING" ? "#a94330" : "#b18441";
    targetCtx.lineWidth = 3;
    targetCtx.stroke();
    for (let tick = 0; tick < 12; tick += 1) {
      const angle = tick / 12 * Math.PI * 2 - Math.PI / 2;
      targetCtx.beginPath();
      targetCtx.moveTo(111 + Math.cos(angle) * 16, 68 + Math.sin(angle) * 16);
      targetCtx.lineTo(111 + Math.cos(angle) * 21, 68 + Math.sin(angle) * 21);
      targetCtx.strokeStyle = "#72502b";
      targetCtx.lineWidth = 1;
      targetCtx.stroke();
    }
    const elapsed = 1 - Math.max(0, Math.min(1, gameState.timeLeft / 60));
    const needle = -Math.PI / 2 + elapsed * Math.PI * 2;
    targetCtx.beginPath();
    targetCtx.moveTo(111, 68);
    targetCtx.lineTo(111 + Math.cos(needle) * 17, 68 + Math.sin(needle) * 17);
    targetCtx.strokeStyle = "#7e3026";
    targetCtx.lineWidth = 2;
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.arc(111, 68, 2.5, 0, Math.PI * 2);
    targetCtx.fillStyle = "#60391f";
    targetCtx.fill();
    targetCtx.textAlign = "left";
    targetCtx.fillStyle = "#332114";
    targetCtx.font = "bold 22px 'DM Mono', monospace";
    targetCtx.fillText(`${Math.max(0, gameState.timeLeft).toFixed(1)}s`, 151, 70);
    targetCtx.font = "9px 'DM Mono', monospace";
    targetCtx.fillStyle = "#654828";
    targetCtx.fillText(`${gameState.status === "START" ? "PRACTICE" : "TIME REMAINING"}  ·  RIG 0${gameState.activeRigIndex + 1}`, 151, 89);

    roundedRect(targetCtx, 411, 17, 458, 84, 5);
    targetCtx.fillStyle = "rgba(250, 239, 210, 0.7)";
    targetCtx.fill();
    targetCtx.strokeStyle = "rgba(104, 76, 43, 0.7)";
    targetCtx.lineWidth = 1;
    targetCtx.stroke();
    targetCtx.textAlign = "center";
    targetCtx.fillStyle = "#6b4a29";
    targetCtx.font = "bold 9px 'DM Mono', monospace";
    targetCtx.fillText("TARGET RATIO BLUEPRINT", 640, 31);
    targetCtx.fillStyle = "#3e2818";
    targetCtx.font = "bold 22px 'DM Mono', monospace";
    targetCtx.fillText(`${gameState.targetRatio.num}  :  ${gameState.targetRatio.den}`, 640, 58);
    targetCtx.fillStyle = "#79542e";
    targetCtx.font = "bold 9px 'DM Mono', monospace";
    targetCtx.fillText(gameState.targetRatio.label.toUpperCase(), 640, 72);
    const barX = 535;
    const barY = 83;
    const barWidth = 210;
    const barSplit = barWidth * gameState.targetPos;
    roundedRect(targetCtx, barX, barY, barWidth, 8, 3);
    targetCtx.fillStyle = "rgba(88, 59, 31, 0.35)";
    targetCtx.fill();
    targetCtx.save();
    targetCtx.beginPath();
    roundedRect(targetCtx, barX, barY, barWidth, 8, 3);
    targetCtx.clip();
    targetCtx.fillStyle = "#9c652e";
    targetCtx.fillRect(barX, barY, barSplit, 8);
    targetCtx.fillStyle = "#e0bd79";
    targetCtx.fillRect(barX + barSplit, barY, barWidth - barSplit, 8);
    targetCtx.restore();

    targetCtx.textAlign = "left";
    targetCtx.fillStyle = "#4a301b";
    targetCtx.font = "bold 9px 'DM Mono', monospace";
    targetCtx.fillText("WORKSHOP SCORE", 914, 29);
    targetCtx.font = "bold 21px 'DM Mono', monospace";
    targetCtx.fillText(String(gameState.score).padStart(6, "0"), 914, 59);
    targetCtx.font = "9px 'DM Mono', monospace";
    targetCtx.fillText(`BEST STREAK  ${gameState.maxCombo}`, 914, 88);
    targetCtx.textAlign = "right";
    targetCtx.font = "bold 9px 'DM Mono', monospace";
    targetCtx.fillText("COMBO MULTIPLIER", 1208, 29);
    targetCtx.font = "bold 25px 'DM Mono', monospace";
    targetCtx.fillStyle = gameState.combo >= 5 ? "#357047" : "#674423";
    targetCtx.fillText(`x${Math.min(8, Math.max(1, gameState.combo))}`, 1208, 64);
    targetCtx.font = "9px 'DM Mono', monospace";
    targetCtx.fillStyle = "#654828";
    targetCtx.fillText(`FORK CHARGES  ${gameState.tuningForkCharges}/2`, 1208, 88);

    if (gameState.bonusBannerTimer > 0) {
      const alpha = Math.min(1, gameState.bonusBannerTimer * 2);
      targetCtx.save();
      targetCtx.globalAlpha = alpha;
      targetCtx.textAlign = "center";
      targetCtx.font = "bold 13px 'DM Mono', monospace";
      targetCtx.fillStyle = "#3e7d4a";
      targetCtx.shadowColor = "#a7e89d";
      targetCtx.shadowBlur = 12;
      targetCtx.fillText("BENCH RESONANCE +500", WIDTH / 2, 146);
      targetCtx.restore();
    }
  }

  function drawBottomBar(targetCtx) {
    const tray = targetCtx.createLinearGradient(0, 650, 0, 720);
    tray.addColorStop(0, "#d5b982");
    tray.addColorStop(0.45, "#9e7749");
    tray.addColorStop(1, "#654226");
    roundedRect(targetCtx, 38, 650, WIDTH - 76, 70, 7);
    targetCtx.fillStyle = tray;
    targetCtx.fill();
    targetCtx.strokeStyle = "#e2c47e";
    targetCtx.lineWidth = 1.5;
    targetCtx.stroke();

    const badges = [
      { key: "W / S", label: "SELECT RIG", active: false },
      { key: "A / D  ·  DRAG", label: "SLIDE BRIDGE", active: false },
      { key: "SPACE", label: "PLUCK STRING", active: false },
      { key: "SHIFT", label: "FELT DAMPENER", active: isDampenerActive() },
      { key: `E  ${gameState.tuningForkCharges}/2`, label: "TUNING FORK", active: gameState.tuningForkCharges > 0 }
    ];
    const startX = 51;
    const gap = 9;
    const width = 228;
    badges.forEach((badge, index) => {
      const x = startX + index * (width + gap);
      roundedRect(targetCtx, x, 660, width, 49, 5);
      targetCtx.fillStyle = badge.active ? "rgba(194, 226, 151, 0.62)" : "rgba(54, 35, 20, 0.22)";
      targetCtx.fill();
      targetCtx.strokeStyle = badge.active ? "#d7edaa" : "rgba(71, 45, 23, 0.5)";
      targetCtx.lineWidth = 1;
      targetCtx.stroke();
      roundedRect(targetCtx, x + 7, 668, 83, 31, 4);
      targetCtx.fillStyle = badge.active ? "#4c6f3a" : "#49301b";
      targetCtx.fill();
      targetCtx.textAlign = "center";
      targetCtx.fillStyle = "#f4e4c3";
      targetCtx.font = badge.key.length > 9 ? "bold 9px 'DM Mono', monospace" : "bold 10px 'DM Mono', monospace";
      targetCtx.fillText(badge.key, x + 48, 687);
      targetCtx.textAlign = "left";
      targetCtx.fillStyle = badge.active ? "#294c31" : "#49301b";
      targetCtx.font = "bold 9px 'DM Mono', monospace";
      targetCtx.fillText(badge.label, x + 99, 687);
    });
  }

  function drawStatusOverlay(targetCtx) {
    if (gameState.status === "PLAYING") return;
    if (gameState.status === "PAUSED") {
      drawParchmentCard(targetCtx, 320, 284, 640, 152);
      targetCtx.textAlign = "center";
      targetCtx.fillStyle = "#392516";
      targetCtx.font = "bold 28px Georgia, serif";
      targetCtx.fillText("Shift paused", WIDTH / 2, 337);
      targetCtx.fillStyle = "#75522e";
      targetCtx.font = "12px 'DM Mono', monospace";
      targetCtx.fillText("Press P, Escape, Enter, or Resume to continue", WIDTH / 2, 377);
      return;
    }
    if (gameState.status === "START") {
      drawParchmentCard(targetCtx, 206, 310, 868, 306);
      targetCtx.textAlign = "center";
      targetCtx.fillStyle = "#74502c";
      targetCtx.font = "bold 10px 'DM Mono', monospace";
      targetCtx.fillText("A CRAFTSMAN'S CHALLENGE", WIDTH / 2, 342);
      targetCtx.fillStyle = "#392516";
      targetCtx.font = "bold 29px Georgia, serif";
      targetCtx.fillText("PYTHAGOREAN WORKSHOP", WIDTH / 2, 379);
      targetCtx.strokeStyle = "rgba(115, 77, 37, 0.42)";
      targetCtx.lineWidth = 1;
      targetCtx.beginPath();
      targetCtx.moveTo(420, 392);
      targetCtx.lineTo(860, 392);
      targetCtx.stroke();
      const rules = [
        "Slide the bridge to either golden mark for the target interval.",
        "Pluck a clean harmonic to score, build a streak, and gain time.",
        "Avoid red tension blocks; hold SHIFT to clear them with felt."
      ];
      rules.forEach((rule, index) => {
        const y = 425 + index * 34;
        targetCtx.beginPath();
        targetCtx.arc(316, y - 4, 3, 0, Math.PI * 2);
        targetCtx.fillStyle = "#a26e34";
        targetCtx.fill();
        targetCtx.textAlign = "left";
        targetCtx.fillStyle = "#4d3620";
        targetCtx.font = "13px 'DM Mono', monospace";
        targetCtx.fillText(rule, 331, y);
      });
      targetCtx.save();
      targetCtx.shadowColor = "rgba(249, 198, 104, 0.88)";
      targetCtx.shadowBlur = 17;
      roundedRect(targetCtx, 468, 548, 344, 49, 8);
      targetCtx.fillStyle = "#926331";
      targetCtx.fill();
      targetCtx.strokeStyle = "#f0d48f";
      targetCtx.lineWidth = 2;
      targetCtx.stroke();
      targetCtx.restore();
      targetCtx.textAlign = "center";
      targetCtx.fillStyle = "#fff0cb";
      targetCtx.font = "bold 12px 'DM Mono', monospace";
      targetCtx.fillText("START SHIFT  [ENTER]", WIDTH / 2, 578);
      targetCtx.textAlign = "center";
      targetCtx.fillStyle = "#75522e";
      targetCtx.font = "10px 'DM Mono', monospace";
      targetCtx.fillText("PRACTICE THE TOP STRING BEFORE YOUR SHIFT", WIDTH / 2, 606);
      return;
    }

    drawParchmentCard(targetCtx, 188, 274, 904, 354);
    targetCtx.textAlign = "center";
    targetCtx.fillStyle = "#684827";
    targetCtx.font = "bold 10px 'DM Mono', monospace";
    targetCtx.fillText("END OF SHIFT  ·  WORKSHOP LEDGER", WIDTH / 2, 302);
    targetCtx.fillStyle = "#382415";
    targetCtx.font = "bold 27px Georgia, serif";
    targetCtx.fillText("The strings fall quiet.", WIDTH / 2, 337);
    targetCtx.fillStyle = "#76542f";
    targetCtx.font = "bold 10px 'DM Mono', monospace";
    targetCtx.fillText(gameState.newRecord ? "NEW WORKSHOP RECORD" : gameState.earnedTitle.toUpperCase(), WIDTH / 2, 358);

    targetCtx.fillStyle = "#3e2818";
    targetCtx.font = "bold 24px 'DM Mono', monospace";
    targetCtx.fillText(String(gameState.score).padStart(6, "0"), 640, 391);
    targetCtx.fillStyle = "#72502b";
    targetCtx.font = "bold 9px 'DM Mono', monospace";
    targetCtx.fillText("FINAL SCORE", 640, 405);

    const metrics = [
      { label: "MAX COMBO", value: `${gameState.maxCombo}x` },
      { label: "CLEAN HARMONICS", value: `${gameState.totalCleanPasses}` },
      { label: "ACCURACY", value: `${gameState.finalAccuracy.toFixed(1)}%` },
      { label: "EARNED TITLE", value: gameState.earnedTitle }
    ];
    metrics.forEach((metric, index) => {
      const x = 312 + index * 220;
      targetCtx.fillStyle = "#73512e";
      targetCtx.font = "bold 8px 'DM Mono', monospace";
      targetCtx.fillText(metric.label, x, 429);
      targetCtx.fillStyle = "#3e2818";
      targetCtx.font = metric.value.length > 14 ? "bold 9px 'DM Mono', monospace" : "bold 12px 'DM Mono', monospace";
      targetCtx.fillText(metric.value, x, 446);
    });

    targetCtx.textAlign = "left";
    targetCtx.fillStyle = "#684827";
    targetCtx.font = "bold 9px 'DM Mono', monospace";
    targetCtx.fillText("TOP FIVE SHIFTS", 270, 472);
    if (gameState.highScores.length === 0) {
      targetCtx.fillStyle = "#76542f";
      targetCtx.font = "10px 'DM Mono', monospace";
      targetCtx.fillText("No saved scores yet.", 270, 496);
    } else {
      gameState.highScores.forEach((entry, index) => {
        const y = 493 + index * 20;
        const isCurrent = gameState.newRecord && index === 0 && entry.score === gameState.score;
        targetCtx.fillStyle = isCurrent ? "#3d7a47" : "#513820";
        targetCtx.font = isCurrent ? "bold 10px 'DM Mono', monospace" : "10px 'DM Mono', monospace";
        const date = entry.date ? `  ${entry.date}` : "";
        targetCtx.fillText(`${String(index + 1).padStart(2, "0")}   ${String(entry.score).padStart(6, "0")}   ${entry.maxCombo}x   ${entry.title}${date}`, 270, y);
      });
    }

    targetCtx.save();
    targetCtx.shadowColor = "rgba(249, 198, 104, 0.78)";
    targetCtx.shadowBlur = 12;
    roundedRect(targetCtx, 500, 582, 280, 34, 6);
    targetCtx.fillStyle = "#926331";
    targetCtx.fill();
    targetCtx.restore();
    targetCtx.textAlign = "center";
    targetCtx.fillStyle = "#fff0cb";
    targetCtx.font = "bold 10px 'DM Mono', monospace";
    targetCtx.fillText("BEGIN ANOTHER SHIFT  [ENTER]", WIDTH / 2, 604);
  }

  function drawParchmentCard(targetCtx, x, y, width, height) {
    const fill = targetCtx.createLinearGradient(x, y, x + width, y + height);
    fill.addColorStop(0, "rgba(235, 220, 184, 0.97)");
    fill.addColorStop(0.55, "rgba(216, 193, 148, 0.96)");
    fill.addColorStop(1, "rgba(188, 155, 105, 0.97)");
    targetCtx.save();
    targetCtx.shadowColor = "rgba(14, 8, 4, 0.56)";
    targetCtx.shadowBlur = 24;
    targetCtx.shadowOffsetY = 8;
    roundedRect(targetCtx, x, y, width, height, 9);
    targetCtx.fillStyle = fill;
    targetCtx.fill();
    targetCtx.restore();
    roundedRect(targetCtx, x, y, width, height, 9);
    targetCtx.strokeStyle = "#dfbd79";
    targetCtx.lineWidth = 2;
    targetCtx.stroke();
    roundedRect(targetCtx, x + 7, y + 7, width - 14, height - 14, 6);
    targetCtx.strokeStyle = "rgba(91, 61, 31, 0.42)";
    targetCtx.lineWidth = 1;
    targetCtx.stroke();
  }

  function drawFeedback(targetCtx) {
    gameState.floatingTexts.forEach((item) => {
      const alpha = Math.max(0, item.life / item.maxLife);
      targetCtx.save();
      targetCtx.globalAlpha = alpha;
      targetCtx.textAlign = "center";
      targetCtx.font = "bold 15px 'DM Mono', monospace";
      targetCtx.fillStyle = item.color;
      targetCtx.shadowColor = item.color;
      targetCtx.shadowBlur = 8;
      targetCtx.fillText(item.text, item.x, item.y);
      targetCtx.restore();
    });

    gameState.chimes.forEach((chime) => {
      const rig = gameState.rigs[chime.rigIndex];
      const progress = 1 - chime.life / chime.maxLife;
      const x = STRING_START + chime.position * STRING_LENGTH;
      const y = rig.y + 42;
      targetCtx.save();
      targetCtx.globalAlpha = Math.max(0, 1 - progress);
      targetCtx.strokeStyle = "#b8efb5";
      targetCtx.lineWidth = 2;
      targetCtx.shadowColor = "#7de99b";
      targetCtx.shadowBlur = 12;
      targetCtx.beginPath();
      targetCtx.arc(x, y, 10 + progress * 60, 0, Math.PI * 2);
      targetCtx.stroke();
      targetCtx.restore();
    });
  }

  function render() {
    ctx.save();
    if (gameState.cameraShake > 0 && !(reducedMotionQuery && reducedMotionQuery.matches)) {
      ctx.translate(
        (Math.random() * 2 - 1) * gameState.cameraShake,
        (Math.random() * 2 - 1) * gameState.cameraShake
      );
    }
    ctx.drawImage(background, 0, 0);
    drawHud(ctx);
    gameState.rigs.forEach((rig, index) => drawBoard(ctx, rig, index, index === gameState.activeRigIndex));
    drawBottomBar(ctx);
    drawFeedback(ctx);
    if (!(reducedMotionQuery && reducedMotionQuery.matches)) renderParticles(ctx);
    drawStatusOverlay(ctx);
    ctx.restore();
  }

  function addFloatingText(text, color, x, y) {
    gameState.floatingTexts.push({ text, color, x, y, life: 1.05, maxLife: 1.05 });
  }

  function addParticles(x, y, color, count) {
    if (reducedMotionQuery && reducedMotionQuery.matches) return;
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 25 + Math.random() * 110;
      gameState.particles.push({
        type: "spark",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 20,
        size: 1 + Math.random() * 2.4,
        color,
        life: 0.55 + Math.random() * 0.5,
        maxLife: 1.05
      });
    }
  }

  function addNoteGlyphs(x, y) {
    if (reducedMotionQuery && reducedMotionQuery.matches) return;
    for (let i = 0; i < 5; i += 1) {
      gameState.particles.push({
        type: "note",
        glyph: i % 2 ? "♫" : "♪",
        x: x + (Math.random() - 0.5) * 28,
        y: y + (Math.random() - 0.5) * 12,
        vx: (Math.random() - 0.5) * 24,
        vy: -24 - Math.random() * 28,
        size: 3 + Math.random() * 1.2,
        color: "#f4d184",
        rotation: (Math.random() - 0.5) * 0.45,
        life: 0.9 + Math.random() * 0.35,
        maxLife: 1.25
      });
    }
  }

  function addElectricalArcs(x, y) {
    if (reducedMotionQuery && reducedMotionQuery.matches) return;
    for (let i = 0; i < 4; i += 1) {
      const direction = Math.random() < 0.5 ? -1 : 1;
      const length = 11 + Math.random() * 14;
      gameState.particles.push({
        type: "arc",
        x: x + (Math.random() - 0.5) * 10,
        y: y + (Math.random() - 0.5) * 8,
        points: Array.from({ length: 5 }, (_, index) => ({
          x: direction * length * (index + 1) / 5,
          y: (Math.random() - 0.5) * 15
        })),
        color: i % 2 ? "#ff8b6e" : "#ffd07a",
        life: 0.16 + Math.random() * 0.08,
        maxLife: 0.24
      });
    }
  }

  function addDustParticles(x, y) {
    if (reducedMotionQuery && reducedMotionQuery.matches) return;
    for (let i = 0; i < 3; i += 1) {
      gameState.particles.push({
        type: "dust",
        x,
        y,
        vx: (Math.random() - 0.5) * 32,
        vy: -8 - Math.random() * 15,
        size: 0.8 + Math.random() * 1.4,
        color: Math.random() < 0.5 ? "#d39a55" : "#c8b07c",
        life: 0.32 + Math.random() * 0.2,
        maxLife: 0.52
      });
    }
  }

  function updateParticles(dt) {
    gameState.particles = gameState.particles.filter((particle) => {
      particle.life -= dt;
      particle.x += (particle.vx || 0) * dt;
      particle.y += (particle.vy || 0) * dt;
      if (particle.type === "spark") particle.vy += 70 * dt;
      if (particle.type === "dust") particle.vy += 24 * dt;
      if (particle.type === "note") particle.rotation += (particle.vx || 0) * dt * 0.006;
      return particle.life > 0;
    });
  }

  function renderParticles(targetCtx) {
    gameState.particles.forEach((particle) => {
      targetCtx.save();
      targetCtx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      targetCtx.fillStyle = particle.color;
      targetCtx.strokeStyle = particle.color;
      if (particle.type === "note") {
        targetCtx.translate(particle.x, particle.y);
        targetCtx.rotate(particle.rotation);
        targetCtx.font = `${particle.size * 5}px Georgia, serif`;
        targetCtx.shadowColor = particle.color;
        targetCtx.shadowBlur = 7;
        targetCtx.fillText(particle.glyph, 0, 0);
      } else if (particle.type === "arc") {
        targetCtx.beginPath();
        targetCtx.moveTo(particle.x, particle.y);
        particle.points.forEach((point) => targetCtx.lineTo(particle.x + point.x, particle.y + point.y));
        targetCtx.shadowColor = particle.color;
        targetCtx.shadowBlur = 8;
        targetCtx.lineWidth = 1.6;
        targetCtx.stroke();
      } else if (particle.type === "spark") {
        targetCtx.beginPath();
        targetCtx.moveTo(particle.x, particle.y);
        targetCtx.lineTo(particle.x - particle.vx * 0.025, particle.y - particle.vy * 0.025);
        targetCtx.shadowColor = particle.color;
        targetCtx.shadowBlur = 5;
        targetCtx.lineWidth = particle.size;
        targetCtx.stroke();
      } else {
        targetCtx.beginPath();
        targetCtx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
        targetCtx.fill();
      }
      targetCtx.restore();
    });
  }

  function spawnStandingWaveNodes(rig) {
    const { num, den } = gameState.targetRatio;
    const split = rig.bridgePos;
    const bridgeX = STRING_START + split * STRING_LENGTH;
    const baseY = rig.y + 48;
    const notchY = baseY - 7;
    const nodes = [];

    for (let i = 1; i < num; i += 1) {
      const t = i / num;
      nodes.push({
        x: STRING_START + (bridgeX - STRING_START) * t,
        y: baseY + (notchY - baseY) * t,
        life: 1.2,
        maxLife: 1.2
      });
    }
    for (let i = 1; i < den; i += 1) {
      const t = i / den;
      nodes.push({
        x: bridgeX + (STRING_END - bridgeX) * t,
        y: notchY + (baseY - notchY) * t,
        life: 1.2,
        maxLife: 1.2
      });
    }
    rig.nodes = nodes;
  }

  function drawStandingNodes(targetCtx, rig) {
    rig.nodes.forEach((node) => {
      const alpha = Math.max(0, node.life / node.maxLife);
      targetCtx.save();
      targetCtx.globalAlpha = alpha;
      targetCtx.shadowColor = "#fff1bd";
      targetCtx.shadowBlur = 12;
      targetCtx.fillStyle = "#fff5d5";
      targetCtx.beginPath();
      targetCtx.arc(node.x, node.y, 3.2, 0, Math.PI * 2);
      targetCtx.fill();
      targetCtx.restore();
    });
  }

  function triggerJuice() {
    if (reducedMotionQuery && reducedMotionQuery.matches) return;
    gameState.hitStopTimer = Math.max(gameState.hitStopTimer, 0.035);
    gameState.cameraShake = Math.max(gameState.cameraShake, 6);
  }

  function updateDifficulty() {
    gameState.difficultyLevel = Math.floor(gameState.totalCleanPasses / 4);
    gameState.tolerance = Math.max(0.014, 0.028 - gameState.difficultyLevel * 0.002);
    gameState.rigs.forEach((rig) => {
      rig.tensionBlocks.forEach((block) => {
        block.velocity *= 1.1;
      });
    });
  }

  function availableRatios() {
    return gameState.totalCleanPasses >= 4 ? [...RATIOS, ...COMPLEX_RATIOS] : RATIOS;
  }

  function handleCleanPass(rig) {
    const ratioLabel = gameState.targetRatio.label;
    gameState.combo += 1;
    gameState.maxCombo = Math.max(gameState.combo, gameState.maxCombo);
    gameState.totalCleanPasses += 1;
    if (gameState.totalCleanPasses % 4 === 0) updateDifficulty();
    const points = 100 * Math.min(8, gameState.combo);
    gameState.score += points;
    gameState.timeLeft = Math.min(60, gameState.timeLeft + 2.5);
    gameState.timeOnRig = 0;
    spawnStandingWaveNodes(rig);
    addFloatingText("PURE HARMONIC!", "#a8e8a2", STRING_START + rig.bridgePos * STRING_LENGTH, rig.y + 17);
    addFloatingText("+2.5s", "#8fe2a1", STRING_START + rig.bridgePos * STRING_LENGTH, rig.y + 39);
    addNoteGlyphs(STRING_START + rig.bridgePos * STRING_LENGTH, rig.y + 35);
    addParticles(STRING_START + rig.bridgePos * STRING_LENGTH, rig.y + 42, "#f1d07e", 13);
    liveStatus.textContent = `Pure harmonic ${ratioLabel}. ${points} points. Streak ${gameState.combo}. Two and a half seconds added.`;
    if (gameState.totalCleanPasses > 0 && gameState.totalCleanPasses % 4 === 0) {
      liveStatus.textContent += ` Difficulty increased; tolerance is now ${gameState.tolerance.toFixed(3)}.`;
      if (gameState.totalCleanPasses === 4) liveStatus.textContent += " Complex ratios unlocked.";
    }

    if (gameState.combo >= 5) triggerJuice();

    gameState.recentRigIds.push(gameState.activeRigIndex);
    if (gameState.recentRigIds.length > 3) gameState.recentRigIds.shift();
    if (gameState.recentRigIds.length === 3 && new Set(gameState.recentRigIds).size === 3) {
      gameState.score += 500;
      gameState.timeLeft = Math.min(60, gameState.timeLeft + 1.5);
      gameState.bonusBannerTimer = 2.2;
      addFloatingText("BENCH RESONANCE +500", "#a9e3a0", WIDTH / 2, 135);
      addParticles(WIDTH / 2, 140, "#91e5a1", 28);
      liveStatus.textContent += " Bench resonance bonus: 500 points and one and a half seconds.";
    }

    if (gameState.combo % 5 === 0 && gameState.tuningForkCharges < 2) {
      gameState.tuningForkCharges += 1;
      addFloatingText("TUNING FORK +1", "#b4e8ac", WIDTH / 2, 159);
      liveStatus.textContent += " Tuning fork charged.";
    }

    nextTargetRatio();
  }

  function handleDissonantMiss(rig) {
    gameState.combo = 0;
    gameState.recentRigIds.length = 0;
    gameState.timeOnRig = 0;
    addFloatingText("DISSONANT!", "#f06b58", STRING_START + rig.bridgePos * STRING_LENGTH, rig.y + 23);
    addParticles(STRING_START + rig.bridgePos * STRING_LENGTH, rig.y + 43, "#d98a5e", 9);
    liveStatus.textContent = `Dissonant. Move the bridge closer to the ${gameState.targetRatio.label} marks.`;
    spawnTensionBlock(rig);
  }

  function spawnTensionBlock(rig) {
    if (rig.tensionBlocks.length >= MAX_TENSION_BLOCKS) return;
    const gap = 0.1;
    const ranges = [
      { side: -1, min: 0.1, max: rig.bridgePos - gap },
      { side: 1, min: rig.bridgePos + gap, max: 0.9 }
    ].filter((range) => range.max - range.min >= 0.055);
    if (ranges.length === 0) return;
    const range = ranges[Math.floor(Math.random() * ranges.length)];
    const position = range.min + Math.random() * (range.max - range.min);
    const speed = (0.025 + Math.random() * 0.025) * Math.pow(1.1, gameState.difficultyLevel);
    rig.tensionBlocks.push({
      pos: position,
      width: 0.06,
      side: range.side,
      patrolMin: range.min,
      patrolMax: range.max,
      velocity: (Math.random() < 0.5 ? -1 : 1) * speed,
      phase: Math.random() * Math.PI * 2
    });
  }

  function isDampenerActive() {
    return keysDown.has("shift") || dampenerMouseHeld;
  }

  function startSnap(rig) {
    if (!rig || rig.jammedTimer > 0 || rig.autoGlideTarget !== null) return;
    snapToPosition(rig, rig.bridgePos);
  }

  function snapToPosition(rig, position) {
    if (!rig || rig.jammedTimer > 0 || rig.autoGlideTarget !== null) return;
    let nearest = null;
    let distance = 0.008;
    RULER_MARKS.forEach((mark) => {
      const currentDistance = Math.abs(position - mark.value);
      if (currentDistance <= distance) {
        nearest = mark.value;
        distance = currentDistance;
      }
    });
    if (nearest !== null) {
      rig.dragTarget = null;
      rig.snapTarget = nearest;
      rig.snapGlint = nearest;
      rig.snapGlintTimer = 0.9;
    }
  }

  function finishPointerDrag(rig) {
    if (!rig || rig.dragTarget === null) return;
    snapToPosition(rig, rig.dragTarget);
  }

  function activateTuningFork() {
    if (gameState.status !== "PLAYING" || gameState.tuningForkCharges <= 0) return;
    const rig = gameState.rigs[gameState.activeRigIndex];
    const target = gameState.targetPos;
    const min = Math.min(rig.bridgePos, target);
    const max = Math.max(rig.bridgePos, target);
    const clearedBlocks = rig.tensionBlocks.filter((block) =>
      block.pos + block.width / 2 + 0.02 >= min &&
      block.pos - block.width / 2 - 0.02 <= max
    );
    rig.tensionBlocks = rig.tensionBlocks.filter((block) =>
      !clearedBlocks.includes(block)
    );
    clearedBlocks.forEach((block) => addParticles(STRING_START + block.pos * STRING_LENGTH, rig.y + 77, "#a5eca5", 8));
    rig.autoGlideTarget = target;
    rig.dragTarget = null;
    rig.snapTarget = null;
    rig.bridgeVelocity = 0;
    gameState.tuningForkCharges -= 1;
    gameState.chimes.push({ rigIndex: gameState.activeRigIndex, position: target, life: 0.9, maxLife: 0.9 });
    addFloatingText("TUNING FORK", "#b7edab", STRING_START + target * STRING_LENGTH, rig.y + 22);
    audioEngine.playChime();
    liveStatus.textContent = `Tuning fork guiding bridge to the ${gameState.targetRatio.label}.`;
  }

  function nextTargetRatio() {
    const activeRig = gameState.rigs[gameState.activeRigIndex];
    const current = activeRig.bridgePos;
    const ratioPool = availableRatios();
    const alternatives = ratioPool.filter((ratio) =>
      ratio.num !== gameState.targetRatio.num || ratio.den !== gameState.targetRatio.den
    );
    const positionsFor = (ratio) => [
      { ratio, position: ratio.den / (ratio.num + ratio.den) },
      { ratio, position: ratio.num / (ratio.num + ratio.den) }
    ];
    let eligible = alternatives.flatMap(positionsFor)
      .filter(({ position }) => Math.abs(current - position) >= 0.08);

    if (eligible.length === 0) {
      eligible = ratioPool.flatMap(positionsFor)
        .filter(({ position }) => Math.abs(current - position) >= 0.08);
    }
    const selected = eligible[Math.floor(Math.random() * eligible.length)];
    gameState.targetRatio = {
      num: selected.ratio.num,
      den: selected.ratio.den,
      label: selected.ratio.label,
      tolerance: gameState.tolerance
    };
    gameState.targetPos = selected.position;
  }

  function titleForShift(score, accuracy) {
    if (score >= 5000 && accuracy >= 75) return "Pythagorean Sage";
    if (score >= 2500 && accuracy >= 60) return "Master Luthier";
    if (score >= 800 && accuracy >= 40) return "Journeyman Tuner";
    return "Apprentice";
  }

  function finishShift() {
    if (gameState.scoreSaved) return;
    gameState.status = "GAMEOVER";
    gameState.finalAccuracy = gameState.totalPlucks
      ? gameState.totalCleanPasses / gameState.totalPlucks * 100
      : 0;
    gameState.earnedTitle = titleForShift(gameState.score, gameState.finalAccuracy);
    const previousBest = gameState.highScores.length ? gameState.highScores[0].score : 0;
    gameState.newRecord = gameState.score > previousBest;
    const entry = {
      score: gameState.score,
      maxCombo: gameState.maxCombo,
      title: gameState.earnedTitle,
      date: new Date().toLocaleDateString()
    };
    const lastPlace = gameState.highScores[gameState.highScores.length - 1];
    const earnsPlace = gameState.highScores.length < 5 ||
      gameState.score > lastPlace.score ||
      (gameState.score === lastPlace.score && gameState.maxCombo > lastPlace.maxCombo);
    if (gameState.score > 0 && earnsPlace) {
      gameState.highScores.push(entry);
      gameState.highScores.sort((a, b) => b.score - a.score || b.maxCombo - a.maxCombo);
      gameState.highScores = gameState.highScores.slice(0, 5);
    }
    gameState.scoreSaved = true;
    pluckButton.disabled = true;
    pauseButton.disabled = true;
    dampenerButton.disabled = true;
    shareButton.hidden = false;
    startButton.textContent = "Begin another shift";
    liveStatus.textContent = `Shift complete. ${gameState.earnedTitle}. Final score ${gameState.score}, accuracy ${gameState.finalAccuracy.toFixed(1)} percent.`;
    saveHighScores();
    updateAccessibleHighScores();
  }

  function pluckActiveRig() {
    if (gameState.status !== "PLAYING" && gameState.status !== "START") return;
    const practice = gameState.status === "START";
    const rig = gameState.rigs[practice ? 0 : gameState.activeRigIndex];
    rig.vibrationAmp = 18;
    rig.vibrationTime = 0.7;
    rig.vibrationPhase = 0;
    if (practice) {
      const error = Math.min(
        Math.abs(rig.bridgePos - gameState.targetPos),
        Math.abs(rig.bridgePos - (1 - gameState.targetPos))
      );
      audioEngine.playPluck(
        rig.baseFreq / rig.bridgePos,
        rig.baseFreq / (1 - rig.bridgePos),
        error <= gameState.targetRatio.tolerance
      );
      liveStatus.textContent = `Practice pluck on A2. ${error <= gameState.targetRatio.tolerance ? "Consonant interval." : "Adjust the bridge to hear the interval."}`;
      return;
    }
    gameState.totalPlucks += 1;
    if (rig.tensionBlocks.length > 0) {
      rig.stress = Math.min(100, rig.stress + 35);
      if (rig.stress >= 100 && rig.jammedTimer <= 0) {
        rig.jammedTimer = 3;
        rig.bridgeVelocity = 0;
        rig.dragTarget = null;
        rig.snapTarget = null;
        addFloatingText("STRING JAM!", "#f06b58", STRING_START + rig.bridgePos * STRING_LENGTH, rig.y + 43);
        liveStatus.textContent = "String jammed for three seconds. The bridge is locked.";
      }
    }
    const error = Math.min(
      Math.abs(rig.bridgePos - gameState.targetPos),
      Math.abs(rig.bridgePos - (1 - gameState.targetPos))
    );
    const clean = error <= gameState.targetRatio.tolerance;

    if (clean) handleCleanPass(rig);
    else handleDissonantMiss(rig);
    audioEngine.playPluck(
      rig.baseFreq / rig.bridgePos,
      rig.baseFreq / (1 - rig.bridgePos),
      clean && rig.jammedTimer <= 0
    );
  }

  function resetGame() {
    audioEngine.reset();
    keysDown.clear();
    pointerRigIndex = null;
    dampenerMouseHeld = false;
    gameState.status = "PLAYING";
    gameState.score = 0;
    gameState.combo = 0;
    gameState.maxCombo = 0;
    gameState.timeLeft = 45;
    nextTimeAnnouncement = 40;
    gameState.activeRigIndex = 0;
    gameState.totalCleanPasses = 0;
    gameState.totalPlucks = 0;
    gameState.finalAccuracy = 0;
    gameState.earnedTitle = "Apprentice";
    gameState.newRecord = false;
    gameState.scoreSaved = false;
    gameState.tolerance = 0.028;
    gameState.difficultyLevel = 0;
    gameState.tuningForkCharges = 0;
    gameState.recentRigIds.length = 0;
    gameState.timeOnRig = 0;
    gameState.bonusBannerTimer = 0;
    gameState.cameraShake = 0;
    gameState.hitStopTimer = 0;
    gameState.rigs.forEach((rig) => {
      rig.bridgePos = 0.5;
      rig.bridgeVelocity = 0;
      rig.dragTarget = null;
      rig.snapTarget = null;
      rig.snapGlint = null;
      rig.snapGlintTimer = 0;
      rig.autoGlideTarget = null;
      rig.vibrationAmp = 0;
      rig.vibrationTime = 0;
      rig.vibrationPhase = 0;
      rig.tensionBlocks.length = 0;
      rig.nodes.length = 0;
      rig.stress = 0;
      rig.jammedTimer = 0;
      rig.bumpCooldown = 0;
      rig.dustCooldown = 0;
    });
    gameState.targetRatio = { num: 3, den: 2, label: "Fifth", tolerance: 0.028 };
    gameState.targetPos = 2 / 5;
    gameState.particles.length = 0;
    gameState.floatingTexts.length = 0;
    gameState.chimes.length = 0;
    startButton.textContent = "Restart shift";
    pluckButton.disabled = false;
    pauseButton.disabled = false;
    dampenerButton.disabled = false;
    pauseButton.setAttribute("aria-pressed", "false");
    dampenerButton.setAttribute("aria-pressed", "false");
    dampenerButton.classList.remove("is-active");
    shareButton.hidden = true;
    pauseButton.textContent = "Pause";
    pluckButton.innerHTML = 'Pluck string <span aria-hidden="true">↗</span>';
    const audioReady = audioEngine.initialize();
    liveStatus.textContent = audioReady
      ? "Shift started. Tune the active string to the Fifth."
      : "Shift started. Audio is unavailable in this browser.";
  }

  function togglePause() {
    if (gameState.status === "PLAYING") {
      gameState.status = "PAUSED";
      keysDown.clear();
      cancelPointerDrag();
      dampenerMouseHeld = false;
      dampenerButton.setAttribute("aria-pressed", "false");
      dampenerButton.classList.remove("is-active");
      audioEngine.stopDampenerRub();
      pauseButton.textContent = "Resume";
      pauseButton.setAttribute("aria-pressed", "true");
      liveStatus.textContent = "Shift paused.";
    } else if (gameState.status === "PAUSED") {
      gameState.status = "PLAYING";
      lastFrameTime = 0;
      pauseButton.textContent = "Pause";
      pauseButton.setAttribute("aria-pressed", "false");
      liveStatus.textContent = "Shift resumed.";
    } else {
      return;
    }
  }

  function setActiveRig(index) {
    const nextIndex = (index + gameState.rigs.length) % gameState.rigs.length;
    if (nextIndex !== gameState.activeRigIndex) gameState.timeOnRig = 0;
    gameState.activeRigIndex = nextIndex;
  }

  function advanceTensionBlock(rig, block, dt) {
    block.phase += dt * 8;
    const clearance = block.width / 2 + 0.02;
    const min = block.side < 0 ? 0.1 : Math.max(block.patrolMin, rig.bridgePos + clearance);
    const max = block.side < 0 ? Math.min(block.patrolMax, rig.bridgePos - clearance) : 0.9;
    if (max < min) return;
    const next = block.pos + block.velocity * dt;
    if (next < min) {
      block.pos = min;
      block.velocity = Math.abs(block.velocity);
    } else if (next > max) {
      block.pos = max;
      block.velocity = -Math.abs(block.velocity);
    } else {
      block.pos = next;
    }
  }

  function bridgePositionWithCollision(rig, current, proposed) {
    const movingRight = proposed > current;
    const movingLeft = proposed < current;
    if (!movingRight && !movingLeft) return proposed;

    for (const block of rig.tensionBlocks) {
      const clearance = block.width / 2 + 0.018;
      const left = block.pos - clearance;
      const right = block.pos + clearance;
      if (movingRight && current <= left && proposed > left) {
        registerTensionImpact(rig, block);
        return left;
      }
      if (movingLeft && current >= right && proposed < right) {
        registerTensionImpact(rig, block);
        return right;
      }
      if (current > left && current < right) return current;
    }
    return proposed;
  }

  function registerTensionImpact(rig, block) {
    if (rig.bumpCooldown <= 0) {
      addElectricalArcs(STRING_START + block.pos * STRING_LENGTH, rig.y + 77);
      audioEngine.playTensionBump();
      rig.bumpCooldown = 0.18;
    }
  }

  function updateDampener(rig, dt) {
    if (!isDampenerActive() || gameState.status !== "PLAYING") return;
    gameState.timeLeft = Math.max(0, gameState.timeLeft - 0.6 * dt);
    const hitRadius = 0.025;
    rig.tensionBlocks = rig.tensionBlocks.filter((block) => {
      if (Math.abs(block.pos - rig.bridgePos) > block.width / 2 + hitRadius) return true;
      block.width -= dt * 0.42;
      if (block.width > 0.006) return true;
      addParticles(STRING_START + block.pos * STRING_LENGTH, rig.y + 77, "#8de1a2", 16);
      addFloatingText("TENSION CLEARED", "#9ce5a4", STRING_START + rig.bridgePos * STRING_LENGTH, rig.y + 22);
      triggerJuice();
      liveStatus.textContent = "Dissonant tension cleared. The dampener cost time.";
      return false;
    });
  }

  function update(dt) {
    if (gameState.status === "PAUSED") return;
    gameState.bonusBannerTimer = Math.max(0, gameState.bonusBannerTimer - dt);
    gameState.cameraShake *= Math.exp(-10 * dt);
    if (gameState.cameraShake < 0.05) gameState.cameraShake = 0;
    if (gameState.status === "PLAYING" && isDampenerActive()) audioEngine.playDampenerRub();
    else audioEngine.stopDampenerRub();

    if (gameState.status === "PLAYING") {
      gameState.timeLeft = Math.max(0, gameState.timeLeft - dt);
      if (nextTimeAnnouncement > 0 && gameState.timeLeft <= nextTimeAnnouncement) {
        liveStatus.textContent = `${nextTimeAnnouncement} seconds remain in the shift.`;
        nextTimeAnnouncement -= 10;
      }
      gameState.timeOnRig += dt;
      if (gameState.timeOnRig >= 8) {
        spawnTensionBlock(gameState.rigs[gameState.activeRigIndex]);
        gameState.timeOnRig = 0;
        addFloatingText("DISSONANT TENSION", "#ef7862", WIDTH / 2, 145);
      }
    }

    gameState.rigs.forEach((rig, index) => {
      rig.bumpCooldown = Math.max(0, rig.bumpCooldown - dt);
      rig.dustCooldown = Math.max(0, rig.dustCooldown - dt);
      const wasJammed = rig.jammedTimer > 0;
      rig.jammedTimer = Math.max(0, rig.jammedTimer - dt);
      if (wasJammed && rig.jammedTimer === 0) {
        rig.stress = 0;
        addFloatingText("STRING RELEASED", "#d0d2d3", STRING_START + rig.bridgePos * STRING_LENGTH, rig.y + 22);
      }

      rig.tensionBlocks.forEach((block) => advanceTensionBlock(rig, block, dt));
      if (index === gameState.activeRigIndex) updateDampener(rig, dt);

      if (rig.jammedTimer <= 0 && rig.autoGlideTarget !== null) {
        const remaining = rig.autoGlideTarget - rig.bridgePos;
        const proposed = rig.bridgePos + remaining * (1 - Math.exp(-4.2 * dt));
        rig.bridgePos = proposed;
        rig.bridgeVelocity = 0;
        if (Math.abs(rig.autoGlideTarget - rig.bridgePos) < 0.001) {
          rig.bridgePos = rig.autoGlideTarget;
          rig.autoGlideTarget = null;
        }
      } else if (rig.jammedTimer <= 0 && rig.snapTarget !== null) {
        const current = rig.bridgePos;
        const proposed = current + (rig.snapTarget - current) * (1 - Math.exp(-8 * dt));
        const next = bridgePositionWithCollision(rig, current, proposed);
        rig.bridgePos = next;
        if (next !== proposed) {
          rig.snapTarget = null;
        } else if (Math.abs(rig.snapTarget - rig.bridgePos) < 0.0004) {
          rig.bridgePos = rig.snapTarget;
          rig.snapTarget = null;
        }
      } else if (rig.jammedTimer <= 0) {
        let acceleration = 0;
        if (index === gameState.activeRigIndex &&
            (gameState.status === "PLAYING" || (gameState.status === "START" && index === 0))) {
          if (keysDown.has("a") || keysDown.has("arrowleft")) acceleration -= 2.5;
          if (keysDown.has("d") || keysDown.has("arrowright")) acceleration += 2.5;
        }
        if (rig.dragTarget !== null) {
          acceleration += (rig.dragTarget - rig.bridgePos) * 48;
        }
        rig.bridgeVelocity += acceleration * dt;
        const damping = rig.dragTarget !== null ? 8.5 : 6.2;
        rig.bridgeVelocity *= Math.exp(-damping * dt);
        const current = rig.bridgePos;
        const proposed = current + rig.bridgeVelocity * dt;
        rig.bridgePos = bridgePositionWithCollision(rig, current, proposed);
        if (rig.bridgePos !== proposed) rig.bridgeVelocity = 0;
        if (rig.bridgePos <= 0.1 || rig.bridgePos >= 0.9) {
          rig.bridgePos = Math.max(0.1, Math.min(0.9, rig.bridgePos));
          rig.bridgeVelocity = 0;
        }
        if (rig.dragTarget !== null &&
            Math.abs(rig.dragTarget - rig.bridgePos) < 0.001 &&
            Math.abs(rig.bridgeVelocity) < 0.005) {
          rig.bridgePos = rig.dragTarget;
          rig.bridgeVelocity = 0;
          rig.dragTarget = null;
        }
      }

      rig.vibrationTime = Math.max(0, rig.vibrationTime - dt);
      rig.vibrationAmp *= Math.exp(-3.1 * dt);
      rig.vibrationPhase += dt * (2 * Math.PI);
      rig.nodes = rig.nodes.filter((node) => {
        node.life -= dt;
        return node.life > 0;
      });
      rig.snapGlintTimer = Math.max(0, rig.snapGlintTimer - dt);
      if (rig.snapGlintTimer === 0) rig.snapGlint = null;

      if (gameState.status === "PLAYING" && Math.abs(rig.bridgeVelocity) > 0.18 && rig.dustCooldown === 0) {
        addDustParticles(STRING_START + rig.bridgePos * STRING_LENGTH, rig.y + 52);
        rig.dustCooldown = 0.07;
      }
    });

    if (gameState.status === "PLAYING" && gameState.timeLeft === 0) {
      finishShift();
    }

    gameState.floatingTexts = gameState.floatingTexts.filter((item) => {
      item.life -= dt;
      item.y -= 24 * dt;
      return item.life > 0;
    });
    updateParticles(dt);
    gameState.chimes = gameState.chimes.filter((chime) => {
      chime.life -= dt;
      return chime.life > 0;
    });
  }

  function frame(timestamp) {
    const dt = lastFrameTime ? Math.min((timestamp - lastFrameTime) / 1000, 0.05) : 0;
    lastFrameTime = timestamp;
    if (gameState.hitStopTimer > 0) {
      gameState.hitStopTimer = Math.max(0, gameState.hitStopTimer - dt);
      render();
      window.requestAnimationFrame(frame);
      return;
    }
    update(dt);
    render();
    window.requestAnimationFrame(frame);
  }

  function canvasPoint(event) {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * (WIDTH / bounds.width),
      y: (event.clientY - bounds.top) * (HEIGHT / bounds.height)
    };
  }

  function rigAtY(y) {
    return gameState.rigs.findIndex((rig) => y >= rig.y && y <= rig.y + 132);
  }

  function setDragTarget(event) {
    if (pointerRigIndex === null || gameState.status !== "PLAYING") return;
    const point = canvasPoint(event);
    const rig = gameState.rigs[pointerRigIndex];
    rig.dragTarget = Math.max(0.1, Math.min(0.9, (point.x - STRING_START) / STRING_LENGTH));
  }

  function cancelPointerDrag() {
    if (pointerRigIndex !== null) {
      const rig = gameState.rigs[pointerRigIndex];
      rig.dragTarget = null;
      rig.bridgeVelocity = 0;
    }
    pointerRigIndex = null;
  }

  window.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", "enter", " ", "e", "p", "escape"].includes(key)) {
      event.preventDefault();
    }
    audioEngine.initialize();
    if ((key === "p" || key === "escape") && !event.repeat) {
      togglePause();
      return;
    }
    if ((key === "enter" || key === " ") && !event.repeat) {
      if (gameState.status === "START" || gameState.status === "GAMEOVER") resetGame();
      else if (gameState.status === "PAUSED") togglePause();
      else pluckActiveRig();
      return;
    }
    if (key === "e" && !event.repeat) {
      activateTuningFork();
      return;
    }
    if (key === "w" || key === "arrowup") {
      if (!event.repeat && gameState.status === "PLAYING") setActiveRig(gameState.activeRigIndex - 1);
    } else if (key === "s" || key === "arrowdown") {
      if (!event.repeat && gameState.status === "PLAYING") setActiveRig(gameState.activeRigIndex + 1);
    } else if (["a", "d", "arrowleft", "arrowright"].includes(key)) {
      if (!event.repeat && (gameState.status === "PLAYING" || gameState.status === "START")) {
        const rigIndex = gameState.status === "START" ? 0 : gameState.activeRigIndex;
        gameState.rigs[rigIndex].snapTarget = null;
        gameState.rigs[rigIndex].dragTarget = null;
      }
      keysDown.add(key);
    } else if (key === "shift") {
      keysDown.add(key);
    }
  });

  window.addEventListener("keyup", (event) => {
    const key = event.key.toLowerCase();
    keysDown.delete(key);
    if (["a", "d", "arrowleft", "arrowright"].includes(key) &&
        !["a", "d", "arrowleft", "arrowright"].some((held) => keysDown.has(held))) {
      startSnap(gameState.rigs[gameState.activeRigIndex]);
    }
  });
  window.addEventListener("blur", () => {
    keysDown.clear();
    cancelPointerDrag();
    dampenerMouseHeld = false;
    dampenerButton.setAttribute("aria-pressed", "false");
    dampenerButton.classList.remove("is-active");
    audioEngine.stopDampenerRub();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && gameState.status === "PLAYING") {
      togglePause();
      liveStatus.textContent = "Shift paused because this tab is hidden.";
    }
  });

  canvas.addEventListener("pointerdown", (event) => {
    if (gameState.status === "START") {
      const startPoint = canvasPoint(event);
      if (event.button === 0 &&
          startPoint.x >= 468 && startPoint.x <= 812 &&
          startPoint.y >= 548 && startPoint.y <= 597) {
        resetGame();
        return;
      }
    } else if (gameState.status !== "PLAYING") {
      return;
    }
    audioEngine.initialize();
    const point = canvasPoint(event);
    const index = rigAtY(point.y);
    if (index < 0 || (gameState.status === "START" && index !== 0)) return;
    setActiveRig(index);
    if (event.button === 2) {
      dampenerMouseHeld = true;
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    if (gameState.status === "START" && event.button !== 0) return;
    const rig = gameState.rigs[index];
    if (rig.jammedTimer > 0) return;
    const bridgeX = STRING_START + rig.bridgePos * STRING_LENGTH;
    if (Math.abs(point.x - bridgeX) < 70 || (point.x >= STRING_START - 12 && point.x <= STRING_END + 12)) {
      rig.snapTarget = null;
      pointerRigIndex = index;
      rig.dragTarget = Math.max(0.1, Math.min(0.9, (point.x - STRING_START) / STRING_LENGTH));
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
    }
  });

  canvas.addEventListener("pointermove", setDragTarget);
  canvas.addEventListener("pointerup", (event) => {
    if (pointerRigIndex !== null) {
      finishPointerDrag(gameState.rigs[pointerRigIndex]);
      pointerRigIndex = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    }
    if (event.button === 2) {
      dampenerMouseHeld = false;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    }
  });
  canvas.addEventListener("pointercancel", () => {
    cancelPointerDrag();
    dampenerMouseHeld = false;
    audioEngine.stopDampenerRub();
  });
  canvas.addEventListener("lostpointercapture", () => {
    cancelPointerDrag();
    dampenerMouseHeld = false;
    audioEngine.stopDampenerRub();
  });
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());

  startButton.addEventListener("click", resetGame);
  pauseButton.addEventListener("click", togglePause);
  dampenerButton.addEventListener("pointerdown", (event) => {
    if (gameState.status !== "PLAYING") return;
    dampenerMouseHeld = true;
    dampenerButton.setAttribute("aria-pressed", "true");
    dampenerButton.classList.add("is-active");
    dampenerButton.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  const releaseDampenerButton = (event) => {
    dampenerMouseHeld = false;
    dampenerButton.setAttribute("aria-pressed", "false");
    dampenerButton.classList.remove("is-active");
    if (event && dampenerButton.hasPointerCapture(event.pointerId)) {
      dampenerButton.releasePointerCapture(event.pointerId);
    }
  };
  dampenerButton.addEventListener("pointerup", releaseDampenerButton);
  dampenerButton.addEventListener("pointercancel", releaseDampenerButton);
  dampenerButton.addEventListener("lostpointercapture", releaseDampenerButton);
  pluckButton.addEventListener("click", pluckActiveRig);
  muteButton.addEventListener("click", () => {
    audioEngine.setMuted(!audioEngine.muted);
    saveMutePreference();
    updateMuteButton();
  });

  function updateMuteButton() {
    const isMuted = audioEngine.muted;
    muteButton.classList.toggle("is-muted", isMuted);
    muteButton.setAttribute("aria-label", isMuted ? "Unmute audio" : "Mute audio");
    muteButton.setAttribute("aria-pressed", String(isMuted));
    muteButton.title = isMuted ? "Unmute audio" : "Mute audio";
  }

  async function copyShiftSummary() {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      liveStatus.textContent = "Clipboard access is unavailable in this browser.";
      return;
    }
    const summary = `The Monochord Workshop: ${gameState.score} points, ${gameState.maxCombo} best streak, ${gameState.finalAccuracy.toFixed(1)}% accuracy.`;
    try {
      await navigator.clipboard.writeText(summary);
      liveStatus.textContent = "Shift summary copied to the clipboard.";
    } catch (error) {
      console.error("Could not copy workshop score.", error);
      liveStatus.textContent = "The shift summary could not be copied.";
    }
  }

  shareButton.addEventListener("click", copyShiftSummary);

  makeBackground();
  pluckButton.disabled = false;
  updateMuteButton();
  window.requestAnimationFrame(frame);
})();
