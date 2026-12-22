/**
 * Deterministic Proficiency Classification Engine
 * Implements Tier A (Green), Tier B (Amber), Tier C (Red) rules from PDF
 */
const ClassifierEngine = (() => {
  function analyzeMisconceptions(responses, questionMap, misconceptionBank, bktConfig) {
    const counts = {};
    const byCategory = { conceptual: 0, procedural: 0, arithmetic: 0 };
    const details = {};
    const categories = bktConfig.misconception_categories || {};

    const miscMap = {};
    misconceptionBank.misconceptions.forEach(m => { miscMap[m.tag] = m; });

    responses.forEach(resp => {
      if (!resp.selected_option) return;
      const q = questionMap[resp.question_id];
      if (!q || resp.selected_option === q.correct_answer) return;

      const tag = (q.misconception_tags && q.misconception_tags[resp.selected_option]) || null;
      if (!tag) return;

      counts[tag] = (counts[tag] || 0) + 1;
      const cat = categories[tag] || 'conceptual';
      byCategory[cat] = (byCategory[cat] || 0) + 1;

      if (!details[tag]) {
        const info = miscMap[tag] || { tag, name: tag, description: '', related_competencies: [] };
        details[tag] = { ...info, category: cat, count: 0, questions: [] };
      }
      details[tag].count += 1;
      details[tag].questions.push(q.question_id);
    });

    const repeatedConceptual = Object.values(details)
      .filter(d => d.category === 'conceptual' && d.count >= 2);
    const repeatedAll = Object.values(details)
      .filter(d => d.count >= 2);

    return {
      counts,
      byCategory,
      details: Object.values(details).sort((a, b) => b.count - a.count),
      repeatedConceptualCount: repeatedConceptual.length,
      repeatedAllCount: repeatedAll.length
    };
  }

  function classify(summaryMetrics, masteryMap, misconceptionReport, bktConfig) {
    const rules = bktConfig.classification_rules;
    const foundIds = bktConfig.foundational_competencies || ['PROB-11-C02', 'PROB-11-C03', 'PROB-11-C04', 'PROB-11-C05', 'PROB-11-C06'];

    const foundValues = foundIds
      .filter(id => masteryMap[id])
      .map(id => masteryMap[id].mastery);
    const foundAvg = foundValues.length ? (foundValues.reduce((a, b) => a + b, 0) / foundValues.length) : 0.5;

    const totalAttempted = summaryMetrics.totalAttempted;
    const overallAcc = summaryMetrics.overallAccuracy; // 0..1
    const test3Acc = summaryMetrics.test3Accuracy;     // 0..1
    const repMisc = misconceptionReport.repeatedConceptualCount;
    const isProvisional = totalAttempted < (rules.tier_b.provisional_min_total_attempted || 15);

    const reasons = [];
    let tier = 'Tier B';
    let label = rules.tier_b.label;
    let color = rules.tier_b.color;

    const meetsTierA =
      overallAcc >= rules.tier_a.min_overall_accuracy &&
      foundAvg >= rules.tier_a.min_foundational_avg_mastery &&
      test3Acc >= rules.tier_a.min_test3_accuracy &&
      repMisc <= rules.tier_a.max_repeated_misconceptions;

    const triggersTierC =
      foundAvg < rules.tier_c.max_foundational_avg_mastery_exclusive ||
      repMisc >= rules.tier_c.min_repeated_conceptual_misconceptions ||
      overallAcc < rules.tier_c.max_overall_accuracy_exclusive;

    if (meetsTierA) {
      tier = 'Tier A';
      label = rules.tier_a.label;
      color = rules.tier_a.color;
      reasons.push(`Overall accuracy (${(overallAcc * 100).toFixed(1)}%) meets the ≥ 80% threshold.`);
      reasons.push(`Foundational competencies (C02–C06) average mastery (${(foundAvg * 100).toFixed(1)}%) meets the ≥ 85% threshold.`);
      reasons.push(`Analytical Test 3 accuracy (${(test3Acc * 100).toFixed(1)}%) meets the ≥ 70% threshold.`);
      reasons.push(`Zero repeated conceptual misconceptions detected.`);
    } else if (triggersTierC) {
      tier = 'Tier C';
      label = rules.tier_c.label;
      color = rules.tier_c.color;
      if (foundAvg < rules.tier_c.max_foundational_avg_mastery_exclusive) {
        reasons.push(`Foundational average mastery (${(foundAvg * 100).toFixed(1)}%) is below 50%.`);
      }
      if (repMisc >= rules.tier_c.min_repeated_conceptual_misconceptions) {
        reasons.push(`${repMisc} repeated conceptual misconceptions detected (threshold: ≥ 2).`);
      }
      if (overallAcc < rules.tier_c.max_overall_accuracy_exclusive) {
        reasons.push(`Overall accuracy (${(overallAcc * 100).toFixed(1)}%) is below 40%.`);
      }
    } else {
      tier = 'Tier B';
      label = rules.tier_b.label;
      color = rules.tier_b.color;
      reasons.push(`Overall accuracy is ${(overallAcc * 100).toFixed(1)}% with foundational mastery at ${(foundAvg * 100).toFixed(1)}%.`);
      reasons.push(`Test 3 (Analytical) accuracy is ${(test3Acc * 100).toFixed(1)}% and repeated conceptual misconceptions count is ${repMisc}.`);
      reasons.push(`Performance falls between Tier C (relearning) and Tier A (advanced) thresholds.`);
    }

    if (isProvisional) {
      reasons.push(`Provisional classification: only ${totalAttempted} questions attempted (< 15 minimum for stable classification).`);
    }

    return {
      tier,
      label,
      color,
      isProvisional,
      foundationalAvgMastery: foundAvg,
      reasons
    };
  }

  return { analyzeMisconceptions, classify };
})();
