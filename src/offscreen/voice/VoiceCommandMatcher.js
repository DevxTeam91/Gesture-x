/** Match exact commands, polite requests and dictation. Only long scroll
 * requests allow word reordering, with no extra or missing words. */
import { CommandId } from '../../shared/constants.js';
import { createLogger } from '../../shared/Logger.js';

const log = createLogger('VoiceCommandMatcher');

// ---------------------------------------------------------------------------
// Command vocabulary
// ---------------------------------------------------------------------------

/**
 * @typedef {{ phrase: string, commandId: string }} VoiceCommandEntry
 * @type {VoiceCommandEntry[]}
 *
 * Ordered by specificity (longer, more specific phrases first)
 * to prevent shorter aliases from shadow-matching.
 */
const VOICE_COMMANDS = [
  // Navigation
  { phrase: 'scroll to the bottom', commandId: CommandId.SCROLL_BOTTOM },
  { phrase: 'scroll to the top',    commandId: CommandId.SCROLL_TOP    },
  { phrase: 'scroll to bottom',     commandId: CommandId.SCROLL_BOTTOM },
  { phrase: 'scroll to top',        commandId: CommandId.SCROLL_TOP    },
  { phrase: 'go to the bottom',     commandId: CommandId.SCROLL_BOTTOM },
  { phrase: 'go to the top',        commandId: CommandId.SCROLL_TOP    },
  { phrase: 'go to bottom',         commandId: CommandId.SCROLL_BOTTOM },
  { phrase: 'go to top',            commandId: CommandId.SCROLL_TOP    },
  { phrase: 'go back',              commandId: CommandId.NAV_BACK      },
  { phrase: 'go backwards',         commandId: CommandId.NAV_BACK      },
  { phrase: 'go forward',           commandId: CommandId.NAV_FORWARD   },
  { phrase: 'go forwards',          commandId: CommandId.NAV_FORWARD   },
  { phrase: 'go home',              commandId: CommandId.NAV_HOME      },
  { phrase: 'navigate back',        commandId: CommandId.NAV_BACK      },
  { phrase: 'navigate forward',     commandId: CommandId.NAV_FORWARD   },

  // Page actions
  { phrase: 'reload page',          commandId: CommandId.NAV_RELOAD    },
  { phrase: 'refresh page',         commandId: CommandId.NAV_RELOAD    },
  { phrase: 'reload',               commandId: CommandId.NAV_RELOAD    },
  { phrase: 'refresh',              commandId: CommandId.NAV_RELOAD    },

  // Tabs
  { phrase: 'open new tab',         commandId: CommandId.TAB_NEW       },
  { phrase: 'new tab',              commandId: CommandId.TAB_NEW       },
  { phrase: 'close this tab',       commandId: CommandId.TAB_CLOSE     },
  { phrase: 'close tab',            commandId: CommandId.TAB_CLOSE     },
  { phrase: 'next tab',             commandId: CommandId.TAB_NEXT      },
  { phrase: 'previous tab',         commandId: CommandId.TAB_PREV      },
  { phrase: 'reopen tab',           commandId: CommandId.TAB_REOPEN    },
  { phrase: 'reopen closed tab',    commandId: CommandId.TAB_REOPEN    },
  { phrase: 'restore tab',          commandId: CommandId.TAB_REOPEN    },

  // Scrolling
  { phrase: 'scroll down',          commandId: CommandId.SCROLL_DOWN   },
  { phrase: 'scroll up',            commandId: CommandId.SCROLL_UP     },
  { phrase: 'page down',            commandId: CommandId.SCROLL_DOWN   },
  { phrase: 'page up',              commandId: CommandId.SCROLL_UP     },

  // Zoom
  { phrase: 'zoom in',              commandId: CommandId.ZOOM_IN       },
  { phrase: 'zoom out',             commandId: CommandId.ZOOM_OUT      },
  { phrase: 'reset zoom',           commandId: CommandId.ZOOM_RESET    },
  { phrase: 'zoom reset',           commandId: CommandId.ZOOM_RESET    },

  // Window
  { phrase: 'full screen',          commandId: CommandId.WINDOW_FULLSCREEN  },
  { phrase: 'fullscreen',           commandId: CommandId.WINDOW_FULLSCREEN  },
  { phrase: 'toggle fullscreen',    commandId: CommandId.WINDOW_FULLSCREEN  },
  { phrase: 'minimize window',      commandId: CommandId.WINDOW_MINIMIZE    },
  { phrase: 'minimize',             commandId: CommandId.WINDOW_MINIMIZE    },

  // Bookmarks
  { phrase: 'bookmark this page',   commandId: CommandId.BOOKMARK_ADD  },
  { phrase: 'bookmark this',        commandId: CommandId.BOOKMARK_ADD  },
  { phrase: 'bookmark page',        commandId: CommandId.BOOKMARK_ADD  },
  { phrase: 'save page',            commandId: CommandId.BOOKMARK_ADD  },
  { phrase: 'add bookmark',         commandId: CommandId.BOOKMARK_ADD  },

  { phrase: 'open a new tab', commandId: CommandId.TAB_NEW },
  { phrase: 'switch to next tab', commandId: CommandId.TAB_NEXT },
  { phrase: 'switch to previous tab', commandId: CommandId.TAB_PREV },
  { phrase: 'reopen last tab', commandId: CommandId.TAB_REOPEN },
  { phrase: 'close current tab', commandId: CommandId.TAB_CLOSE },
  ...['voice', 'voice commands', 'gesture', 'gestures', 'gesture control', 'air mouse', 'virtual mouse'].flatMap(noun => {
    const feature = noun.startsWith('voice') ? 'VOICE' : noun.endsWith('mouse') ? 'MOUSE' : 'GESTURES';
    return ['on','off'].flatMap(state =>
      ['turn ' + state + ' ' + noun, 'turn ' + noun + ' ' + state, noun + ' ' + state,
       (state === 'on' ? 'enable ' : 'disable ') + noun].map(phrase =>
        ({ phrase, commandId: CommandId['SYSTEM_' + feature + '_' + state.toUpperCase()] })));
  }),
  // System Controls

  // Aliases for speed
  { phrase: 'back',                 commandId: CommandId.NAV_BACK      },
  { phrase: 'forward',              commandId: CommandId.NAV_FORWARD   },
  { phrase: 'home',                 commandId: CommandId.NAV_HOME      },
  { phrase: 'close',                commandId: CommandId.TAB_CLOSE     },
  { phrase: 'new',                  commandId: CommandId.TAB_NEW       },
];

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Minimum confidence to return a match. Below this → no match. */
const MIN_CONFIDENCE = 0.45;

