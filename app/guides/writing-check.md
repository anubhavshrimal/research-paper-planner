# Writing Quality Lint Rules

## Category 1: AI-Smell Patterns (Academic Register)

### 1.1 Vocabulary Red Flags
Flag these words/phrases — they appear far more frequently in AI-generated text:
- "delve", "crucial", "pivotal", "landscape" (abstract noun), "tapestry", "testament"
- "showcase", "underscore" (verb), "vibrant", "profound", "groundbreaking"
- "Furthermore,", "Moreover,", "Additionally," at paragraph starts (max 1 per page)
- "serves as", "stands as", "functions as" — copula avoidance, just use "is"
- "leverage" — use "use" or be specific
- "utilize" — use "use"

### 1.2 Structural Patterns
- Rule of three: repeated "X, Y, and Z" pattern (more than twice per section)
- Negative parallelisms: "not just X, but Y", "not merely X, but Y"
- Tailing -ing clauses: "highlighting the significance", "emphasizing the importance"
- Em-dash overuse: more than 1 per page
- Synonym cycling: rotating synonyms for the same concept across sentences
- Uniform sentence length: std dev < 5 words across 10+ sentences

### 1.3 Calibrated for Academic Writing (NOT errors)
- "suggests", "indicates", "appears to" — legitimate hedging in science
- "We hypothesize", "We conjecture" — intellectual honesty
- "Notably", "Importantly" — acceptable sparingly (max 1-2 per paper)
- Passive voice in methods — acceptable for reproducibility

## Category 2: Michael Black's Rules

### 2.1 Verb Tense
- Related work MUST use present tense: "Smith et al. propose" not "proposed"
- Method description uses present tense: "We compute" not "We computed"
- Only past tense for specific experimental procedures

### 2.2 Language
- No personalization: flag "We are interested in X" — should be "X is important because..."
- Definitive language: flag "we can compute" — should be "we compute"
- No vague verbs: flag "provides", "enables", "allows", "facilitates"
- No overclaiming: flag "paramount importance", "unique", "first-ever", "novel" (as adjective)

### 2.3 Structure
- First sentence should NOT be "In this paper, we..."
- Each paragraph should make exactly one point
- Topic sentence should be first sentence of paragraph

## Category 3: Claim-Evidence Binding

- Every factual claim needs: a number, a \cite{}, or explicit "we hypothesize"
- Flag unsupported claims: "X is widely used" without citation
- Flag vague comparisons: "significantly better" without a number
- Flag "state-of-the-art" without naming the specific method

## Category 4: Citation Integrity

- Flag \cite{} keys that look auto-generated or placeholder-like
- Flag claims about specific methods/results without citations
- Flag "Studies have shown..." without specific citation

## Category 5: Notation Consistency

- Flag if same symbol appears to mean different things
- Flag undefined symbols (used before being introduced)
- Flag inconsistent formatting (sometimes bold, sometimes italic for same concept)

## Severity Levels
- error: Must fix before submission (broken citations, factual overclaiming, wrong tense in related work)
- warning: Should fix (AI-smell patterns, vague language, missing evidence)
- info: Consider fixing (style suggestions, minor improvements)
