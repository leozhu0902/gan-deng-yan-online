// Web Audio 合成音效 + 中文口头禅语音播报
const SoundFX = (() => {
  let enabled = true;
  let audioCtx = null;

  function getCtx() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function beep({ freq = 440, endFreq = null, duration = 0.12, type = 'triangle', gain = 0.14, delay = 0 }) {
    if (!enabled) return;
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  return {
    isEnabled() {
      return enabled;
    },
    setEnabled(val) {
      enabled = Boolean(val);
      if (!enabled && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    },
    cardSelect() {
      beep({ freq: 580, endFreq: 720, duration: 0.05, type: 'sine', gain: 0.08 });
    },
    cardPlay() {
      beep({ freq: 260, endFreq: 120, duration: 0.09, type: 'triangle', gain: 0.18 });
      beep({ freq: 520, endFreq: 380, duration: 0.07, type: 'sine', gain: 0.1, delay: 0.02 });
    },
    pass() {
      beep({ freq: 340, endFreq: 210, duration: 0.14, type: 'sine', gain: 0.1 });
    },
    bomb() {
      beep({ freq: 140, endFreq: 42, duration: 0.35, type: 'sawtooth', gain: 0.24 });
      beep({ freq: 220, endFreq: 65, duration: 0.28, type: 'square', gain: 0.16, delay: 0.05 });
    },
    drawCard() {
      beep({ freq: 440, endFreq: 660, duration: 0.1, type: 'sine', gain: 0.12 });
    },
    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        beep({ freq: f, duration: 0.18, type: 'triangle', gain: 0.16, delay: idx * 0.1 });
      });
    },
    chatPop() {
      beep({ freq: 660, endFreq: 880, duration: 0.08, type: 'sine', gain: 0.1 });
    },
    speak(text) {
      if (!enabled || !window.speechSynthesis || !text) return;
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'zh-CN';
        utter.rate = 1.12;
        utter.pitch = 1.05;
        utter.volume = 0.9;
        const voices = window.speechSynthesis.getVoices();
        const zhVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('zh'));
        if (zhVoice) utter.voice = zhVoice;
        window.speechSynthesis.speak(utter);
      } catch (_e) {
        // 忽略部分浏览器不支持语音合成的异常
      }
    },
  };
})();