/** Short phrases (≤ 2 words) need a higher overlap score to reduce false positives. */
const SHORT_PHRASE_CONFIDENCE_BOOST = 0.15;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * @typedef {Object} MatchResult
 * @property {string}  commandId  - The matched CommandId.
 * @property {string}  phrase     - The command phrase that was matched.
 * @property {string}  transcript - The original (raw) transcript.
 * @property {number}  confidence - Match confidence: 0–1.
 * @property {string}  matchType  - 'exact' | 'contains' | 'fuzzy'.
 */

// ---------------------------------------------------------------------------
// VoiceCommandMatcher
// ---------------------------------------------------------------------------

export class VoiceCommandMatcher {
  /**
   * Matches a raw transcript against the built-in command vocabulary.
   *
   * @param {string} rawTranscript - The raw string from SpeechRecognition.
   * @returns {MatchResult | null} - Highest-confidence match, or null.
   */
  match(rawTranscript) {
    if (!rawTranscript || typeof rawTranscript !== 'string') return null;

    const normalized = normalize(rawTranscript)
      .replace(/^open (?:a )?new tap$/, 'open new tab')
      .replace(/^open (?:a )?newtab$/, 'open new tab')
      .replace(/^open (?:a )?new browser tab$/, 'open new tab')
      .replace(/^turn of /, 'turn off ')
      .replace(/^turn (on|off) the /, 'turn $1 ')
      .replace(/^(turn (?:on|off) )gestures? controls?$/, '$1gesture control');
    if (!normalized) return null;

    // Dictation preserves punctuation, non-English text and the original case.
    const dictation = rawTranscript.trim().match(/^(type|write|enter)\s+(.+)$/i);
    if (dictation) {
      return { commandId: CommandId.TYPE_TEXT, phrase: dictation[1] + ' <text>',
        transcript: rawTranscript, confidence: 1, matchType: 'exact', text: dictation[2].trim() };
    }


    let bestMatch = null;

    for (const entry of VOICE_COMMANDS) {
      const phraseNorm = normalize(entry.phrase);
      const result     = score(normalized, phraseNorm, entry.commandId);

      if (!result) continue;

      // Keep the highest-confidence match
      if (!bestMatch || result.confidence > bestMatch.confidence) {
        bestMatch = { ...result, transcript: rawTranscript, phrase: entry.phrase };
      }

      // Early exit: exact match can't be beaten
      if (bestMatch.matchType === 'exact') break;
    }

    if (!bestMatch || bestMatch.confidence < MIN_CONFIDENCE) {

      return null;
    }

    log.info(
      `Matched: "${bestMatch.phrase}" → ${bestMatch.commandId} ` +
      `(${bestMatch.matchType}, ${(bestMatch.confidence * 100).toFixed(0)}%)`
    );
    return bestMatch;
  }

  /**
   * Returns the full command vocabulary for display in the settings page.
   * @returns {Readonly<VoiceCommandEntry[]>}
   */
  getVocabulary() {
    return VOICE_COMMANDS;
  }
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

/**
 * Normalizes a string for matching:
 *  - Lowercase
 *  - Strip punctuation and special chars
 *  - Collapse multiple spaces to single space
 *  - Trim
 *
 * @param {string} str
 * @returns {string}
 */
function normalize(str) {
  return str
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')   // remove punctuation
    .replace(/\s+/g, ' ')           // collapse whitespace
    .trim();
}

/**
 * Scores a transcript against a single command phrase.
 *
 * @param {string} transcript - Normalized transcript.
 * @param {string} phrase     - Normalized command phrase.
 * @param {string} commandId
 * @returns {{ commandId: string, confidence: number, matchType: string } | null}
 */
function score(transcript, phrase, commandId) {
  // 1. Exact match
  if (transcript === phrase) {
    return { commandId, confidence: 1.0, matchType: 'exact' };
  }

  // Accept polite requests without matching unrelated speech or negations.
  const request = transcript
    .replace(/^(?:(?:can|could|would) you |please )+/, '')
    .replace(/(?: for me| please| and thank you| thank you)+$/, '');
  if (request === phrase) return { commandId, confidence: 0.95, matchType: 'contains' };

  // Only tolerate reordered words for long scroll requests with all words present.
  if (phrase.startsWith('scroll to ') &&
      request.split(' ').sort().join(' ') === phrase.split(' ').sort().join(' ')) {
    return { commandId, confidence: 0.8, matchType: 'fuzzy' };
  }
  return null;
}
