import { jest } from '@jest/globals';
import { sentMessages as sent, clearSentMessages } from '../__mocks__/MessageBus.js';
import { SpeechEngine } from '../../src/offscreen/voice/SpeechEngine.js';

test('sensitive commands wait for confident final results, and stop blocks late events', async () => {
  clearSentMessages();
  let recognition;
  global.SpeechRecognition = class {
    start() { recognition = this; this.onstart(); }
    abort() {}
  };
  const engine = new SpeechEngine();
  try {
    await engine.start();
    const speak = (index, transcript, confidence, isFinal=true) => {
      const results = [];
      results[index] = Object.assign([{transcript, confidence}], {isFinal});
      recognition.onresult({resultIndex:index, results});
    };
    speak(0,'close',0.98,false);
    speak(0,'close captions',0.98);
    speak(1,'close tab',0.43);
    speak(2,'open a new tab',0.98);
    speak(2,'open a new tab',0.98);
    speak(3,'type Hello',0.91,false);
    speak(3,'type Hello there!',0.91);
    engine.stop();
    speak(4,'back',1);
    const commands=sent.filter(m=>m.type==='VOICE_COMMAND').map(m=>m.payload);
    expect(commands.map(c=>c.command)).toEqual(['TAB_NEW','TYPE_TEXT']);
    expect(commands[1].text).toBe('Hello there!');
  } finally {
    engine.stop();
    delete global.SpeechRecognition;
    clearSentMessages();
  }
});

test('stable phrases run early once, corrections and stop cancel pending actions', async () => {
  jest.useFakeTimers();
  let rec;
  global.SpeechRecognition = class {
    start() { rec = this; this.onstart(); }
    abort() {}
  };
  const confirm = jest.fn();
  const engine = new SpeechEngine({confirm, state() {}, transcript() {}});
  try {
    await engine.start();
    const say = (index, transcript, isFinal=false, confidence=.92) => {
      const results = [];
      results[index] = Object.assign([{transcript, confidence}], {isFinal});
      rec.onresult({resultIndex:index, results});
    };
    for (const [i, phrase] of ['go back','reload page','open new tab'].entries()) {
      say(i, phrase);
      jest.advanceTimersByTime(90);
      say(i, '  ' + phrase.toUpperCase() + '.');
      jest.advanceTimersByTime(60);
      expect(confirm).toHaveBeenCalledTimes(i+1);
      say(i, phrase, true);
    }
    say(3,'go back');
    say(3,'go back to sleep');
    jest.advanceTimersByTime(400);
    say(3,'go back to sleep',true);
    say(4,'open new tab',false,.3);
    jest.advanceTimersByTime(400);
    say(4,'open new tap',true);
    say(5,'go back');
    rec.onresult({resultIndex:5, results:[]});
    jest.advanceTimersByTime(300);
    say(5,'go back');
    say(5,'go back',true);
    jest.advanceTimersByTime(300);
    expect(confirm).toHaveBeenCalledTimes(5);
    say(6,'open new tab',false,0);
    jest.advanceTimersByTime(250);
    expect(confirm.mock.calls[5][0].early).toBe(true);
    say(6,'open new tab',true);
    say(7,'go back');
    engine.stop();
    jest.advanceTimersByTime(400);
    expect(confirm.mock.calls.map(([m])=>m.commandId)).toEqual(['NAV_BACK','NAV_RELOAD','TAB_NEW','TAB_NEW','NAV_BACK','TAB_NEW']);
  } finally {
    engine.stop();
    jest.useRealTimers();
    delete global.SpeechRecognition;
  }
});
