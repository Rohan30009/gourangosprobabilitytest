/**
 * Combinatorial Remedial Question Selection Engine
 * Prioritizes: weak foundational competencies, repeated misconceptions,
 * developing competencies, and competencies lacking sufficient evidence.
 * Avoids previously attempted question IDs and families where alternatives exist.
 */
const CombinatorialEngine = (() => {
  function generateRemedialSet(questionBank, masteryMap, misconceptionReport, attemptedIds, attemptedFamilies, bktConfig) {
    const testSize = (bktConfig.remedial_selection && bktConfig.remedial_selection.test_size) || 10;
    const weights = (bktConfig.remedial_selection && bktConfig.remedial_selection.priority_weights) || {
      weak_foundational: 50,
      repeated_misconception: 40,
      developing_competency: 30,
      insufficient_evidence: 25,
      prerequisite_gap: 20
    };
    const foundSet = new Set(bktConfig.foundational_competencies || []);
    const weakMiscComps = new Set();
    misconceptionReport.details.forEach(d => {
      if (d.count >= 1) {
        (d.related_competencies || []).forEach(c => weakMiscComps.add(c));
      }
    });

    const scored = questionBank.questions
      .filter(q => !attemptedIds.has(q.question_id))
      .map(q => {
        const cid = q.primary_competency_id;
        const st = masteryMap[cid] || { mastery: 0.5, evidence_sufficient: false, prerequisite_competencies: [] };
        let score = 0;

        // 1. Weak foundational competency
        if (foundSet.has(cid) && st.mastery < 0.65) {
          score += weights.weak_foundational * (1 - st.mastery);
        }

        // 2. Related to repeated / active misconception
        if (weakMiscComps.has(cid)) {
          score += weights.repeated_misconception;
        }

        // 3. Developing competency (0.45 - 0.80)
        if (st.mastery >= 0.45 && st.mastery < 0.80) {
          score += weights.developing_competency;
        } else if (st.mastery < 0.45) {
          score += weights.developing_competency * 1.25;
        }

        // 4. Insufficient evidence
        if (!st.evidence_sufficient) {
          score += weights.insufficient_evidence;
        }

        // 5. Avoid already attempted question families
        const familyPenalty = attemptedFamilies.has(q.source_question_family_id) ? -35 : 10;
        score += familyPenalty;

        return { question: q, score, family: q.source_question_family_id, comp: cid };
      });

    scored.sort((a, b) => b.score - a.score);

    const selected = [];
    const usedFamilies = new Set();
    const compCounts = {};

    // First pass: enforce unique families and competency diversity (max 3 per competency)
    for (const item of scored) {
      if (selected.length >= testSize) break;
      if (usedFamilies.has(item.family)) continue;
      if ((compCounts[item.comp] || 0) >= 3) continue;
      selected.push(item.question);
      usedFamilies.add(item.family);
      compCounts[item.comp] = (compCounts[item.comp] || 0) + 1;
    }

    // Second pass: fill remaining slots if needed
    if (selected.length < testSize) {
      const selectedIds = new Set(selected.map(q => q.question_id));
      for (const item of scored) {
        if (selected.length >= testSize) break;
        if (selectedIds.has(item.question.question_id)) continue;
        selected.push(item.question);
        selectedIds.add(item.question.question_id);
      }
    }

    return selected;
  }

  return { generateRemedialSet };
})();
