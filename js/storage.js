/**
 * LocalStorage persistence module for Probability Learning Copilot
 */
const StorageEngine = (() => {
  const STORAGE_KEY = 'prob_copilot_state_v1';

  const defaultState = () => ({
    version: '1.0.0',
    attempts: {
      'TEST-1': null,
      'TEST-2': null,
      'TEST-3': null
    },
    inProgress: {
      'TEST-1': { answers: {}, review: [], currentIdx: 0 },
      'TEST-2': { answers: {}, review: [], currentIdx: 0 },
      'TEST-3': { answers: {}, review: [], currentIdx: 0 }
    },
    remedialAttempts: [],
    remedialInProgress: null,
    learningInterventionsApplied: []
  });

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return { ...defaultState(), ...parsed };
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

  return { load, save, reset, defaultState };
})();
