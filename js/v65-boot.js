// Pulse Duo v7.7.1
import './v65-preinit.js?v=7.5.1';
import './v76-preinit.js?v=7.7.1';
import './app.js';
import { applyV65Hardening } from './v65-hardening.js?v=7.5.1';
import { applyV70TurboCore } from './v70-turbo-core.js?v=7.5.1';
import { applyV72Upgrade } from './v72-parallel-backend.js?v=7.5.1';
import { applyV74CalendarTurbo } from './v74-calendar-turbo.js?v=7.5.1';
import { applyV75WebPush } from './v75-web-push.js?v=7.5.1';
import { applyV76VoiceWhisper } from './v76-voice-whisper.js?v=7.7.1';
import { applyV77CalendarVoice } from './v77-calendar-voice.js?v=7.7.1';
if (window.app) {
  applyV65Hardening(window.app);
  applyV70TurboCore(window.app);
  applyV72Upgrade(window.app);
  applyV74CalendarTurbo(window.app);
  applyV75WebPush(window.app);
  applyV76VoiceWhisper(window.app);
  applyV77CalendarVoice(window.app);
}
