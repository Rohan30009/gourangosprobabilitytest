/**
 * Bayesian Knowledge Tracing (BKT) Mastery Engine
 * Implements the exact methodology from ncert_probability_diagnostic_suite.pdf
 * Configurable via data/bkt_config.json
 *
 * Integrity Guarantee:
 * - First-attempt responses on unseen questions update BKT mastery directly.
 * - Reattempt responses on previously encountered questions are tracked for
 *   attempt history/analytics, but are NOT treated as independent evidence
 *   and do NOT inflate BKT mastery estimates or independent family counts.
 * - Fresh, independent remedial questions apply the learning transition P(T)
 *   before the BKT posterior update.
 */
const BKTEngine = (() => {
  function posteriorUpdate(pL, isCorrect, pG, pS) {
    if (isCorrect) {
      const num = pL * (1 - pS);
      const den = num + (1 - pL) * pG;
      return den === 0 ? pL : num / den;
    } else {
      const num = pL * pS;
      const den = num + (1 - pL) * (1 - pG);
      return den === 0 ? pL : num / den;
    }
  }

  function applyLearningTransition(pL, pT) {
    return pL + (1 - pL) * pT;
  }

  /**
   * Computes mastery state across all competencies using actual student responses.
   * Unattempted items are logged separately and NEVER penalized as incorrect evidence.
   * Learning transition P(T) is applied ONLY after learning interventions (fresh remedial practice).
   * Repeated responses to familiar questions are never treated as independent mastery evidence.
   */
  function estimateMastery(responses, questionMap, taxonomy, bktConfig, interventionsApplied = []) {
    const params = bktConfig.bkt_parameters;
    const pL0 = params.p_l0;
    const pG = params.p_g;
    const pS = params.p_s;
    const pT = params.p_t;
    const minFamilies = params.min_independent_family_observations || 3;

    const states = {};
    taxonomy.competencies.forEach(comp => {
      states[comp.concept_id] = {
        concept_id: comp.concept_id,
        concept_name: comp.concept_name,
        level: comp.level,
        prerequisite_competencies: comp.prerequisite_competencies || [],
        prior: pL0,
        mastery: pL0,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        unattempted: 0,
        reattempt_count: 0,
        reattempt_correct: 0,
        secondary_hits: 0,
        independent_families: new Set(),
        evidence_sufficient: false,
        history: []
      };
    });

    // Track questions already encountered with a submitted answer to preserve Bayesian integrity
    const seenQuestions = new Set();

    responses.forEach(resp => {
      const q = questionMap[resp.question_id];
      if (!q) return;

      const cid = q.primary_competency_id;
      const st = states[cid];
      if (!st) return;

      const alreadySeen = seenQuestions.has(q.question_id);
      const isReattempt = Boolean(resp.is_reattempt || alreadySeen);

      if (!resp.selected_option) {
        if (!isReattempt) {
          st.unattempted += 1;
        }
        return; // Unattempted items are NOT penalized
      }

      const isCorrect = resp.selected_option === q.correct_answer;

      // Reattempt on a previously encountered question:
      // Record in history/analytics, but do NOT update BKT posterior or independent family evidence.
      if (isReattempt) {
        st.reattempt_count += 1;
        if (isCorrect) st.reattempt_correct += 1;
        st.history.push({
          question_id: q.question_id,
          correct: isCorrect,
          posterior: st.mastery,
          evidence_type: resp.is_remedial ? 'remedial_reattempt' : 'reattempt',
          counted_as_independent_evidence: false,
          attempt_id: resp.attempt_id || null
        });
        return;
      }

      // First-time valid observation on an unseen question
      seenQuestions.add(q.question_id);

      // Track secondary competency exposure on first attempt only
      (q.secondary_competency_ids || []).forEach(secId => {
        if (states[secId]) {
          states[secId].secondary_hits += 1;
        }
      });

      st.attempted += 1;
      if (isCorrect) st.correct += 1;
      else st.incorrect += 1;

      if (q.source_question_family_id) {
        st.independent_families.add(q.source_question_family_id);
      }

      // Apply P(T) ONLY for fresh, independent remedial questions
      if (resp.is_remedial) {
        st.mastery = applyLearningTransition(st.mastery, pT);
      }

      st.mastery = posteriorUpdate(st.mastery, isCorrect, pG, pS);
      st.history.push({
        question_id: q.question_id,
        correct: isCorrect,
        posterior: st.mastery,
        evidence_type: resp.is_remedial ? 'remedial_fresh' : 'first_attempt',
        counted_as_independent_evidence: true,
        attempt_id: resp.attempt_id || null
      });
    });

    // Apply any explicit post-intervention transitions logged by the user
    interventionsApplied.forEach(cid => {
      if (states[cid] && !params.apply_transition_only_after_intervention) {
        states[cid].mastery = applyLearningTransition(states[cid].mastery, pT);
      }
    });

    // Finalize evidence sufficiency and serialize Sets
    const result = {};
    Object.keys(states).forEach(cid => {
      const st = states[cid];
      const famCount = st.independent_families.size;
      result[cid] = {
        ...st,
        independent_family_count: famCount,
        evidence_sufficient: famCount >= minFamilies,
        mastery_pct: Math.round(st.mastery * 1000) / 10
      };
      delete result[cid].independent_families;
    });

    return result;
  }

  return { posteriorUpdate, applyLearningTransition, estimateMastery };
})();
