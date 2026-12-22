/**
 * LocalStorage persistence module for Probability Learning Copilot
 */
const StorageEngine = (() => {
  const STORAGE_KEY = 'prob_copilot_state_v1';

  const defaultState = () => ({
    version: '1.1.0',
    sessionId: `SESSION-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    attempts: {
      'TEST-1': null,
      'TEST-2': null,
      'TEST-3': null
    },
    attemptHistory: {
      'TEST-1': [],
      'TEST-2': [],
      'TEST-3': []
    },
    inProgress: {
      'TEST-1': { answers: {}, review: [], currentIdx: 0, startedAt: null },
      'TEST-2': { answers: {}, review: [], currentIdx: 0, startedAt: null },
      'TEST-3': { answers: {}, review: [], currentIdx: 0, startedAt: null }
    },
    remedialAttempts: [],
    remedialInProgress: null,
    learningInterventionsApplied: []
  });

  function generateAttemptId(examId, sequenceNumber) {
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `${examId}-ATT-${sequenceNumber}-${Date.now()}-${rand}`;
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      const merged = {
        ...base,
        ...parsed,
        attempts: { ...base.attempts, ...(parsed.attempts || {}) },
        attemptHistory: { ...base.attemptHistory, ...(parsed.attemptHistory || {}) },
        inProgress: { ...base.inProgress, ...(parsed.inProgress || {}) }
      };

      // Backward compatibility: migrate legacy single attempts into attemptHistory
      ['TEST-1', 'TEST-2', 'TEST-3'].forEach(tid => {
        if (merged.attempts[tid] && (!merged.attemptHistory[tid] || merged.attemptHistory[tid].length === 0)) {
          const legacy = { ...merged.attempts[tid] };
          if (!legacy.attemptId) {
            legacy.attemptId = legacy.id || generateAttemptId(tid, 1);
          }
          if (!legacy.attemptNumber) {
            legacy.attemptNumber = 1;
          }
          merged.attemptHistory[tid] = [legacy];
          merged.attempts[tid] = legacy;
        }
      });

      return merged;
    } catch (e) {
      console.warn('Could not read LocalStorage, using default state.', e);
      return defaultState();
    }
  }

  function save(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('Could not save to LocalStorage.', e);
    }
  }

  function reset() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      console.warn('Could not clear LocalStorage.', e);
    }
    return defaultState();
  }

  return { load, save, reset, defaultState, generateAttemptId };
})();
