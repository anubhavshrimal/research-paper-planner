globalThis.RPP_VENUES = {
  "acl": {
    "name": "ACL",
    "pages": 8,
    "columns": 2,
    "aiPolicy": {
      "name": "ACL policy on generative AI in papers",
      "url": "https://www.aclweb.org/adminwiki/index.php/ACL_Policy_on_Publication_Ethics#Guidelines_for_Generative_Assistance_in_Authorship"
    },
    "culture": "ACL values the \"Excitement + Soundness\" culture. Papers are rated on both subjective excitement (transformational, innovative, surprising) and rigorous soundness. The community explicitly states \"do not accept papers just because results are better\" and \"do not reject just because results aren't SOTA.\" Contributions are understood very broadly: new methods, analysis, negative results, datasets, and software all count. There is a Main vs Findings distinction — Conference papers need novelty + impact + soundness, while Findings papers need soundness + reproducibility.",
    "criteria": [
      "Soundness (1-5): depth/breadth of research, technical soundness, methodological validity",
      "Excitement (1-5): subjective — transformational, innovative, surprising, impactful",
      "Reproducibility (1-5): can results be reproduced by others?",
      "Overall Assessment (1-5): 5=Award, 4=Conference, 3=Findings, 2=Resubmit, 1=Do not resubmit",
      "Datasets and Software rated separately (1-5 each)",
      "Responsible NLP checklist compliance"
    ],
    "standsOut": [
      "Clear linguistic motivation — connect to language phenomena, not just engineering",
      "Thorough error analysis showing where the method fails and why",
      "Honest limitations discussion — reviewers reward integrity over overselling",
      "Related work organized by themes with conclusions, not a chronological list",
      "Contributions framed broadly — negative results and analysis papers are valued",
      "Multilingual evaluation when applicable strengthens the paper",
      "Abstract covers: motivation → gap → proposed work → findings → concluding sentence"
    ],
    "rejections": [
      "Overclaiming results without adequate evidence",
      "Missing error analysis — just reporting numbers without understanding failures",
      "Related work as a shopping list instead of thematic narrative",
      "Lack of linguistic motivation — pure engineering without connecting to language",
      "Insufficient baselines or unfair comparisons",
      "Not self-contained — requires reading prior work to understand the paper"
    ],
    "tips": [
      "Answer 'why' questions before 'how' questions in the introduction",
      "Go from abstract to concrete — high-level overview paragraph before subsection details",
      "Write introduction, abstract, conclusion last — they are summaries",
      "Less is more — don't dilute quality with quantity, exclude failed attempts",
      "Don't oversell — be honest, reviewers appreciate integrity",
      "Don't over-capitalize (large language models, not Large Language Models)",
      "Use \\citet for textual citations, \\citep for parenthetical",
      "Include running examples throughout the paper when possible",
      "Paper must be self-contained for any NLP researcher regardless of subarea"
    ]
  },
  "emnlp": {
    "name": "EMNLP",
    "pages": 8,
    "columns": 2,
    "aiPolicy": {
      "name": "ACL policy on generative AI in papers",
      "url": "https://www.aclweb.org/adminwiki/index.php/ACL_Policy_on_Publication_Ethics#Guidelines_for_Generative_Assistance_in_Authorship"
    },
    "culture": "EMNLP shares the ACL Rolling Review system and culture but with stronger emphasis on empirical methods. The name says it — Empirical Methods in NLP. Strong baselines are expected, and the community values rigorous experimental methodology. Like ACL, excitement and soundness are both rated. Negative results and analysis papers are welcomed.",
    "criteria": [
      "Soundness (1-5): technical soundness, methodological validity",
      "Excitement (1-5): transformational, innovative, surprising",
      "Reproducibility (1-5): can results be reproduced?",
      "Overall Assessment (1-5): same scale as ACL",
      "Responsible NLP checklist compliance"
    ],
    "standsOut": [
      "Strong empirical methodology — rigorous experimental design",
      "Comprehensive baselines including simple ones that are hard to beat",
      "Analysis beyond aggregate metrics — per-category, per-phenomenon breakdowns",
      "Ablation studies showing contribution of each component",
      "Negative results that challenge common assumptions are valued",
      "Reproducibility: detailed experimental setup, code availability"
    ],
    "rejections": [
      "Weak baselines or missing obvious comparisons",
      "No ablation study — unclear what contributes to performance",
      "Overclaiming without statistical significance testing",
      "Insufficient analysis of results — just tables without insight",
      "Missing reproducibility details"
    ],
    "tips": [
      "Include simple baselines — you may be surprised they're hard to beat",
      "Report statistical significance and confidence intervals",
      "Ablation study is nearly mandatory — show what each component contributes",
      "Error analysis section adds significant value",
      "Be specific about compute requirements and training details"
    ]
  },
  "emnlp_industry": {
    "name": "EMNLP Industry Track",
    "pages": 6,
    "columns": 2,
    "aiPolicy": {
      "name": "ACL policy on generative AI in papers",
      "url": "https://www.aclweb.org/adminwiki/index.php/ACL_Policy_on_Publication_Ethics#Guidelines_for_Generative_Assistance_in_Authorship"
    },
    "culture": "The EMNLP Industry Track (per the EMNLP 2026 call) is for NLP and speech systems used outside controlled environments — that is, in real products, services, or operational settings, including systems \"deployed (or expected to be deployed) for real-world use.\" The call explicitly notes that submitted systems \"are not necessarily state-of-the-art in terms of research, but…demonstrate meaningful use of NLP and/or speech technologies in practice.\" Negative results, lessons learned, and vision/opinion papers grounded in deployment experience are welcomed alongside conventional system papers. Note: the Industry Track does NOT use ARR; submission is via OpenReview and review is double-blind. Topics group into three buckets: (A) system design, efficiency, and scalability; (B) novel applications and use cases; (C) methods for deployed systems including evaluation, interpretability, robustness, ethics, and online learning.",
    "criteria": [
      "Novelty",
      "Technical quality",
      "Potential impact",
      "Clarity",
      "Reviewing is double-blind. The call does not publish numeric scales or weights for these four criteria.",
      "For empirical work: experiments must be clear, well-executed, and reproducible (the data may be proprietary).",
      "Authors are explicitly asked to justify evaluation-methodology choices (human vs. automated; offline vs. online)."
    ],
    "standsOut": [
      "Real-world deployment grounding: systems used outside labs, classrooms, or experimental crowdsourcing",
      "Practical deployment value can compensate for non-SOTA results — but novelty is still one of the four review criteria",
      "Engagement with deployment realities the call lists: latency and cost constraints, shifting user behaviour, maintenance over time, evaluation without clean test sets, integration with human workflows",
      "Honest negative results and lessons-learned papers are first-class submissions",
      "Reproducible experimental methodology even when underlying data is proprietary",
      "Well-justified evaluation methodology — explicit about human vs. automated, offline vs. online"
    ],
    "rejections": [
      "Missing Limitations section — papers without it are DESK-REJECTED (Limitations goes before references and does not count toward the 6-page limit)",
      "Sensitive data or sensitive task without an Ethical Considerations discussion",
      "Non-conforming format — modified style files or wrong template lead to desk rejection",
      "Anonymity violations: author-revealing self-references, trade names, screenshots, or non-anonymized code links (e.g., GitHub/Dropbox/Drive instead of Anonymous GitHub)",
      ">25% overlap with any other submission, or identical submissions to the research and industry tracks",
      "Hallucinated or fabricated citations",
      "Entirely AI-generated papers (writing assistance is allowed; full generation is not)",
      "Insufficient evaluation rigor for an applied paper — unclear methodology, unreproducible setup"
    ],
    "tips": [
      "Limitations section is mandatory — write it, place it before references, it does not count toward the page limit",
      "Add an Ethical Considerations section if your work touches sensitive data or sensitive tasks (also excluded from page count)",
      "Six pages is tight — be concise; one extra content page (7 total) is allowed only for the camera-ready of accepted papers",
      "Use the official ACLPUB template; do NOT modify style files; non-conforming submissions are desk-rejected",
      "Anonymize code links via Anonymous GitHub or similar — avoid Dropbox/Google Drive links",
      "There is NO anonymity period — arXiv preprints are allowed at any time",
      "Be explicit about your evaluation methodology — human vs. automated, offline vs. online; the call flags this",
      "If your data is proprietary, say so honestly; describe the methodology in enough detail that others could replicate it on their own data",
      "Frame novelty even for deployment-focused papers — novelty is one of the four review criteria",
      "Cite all relevant refereed work; works appearing <3 months before the deadline are 'contemporaneous' and need not be compared in detail"
    ]
  },
  "naacl": {
    "name": "NAACL",
    "pages": 8,
    "columns": 2,
    "aiPolicy": {
      "name": "ACL policy on generative AI in papers",
      "url": "https://www.aclweb.org/adminwiki/index.php/ACL_Policy_on_Publication_Ethics#Guidelines_for_Generative_Assistance_in_Authorship"
    },
    "culture": "NAACL shares the ACL Rolling Review system. As the North American chapter, it has a slightly broader scope and is sometimes seen as more welcoming to application-oriented and interdisciplinary work. The same review form and criteria as ACL/EMNLP apply.",
    "criteria": [
      "Soundness (1-5): technical soundness, methodological validity",
      "Excitement (1-5): transformational, innovative, surprising",
      "Reproducibility (1-5)",
      "Overall Assessment (1-5): same scale as ACL"
    ],
    "standsOut": [
      "Application-oriented work connecting NLP to real-world use cases",
      "Interdisciplinary contributions bridging NLP with other fields",
      "Industry track papers with practical deployment insights",
      "Same quality bar as ACL for main conference"
    ],
    "rejections": [
      "Same as ACL — overclaiming, weak baselines, missing analysis",
      "Lack of novelty for main conference (may fit Findings)",
      "Insufficient motivation for why the problem matters"
    ],
    "tips": [
      "Same tips as ACL apply",
      "Application papers should clearly articulate real-world impact",
      "Industry track: focus on deployment challenges and lessons learned"
    ]
  },
  "eacl": {
    "name": "EACL",
    "pages": 8,
    "columns": 2,
    "aiPolicy": {
      "name": "ACL policy on generative AI in papers",
      "url": "https://www.aclweb.org/adminwiki/index.php/ACL_Policy_on_Publication_Ethics#Guidelines_for_Generative_Assistance_in_Authorship"
    },
    "culture": "EACL is the European chapter of the ACL and shares the ACL Rolling Review (ARR) system and the \"Excitement + Soundness\" culture of ACL/EMNLP/NAACL. The same review form and criteria apply. As the European venue it has a slightly broader scope and is often seen as welcoming to multilingual, cross-lingual, and European-language work, as well as linguistically motivated contributions. Contributions are understood broadly: new methods, analysis, negative results, datasets, and software all count. Main vs Findings distinction applies as at ACL.",
    "criteria": [
      "Soundness (1-5): depth/breadth of research, technical soundness, methodological validity",
      "Excitement (1-5): subjective — transformational, innovative, surprising, impactful",
      "Reproducibility (1-5): can results be reproduced by others?",
      "Overall Assessment (1-5): 5=Award, 4=Conference, 3=Findings, 2=Resubmit, 1=Do not resubmit",
      "Datasets and Software rated separately (1-5 each)",
      "Responsible NLP checklist compliance"
    ],
    "standsOut": [
      "Clear linguistic motivation — connect to language phenomena, not just engineering",
      "Multilingual and cross-lingual evaluation, especially European and lower-resource languages",
      "Thorough error analysis showing where the method fails and why",
      "Honest limitations discussion — reviewers reward integrity over overselling",
      "Related work organized by themes with conclusions, not a chronological list",
      "Contributions framed broadly — negative results and analysis papers are valued"
    ],
    "rejections": [
      "Overclaiming results without adequate evidence",
      "Missing error analysis — just reporting numbers without understanding failures",
      "Related work as a shopping list instead of thematic narrative",
      "Lack of linguistic motivation — pure engineering without connecting to language",
      "Insufficient baselines or unfair comparisons",
      "Not self-contained — requires reading prior work to understand the paper"
    ],
    "tips": [
      "Same ARR tips as ACL apply — answer 'why' before 'how'",
      "Multilingual/cross-lingual framing strengthens the paper at the European venue",
      "Write introduction, abstract, conclusion last — they are summaries",
      "Don't oversell — reviewers appreciate integrity",
      "Use \\citet for textual citations, \\citep for parenthetical",
      "Paper must be self-contained for any NLP researcher regardless of subarea"
    ]
  },
  "eacl_industry": {
    "name": "EACL Industry Track",
    "pages": 6,
    "columns": 2,
    "aiPolicy": {
      "name": "ACL policy on generative AI in papers",
      "url": "https://www.aclweb.org/adminwiki/index.php/ACL_Policy_on_Publication_Ethics#Guidelines_for_Generative_Assistance_in_Authorship"
    },
    "culture": "The EACL Industry Track (per the EACL 2027 call) is for the deployment of language and speech technologies in real-world settings. Submitted systems \"are not necessarily state-of-the-art in terms of research, but…demonstrate meaningful use of NLP and/or speech technologies in practice.\" Negative results, lessons learned, and vision/opinion papers grounded in deployment experience are welcomed alongside conventional system papers. The 2027 call particularly welcomes work on the \"operational maturity of real-world systems.\" Submission is via OpenReview (NOT ARR) and review is double-blind. Topics group into: (A) system design, efficiency, and scalability (latency/efficiency benchmarks, LLM training/inference at scale, deployment infrastructure, longitudinal studies); (B) governance and evaluation (QA and testing for LLM-based components, data/model governance — versioning, lineage, access control, auditing, compliance); (C) citizen-facing systems and public services; (D) novel applications, case studies, and application-relevant datasets; (E) methods — ethics/bias/fairness, interpretability, online learning, robustness/reliability.",
    "criteria": [
      "Novelty",
      "Technical quality",
      "Potential impact",
      "Clarity",
      "Reviewing is double-blind. The call does not publish numeric scales or weights for these four criteria.",
      "For empirical work: experiments must be clear, well-executed, and reproducible (the data may be proprietary)."
    ],
    "standsOut": [
      "Real-world deployment grounding: systems used outside labs or experimental settings",
      "Practical deployment value can compensate for non-SOTA results — but novelty is still one of the four review criteria",
      "Engagement with operational maturity: latency/cost constraints, maintenance over time, governance, evaluation without clean test sets, integration with human workflows",
      "Honest negative results and lessons-learned papers are first-class submissions",
      "Reproducible experimental methodology even when underlying data is proprietary",
      "Work on governance — versioning, lineage, access control, auditing, compliance — and QA for LLM components"
    ],
    "rejections": [
      "Missing Limitations section — papers without it are DESK-REJECTED (Limitations goes before references and does not count toward the 6-page limit)",
      "Sensitive data or sensitive task without an Ethical Considerations discussion — will not be accepted",
      "Non-conforming format — modified style files, wrong paper size, margins, or font size lead to rejection without review",
      "Anonymity violations: author-revealing self-references, trade names, or non-anonymized code links (use Anonymous GitHub / Anonym Share)",
      ">25% overlap with any other own submission, or duplicate submissions across EACL 2027 tracks (rejected without review)",
      "Paper under review elsewhere (including ARR) at submission time or during the review period"
    ],
    "tips": [
      "Limitations section is mandatory — write it, title it 'Limitations', place it before references; it does not count toward the page limit",
      "Add an Ethical Considerations section if your work touches sensitive data or sensitive tasks (also excluded from page count)",
      "Six pages is tight — be concise; one extra content page (7 total) is allowed only for the camera-ready of accepted papers",
      "Use the official ACLPUB template; do NOT modify style files or use templates from other conferences — non-conforming submissions are rejected without review",
      "Anonymize code links via Anonymous GitHub or Anonym Share",
      "There is NO anonymity period — arXiv preprints are allowed at any time (note prior presentation in a footnote for the final version)",
      "If your data is proprietary, say so honestly; describe the methodology in enough detail that others could replicate it on their own data",
      "Frame novelty even for deployment-focused papers — novelty is one of the four review criteria",
      "Cite the overlapping paper as: Anonymous Authors, title, 'Under submission at EACL 2027 (TRACK NAME)'"
    ]
  },
  "neurips": {
    "name": "NeurIPS",
    "pages": 9,
    "columns": 1,
    "aiPolicy": {
      "name": "NeurIPS 2026 handbook: author use of agents and LLMs",
      "url": "https://neurips.cc/Conferences/2026/MainTrackHandbook"
    },
    "culture": "NeurIPS has an \"Insight + Rigor\" culture. Papers are evaluated on 5 criteria: novelty of algorithm, novelty of application/problem, difficulty of application, quality of results, and insight conveyed. The last criterion — insight — is what truly distinguishes NeurIPS. A paper that explains WHY something works, not just THAT it works, is valued far more. Strong papers often bridge communities. Math-heavy writing is expected and welcomed. The conference explicitly states that \"a paper extremely strong on only one criterion may be acceptable.\"",
    "criteria": [
      "Soundness (1-4): technical claims, experimental methodology, evidence",
      "Presentation (1-4): writing style, clarity, contextualization vs prior work",
      "Contribution (1-4): importance of questions, originality, value to community",
      "Overall (1-10): 10=Award quality, 7=Accept, 5=Borderline, 3=Reject",
      "Confidence (1-5): reviewer's self-assessed expertise",
      "Paper checklist: broader impact, reproducibility, limitations"
    ],
    "standsOut": [
      "Insight conveyed — explaining WHY something works, not just reporting results",
      "Papers that bridge communities (e.g., using ML methods to study natural systems)",
      "Algorithmic papers with practical applicability demonstrated on real data",
      "Theory papers with intuitive arguments alongside formal proofs",
      "Application papers that convey general lessons learned via ablation/lesion analysis",
      "A paper strong on even one of the 5 criteria can be accepted",
      "Award quality = technically flawless + groundbreaking impact + exceptional evaluation"
    ],
    "rejections": [
      "Ambitious but poorly substantiated claims — high expected impact but no evidence",
      "Toy experiments only — no demonstration on real/non-trivial applications",
      "Theory without intuition — proofs without explaining why results hold",
      "Application success without insight — reporting results without explaining what made it work",
      "Missing broader impact statement or reproducibility checklist",
      "Incremental improvement without novel insight"
    ],
    "tips": [
      "Lead with insight — what did you learn that nobody knew before?",
      "Math-heavy is fine and expected — use it to express ideas precisely",
      "For algorithmic papers: show practical applicability with real data, not just toy experiments",
      "For theory papers: include intuitive arguments for why statements hold, not just proofs",
      "For application papers: do ablation/lesion analysis to show which components matter",
      "Broader impact statement is required — take it seriously",
      "Reproducibility checklist is mandatory — be thorough",
      "9 pages is generous — use the space for depth, not breadth"
    ]
  },
  "icml": {
    "name": "ICML",
    "pages": 8,
    "columns": 1,
    "aiPolicy": {
      "name": "ICML 2027 policy on generative AI for authors",
      "url": "https://icml.cc/Conferences/2027/UseOfGenerativeAIByAuthors"
    },
    "culture": "ICML has a \"Claims Must Be Substantiated\" culture. The review form has a dedicated Claims and Evidence section where reviewers explicitly check whether claims are supported. The conference values out-of-the-box ideas and bridging fields — \"do not neglect high-level picture in favor of technical correctness.\" Papers should be written so expert readers can understand contributions via \"random access\" — reading problem definition, skimming notation, then checking claims and justification. ICML has the most detailed paper writing checklist of any ML conference.",
    "criteria": [
      "Claims and Evidence: are claims supported? Proof correctness? Experimental soundness?",
      "Relation to Prior Works: how contributions relate to literature, missing citations",
      "Other Aspects: originality, significance, clarity (open-ended)",
      "Overall (1-5): Strong accept / Accept / Weak accept / Weak reject / Reject",
      "Confidence (1-5)"
    ],
    "standsOut": [
      "Every claim must be explicitly substantiated — proofs checked, experiments validated",
      "Out-of-the-box ideas and bridging fields contributions are valued",
      "Application-driven papers: non-standard datasets OK, novel combinations count as originality",
      "Expert readers should understand via 'random access' reading",
      "Theoretical papers: assumptions formally stated, theorems self-contained, explain what made improvement possible",
      "Experimental papers: separate design from results from interpretation, include confidence intervals",
      "Prior work outside ML literature should be considered for application papers"
    ],
    "rejections": [
      "Claims not substantiated — the #1 reason",
      "Missing variation/confidence measures in experimental results",
      "Hyperparameters not listed or tuning process not described",
      "Proofs without intuitive explanations",
      "Not explaining what made the improvement possible",
      "Paper not self-contained for expert readers",
      "Overfitting to benchmarks without acknowledging it"
    ],
    "tips": [
      "Write so the paper finds readers who will care about it",
      "Enable 'random access' reading — expert can understand by reading problem + notation + claims",
      "Abstract: short, objective, 4-6 sentences",
      "Title: expresses main contribution, easy to remember",
      "Separate problem description from contributions",
      "For theory: state assumptions formally, make theorems self-contained, explain WHY results hold",
      "For experiments: explain design choices, separate design/results/interpretation",
      "List all hyperparameters and tuning ranges",
      "Include compute infrastructure details (GPU/CPU, memory, software versions)",
      "Include code in supplementary material"
    ]
  },
  "aaai": {
    "name": "AAAI",
    "pages": 7,
    "columns": 2,
    "aiPolicy": {
      "name": "AAAI policy on AI systems in publications",
      "url": "https://aaai.org/aaai-publications/aaai-publication-policies-guidelines/#ai-systems-policy"
    },
    "culture": "AAAI has the broadest scope of any AI conference — not just ML, but planning, reasoning, knowledge representation, NLP, vision, robotics, multiagent systems, game theory, search, and constraint satisfaction. The two-phase review process means first impressions are critical: Phase 1 rejects papers with 2 negative reviews without any rebuttal opportunity. This makes the introduction and abstract exceptionally important. With only 7 pages, extreme conciseness is required. Interdisciplinary work connecting ML to broader AI is valued.",
    "criteria": [
      "Significance: importance and impact of the contribution",
      "Novelty: originality of ideas and approach",
      "Technical quality: correctness and rigor",
      "Clarity: writing quality and organization",
      "Reproducibility: sufficient detail to reproduce results"
    ],
    "standsOut": [
      "Interdisciplinary work connecting ML to broader AI problems",
      "Introduction and abstract must be exceptionally compelling (Phase 1 rejection risk)",
      "Broader AI framing — connect your ML work to AI-level problems",
      "Conciseness — 7 pages forces every sentence to earn its place",
      "Values breadth of AI more than other venues"
    ],
    "rejections": [
      "Weak introduction — Phase 1 rejection based on first impressions",
      "Too narrow scope — pure ML without broader AI connection",
      "Exceeding page limit or poor formatting",
      "Insufficient novelty or significance",
      "Missing comparison with non-ML approaches when applicable"
    ],
    "tips": [
      "Front-load contributions — Phase 1 reviewers may only read intro + skim",
      "Frame work in broader AI context, not just ML",
      "Every sentence must earn its place with 7-page limit",
      "Make the abstract and introduction your strongest sections",
      "Include comparison with non-ML approaches when applicable"
    ]
  },
  "arxiv": {
    "name": "arXiv (no venue constraints)",
    "pages": 99,
    "columns": 1,
    "aiPolicy": {
      "name": "arXiv policy on generative AI tools",
      "url": "https://info.arxiv.org/help/moderation/index.html#policy-for-authors-use-of-generative-ai-language-tools"
    },
    "culture": "arXiv is a preprint server with no peer review. Use it for early dissemination, establishing priority, or sharing work that doesn't fit conference formats. Without page limits or review constraints, focus on clarity and completeness.",
    "criteria": [],
    "standsOut": [],
    "rejections": [],
    "tips": [
      "No page limit — use the space for thorough exposition",
      "Include all details that would go in appendices at conferences",
      "Consider that this may be read before formal peer review — be extra careful with claims"
    ]
  }
};
