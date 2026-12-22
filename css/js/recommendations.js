/**
 * Personalised Academic Recommendation Engine
 * Maps competency mastery gaps & misconceptions to NCERT textbook/exemplar references.
 */
const RecommendationEngine = (() => {
  function generate(taxonomy, masteryMap, misconceptionReport, classification) {
    const recommendations = [];

    taxonomy.competencies.forEach(comp => {
      const st = masteryMap[comp.concept_id];
      if (!st) return;
      if (comp.concept_id === 'PROB-11-C01' && st.attempted === 0) return;

      const needsRelearn = st.mastery < 0.55;
      const needsPractice = st.mastery >= 0.55 && st.mastery < 0.85;
      const needsEvidence = !st.evidence_sufficient;

      if (needsRelearn || needsPractice || needsEvidence) {
        let priority = 'Low';
        let actionType = 'Reassess for Evidence';
        if (needsRelearn) {
          priority = 'High';
          actionType = 'Conceptual Relearning Required';
        } else if (needsPractice) {
          priority = 'Medium';
          actionType = 'Targeted Practice Recommended';
        }

        recommendations.push({
          concept_id: comp.concept_id,
          concept_name: comp.concept_name,
          level: comp.level,
          mastery_pct: st.mastery_pct,
          priority,
          actionType,
          microtopics: comp.microtopics || [],
          ncert_references: comp.ncert_references || [],
          relevant_solved_examples: comp.relevant_solved_examples || [],
          evidence_sufficient: st.evidence_sufficient
        });
      }
    });

    const priorityRank = { High: 0, Medium: 1, Low: 2 };
    recommendations.sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority] || a.mastery_pct - b.mastery_pct);

    return recommendations;
  }

  return { generate };
})();
