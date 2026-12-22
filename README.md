# Probability Learning Copilot (Moneymakerdemo)

A standalone, client-side, competency-based diagnostic and adaptive learning platform for **NCERT Class XI Probability** (Chapter 14 Textbook & Chapter 16 Exemplar).

## Closed-Loop Workflow
**Assess → Diagnose → Recommend → Practise → Reassess**

## Features
- **3 Diagnostic Examinations (10 MCQs each, 30 unique question families):**
  - Test 1 — Foundational
  - Test 2 — Application
  - Test 3 — Analytical
- **Bayesian Knowledge Tracing (BKT) Engine (`js/bkt_engine.js`)**
  - Configurable via `data/bkt_config.json` (`P(L0)=0.50`, `P(G)=0.25`, `P(S)=0.10`, `P(T)=0.10`).
  - Unattempted items are logged separately and never penalized.
  - Learning transition `P(T)` applies only after remedial learning interventions.
- **Deterministic Proficiency Classification (`js/classifier.js`)**
  - **Tier A (Green):** MOVE TO ADVANCED PROBLEMS
  - **Tier B (Amber):** CONSOLIDATE AND PRACTICE MORE
  - **Tier C (Red):** CONCEPTUAL RELEARNING NEEDED
- **Misconception Analysis & Personalised Recommendations (`js/recommendations.js`)**
  - Categorizes errors into conceptual, procedural, and arithmetic mistakes.
  - Maps weak competencies directly to NCERT textbook/exemplar sections, pages, and solved examples.
- **Combinatorial Remedial Practice (`js/combinatorial.js`)**
  - Dynamically selects 10 fresh questions prioritizing weak foundational skills, repeated misconceptions, and insufficient-evidence competencies while avoiding previously attempted IDs and question families.
- **Zero Backend / Zero Paid APIs:** Runs entirely in the browser using HTML, CSS, Vanilla JS, modular JSON datasets, and `localStorage`.

## Folder Structure
```
Moneymakerdemo/
├── index.html
├── README.md
├── css/
│   └── styles.css
├── data/
│   ├── bkt_config.json
│   ├── competency_taxonomy.json
│   ├── diagnostic_config.json
│   ├── misconception_bank.json
│   ├── prerequisite_map.json
│   └── question_bank.json
└── js/
    ├── app.js
    ├── bkt_engine.js
    ├── classifier.js
    ├── combinatorial.js
    ├── recommendations.js
    └── storage.js
```

## Local Testing
Because browsers restrict `fetch()` on `file://` URLs, serve the folder using any local HTTP server:

```bash
cd Moneymakerdemo
python3 -m http.server 8080
```
Then open `http://localhost:8080` in your browser.

## Deploying to GitHub Pages
1. Create a new GitHub repository (e.g., `Moneymakerdemo`).
2. Extract this ZIP and push all files inside `Moneymakerdemo/` to the root of the `main` branch.
3. Go to **Settings → Pages → Source**, choose **Deploy from a branch**, select `main` and `/ (root)`, then click **Save**.
4. Your app will be live at `https://<your-username>.github.io/Moneymakerdemo/`.
