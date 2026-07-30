/**
 * GestureX — JARVIS Text-to-Speech (TTS) Engine
 * Uses window.speechSynthesis for zero-lag, offline voice feedback.
 */

class TTSEngine {
  constructor() {
    this.synth = window.speechSynthesis;
    this.voice = null;
    this.isReady = false;

    // Load voices. Browsers load voices asynchronously.
    if (this.synth.onvoiceschanged !== undefined) {
      this.synth.onvoiceschanged = () => this._loadVoices();
    }
    this._loadVoices();
  }

  _loadVoices() {
    const voices = this.synth.getVoices();
    if (voices.length === 0) return;

    // Look for a high-quality, professional English voice.
    // Prioritize female voices for the cute assistant aesthetic.
    this.voice = voices.find(v => v.name.includes("Google UK English Female")) ||
                 voices.find(v => v.name.includes("Google US English")) ||
                 voices.find(v => v.name.includes("Samantha")) ||
                 voices.find(v => v.name.includes("Microsoft Zira")) ||
                 voices.find(v => v.name.includes("Microsoft Hazel")) ||
                 voices.find(v => v.name.includes("Victoria")) ||
                 voices.find(v => v.lang.startsWith('en-') && (v.name.includes("Female") || v.name.includes("female"))) ||
                 voices.find(v => v.lang.startsWith('en-')) || 
                 voices[0];

    this.isReady = true;
  }

  /**
   * Speaks the provided message using the JARVIS voice profile.
   * @param {string} message - The text to speak.
   * @param {boolean} interrupt - If true, stops current speech immediately and speaks the new message.
   */
  speak(message, interrupt = true) {
    if (!this.synth) return;

    // Optional: Check local storage or state if Voice Feedback is globally enabled
    // const settings = await StorageManager.getSettings();
    // if (!settings.voiceFeedback) return;

    if (interrupt && this.synth.speaking) {
      this.synth.cancel(); // Clears the queue and stops current playback
    }

    const utterance = new SpeechSynthesisUtterance(message);
    
    if (this.voice) {
      utterance.voice = this.voice;
    }
    
    // Cute female assistant tuning parameters:
    // A higher pitch (1.3) sounds brighter, energetic, and "cute".
    // A normal pace (1.05) keeps it friendly.
    utterance.pitch = 1.3;  
    utterance.rate = 1.05;  
    utterance.volume = 1.0; 

    // Advanced queue management: window.speechSynthesis handles queuing automatically
    // if we don't call cancel() above.
    
    this.synth.speak(utterance);
  }

  /**
   * Clears the current speech queue.
   */
  stop() {
    if (this.synth) this.synth.cancel();
  }
}

// Export a singleton instance
export const JARVIS = new TTSEngine();
