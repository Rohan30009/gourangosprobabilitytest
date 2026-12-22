/**
 * Main Application Controller - Probability Learning Copilot
 */
const App = (() => {
  let data = {
    taxonomy: null,
    prerequisites: null,
    misconceptions: null,
    questionBank: null,
    questionMap: {},
    diagnosticConfig: null,
    bktConfig: null
  };

  let state = StorageEngine.load();
  let currentView = 'dashboard';
  let activeExamId = null; // 'TEST-1' | 'TEST-2' | 'TEST-3' | 'REMEDIAL'
  let activeExamQuestions = [];

  async function init() {
    try {
      const [tax, prereq, misc, qb, diag, bkt] = await Promise.all([
        fetch('data/competency_taxonomy.json').then(r => r.json()),
        fetch('data/prerequisite_map.json').then(r => r.json()),
        fetch('data/misconception_bank.json').then(r => r.json()),
        fetch('data/question_bank.json').then(r => r.json()),
        fetch('data/diagnostic_config.json').then(r => r.json()),
        fetch('data/bkt_config.json').then(r => r.json())
      ]);
      data.taxonomy = tax;
      data.prerequisites = prereq;
      data.misconceptions = misc;
      data.questionBank = qb;
      data.diagnosticConfig = diag;
      data.bktConfig = bkt;
      qb.questions.forEach(q => { data.questionMap[q.question_id] = q; });

      bindNav();
      renderDashboard();
    } catch (err) {
      document.getElementById('main-content').innerHTML = `
        <div class="card">
          <h2 class="card-title" style="color:#991b1b;">Error Loading Datasets</h2>
          <p class="subtitle">Please run this application over a local HTTP server (e.g., <code>python -m http.server</code>) or GitHub Pages. Direct <code>file://</code> URLs block JSON fetch requests in most browsers.</p>
          <p style="margin-top:0.5rem;font-size:0.85rem;color:#64748b;">Details: ${err.message}</p>
        </div>`;
    }
  }

  function bindNav() {
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.view;
        switchView(view);
      });
    });
  }

  function switchView(view) {
    currentView = view;
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === view);
    });
    if (view === 'dashboard') renderDashboard();
    else if (view === 'report') renderReportCard();
    else if (view === 'remedial') renderRemedialHub();
  }

  function showToast(message) {
    const existing = document.getElementById('session-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'session-toast';
    toast.className = 'session-toast';
    toast.innerHTML = `
      <span>${message}</span>
      <button class="toast-close" aria-label="Close" onclick="this.parentElement.remove()">×</button>
    `;
    document.body.appendChild(toast);
    setTimeout(() => {
      const el = document.getElementById('session-toast');
      if (el) el.remove();
    }, 5000);
  }

  function getTestHistory(testId) {
    return (state.attemptHistory && state.attemptHistory[testId]) || [];
  }

  /**
   * Collects all responses across diagnostic attempt history and remedial attempts.
   * Marks repeat attempts on previously seen questions with is_reattempt: true
   * so BKTEngine never treats familiar questions as independent mastery evidence.
   */
  function getAllResponses() {
    const entries = [];
    ['TEST-1', 'TEST-2', 'TEST-3'].forEach(tid => {
      const history = getTestHistory(tid);
      history.forEach((attempt, idx) => {
        if (attempt && attempt.responses) {
          attempt.responses.forEach(r => {
            entries.push({
              ...r,
              test_id: tid,
              attempt_id: attempt.attemptId || attempt.id,
              attempt_number: attempt.attemptNumber || (idx + 1),
              timestamp: attempt.timestamp || '',
              is_remedial: false,
              is_reattempt: idx > 0
            });
          });
        }
      });
    });

    (state.remedialAttempts || []).forEach((ra, idx) => {
      (ra.responses || []).forEach(r => {
        entries.push({
          ...r,
          test_id: ra.id,
          attempt_id: ra.attemptId || ra.id,
          attempt_number: ra.attemptNumber || (idx + 1),
          timestamp: ra.timestamp || '',
          is_remedial: true,
          is_reattempt: Boolean(ra.isReattempt)
        });
      });
    });

    // Chronological order ensures first encounter is always processed first
    entries.sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));
    return entries;
  }

  function computeAnalytics() {
    const responses = getAllResponses();
    const diagResponses = responses.filter(r => !r.is_remedial);
    const masteryMap = BKTEngine.estimateMastery(
      responses, data.questionMap, data.taxonomy, data.bktConfig, state.learningInterventionsApplied
    );
    const miscReport = ClassifierEngine.analyzeMisconceptions(
      responses, data.questionMap, data.misconceptions, data.bktConfig
    );

    const testScores = {};
    let totalCorrect = 0, totalIncorrect = 0, totalUnattempted = 0, totalQuestions = 0;

    ['TEST-1', 'TEST-2', 'TEST-3'].forEach(tid => {
      const att = state.attempts[tid];
      if (!att) {
        testScores[tid] = null;
        return;
      }
      totalCorrect += att.correct;
      totalIncorrect += att.incorrect;
      totalUnattempted += att.unattempted;
      totalQuestions += att.total;
      testScores[tid] = att;
    });

    const totalAttempted = totalCorrect + totalIncorrect;
    const overallAccuracy = totalAttempted > 0 ? totalCorrect / totalAttempted : 0;
    const test3Att = state.attempts['TEST-3'];
    const test3Accuracy = test3Att && (test3Att.correct + test3Att.incorrect) > 0
      ? test3Att.correct / (test3Att.correct + test3Att.incorrect) : 0;

    const classification = ClassifierEngine.classify(
      { totalAttempted, overallAccuracy, test3Accuracy },
      masteryMap, miscReport, data.bktConfig
    );

    const recommendations = RecommendationEngine.generate(
      data.taxonomy, masteryMap, miscReport, classification
    );

    return {
      responses, diagResponses, masteryMap, miscReport,
      testScores, totalCorrect, totalIncorrect, totalUnattempted,
      totalQuestions, totalAttempted, overallAccuracy, test3Accuracy,
      classification, recommendations
    };
  }

  function renderDashboard() {
    const completedCount = ['TEST-1', 'TEST-2', 'TEST-3'].filter(t => state.attempts[t] !== null).length;
    const analytics = computeAnalytics();

    const testsHtml = data.diagnosticConfig.tests.map(t => {
      const att = state.attempts[t.test_id];
      const history = getTestHistory(t.test_id);
      const statusBadge = att
        ? `<span class="badge badge-green">Completed (${att.correct}/${att.total})</span>`
        : `<span class="badge badge-gray">Not Started</span>`;
      const attemptsNote = history.length > 1
        ? `<span class="badge badge-teal" style="margin-left:0.3rem;">${history.length} attempts</span>`
        : '';
      const actionBtn = att
        ? `<div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
             <button class="btn btn-outline" onclick="App.viewTestReview('${t.test_id}')">Review Solutions</button>
             <button class="btn btn-secondary" onclick="App.reattemptTest('${t.test_id}')">Reattempt Test</button>
           </div>`
        : `<button class="btn btn-primary" onclick="App.startExam('${t.test_id}', false)">Start Examination</button>`;

      return `
        <div class="test-card">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;flex-wrap:wrap;gap:0.35rem;">
              <span class="badge badge-teal">${t.test_id}</span>
              <div>${statusBadge}${attemptsNote}</div>
            </div>
            <h3 style="font-size:1.05rem;margin-bottom:0.35rem;">${t.title}</h3>
            <p class="subtitle" style="font-size:0.86rem;">${t.description}</p>
            <p style="font-size:0.78rem;color:#64748b;margin-top:0.5rem;">10 MCQs • Level: ${t.level}</p>
          </div>
          ${actionBtn}
        </div>`;
    }).join('');

    const compListHtml = data.taxonomy.competencies.map(c => {
      const st = analytics.masteryMap[c.concept_id];
      const mPct = st ? st.mastery_pct : 50;
      const barColor = mPct >= 80 ? '#16a34a' : (mPct >= 50 ? '#d97706' : '#dc2626');
      return `
        <tr>
          <td><strong>${c.concept_id}</strong></td>
          <td>${c.concept_name}</td>
          <td><span class="badge badge-teal">${c.level}</span></td>
          <td style="min-width:120px;">
            <div style="display:flex;align-items:center;gap:0.5rem;">
              <div class="mastery-bar-bg"><div class="mastery-bar-fill" style="width:${mPct}%;background:${barColor};"></div></div>
              <span style="font-size:0.8rem;font-weight:600;">${mPct}%</span>
            </div>
          </td>
        </tr>`;
    }).join('');

    document.getElementById('main-content').innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">NCERT Class XI Probability — Chapter Overview</h2>
            <p class="subtitle">Assess → Diagnose → Recommend → Practise → Reassess</p>
          </div>
          <button class="btn btn-danger" style="font-size:0.86rem;" onclick="App.openRecycleModal()">Recycle / New Student</button>
        </div>
        <div class="grid-4">
          <div class="kpi-box"><div class="kpi-value">${data.questionBank.questions.length}</div><div class="kpi-label">Question Bank MCQs</div></div>
          <div class="kpi-box"><div class="kpi-value">${completedCount} / 3</div><div class="kpi-label">Tests Completed</div></div>
          <div class="kpi-box"><div class="kpi-value">${analytics.totalCorrect} / 30</div><div class="kpi-label">Diagnostic Marks</div></div>
          <div class="kpi-box"><div class="kpi-value">${analytics.totalAttempted > 0 ? (analytics.overallAccuracy * 100).toFixed(0) + '%' : '—'}</div><div class="kpi-label">Overall Accuracy</div></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Diagnostic Examinations</h2>
          <span class="subtitle">Each test contains 10 curated MCQs from the NCERT question bank</span>
        </div>
        <div class="grid-3">${testsHtml}</div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Competency Taxonomy & Live BKT Mastery</h2>
          <button class="btn btn-outline" onclick="App.switchView('report')">Open Full Report Card →</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>Competency</th><th>Level</th><th>Estimated Mastery</th></tr></thead>
            <tbody>${compListHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function startExam(testId, isRetake) {
    activeExamId = testId;
    if (testId === 'REMEDIAL') {
      activeExamQuestions = state.remedialInProgress.questions.map(id => data.questionMap[id]).filter(Boolean);
      if (isRetake) {
        state.remedialInProgress.answers = {};
        state.remedialInProgress.review = [];
        state.remedialInProgress.currentIdx = 0;
        state.remedialInProgress.startedAt = Date.now();
        StorageEngine.save(state);
      }
    } else {
      const cfg = data.diagnosticConfig.tests.find(t => t.test_id === testId);
      activeExamQuestions = cfg.question_ids.map(id => data.questionMap[id]).filter(Boolean);
      if (isRetake || !state.inProgress[testId]) {
        state.inProgress[testId] = { answers: {}, review: [], currentIdx: 0, startedAt: Date.now() };
        StorageEngine.save(state);
      }
    }
    renderExamQuestion();
  }

  /**
   * Starts a fresh reattempt for any diagnostic examination while preserving
   * all previous attempts, scores, responses, and BKT mastery history.
   */
  function reattemptTest(testId) {
    if (!testId) return;
    if (testId === 'REMEDIAL') {
      const lastRemedial = state.remedialAttempts[state.remedialAttempts.length - 1];
      if (!lastRemedial) return;
      reattemptRemedial(lastRemedial.attemptId || lastRemedial.id);
      return;
    }

    state.inProgress[testId] = {
      answers: {},
      review: [],
      currentIdx: 0,
      startedAt: Date.now()
    };
    StorageEngine.save(state);
    startExam(testId, true);
  }

  /**
   * Starts a fresh reattempt for a previously completed remedial practice set.
   * Marks the in-progress set as isReattempt: true so BKT does not treat repeated
   * answers to familiar questions as independent evidence.
   */
  function reattemptRemedial(remedialAttemptId) {
    const source = (state.remedialAttempts || []).find(
      ra => (ra.attemptId || ra.id) === remedialAttemptId
    );
    if (!source || !source.responses || !source.responses.length) return;

    state.remedialInProgress = {
      questions: source.responses.map(r => r.question_id),
      answers: {},
      review: [],
      currentIdx: 0,
      startedAt: Date.now(),
      isReattempt: true,
      reattemptOf: source.attemptId || source.id
    };
    StorageEngine.save(state);
    startExam('REMEDIAL', true);
  }

  function getProgressObj() {
    return activeExamId === 'REMEDIAL' ? state.remedialInProgress : state.inProgress[activeExamId];
  }

  function renderExamQuestion() {
    const prog = getProgressObj();
    const idx = prog.currentIdx || 0;
    const q = activeExamQuestions[idx];
    const selected = prog.answers[q.question_id] || null;
    const isMarked = prog.review.includes(q.question_id);
    const title = activeExamId === 'REMEDIAL'
      ? (prog.isReattempt ? 'Personalised Remedial Practice — Reattempt' : 'Personalised Remedial Practice (10 MCQs)')
      : data.diagnosticConfig.tests.find(t => t.test_id === activeExamId).title;

    const answeredCount = Object.keys(prog.answers).length;
    const unansweredCount = activeExamQuestions.length - answeredCount;

    const optionsHtml = ['A', 'B', 'C', 'D'].map(key => {
      if (!q.options[key]) return '';
      return `
        <div class="option-item ${selected === key ? 'selected' : ''}" onclick="App.selectOption('${q.question_id}', '${key}')">
          <div class="option-key">${key}</div>
          <div>${q.options[key]}</div>
        </div>`;
    }).join('');

    const paletteHtml = activeExamQuestions.map((item, i) => {
      const ans = !!prog.answers[item.question_id];
      const rev = prog.review.includes(item.question_id);
      let cls = 'palette-btn';
      if (i === idx) cls += ' current';
      if (rev) cls += ' review';
      else if (ans) cls += ' answered';
      return `<button class="${cls}" onclick="App.jumpQuestion(${i})">${i + 1}</button>`;
    }).join('');

    // Notice: NO answers, solutions, difficulty tags, or competency classifications revealed during exam!
    document.getElementById('main-content').innerHTML = `
      <div class="card" style="padding:1rem 1.25rem;margin-bottom:1rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
          <div>
            <strong style="color:var(--teal-900);">${title}</strong>
            <div class="subtitle" style="font-size:0.82rem;">Question ${idx + 1} of ${activeExamQuestions.length}</div>
          </div>
          <button class="btn btn-secondary" onclick="App.switchView('dashboard')">Save & Exit</button>
        </div>
      </div>

      <div class="exam-layout">
        <div class="card">
          <div class="question-stem"><strong>Q${idx + 1}.</strong> ${q.stem}</div>
          <div class="options-list">${optionsHtml}</div>
          <div class="exam-footer">
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
              <button class="btn btn-secondary" onclick="App.toggleReview('${q.question_id}')">
                ${isMarked ? 'Unmark Review' : 'Mark for Review'}
              </button>
              <button class="btn btn-secondary" onclick="App.clearAnswer('${q.question_id}')" ${!selected ? 'disabled' : ''}>Clear</button>
            </div>
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
              <button class="btn btn-outline" onclick="App.jumpQuestion(${idx - 1})" ${idx === 0 ? 'disabled' : ''}>← Prev</button>
              ${idx < activeExamQuestions.length - 1
                ? `<button class="btn btn-primary" onclick="App.jumpQuestion(${idx + 1})">Next →</button>`
                : `<button class="btn btn-primary" onclick="App.submitExam()">Submit Exam</button>`}
            </div>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title" style="font-size:1rem;">Question Palette</h3>
          <div class="palette-grid">${paletteHtml}</div>
          <div style="font-size:0.82rem;color:var(--text-muted);margin-top:0.5rem;">
            Answered: <strong>${answeredCount}</strong> | Unanswered: <strong>${unansweredCount}</strong>
          </div>
          <div class="legend">
            <span><i class="legend-dot" style="background:var(--teal-700);"></i>Answered</span>
            <span><i class="legend-dot" style="background:var(--amber-bg);border:1px solid var(--amber-border);"></i>Review</span>
            <span><i class="legend-dot" style="background:#fff;border:1px solid var(--border);"></i>Unvisited</span>
          </div>
          <button class="btn btn-primary" style="width:100%;margin-top:1rem;" onclick="App.submitExam()">Submit Examination</button>
        </div>
      </div>
    `;
  }

  function selectOption(qid, key) {
    const prog = getProgressObj();
    prog.answers[qid] = key;
    StorageEngine.save(state);
    renderExamQuestion();
  }

  function clearAnswer(qid) {
    const prog = getProgressObj();
    delete prog.answers[qid];
    StorageEngine.save(state);
    renderExamQuestion();
  }

  function toggleReview(qid) {
    const prog = getProgressObj();
    const pos = prog.review.indexOf(qid);
    if (pos >= 0) prog.review.splice(pos, 1);
    else prog.review.push(qid);
    StorageEngine.save(state);
    renderExamQuestion();
  }

  function jumpQuestion(i) {
    if (i < 0 || i >= activeExamQuestions.length) return;
    getProgressObj().currentIdx = i;
    StorageEngine.save(state);
    renderExamQuestion();
  }

  function submitExam() {
    const prog = getProgressObj();
    let correct = 0, incorrect = 0, unattempted = 0;
    const responses = activeExamQuestions.map(q => {
      const sel = prog.answers[q.question_id] || null;
      let status = 'unattempted';
      if (!sel) unattempted++;
      else if (sel === q.correct_answer) { correct++; status = 'correct'; }
      else { incorrect++; status = 'incorrect'; }
      return { question_id: q.question_id, selected_option: sel, correct_answer: q.correct_answer, status };
    });

    if (activeExamId === 'REMEDIAL') {
      const attemptNumber = (state.remedialAttempts || []).length + 1;
      const attemptId = StorageEngine.generateAttemptId('REMEDIAL', attemptNumber);
      const record = {
        id: attemptId,
        attemptId,
        attemptNumber,
        examId: 'REMEDIAL',
        isReattempt: Boolean(prog.isReattempt),
        timestamp: new Date().toISOString(),
        total: activeExamQuestions.length,
        correct, incorrect, unattempted,
        responses
      };
      state.remedialAttempts.push(record);
      state.remedialInProgress = null;
      StorageEngine.save(state);
      renderReviewObject(record, `Remedial Practice #${attemptNumber} — Results & Solutions`, 'REMEDIAL');
    } else {
      const history = getTestHistory(activeExamId);
      const attemptNumber = history.length + 1;
      const attemptId = StorageEngine.generateAttemptId(activeExamId, attemptNumber);
      const record = {
        id: attemptId,
        attemptId,
        attemptNumber,
        examId: activeExamId,
        isReattempt: history.length > 0,
        timestamp: new Date().toISOString(),
        total: activeExamQuestions.length,
        correct, incorrect, unattempted,
        responses
      };
      if (!state.attemptHistory[activeExamId]) {
        state.attemptHistory[activeExamId] = [];
      }
      state.attemptHistory[activeExamId].push(record);
      state.attempts[activeExamId] = record;
      state.inProgress[activeExamId] = { answers: {}, review: [], currentIdx: 0, startedAt: null };
      StorageEngine.save(state);
      viewTestReview(activeExamId, attemptId);
    }
  }

  function viewTestReview(testId, specificAttemptId = null) {
    const history = getTestHistory(testId);
    let att = null;
    if (specificAttemptId) {
      att = history.find(h => (h.attemptId || h.id) === specificAttemptId);
    }
    if (!att) att = state.attempts[testId];
    if (!att) return;
    const cfg = data.diagnosticConfig.tests.find(t => t.test_id === testId);
    renderReviewObject(att, `${cfg.title} — Results & Solutions`, testId);
  }

  function viewRemedialReview(attemptId) {
    const att = (state.remedialAttempts || []).find(ra => (ra.attemptId || ra.id) === attemptId);
    if (!att) return;
    renderReviewObject(att, `Remedial Practice #${att.attemptNumber || ''} — Results & Solutions`, 'REMEDIAL');
  }

  function renderReviewObject(att, heading, examId) {
    const isRemedial = examId === 'REMEDIAL';
    const reattemptAction = isRemedial
      ? `App.reattemptRemedial('${att.attemptId || att.id}')`
      : `App.reattemptTest('${examId}')`;

    const historyHtml = (!isRemedial && getTestHistory(examId).length > 1)
      ? `<div class="card" style="margin-bottom:1rem;padding:1rem 1.25rem;">
           <strong style="color:var(--teal-900);font-size:0.95rem;">Attempt History (${getTestHistory(examId).length} attempts preserved)</strong>
           <p class="subtitle" style="font-size:0.8rem;margin-top:0.2rem;">
             Reattempts on familiar questions are recorded here for progress tracking, but only first-attempt unseen responses update Bayesian mastery estimates.
           </p>
           <div class="attempt-history-list">
             ${getTestHistory(examId).map((h, i) => `
               <div class="attempt-history-row">
                 <div>
                   <strong>Attempt #${h.attemptNumber || (i + 1)}</strong>
                   <span class="subtitle" style="font-size:0.78rem;margin-left:0.4rem;">ID: ${h.attemptId || h.id}</span>
                   <span class="subtitle" style="font-size:0.78rem;margin-left:0.4rem;">${new Date(h.timestamp).toLocaleString()}</span>
                   ${(h.isReattempt || i > 0) ? '<span class="badge badge-amber" style="margin-left:0.4rem;">Reattempt</span>' : '<span class="badge badge-teal" style="margin-left:0.4rem;">Initial BKT Evidence</span>'}
                 </div>
                 <div style="display:flex;align-items:center;gap:0.5rem;">
                   <span class="badge badge-green">${h.correct}/${h.total}</span>
                   <button class="btn btn-outline" style="padding:0.25rem 0.65rem;font-size:0.78rem;" onclick="App.viewTestReview('${examId}', '${h.attemptId || h.id}')">View</button>
                 </div>
               </div>
             `).join('')}
           </div>
         </div>`
      : '';

    const itemsHtml = att.responses.map((r, i) => {
      const q = data.questionMap[r.question_id];
      const badgeCls = r.status === 'correct' ? 'badge-green' : (r.status === 'incorrect' ? 'badge-red' : 'badge-gray');
      const miscTag = (r.status === 'incorrect' && q.misconception_tags && q.misconception_tags[r.selected_option])
        ? `<span class="badge badge-amber" style="margin-left:0.4rem;">${q.misconception_tags[r.selected_option]}</span>` : '';

      return `
        <div class="review-item ${r.status}">
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.4rem;margin-bottom:0.4rem;">
            <strong>Q${i + 1} [${q.question_id}]</strong>
            <div>
              <span class="badge badge-teal">${q.primary_competency_id}</span>
              <span class="badge ${badgeCls}" style="text-transform:capitalize;">${r.status}</span>
              ${miscTag}
            </div>
          </div>
          <p style="margin-bottom:0.5rem;">${q.stem}</p>
          <p style="font-size:0.88rem;">
            Your answer: <strong>${r.selected_option || 'Unattempted'}</strong> &nbsp;|&nbsp;
            Correct answer: <strong style="color:#166534;">${q.correct_answer} (${q.options[q.correct_answer]})</strong>
          </p>
          <div class="solution-box">
            <div><strong>Solution:</strong> ${q.solution_steps}</div>
            <div style="margin-top:0.35rem;"><strong>Concept:</strong> ${q.concept_explanation}</div>
          </div>
        </div>`;
    }).join('');

    document.getElementById('main-content').innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${heading}</h2>
            <p class="subtitle">
              Score: <strong>${att.correct}/${att.total}</strong> | Correct: ${att.correct} | Incorrect: ${att.incorrect} | Unattempted: ${att.unattempted}
              ${att.attemptId ? `<br><span style="font-size:0.78rem;">Attempt ID: <code>${att.attemptId}</code></span>` : ''}
            </p>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button class="btn btn-primary" onclick="${reattemptAction}">Reattempt Test</button>
            <button class="btn btn-outline" onclick="App.switchView('report')">View Report Card</button>
            <button class="btn btn-secondary" onclick="App.switchView('dashboard')">Dashboard</button>
          </div>
        </div>
        ${historyHtml}
        ${itemsHtml}
      </div>
    `;
  }

  function renderReportCard() {
    const a = computeAnalytics();
    const cls = a.classification;
    const completedAll = ['TEST-1', 'TEST-2', 'TEST-3'].every(t => state.attempts[t] !== null);

    const heatmapRows = data.taxonomy.competencies.map(c => {
      const st = a.masteryMap[c.concept_id];
      const barColor = st.mastery_pct >= 80 ? '#16a34a' : (st.mastery_pct >= 50 ? '#d97706' : '#dc2626');
      return `
        <tr>
          <td><strong>${c.concept_id}</strong><br><span class="subtitle" style="font-size:0.78rem;">${c.concept_name}</span></td>
          <td>${st.attempted}${st.reattempt_count > 0 ? `<br><span class="subtitle" style="font-size:0.72rem;">+${st.reattempt_count} reattempt(s)</span>` : ''}</td>
          <td style="color:#166534;font-weight:600;">${st.correct}</td>
          <td style="color:#991b1b;font-weight:600;">${st.incorrect}</td>
          <td style="min-width:130px;">
            <div style="display:flex;align-items:center;gap:0.5rem;">
              <div class="mastery-bar-bg"><div class="mastery-bar-fill" style="width:${st.mastery_pct}%;background:${barColor};"></div></div>
              <span style="font-weight:700;">${st.mastery_pct}%</span>
            </div>
          </td>
          <td>${st.evidence_sufficient ? '<span class="badge badge-green">Sufficient</span>' : '<span class="badge badge-amber">Limited (' + st.independent_family_count + '/3)</span>'}</td>
        </tr>`;
    }).join('');

    const miscRows = a.miscReport.details.length
      ? a.miscReport.details.map(m => `
          <tr>
            <td><strong>${m.tag}</strong></td>
            <td>${m.name}</td>
            <td><span class="badge badge-teal" style="text-transform:capitalize;">${m.category}</span></td>
            <td><strong>${m.count}</strong></td>
            <td style="font-size:0.82rem;">${m.description}</td>
          </tr>`).join('')
      : `<tr><td colspan="5" style="text-align:center;color:#64748b;">No misconceptions recorded yet.</td></tr>`;

    const recsHtml = a.recommendations.length
      ? a.recommendations.map(rec => `
          <div class="rec-card">
            <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.4rem;">
              <strong>${rec.concept_id}: ${rec.concept_name}</strong>
              <span class="badge ${rec.priority === 'High' ? 'badge-red' : (rec.priority === 'Medium' ? 'badge-amber' : 'badge-gray')}">${rec.priority} Priority • ${rec.actionType}</span>
            </div>
            <p style="font-size:0.85rem;margin-top:0.35rem;color:var(--text-muted);">
              Estimated Mastery: <strong>${rec.mastery_pct}%</strong> &nbsp;|&nbsp;
              Solved Examples: <strong>${rec.relevant_solved_examples.join(', ')}</strong>
            </p>
            <p style="font-size:0.82rem;margin-top:0.25rem;">
              NCERT Refs: ${rec.ncert_references.map(r => `${r.source} (Sec ${r.sections}, pp. ${r.pages})`).join('; ')}
            </p>
          </div>`).join('')
      : `<p class="subtitle">All competencies are performing strongly. Move on to advanced problems!</p>`;

    document.getElementById('main-content').innerHTML = `
      <div class="tier-banner ${cls.color}">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.5rem;align-items:center;">
          <h2>${cls.tier}: ${cls.label}</h2>
          ${cls.isProvisional ? '<span class="badge badge-amber">PROVISIONAL (&lt;15 attempted)</span>' : ''}
        </div>
        <ul style="margin:0.5rem 0 0 1.25rem;font-size:0.92rem;">
          ${cls.reasons.map(r => `<li>${r}</li>`).join('')}
        </ul>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Examination Performance Summary</h2>
          ${!completedAll ? '<span class="badge badge-amber">Complete all 3 diagnostic tests for final classification</span>' : ''}
        </div>
        <div class="grid-4">
          <div class="kpi-box"><div class="kpi-value">${state.attempts['TEST-1'] ? state.attempts['TEST-1'].correct + '/10' : '—'}</div><div class="kpi-label">Test 1 (Foundational)</div></div>
          <div class="kpi-box"><div class="kpi-value">${state.attempts['TEST-2'] ? state.attempts['TEST-2'].correct + '/10' : '—'}</div><div class="kpi-label">Test 2 (Application)</div></div>
          <div class="kpi-box"><div class="kpi-value">${state.attempts['TEST-3'] ? state.attempts['TEST-3'].correct + '/10' : '—'}</div><div class="kpi-label">Test 3 (Analytical)</div></div>
          <div class="kpi-box"><div class="kpi-value">${a.totalCorrect}/30</div><div class="kpi-label">Combined (${(a.overallAccuracy * 100).toFixed(1)}%)</div></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Bayesian Competency Mastery Heatmap</h2></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Competency</th><th>Attempted</th><th>Correct</th><th>Incorrect</th><th>BKT Mastery P(L)</th><th>Evidence</th></tr></thead>
            <tbody>${heatmapRows}</tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Misconception Analysis</h2>
          <span class="subtitle">Conceptual: ${a.miscReport.byCategory.conceptual} | Procedural: ${a.miscReport.byCategory.procedural} | Arithmetic: ${a.miscReport.byCategory.arithmetic}</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Tag</th><th>Name</th><th>Category</th><th>Count</th><th>Description</th></tr></thead>
            <tbody>${miscRows}</tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Personalised Academic Recommendations</h2>
          <button class="btn btn-primary" onclick="App.switchView('remedial')">Launch Remedial Practice →</button>
        </div>
        ${recsHtml}
      </div>
    `;
  }

  function renderRemedialHub() {
    const pastHtml = state.remedialAttempts.length
      ? state.remedialAttempts.map((ra, i) => `
          <div class="rec-card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
            <div>
              <strong>Remedial Attempt #${ra.attemptNumber || (i + 1)}</strong>
              <span class="subtitle" style="margin-left:0.5rem;font-size:0.8rem;">${new Date(ra.timestamp).toLocaleString()}</span>
              ${ra.isReattempt ? '<span class="badge badge-amber" style="margin-left:0.4rem;">Reattempt</span>' : '<span class="badge badge-teal" style="margin-left:0.4rem;">Fresh Set</span>'}
              <div class="subtitle" style="font-size:0.75rem;">ID: ${ra.attemptId || ra.id}</div>
            </div>
            <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
              <span class="badge badge-green">Score: ${ra.correct}/${ra.total}</span>
              <button class="btn btn-outline" style="padding:0.35rem 0.7rem;font-size:0.8rem;" onclick="App.viewRemedialReview('${ra.attemptId || ra.id}')">Review</button>
              <button class="btn btn-secondary" style="padding:0.35rem 0.7rem;font-size:0.8rem;" onclick="App.reattemptRemedial('${ra.attemptId || ra.id}')">Reattempt Test</button>
            </div>
          </div>`).join('')
      : `<p class="subtitle">No remedial practice sessions completed yet.</p>`;

    document.getElementById('main-content').innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Combinatorial Remedial Practice</h2>
            <p class="subtitle">Dynamically selects 10 fresh questions prioritizing weak foundational skills, misconceptions, and low-evidence competencies.</p>
          </div>
          <button class="btn btn-primary" onclick="App.launchRemedial()">Generate & Start 10-Question Practice</button>
        </div>
        <p style="font-size:0.9rem;color:var(--text-muted);">
          After completing a fresh remedial set, the Bayesian engine applies the learning transition probability P(T) = ${data.bktConfig.bkt_parameters.p_t} and updates your mastery profile. Reattempting previously completed sets is tracked separately without treating familiar questions as independent evidence.
        </p>
      </div>
      <div class="card">
        <div class="card-header"><h2 class="card-title">Remedial Attempt History</h2></div>
        ${pastHtml}
      </div>
    `;
  }

  function launchRemedial() {
    const a = computeAnalytics();
    const attemptedIds = new Set();
    const attemptedFamilies = new Set();
    a.responses.forEach(r => {
      attemptedIds.add(r.question_id);
      const q = data.questionMap[r.question_id];
      if (q && q.source_question_family_id) attemptedFamilies.add(q.source_question_family_id);
    });

    const selected = CombinatorialEngine.generateRemedialSet(
      data.questionBank, a.masteryMap, a.miscReport, attemptedIds, attemptedFamilies, data.bktConfig
    );

    if (!selected.length) {
      alert('No unattempted questions remain in the question bank.');
      return;
    }

    state.remedialInProgress = {
      questions: selected.map(q => q.question_id),
      answers: {},
      review: [],
      currentIdx: 0,
      startedAt: Date.now(),
      isReattempt: false
    };
    StorageEngine.save(state);
    startExam('REMEDIAL', false);
  }

  function openRecycleModal() {
    closeRecycleModal();
    const modal = document.createElement('div');
    modal.id = 'recycle-modal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="recycle-modal-title">
        <h3 id="recycle-modal-title" class="modal-title">Recycle / New Student</h3>
        <p class="modal-body">Start a new diagnostic session? This will clear the current student's answers, progress, report card and mastery estimates. All academic content will remain unchanged.</p>
        <div class="modal-actions">
          <button class="btn btn-secondary" onclick="App.closeRecycleModal()">Cancel</button>
          <button class="btn btn-danger" onclick="App.confirmRecycleSession()">Confirm & Start New Session</button>
        </div>
      </div>
    `;
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeRecycleModal();
    });
    document.body.appendChild(modal);
  }

  function closeRecycleModal() {
    const existing = document.getElementById('recycle-modal');
    if (existing) existing.remove();
  }

  function confirmRecycleSession() {
    closeRecycleModal();
    activeExamId = null;
    activeExamQuestions = [];
    state = StorageEngine.reset();
    StorageEngine.save(state);
    switchView('dashboard');
    showToast('New diagnostic session started. All previous student records have been cleared.');
  }

  return {
    init, switchView, startExam, reattemptTest, reattemptRemedial,
    selectOption, clearAnswer, toggleReview, jumpQuestion, submitExam,
    viewTestReview, viewRemedialReview, launchRemedial,
    openRecycleModal, closeRecycleModal, confirmRecycleSession
  };
})();

window.addEventListener('DOMContentLoaded', App.init);
