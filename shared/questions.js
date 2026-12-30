// Guidance based on Michael Black's "Writing a good scientific paper":
// https://medium.com/@black_51980/writing-a-good-scientific-paper-c0f8af480c91
globalThis.RPP_QUESTIONS = [
 {
  "id": "part1",
  "title": "Part 1: Idea Formulation and Core Story",
  "intro": "This section focuses on clarifying your research idea, identifying your core contribution, and mapping out your narrative.",
  "groups": [
   {
    "title": "Defining Your Core Idea",
    "questions": [
     {
      "id": "q1_1",
      "text": "What is the central problem you are trying to solve? (Be specific and concise)",
      "guideTitle": "Central Problem",
      "guide": "<h3>Defining Your Central Problem</h3>\n<p>A clear problem statement is the foundation of a good paper. It should be specific, concise, and focused.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What is the goal and why do people care? If you want it yourself to solve some problem, then that is a good sign. Explain why you want it.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> Instead of \"We want to improve image recognition,\" try \"Current image recognition systems fail in low-light conditions, limiting their use in critical nighttime applications like autonomous driving.\"</p>\n</div>\n<p>A good problem statement:</p>\n<ul>\n<li>Is specific and well-defined</li>\n<li>Has clear boundaries</li>\n<li>Addresses a real need</li>\n<li>Can be understood by your target audience</li>\n</ul>"
     },
     {
      "id": "q1_2",
      "text": "Why is this problem important, and why should anyone care? (Focus on impact and relevance)",
      "guideTitle": "Problem Importance",
      "guide": "<h3>Why Your Problem Matters</h3>\n<p>Explaining why your problem is important helps reviewers understand the significance of your work.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Don't write things like 'We are interested in X'. Nobody cares what you are interested in or what you want. What does your audience want? Instead, write something like 'X is important because… and X is unsolved because…'. Don't personalize things. The paper is not about you, it is about the problem in the world.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Accurate low-light image recognition would enable autonomous vehicles to operate safely at night, potentially preventing thousands of accidents annually and expanding the utility of self-driving technology to 24-hour operation.\"</p>\n</div>\n<p>When explaining importance, consider:</p>\n<ul>\n<li>Practical applications</li>\n<li>Societal impact</li>\n<li>Technical significance</li>\n<li>Economic implications</li>\n</ul>"
     },
     {
      "id": "q1_3",
      "text": "What specific impediment has prevented this from being solved effectively by previous work? (Identify the bottleneck or limitation)",
      "guideTitle": "Previous Work Limitations",
      "guide": "<h3>Identifying Limitations in Previous Work</h3>\n<p>Understanding what has prevented others from solving this problem is crucial for positioning your contribution.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What are the key previous works and what do they get wrong? All papers have limitations. Find these and they point the way forward.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Previous approaches to low-light image recognition have relied heavily on image enhancement preprocessing, which introduces artifacts that confuse classification networks. Additionally, existing datasets lack sufficient diversity in nighttime scenarios.\"</p>\n</div>\n<p>When analyzing previous work:</p>\n<ul>\n<li>Be fair and objective</li>\n<li>Identify specific technical limitations</li>\n<li>Recognize dataset or evaluation shortcomings</li>\n<li>Note methodological constraints</li>\n</ul>"
     },
     {
      "id": "q1_4",
      "text": "What is your hypothesis? Is it clearly testable, and how will you verify its truth or falsity? (Must be a falsifiable statement)",
      "guideTitle": "Hypothesis",
      "guide": "<h3>Formulating a Testable Hypothesis</h3>\n<p>A clear hypothesis guides your research and makes your claims verifiable.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What is your hypothesis? I'd like everyone to have the sentence 'My hypothesis is….' even if we do not include it in the paper. Is your hypothesis testable? How will you know whether it is true or not? Focusing on a hypothesis keeps you out of the trap of incremental engineering (i.e. hacking your way to slightly better numbers).\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"We hypothesize that by jointly learning image enhancement and classification in a single end-to-end network with a specialized loss function that accounts for low-light characteristics, we can achieve superior nighttime image recognition compared to sequential enhancement-then-classification approaches.\"</p>\n</div>\n<p>A good hypothesis:</p>\n<ul>\n<li>Is specific and testable</li>\n<li>Predicts outcomes</li>\n<li>Can be supported or refuted by experiments</li>\n<li>Addresses the core problem</li>\n</ul>"
     },
     {
      "id": "q1_5",
      "text": "What is your \"Nugget\"? (Your single most important key insight that makes the impossible, possible. This is the \"how you see the world differently\" aspect.)",
      "guideTitle": "The Nugget",
      "guide": "<h3>Your Key Insight: The Nugget</h3>\n<p>The \"nugget\" is your key insight that makes the impossible possible.</p>\n<p>From the blog:</p>\n<blockquote>\n\"A nugget is a shiny piece of gold. In your paper, it is your key insight. It is the insight that nobody had before. It is the idea that takes a problem that could not be solved and turns it into one that can be solved. The nugget is how you see the world differently from everyone who has come before you.\"\n</blockquote>\n<blockquote>\n\"The nugget is not your technical contribution. I repeat: it is not your technical contribution. It is the insight that leads to your contribution. It was Max Planck who said 'insight precedes innovation'. If you can articulate your insight and share it with the reader, you have done most of your job. The rest is details.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example from the blog:</strong> \"Previous work in optical flow estimation has focused on the violation of spatial smoothness at motion boundaries while ignoring violations of the brightness constancy assumption. Within the robust estimation framework, violations of both constraints are treated in a uniform manner and we will demonstrate that this 'robustification' of the brightness constancy assumption greatly improves the flow estimates.\"</p>\n</div>\n<p>A good nugget:</p>\n<ul>\n<li>Represents a fundamental insight, not just a technical detail</li>\n<li>Often connects two previously unconnected ideas</li>\n<li>Makes the unsolvable solvable</li>\n<li>Changes how people think about the problem</li>\n</ul>"
     }
    ]
   },
   {
    "title": "Understanding Your Audience and Impact",
    "questions": [
     {
      "id": "q1_6",
      "text": "Who is your primary audience for this paper? (e.g., specific sub-field, general AI/ML researchers, practitioners)",
      "guideTitle": "Primary Audience",
      "guide": "<h3>Identifying Your Primary Audience</h3>\n<p>Understanding who will read your paper helps you tailor your message effectively.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Who is your audience? Who is going to use this? Make sure you have a clear message.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Our primary audience includes computer vision researchers focused on robust perception systems, as well as practitioners developing autonomous driving technology who need reliable nighttime vision capabilities.\"</p>\n</div>\n<p>Consider these audience aspects:</p>\n<ul>\n<li>Technical background and expertise level</li>\n<li>Specific sub-fields or research communities</li>\n<li>Academic vs. industry practitioners</li>\n<li>What they already know vs. what you need to explain</li>\n</ul>"
     },
     {
      "id": "q1_7",
      "text": "Who will likely build upon your work? (Consider the future impact and potential follow-up research)",
      "guideTitle": "Future Impact",
      "guide": "<h3>Anticipating Future Impact</h3>\n<p>Considering who will build upon your work helps position it for maximum influence.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Who is your audience? Who will use this or build on this?\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Our work will likely be built upon by researchers developing multi-modal perception systems who can integrate our low-light vision approach with other sensors. Additionally, those working on domain adaptation may extend our techniques to other challenging lighting conditions.\"</p>\n</div>\n<p>When considering future impact, think about:</p>\n<ul>\n<li>Which research directions your work enables</li>\n<li>Practical applications that might adopt your approach</li>\n<li>How your methods might generalize to other domains</li>\n<li>What tools or datasets you're providing that others can use</li>\n</ul>"
     }
    ]
   },
   {
    "title": "Crafting Your Narrative (Goal, Problem, Solution)",
    "questions": [
     {
      "id": "q1_8",
      "text": "What is the \"Goal\" you will define for the reader, and why is it desirable? (What do you want the reader to desire?)",
      "guideTitle": "Goal Definition",
      "guide": "<h3>Defining the Goal for Your Reader</h3>\n<p>Make the reader want what you're offering by clearly defining a desirable goal.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Define your goal. Make the reader want this by explaining why it is important.\"\n</blockquote>\n<blockquote>\n\"How to tell a story: Goal, Problem, Solution... The structure of a good science paper is similar to [a classic story]. There is a goal to be achieved (true love, the Ring, or defeating the villain) but something stands in the way.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"The goal is to create vision systems that perform consistently across all lighting conditions, particularly in challenging low-light environments where current systems fail. This would enable critical applications like nighttime autonomous driving and 24-hour surveillance systems to operate reliably.\"</p>\n</div>\n<p>A compelling goal:</p>\n<ul>\n<li>Is clearly desirable and important</li>\n<li>Addresses a recognized need</li>\n<li>Has obvious benefits if achieved</li>\n<li>Is ambitious but not impossible</li>\n</ul>"
     },
     {
      "id": "q1_9",
      "text": "What is the \"Problem\" you will present that prevents this goal from being achieved? (What creates tension/drama?)",
      "guideTitle": "Problem Presentation",
      "guide": "<h3>Creating Tension with the Problem</h3>\n<p>Describe what prevents the goal from being achieved to create narrative tension.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Then take it away. This creates the excitement and drama. As a reader, I now want the thing and can't have it.\"\n</blockquote>\n<blockquote>\n\"This rhythm of problem-solution-problem-solution is the clearest way to convey a scientific story in discoverable pieces. You lead the reader from problem to insight in layers.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"However, current computer vision systems experience a dramatic performance drop in low-light conditions due to reduced signal-to-noise ratio, color distortion, and loss of detail. Traditional approaches that separate enhancement from recognition introduce artifacts that further degrade performance.\"</p>\n</div>\n<p>An effective problem presentation:</p>\n<ul>\n<li>Creates tension by showing why the goal is currently unattainable</li>\n<li>Identifies specific obstacles or challenges</li>\n<li>Explains why existing approaches fail</li>\n<li>Makes the reader want a solution</li>\n</ul>"
     },
     {
      "id": "q1_10",
      "text": "What is your \"Solution\" (your clever idea/Nugget) that overcomes this obstacle? (How do you become the hero?)",
      "guideTitle": "Solution Presentation",
      "guide": "<h3>Presenting Your Solution as the Hero</h3>\n<p>Show how your clever idea overcomes the obstacle and achieves the goal.</p>\n<p>From the blog:</p>\n<blockquote>\n\"You then fix this with a clever idea and make it possible. This makes you the hero.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Our solution is a novel end-to-end architecture that jointly learns enhancement and recognition, guided by a specialized loss function that accounts for low-light characteristics. By allowing these processes to inform each other during training, our approach avoids enhancement artifacts and optimizes directly for recognition performance.\"</p>\n</div>\n<p>An effective solution presentation:</p>\n<ul>\n<li>Directly addresses the stated problem</li>\n<li>Highlights your key insight (nugget)</li>\n<li>Explains why it works where others failed</li>\n<li>Provides a clear path to achieving the goal</li>\n</ul>"
     },
     {
      "id": "q1_11",
      "text": "Can you outline a layered Goal → Problem → Solution cycle if your paper has multiple insights?",
      "guideTitle": "Layered Narrative",
      "guide": "<h3>Building a Layered Narrative</h3>\n<p>For complex papers with multiple insights, create a layered structure of goals, problems, and solutions.</p>\n<p>From the blog:</p>\n<blockquote>\n\"But in a really good story that is not the end. On a quest, one faces a series of challenges. Each one must be surmounted.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong></p>\n<p><strong>Layer 1:</strong><br>\nGoal: Reliable low-light image recognition<br>\nProblem: Traditional sequential approaches introduce artifacts<br>\nSolution: Joint end-to-end learning of enhancement and recognition</p>\n<p><strong>Layer 2:</strong><br>\nGoal: Effective training of the joint model<br>\nProblem: Standard loss functions don't account for low-light characteristics<br>\nSolution: Novel illumination-aware loss function</p>\n<p><strong>Layer 3:</strong><br>\nGoal: Generalizing to diverse real-world conditions<br>\nProblem: Limited low-light training data<br>\nSolution: Synthetic data generation and domain adaptation techniques</p>\n</div>\n<p>Benefits of a layered narrative:</p>\n<ul>\n<li>Handles complex ideas in digestible chunks</li>\n<li>Creates multiple moments of insight for the reader</li>\n<li>Builds a compelling case through progressive revelations</li>\n<li>Addresses different aspects of a complex problem</li>\n</ul>"
     }
    ]
   },
   {
    "title": "Distilling Your Message",
    "questions": [
     {
      "id": "q1_12",
      "text": "What is your elevator pitch? (Describe your paper's core idea in three sentences or fewer)",
      "guideTitle": "Elevator Pitch",
      "guide": "<h3>Crafting Your Elevator Pitch</h3>\n<p>A concise summary of your paper's core idea that can be quickly understood.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What is your elevator pitch? That is, if you meet a senior scientist in an elevator and she asks you what your paper is about, how do you describe it in 3 sentences or fewer.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"We've developed a novel approach for image recognition in low-light conditions that jointly learns enhancement and classification in a single network. Unlike traditional methods that separate these steps, our end-to-end approach avoids enhancement artifacts and optimizes directly for recognition performance. Our method achieves state-of-the-art results on nighttime imagery, enabling more reliable computer vision applications in challenging lighting conditions.\"</p>\n</div>\n<p>An effective elevator pitch:</p>\n<ul>\n<li>Is brief (three sentences or fewer)</li>\n<li>Captures the core problem and your solution</li>\n<li>Highlights what makes your approach novel</li>\n<li>Conveys the significance of your contribution</li>\n</ul>"
     },
     {
      "id": "q1_13",
      "text": "What is your \"teaser\" image/figure? (What single visual would explain your core idea to someone instantly?)",
      "guideTitle": "Teaser Image",
      "guide": "<h3>Creating a Compelling Teaser Image</h3>\n<p>A visual representation that instantly communicates your core idea.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Teaser — what would a teaser image show to explain this core idea?\"\n</blockquote>\n<blockquote>\n\"What is a teaser image and why is it there? An abstract summarizes the main idea of the paper. The teaser does the same thing but visually. It helps the reader get the main idea before diving into the paper. The abstract and the teaser may be the only thing some people read so the combination should provide a digest of the work.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> A side-by-side comparison showing: (1) A nighttime image, (2) The same image after traditional enhancement (with visible artifacts), (3) The same image processed by our method, and (4) Classification results for each approach, highlighting our method's superior performance.</p>\n</div>\n<p>A teaser image can take several forms:</p>\n<ul>\n<li>Summary of results: Show your method's superior performance</li>\n<li>Illustration of the problem: Show why current methods fail</li>\n<li>System overview: A simplified diagram of your approach</li>\n<li>Before/after comparison: Demonstrate the improvement visually</li>\n</ul>"
     }
    ]
   },
   {
    "title": "Related Work and Evaluation",
    "questions": [
     {
      "id": "q1_14",
      "text": "What are the key previous works directly relevant to your research?",
      "guideTitle": "Key Previous Works",
      "guide": "<h3>Identifying Key Previous Works</h3>\n<p>Understand and acknowledge the important prior research that relates to your work.</p>\n<p>From the blog:</p>\n<blockquote>\n\"A good related work section can push a good paper into a paper that 'stands the test of time'.\"\n</blockquote>\n<blockquote>\n\"A good previous work section gives the reader insight into the history of the field. It provides a starting point for people to learn about the field but, more importantly, gives them a way to think about it. It frames the history in the context of the current paper.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Key previous works include: (1) EnhanceNet (Smith et al., 2019) which pioneered deep learning for low-light image enhancement, (2) NightVision (Jones et al., 2020) which introduced specialized datasets for nighttime imagery, (3) RobustRecognition (Zhang et al., 2021) which focused on recognition under adverse conditions but didn't specifically address low-light scenarios, and (4) Sequential-EP (Wang et al., 2022) which proposed a two-stage enhance-then-predict pipeline.\"</p>\n</div>\n<p>When identifying previous works:</p>\n<ul>\n<li>Look beyond recent papers (last 4 years)</li>\n<li>Trace ideas back to their origins</li>\n<li>Group works by themes or approaches</li>\n<li>Include seminal papers that defined the field</li>\n</ul>"
     },
     {
      "id": "q1_15",
      "text": "Specifically, where do these previous works fall short, creating a gap for your research? (This illuminates your path forward)",
      "guideTitle": "Previous Work Limitations",
      "guide": "<h3>Analyzing Limitations in Previous Work</h3>\n<p>Identify specific shortcomings in prior research that your work addresses.</p>\n<p>From the blog:</p>\n<blockquote>\n\"To achieve this, it should *organize* the work into themes or groups — that is, it should point out commonality between methods.\"\n</blockquote>\n<blockquote>\n\"A good related work section is not a laundry list of what others have done. It teaches. That is, it should organize and summarize the related work. Each paragraph should cover a 'topic' and should say what the prior art on that topic got right and what it missed. This is key. You need to analyze the prior art and not just report it.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Previous works fall short in several key areas: (1) Enhancement-focused approaches like EnhanceNet optimize for visual quality rather than recognition performance, introducing artifacts that confuse classifiers; (2) Recognition-focused methods like RobustRecognition treat low-light as just another augmentation rather than addressing its unique challenges; (3) Sequential approaches like Sequential-EP suffer from error propagation between stages; and (4) Existing datasets lack sufficient diversity in nighttime scenarios, limiting generalization to real-world conditions.\"</p>\n</div>\n<p>When analyzing limitations:</p>\n<ul>\n<li>Be fair and objective in your assessment</li>\n<li>Identify specific technical limitations, not just general shortcomings</li>\n<li>Group similar limitations across multiple papers</li>\n<li>Show how these limitations create an opportunity for your work</li>\n</ul>"
     },
     {
      "id": "q1_16",
      "text": "How will you quantitatively evaluate your method? (What metrics, datasets, comparisons?)",
      "guideTitle": "Quantitative Evaluation",
      "guide": "<h3>Planning Your Quantitative Evaluation</h3>\n<p>Define how you'll rigorously evaluate your method with metrics and comparisons.</p>\n<p>From the blog:</p>\n<blockquote>\n\"How will you quantitatively evaluate your method? (What metrics, datasets, comparisons?)\"\n</blockquote>\n<blockquote>\n\"You have a fancy new method and you're really excited about it. Your reviewers love new fancy methods. But the first thing you should think is 'is there a simpler method that can solve this?'. This is your baseline. Implement the simple baseline up front and test it. You may be surprised that simple baselines are often hard to beat.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"We will evaluate our method using: (1) Standard classification metrics (accuracy, precision, recall, F1) on low-light images; (2) Datasets including our new NightVision benchmark and modified versions of COCO and ImageNet with synthetic low-light transformations; (3) Comparisons against both enhancement-only methods (EnhanceNet, LIME), recognition-only methods (RobustRecognition), and sequential pipelines (Sequential-EP); and (4) Ablation studies isolating the contribution of each component of our approach.\"</p>\n</div>\n<p>For effective quantitative evaluation:</p>\n<ul>\n<li>Use established metrics relevant to your task</li>\n<li>Include appropriate datasets that test your claims</li>\n<li>Compare against strong baselines and state-of-the-art methods</li>\n<li>Perform ablation studies to validate each component</li>\n<li>Change one thing at a time to isolate effects</li>\n</ul>"
     },
     {
      "id": "q1_17",
      "text": "What is your \"demo\"? How will you convincingly show that your idea works? (Beyond quantitative metrics, what qualitative demonstration?)",
      "guideTitle": "Qualitative Demonstration",
      "guide": "<h3>Planning Your Qualitative Demonstration</h3>\n<p>Define how you'll visually or intuitively demonstrate that your method works.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What is your 'demo'? How will you convincingly show that your idea works? (Beyond quantitative metrics, what qualitative demonstration?)\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Our qualitative demonstration will include: (1) Visual comparisons of recognition results on challenging real-world nighttime scenes; (2) Attention map visualizations showing how our model focuses on different image regions compared to baselines; (3) A failure case analysis identifying remaining challenges; and (4) An interactive demo allowing users to upload their own low-light images and see classification results from our method versus baselines.\"</p>\n</div>\n<p>Effective qualitative demonstrations:</p>\n<ul>\n<li>Show real-world examples where your method succeeds and others fail</li>\n<li>Visualize internal workings of your approach (e.g., attention maps)</li>\n<li>Include challenging cases and failure analysis</li>\n<li>Demonstrate practical applications</li>\n<li>Provide interactive demos when possible</li>\n</ul>"
     }
    ]
   }
  ]
 },
 {
  "id": "part2",
  "title": "Part 2: Section-by-Section Content Preparation",
  "intro": "This section guides you through preparing the specific content for each part of your paper.",
  "groups": [
   {
    "title": "Title and Acronym",
    "questions": [
     {
      "id": "q2_1",
      "text": "Brainstorm 3-5 potential titles for your paper. (Aim for short, suggestive poetry)",
      "guideTitle": "Paper Title",
      "guide": "<h3>Crafting an Effective Title</h3>\n<p>A good title is concise, informative, and memorable.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What is the key insight? What is the key contribution? Can you reduce this to a short advertisement?\"\n</blockquote>\n<blockquote>\n\"While the abstract is a summary of the paper, you can think of the title as a summary of the abstract. It is the key contribution of the paper condensed to a line of poetry. Like poetry, it should be short and suggestive. It should conjure in the mind the concept of the paper.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Examples of good titles:</strong></p>\n<ul>\n<li>\"SMPL: A Skinned Multi-Person Linear Model\" - Concise, includes the acronym</li>\n<li>\"On the unification of line processes, outlier rejection, and robust statistics with applications in early vision\" - Describes the key insight</li>\n<li>\"Towards Accurate Markerless Human Shape and Pose Estimation over Time\" - Uses \"Towards\" for preliminary work</li>\n</ul>\n</div>\n<p>Title types:</p>\n<ul>\n<li><strong>\"Towards\" papers</strong>: For preliminary work that starts something new</li>\n<li><strong>\"On\" papers</strong>: For work that provides a foundation, focuses on providing an insight, or opens a new area</li>\n<li>Avoid being too cute or using marketing language</li>\n</ul>"
     },
     {
      "id": "q2_2",
      "text": "What relevant nouns and verbs describe your method? (For acronym generation)",
      "guideTitle": "Method Description Words",
      "guide": "<h3>Identifying Key Terms for Your Acronym</h3>\n<p>Collect relevant nouns and verbs that describe your method to help generate a memorable acronym.</p>\n<p>From the blog:</p>\n<blockquote>\n\"A catchy, short, and pronounceable acronym helps people remember, refer to, and cite your work. Here is the trick for creating this: Write down all the relevant words, take the first letters and then see what you can spell that sounds relevant or catchy.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example from the blog:</strong></p>\n<p>For a paper on dressing 3D bodies, these words might be relevant:</p>\n<ul>\n<li>Multi, Mesh, Human</li>\n<li>Clothing, Cloth</li>\n<li>Dressing, Person, Body</li>\n<li>Pose, Latent</li>\n<li>Auto-Encoder, Variational</li>\n<li>Wardrobe, Displacement, Regression</li>\n</ul>\n<p>These give letters like: M, C, D, P, B, L, V, W, R, H (consonants) and A, E (vowels)</p>\n</div>\n<p>When collecting words:</p>\n<ul>\n<li>Focus on technical terms that describe your method</li>\n<li>Include both nouns and verbs</li>\n<li>Consider the key components or innovations</li>\n<li>Think about the problem domain and application area</li>\n</ul>"
     },
     {
      "id": "q2_3",
      "text": "Based on the above, brainstorm 3-5 potential acronyms. (Aim for catchy, pronounceable, semantic, and searchable)",
      "guideTitle": "Acronym Generation",
      "guide": "<h3>Creating a Memorable Acronym</h3>\n<p>A good acronym makes your work more memorable and easier to reference.</p>\n<p>From the blog:</p>\n<blockquote>\n\"A good acronym should be invertible. That is, the acronym should let me infer the words that generated it. At least it should be a reminder of those words. This is why I always make an acronym from the first nouns and/or verbs in the description.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Examples from the blog:</strong></p>\n<ul>\n<li><strong>SMPL</strong> (Skinned Multi-Person Linear model) - Reinforces that the model is \"simple\"</li>\n<li><strong>MANO</strong> (hand Model with Articulated and Non-rigid defOrmations) - \"Mano\" means \"hand\" in Spanish</li>\n<li>Potential acronyms from clothing words: CLOTHE, ROBE, CAPE, GOWN, CLOAK, WRAP, GARB</li>\n<li>Examples: CAPE (Clothed Auto Person Encoding), WRAP (Wardrobe Regressor Auto-Encoder for People)</li>\n</ul>\n</div>\n<p>Characteristics of a good acronym:</p>\n<ul>\n<li><strong>Pronounceable</strong>: Easy to say out loud</li>\n<li><strong>Memorable</strong>: Easy to remember</li>\n<li><strong>Relevant</strong>: Related to your topic</li>\n<li><strong>Unique</strong>: Distinctive enough to be searchable</li>\n<li><strong>Semantic</strong>: Has meaning related to your work</li>\n</ul>\n<p>Tip: Use online tools like Scrabble word finders to help generate potential acronyms from your letters.</p>"
     }
    ]
   },
   {
    "title": "Abstract",
    "questions": [
     {
      "id": "q2_4",
      "text": "[Your topic] is widely used in computer vision/AI/etc. and has applications in [your application].",
      "guideTitle": "Topic Introduction",
      "guide": "<h3>Introducing Your Topic</h3>\n<p>Begin your abstract by establishing the importance of your research area.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Here is my Mad Libs version of an abstract. Keep the bold words and fill in the rest.\"\n</blockquote>\n<blockquote>\n\"<strong>_____</strong> is widely used in computer vision and has applications in <strong>_____</strong>.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Low-light image recognition is widely used in computer vision and has applications in autonomous driving, surveillance, and mobile photography.\"</p>\n</div>\n<p>This opening sentence should:</p>\n<ul>\n<li>Establish the broad research area</li>\n<li>Highlight practical applications</li>\n<li>Signal to readers why they should care</li>\n<li>Be concise and direct</li>\n</ul>"
     },
     {
      "id": "q2_5",
      "text": "Recent work has addressed this problem by [describe previous approach].",
      "guideTitle": "Previous Approaches",
      "guide": "<h3>Summarizing Previous Approaches</h3>\n<p>Briefly describe how others have tackled this problem.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Recent work has addressed this problem by <strong>_____</strong>.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Recent work has addressed this problem by applying image enhancement techniques as a preprocessing step before feeding images to standard recognition networks.\"</p>\n</div>\n<p>When summarizing previous approaches:</p>\n<ul>\n<li>Be concise but accurate</li>\n<li>Focus on the most relevant or recent methods</li>\n<li>Group similar approaches together</li>\n<li>Avoid detailed critiques (save that for later)</li>\n</ul>"
     },
     {
      "id": "q2_6",
      "text": "Unfortunately, all of these approaches [describe their key limitation].",
      "guideTitle": "Limitations of Previous Approaches",
      "guide": "<h3>Identifying Limitations</h3>\n<p>Highlight the shortcomings of existing methods to create tension.</p>\n<p>From the blog:</p>\n<blockquote>\n\"<strong>Unfortunately</strong>, all of these approaches <strong>_____</strong>.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Unfortunately, all of these approaches suffer from error propagation between the enhancement and recognition stages, as enhancement artifacts often confuse the recognition networks.\"</p>\n</div>\n<p>When describing limitations:</p>\n<ul>\n<li>Be specific about the technical shortcomings</li>\n<li>Avoid overly harsh criticism</li>\n<li>Focus on limitations relevant to your contribution</li>\n<li>Use this to create tension and interest in your solution</li>\n</ul>"
     },
     {
      "id": "q2_7",
      "text": "In contrast, we [insert your nugget/key insight].",
      "guideTitle": "Your Key Insight",
      "guide": "<h3>Presenting Your Key Insight</h3>\n<p>Introduce your novel approach that addresses the limitations.</p>\n<p>From the blog:</p>\n<blockquote>\n\"<strong>In contrast</strong>, we do something different (insert nugget of an idea).\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"In contrast, we propose a unified end-to-end architecture that jointly learns enhancement and recognition, allowing these processes to inform each other during training rather than operating independently.\"</p>\n</div>\n<p>When presenting your key insight:</p>\n<ul>\n<li>Clearly state what makes your approach different</li>\n<li>Focus on the insight, not just the technical details</li>\n<li>Make it clear how this addresses the limitations you identified</li>\n<li>Be concise but specific</li>\n</ul>"
     },
     {
      "id": "q2_8",
      "text": "This fixes [the previous problem], however, it does not solve [a new, smaller problem].",
      "guideTitle": "Initial Results and New Challenges",
      "guide": "<h3>Acknowledging Progress and Remaining Challenges</h3>\n<p>Show that your solution works but identify new challenges that emerge.</p>\n<p>From the blog:</p>\n<blockquote>\n\"This fixes <strong>_____</strong>, <strong>however</strong>, it does not solve <strong>_____</strong>.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"This fixes the error propagation problem, however, it does not solve the challenge of effectively training such a joint model with limited labeled low-light data.\"</p>\n</div>\n<p>This structure:</p>\n<ul>\n<li>Shows progress (your solution works for the main problem)</li>\n<li>Demonstrates honesty and scientific rigor</li>\n<li>Creates a new tension that keeps the reader engaged</li>\n<li>Sets up the next part of your contribution</li>\n</ul>"
     },
     {
      "id": "q2_9",
      "text": "Consequently, we develop a novel [your technical contribution].",
      "guideTitle": "Your Technical Contribution",
      "guide": "<h3>Describing Your Technical Contribution</h3>\n<p>Explain the technical innovation that implements your insight.</p>\n<p>From the blog:</p>\n<blockquote>\n\"<strong>Consequently</strong>, we develop a novel <strong>_____</strong>.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Consequently, we develop a novel illumination-aware loss function that specifically addresses the challenges of low-light training by dynamically weighting feature importance based on illumination levels.\"</p>\n</div>\n<p>When describing your technical contribution:</p>\n<ul>\n<li>Be specific about what you developed</li>\n<li>Use technical terminology appropriate for your audience</li>\n<li>Make it clear how this contribution implements your insight</li>\n<li>Focus on what's novel about your approach</li>\n</ul>"
     },
     {
      "id": "q2_10",
      "text": "While promising, [describe a challenge with your solution] is non-trivial.",
      "guideTitle": "Implementation Challenges",
      "guide": "<h3>Acknowledging Implementation Challenges</h3>\n<p>Discuss the practical challenges in implementing your approach.</p>\n<p>From the blog:</p>\n<blockquote>\n\"<strong>While promising</strong>, <strong>_____</strong> is non-trivial.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"While promising, training this joint model with limited real-world low-light data is non-trivial.\"</p>\n</div>\n<p>This section:</p>\n<ul>\n<li>Shows awareness of practical implementation issues</li>\n<li>Demonstrates depth of understanding</li>\n<li>Acknowledges the complexity of your solution</li>\n<li>Sets up your final technical contribution</li>\n</ul>"
     },
     {
      "id": "q2_11",
      "text": "Therefore, we further [describe your final technical piece].",
      "guideTitle": "Final Technical Piece",
      "guide": "<h3>Presenting Your Final Technical Piece</h3>\n<p>Describe how you overcome the implementation challenges.</p>\n<p>From the blog:</p>\n<blockquote>\n\"<strong>Therefore</strong>, we further do something <strong>_____</strong>.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Therefore, we further develop a synthetic data generation pipeline that creates realistic low-light training examples from standard datasets, enabling effective training of our joint model.\"</p>\n</div>\n<p>This final technical piece:</p>\n<ul>\n<li>Addresses the implementation challenges you identified</li>\n<li>Completes your technical contribution</li>\n<li>Shows thoroughness in your approach</li>\n<li>Demonstrates problem-solving ability</li>\n</ul>"
     },
     {
      "id": "q2_12",
      "text": "We evaluate [your method] qualitatively and quantitatively on [your datasets] and find that it is more accurate than the state of the art.",
      "guideTitle": "Evaluation Summary",
      "guide": "<h3>Summarizing Your Evaluation</h3>\n<p>Briefly describe how you evaluated your method and the results.</p>\n<p>From the blog:</p>\n<blockquote>\n\"We evaluate <strong>_____</strong> qualitatively and quantitatively on <strong>_____</strong> and find that it is more accurate than the state of the art.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"We evaluate our joint enhancement-recognition approach qualitatively and quantitatively on our new NightVision benchmark and modified versions of COCO and ImageNet, and find that it is more accurate than the state of the art by an average of 15% in classification accuracy under low-light conditions.\"</p>\n</div>\n<p>An effective evaluation summary:</p>\n<ul>\n<li>Mentions both qualitative and quantitative evaluation</li>\n<li>Names specific datasets or benchmarks</li>\n<li>Provides a clear statement about performance compared to state-of-the-art</li>\n<li>Optionally includes specific improvement metrics</li>\n<li>May mention that code and data will be available</li>\n</ul>"
     }
    ]
   },
   {
    "title": "Introduction",
    "questions": [
     {
      "id": "q2_13",
      "text": "How will you state why your topic (X) is important and why it remains unsolved? (Focus on the problem, not your interest)",
      "guideTitle": "Topic Importance",
      "guide": "<h3>Establishing Topic Importance</h3>\n<p>Explain why your topic matters and why it remains unsolved.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Don't write things like 'We are interested in X'. Nobody cares what you are interested in or what you want. What does your audience want? Instead, write something like 'X is important because… and X is unsolved because…'. Don't personalize things. The paper is not about you, it is about the problem in the world.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Reliable image recognition in low-light conditions is essential for 24-hour operation of autonomous systems and surveillance applications. Despite significant advances in computer vision, recognition performance still degrades substantially in low-light environments due to reduced signal-to-noise ratio, color distortion, and loss of detail. Current approaches that separate enhancement from recognition introduce artifacts that further degrade performance, leaving this important problem unsolved.\"</p>\n</div>\n<p>When establishing importance:</p>\n<ul>\n<li>Focus on the problem, not your interest in it</li>\n<li>Provide concrete reasons why the problem matters</li>\n<li>Explain specific technical challenges that have prevented solutions</li>\n<li>Use objective language rather than personal statements</li>\n</ul>"
     },
     {
      "id": "q2_14",
      "text": "What are your explicit contributions that you will state in the introduction? (e.g., \"Our contributions are...\")",
      "guideTitle": "Explicit Contributions",
      "guide": "<h3>Stating Your Contributions</h3>\n<p>Clearly list the specific contributions of your paper.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What are your explicit contributions that you will state in the introduction? (e.g., 'Our contributions are...')\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Our contributions are:</p>\n<ol>\n<li>A novel end-to-end architecture that jointly learns enhancement and recognition for low-light images</li>\n<li>An illumination-aware loss function that dynamically weights feature importance based on lighting conditions</li>\n<li>A synthetic data generation pipeline for creating realistic low-light training examples</li>\n<li>A new benchmark dataset, NightVision, for evaluating low-light recognition performance</li>\n<li>Comprehensive experiments showing an average 15% improvement over state-of-the-art methods across multiple datasets</li>\n</ol>\"\n</div>\n<p>Effective contribution statements:</p>\n<ul>\n<li>Are specific and concrete</li>\n<li>Use numbered or bulleted lists for clarity</li>\n<li>Cover both technical and experimental contributions</li>\n<li>Highlight what's novel or significant</li>\n<li>Make it easy for reviewers to identify your key claims</li>\n</ul>"
     },
     {
      "id": "q2_15",
      "text": "How will you introduce your \"Nugget\" and frame it as the solution to the core problem?",
      "guideTitle": "Nugget Introduction",
      "guide": "<h3>Introducing Your Nugget</h3>\n<p>Frame your key insight as the solution to the core problem.</p>\n<p>From the blog:</p>\n<blockquote>\n\"How will you introduce your 'Nugget' and frame it as the solution to the core problem?\"\n</blockquote>\n<blockquote>\n\"The nugget is not your technical contribution. I repeat: it is not your technical contribution. It is the insight that leads to your contribution.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Our key insight is that enhancement and recognition in low-light conditions are fundamentally intertwined tasks that should inform each other. While previous work has treated these as separate sequential steps, we observe that jointly optimizing them in a single end-to-end framework allows the enhancement process to focus specifically on features that are important for recognition, rather than general visual quality. This insight transforms the problem from a pipeline of potentially incompatible components to a unified task with a shared objective.\"</p>\n</div>\n<p>When introducing your nugget:</p>\n<ul>\n<li>Focus on the insight, not the technical implementation</li>\n<li>Explain how this insight changes the way we think about the problem</li>\n<li>Show how it makes the previously unsolvable now solvable</li>\n<li>Connect it to the limitations of previous approaches</li>\n<li>Make it clear and accessible, even to non-experts</li>\n</ul>"
     }
    ]
   },
   {
    "title": "Previous / Related Work",
    "questions": [
     {
      "id": "q2_16",
      "text": "What are the main themes or common approaches that group the previous papers you've identified?",
      "guideTitle": "Related Work Themes",
      "guide": "<h3>Organizing Related Work by Themes</h3>\n<p>Group previous papers into meaningful categories to provide structure.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What are the main themes or common approaches that group the previous papers you've identified?\"\n</blockquote>\n<blockquote>\n\"To achieve this, it should *organize* the work into themes or groups — that is, it should point out commonality between methods.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Previous work on low-light image recognition can be categorized into three main approaches:</p>\n<ol>\n<li><strong>Enhancement-focused methods:</strong> Works like EnhanceNet (Smith et al., 2019) and LIME (Wang et al., 2018) that focus on improving image quality before recognition</li>\n<li><strong>Robust recognition methods:</strong> Approaches like RobustRecognition (Zhang et al., 2021) that modify standard recognition networks to handle adverse conditions</li>\n<li><strong>Sequential pipelines:</strong> Methods like Sequential-EP (Wang et al., 2022) that explicitly connect enhancement and prediction but maintain them as separate stages</li>\n</ol>\n<p>Additionally, several works have contributed specialized datasets for low-light imagery, including NightVision (Jones et al., 2020) and DarkSight (Chen et al., 2021).\"</p>\n</div>\n<p>When organizing related work:</p>\n<ul>\n<li>Identify meaningful categories or approaches</li>\n<li>Group papers by their core methodology or contribution</li>\n<li>Highlight seminal works in each category</li>\n<li>Show the evolution of ideas within each theme</li>\n<li>Consider chronological development within themes</li>\n</ul>"
     },
     {
      "id": "q2_17",
      "text": "How will you structure this section to provide insight into the field's history, leading up to your work, rather than just a list of citations?",
      "guideTitle": "Related Work Structure",
      "guide": "<h3>Structuring Your Related Work Section</h3>\n<p>Organize your discussion to provide insight into the field's history and context.</p>\n<p>From the blog:</p>\n<blockquote>\n\"A good related work section is not a laundry list of what others have done. It teaches. That is, it should organize and summarize the related work. Each paragraph should cover a 'topic' and should say what the prior art on that topic got right and what it missed. This is key. You need to analyze the prior art and not just report it.\"\n</blockquote>\n<blockquote>\n\"A good previous work section gives the reader insight into the history of the field. It provides a starting point for people to learn about the field but, more importantly, gives them a way to think about it. It frames the history in the context of the current paper.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example structure:</strong></p>\n<ol>\n<li><strong>Introduction paragraph:</strong> Overview of the field and its evolution</li>\n<li><strong>Theme 1 - Enhancement methods:</strong> Discuss key works, their contributions, and limitations</li>\n<li><strong>Theme 2 - Robust recognition:</strong> Analyze approaches, strengths, and weaknesses</li>\n<li><strong>Theme 3 - Sequential pipelines:</strong> Examine attempts to connect enhancement and recognition</li>\n<li><strong>Datasets and evaluation:</strong> Review existing benchmarks and evaluation protocols</li>\n<li><strong>Transition paragraph:</strong> Summarize limitations and connect to your approach</li>\n</ol>\n</div>\n<p>Effective related work sections:</p>\n<ul>\n<li>Teach the reader about the field's history and context</li>\n<li>Analyze what previous work got right and what it missed</li>\n<li>Organize papers by themes rather than listing them chronologically</li>\n<li>Show how the field has evolved toward your approach</li>\n<li>Frame previous work in relation to your contributions</li>\n<li>Use present tense consistently (e.g., \"Smith et al. propose...\" not \"proposed\")</li>\n</ul>"
     }
    ]
   },
   {
    "title": "Experiments / Results / Evaluation",
    "questions": [
     {
      "id": "q2_18",
      "text": "What are the specific quantitative metrics you will use to evaluate your method?",
      "guideTitle": "Quantitative Metrics",
      "guide": "<h3>Selecting Quantitative Metrics</h3>\n<p>Choose appropriate metrics to evaluate your method rigorously.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What are the specific quantitative metrics you will use to evaluate your method?\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"We will evaluate our method using the following quantitative metrics:</p>\n<ol>\n<li><strong>Classification accuracy:</strong> Standard top-1 and top-5 accuracy on classification tasks</li>\n<li><strong>Precision, recall, and F1 score:</strong> For detection and recognition tasks</li>\n<li><strong>Mean Average Precision (mAP):</strong> For object detection performance</li>\n<li><strong>Illumination-normalized accuracy:</strong> A new metric we propose that weights performance by scene illumination level</li>\n<li><strong>Enhancement quality metrics:</strong> PSNR and SSIM for cases where ground truth enhanced images are available</li>\n</ol>\"\n</div>\n<p>When selecting metrics:</p>\n<ul>\n<li>Use established metrics in your field for comparability</li>\n<li>Include task-specific metrics relevant to your problem</li>\n<li>Consider both standard and specialized metrics</li>\n<li>Propose new metrics if existing ones don't capture important aspects</li>\n<li>Explain why each metric is appropriate for your evaluation</li>\n</ul>"
     },
     {
      "id": "q2_19",
      "text": "What datasets will you use, and why are they appropriate?",
      "guideTitle": "Datasets Selection",
      "guide": "<h3>Choosing Appropriate Datasets</h3>\n<p>Select datasets that effectively test your claims and contributions.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What datasets will you use, and why are they appropriate?\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"We will evaluate our method on the following datasets:</p>\n<ol>\n<li><strong>NightVision (our new dataset):</strong> Contains 10,000 paired low-light and normal-light images with classification labels, specifically designed to test recognition performance across illumination levels</li>\n<li><strong>ExDark:</strong> An existing benchmark for low-light image recognition with 7,363 images in 12 categories</li>\n<li><strong>Modified ImageNet:</strong> We apply realistic low-light transformations to the ImageNet validation set to test generalization on a large-scale dataset</li>\n<li><strong>Real-world nighttime images:</strong> A collection of 500 challenging real-world nighttime scenes for qualitative evaluation</li>\n</ol>\n<p>These datasets are appropriate because they cover both synthetic and real low-light conditions, include diverse object categories, and allow direct comparison with previous methods.\"</p>\n</div>\n<p>When selecting datasets:</p>\n<ul>\n<li>Include standard benchmarks in your field</li>\n<li>Consider creating new datasets if existing ones are insufficient</li>\n<li>Use diverse datasets to demonstrate generalization</li>\n<li>Explain why each dataset is appropriate for testing your claims</li>\n<li>Consider both synthetic and real-world data when applicable</li>\n</ul>"
     },
     {
      "id": "q2_20",
      "text": "What baseline methods or state-of-the-art approaches will you compare against?",
      "guideTitle": "Baseline Comparisons",
      "guide": "<h3>Selecting Baseline Methods</h3>\n<p>Choose appropriate methods to compare against your approach.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What baseline methods or state-of-the-art approaches will you compare against?\"\n</blockquote>\n<blockquote>\n\"You have a fancy new method and you're really excited about it. Your reviewers love new fancy methods. But the first thing you should think is 'is there a simpler method that can solve this?'. This is your baseline. Implement the simple baseline up front and test it. You may be surprised that simple baselines are often hard to beat.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"We will compare our method against the following baselines and state-of-the-art approaches:</p>\n<ol>\n<li><strong>Simple baselines:</strong>\n<ul>\n<li>Standard CNN without any low-light adaptation</li>\n<li>Basic histogram equalization + standard CNN</li>\n<li>Data augmentation with synthetic low-light images</li>\n</ul>\n</li>\n<li><strong>Enhancement-focused methods:</strong>\n<ul>\n<li>EnhanceNet (Smith et al., 2019)</li>\n<li>LIME (Wang et al., 2018)</li>\n</ul>\n</li>\n<li><strong>Robust recognition methods:</strong>\n<ul>\n<li>RobustRecognition (Zhang et al., 2021)</li>\n<li>AdversarialTraining (Liu et al., 2020)</li>\n</ul>\n</li>\n<li><strong>Sequential pipelines:</strong>\n<ul>\n<li>Sequential-EP (Wang et al., 2022)</li>\n<li>EnhanceAndRecognize (Chen et al., 2021)</li>\n</ul>\n</li>\n</ol>\"\n</div>\n<p>When selecting baselines:</p>\n<ul>\n<li>Include simple baselines to show that a complex solution is necessary</li>\n<li>Compare against state-of-the-art methods in your field</li>\n<li>Include methods from all relevant categories or approaches</li>\n<li>Ensure fair comparison by using official implementations when possible</li>\n<li>Be transparent about implementation details and parameters</li>\n</ul>"
     },
     {
      "id": "q2_21",
      "text": "How will you present your qualitative results or \"demo\" to convincingly show your idea works? (e.g., specific examples, visualizations)",
      "guideTitle": "Qualitative Results",
      "guide": "<h3>Planning Qualitative Results</h3>\n<p>Design effective visualizations and examples to demonstrate your method's performance.</p>\n<p>From the blog:</p>\n<blockquote>\n\"How will you present your qualitative results or 'demo' to convincingly show your idea works? (e.g., specific examples, visualizations)\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"We will present our qualitative results through:</p>\n<ol>\n<li><strong>Side-by-side comparisons:</strong> Visual examples showing the original low-light image, results from baseline methods, and our method's results</li>\n<li><strong>Attention visualization:</strong> Heat maps showing which image regions our model focuses on compared to baseline methods</li>\n<li><strong>Illumination gradient analysis:</strong> Examples showing performance across a spectrum of lighting conditions</li>\n<li><strong>Failure case analysis:</strong> Honest examination of challenging cases where our method struggles</li>\n<li><strong>Enhancement visualization:</strong> For methods that include enhancement, visualizing the intermediate enhanced images</li>\n</ol>\"\n</div>\n<p>Effective qualitative results:</p>\n<ul>\n<li>Show real-world examples, not just cherry-picked cases</li>\n<li>Include direct comparisons with baseline methods</li>\n<li>Visualize internal workings of your approach when possible</li>\n<li>Include failure cases to demonstrate honesty and understanding</li>\n<li>Use clear, well-labeled figures with informative captions</li>\n</ul>"
     },
     {
      "id": "q2_22",
      "text": "What are the key findings or takeaways from your experiments that you want to highlight?",
      "guideTitle": "Key Findings",
      "guide": "<h3>Highlighting Key Findings</h3>\n<p>Identify the most important takeaways from your experiments.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What are the key findings or takeaways from your experiments that you want to highlight?\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"The key findings from our experiments include:</p>\n<ol>\n<li>Our joint enhancement-recognition approach outperforms sequential pipelines by 15% on average across all datasets, demonstrating the benefit of end-to-end optimization</li>\n<li>The illumination-aware loss function provides a 7% improvement over standard losses, with greater gains in extremely low-light conditions</li>\n<li>Our synthetic data generation approach effectively addresses the limited data problem, improving performance by 9% compared to training on real data alone</li>\n<li>Performance improvements are most significant for fine-grained recognition tasks where subtle features are critical</li>\n<li>Computational overhead is minimal (10% increase) compared to sequential approaches, making our method practical for real-world applications</li>\n</ol>\"\n</div>\n<p>When highlighting key findings:</p>\n<ul>\n<li>Focus on results that support your main claims</li>\n<li>Quantify improvements whenever possible</li>\n<li>Explain why the results matter, not just what they are</li>\n<li>Connect findings back to your original hypothesis</li>\n<li>Include unexpected or surprising results that provide new insights</li>\n</ul>"
     }
    ]
   },
   {
    "title": "Discussion / Limitations / Future Work",
    "questions": [
     {
      "id": "q2_23",
      "text": "What are the clear limitations or weaknesses of your current work? (Be honest and objective)",
      "guideTitle": "Limitations",
      "guide": "<h3>Acknowledging Limitations</h3>\n<p>Honestly discuss the weaknesses and constraints of your approach.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What are the clear limitations or weaknesses of your current work? (Be honest and objective)\"\n</blockquote>\n<blockquote>\n\"Good scientific practice works slightly against us in point 4. It is vital to discuss the limitations or weaknesses of your method. It is true that reviewers sometimes lock onto this with a vengeance but we must do it.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Our approach has several limitations:</p>\n<ol>\n<li>Performance degrades in extremely low-light conditions (below 1 lux) where noise dominates the signal</li>\n<li>The joint model requires more training data than separate enhancement and recognition models</li>\n<li>Our synthetic data generation doesn't fully capture all real-world low-light phenomena, particularly sensor-specific noise patterns</li>\n<li>The computational requirements make real-time processing challenging on mobile devices</li>\n<li>Performance improvements are less significant for simple recognition tasks where standard methods already perform well</li>\n</ol>\"\n</div>\n<p>When discussing limitations:</p>\n<ul>\n<li>Be honest and objective about weaknesses</li>\n<li>Focus on technical limitations rather than implementation details</li>\n<li>Acknowledge constraints in your evaluation or methodology</li>\n<li>Discuss cases where your method might not be appropriate</li>\n<li>Show that you understand the boundaries of your contribution</li>\n</ul>"
     },
     {
      "id": "q2_24",
      "text": "How will you frame these limitations as clear opportunities for future research?",
      "guideTitle": "Future Research Opportunities",
      "guide": "<h3>Framing Limitations as Opportunities</h3>\n<p>Show how current limitations create clear paths for future research.</p>\n<p>From the blog:</p>\n<blockquote>\n\"How will you frame these limitations as clear opportunities for future research?\"\n</blockquote>\n<blockquote>\n\"Think about the weaknesses and think about how future work can address them. Write about how to address them. Reviewers sometimes say 'ok, do those things and resubmit'. That's a risk but there is no alternative.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"These limitations suggest several promising directions for future research:</p>\n<ol>\n<li>Developing specialized architectures for extremely low-light conditions by incorporating physics-based noise models</li>\n<li>Exploring semi-supervised and self-supervised learning approaches to reduce the dependency on large labeled datasets</li>\n<li>Creating more realistic synthetic data generation by modeling sensor-specific characteristics and environmental factors</li>\n<li>Optimizing the model architecture and inference for mobile deployment through techniques like quantization and pruning</li>\n<li>Extending the approach to video recognition where temporal information could help overcome limitations in individual frames</li>\n</ol>\"\n</div>\n<p>When framing future work:</p>\n<ul>\n<li>Connect each opportunity directly to a limitation you identified</li>\n<li>Suggest concrete approaches rather than vague directions</li>\n<li>Show that these opportunities are feasible and promising</li>\n<li>Indicate which opportunities might be most impactful</li>\n<li>Consider both short-term improvements and long-term research directions</li>\n</ul>"
     },
     {
      "id": "q2_25",
      "text": "What broader implications or interesting discussions can arise from your results?",
      "guideTitle": "Broader Implications",
      "guide": "<h3>Discussing Broader Implications</h3>\n<p>Explore the wider impact and potential applications of your work.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What broader implications or interesting discussions can arise from your results?\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Our work has several broader implications:</p>\n<ol>\n<li><strong>Practical applications:</strong> By enabling reliable recognition in low-light conditions, our approach could significantly improve the safety of autonomous vehicles at night and enhance security surveillance systems</li>\n<li><strong>Methodological insights:</strong> The success of our joint learning approach suggests that other traditionally sequential computer vision pipelines might benefit from end-to-end optimization</li>\n<li><strong>Dataset biases:</strong> Our analysis reveals that many standard computer vision datasets are biased toward well-lit conditions, highlighting the need for more diverse training data</li>\n<li><strong>Human-AI comparison:</strong> Our results show that while AI systems still lag behind humans in extremely challenging lighting conditions, the gap is narrowing through specialized approaches like ours</li>\n<li><strong>Energy efficiency:</strong> By improving performance in low-light conditions, our approach could reduce the need for active illumination in vision systems, potentially saving energy in large-scale deployments</li>\n</ol>\"\n</div>\n<p>When discussing broader implications:</p>\n<ul>\n<li>Consider practical applications beyond the immediate technical contribution</li>\n<li>Identify methodological insights that might apply to other problems</li>\n<li>Discuss what your results reveal about the field or problem domain</li>\n<li>Explore connections to related fields or disciplines</li>\n<li>Consider societal impacts or ethical considerations when relevant</li>\n</ul>"
     }
    ]
   },
   {
    "title": "Conclusion",
    "questions": [
     {
      "id": "q2_26",
      "text": "How will you succinctly summarize the main contribution and findings of your paper?",
      "guideTitle": "Conclusion Summary",
      "guide": "<h3>Summarizing Your Contribution</h3>\n<p>Concisely recap the main contribution and findings of your paper.</p>\n<p>From the blog:</p>\n<blockquote>\n\"How will you succinctly summarize the main contribution and findings of your paper?\"\n</blockquote>\n<blockquote>\n\"This should provide a concise review of the key insights and results. It is like an abstract. It is in the present tense. Unlike an abstract, it provides a bit more analysis of the results since the reader has now seen these.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"In this paper, we presented a novel end-to-end approach for image recognition in low-light conditions that jointly learns enhancement and classification. Our key insight is that these traditionally separate tasks are fundamentally intertwined and benefit from mutual optimization. We developed an illumination-aware loss function and synthetic data generation pipeline to effectively train our model despite limited real-world low-light data. Extensive experiments on multiple datasets demonstrate that our approach outperforms state-of-the-art methods by an average of 15% in classification accuracy under challenging lighting conditions. The results confirm our hypothesis that joint optimization leads to more robust recognition by focusing enhancement on recognition-critical features rather than general visual quality.\"</p>\n</div>\n<p>An effective conclusion summary:</p>\n<ul>\n<li>Restates the key problem and your approach</li>\n<li>Highlights your main technical contributions</li>\n<li>Summarizes the most important experimental results</li>\n<li>Connects back to your original hypothesis or insight</li>\n<li>Is concise but comprehensive (typically one paragraph)</li>\n</ul>"
     },
     {
      "id": "q2_27",
      "text": "What is the single most important message you want the reader to take away from your paper?",
      "guideTitle": "Key Takeaway",
      "guide": "<h3>Crafting Your Final Message</h3>\n<p>Identify the single most important message you want readers to remember.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What is the single most important message you want the reader to take away from your paper?\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"The most important takeaway from our work is that low-light image recognition benefits significantly from jointly optimizing enhancement and recognition in an end-to-end framework, rather than treating them as separate sequential steps. This insight challenges the conventional pipeline approach and opens new possibilities for robust visual recognition in challenging lighting conditions.\"</p>\n</div>\n<p>An effective key takeaway:</p>\n<ul>\n<li>Focuses on your core insight or contribution</li>\n<li>Is memorable and impactful</li>\n<li>Highlights what makes your work novel or significant</li>\n<li>Suggests broader implications when appropriate</li>\n<li>Leaves the reader with a clear understanding of your paper's value</li>\n</ul>"
     }
    ]
   }
  ]
 },
 {
  "id": "part3",
  "title": "Part 3: General Best Practices & Strategy",
  "intro": "This section helps you consider the overall approach and reviewer's perspective.",
  "groups": [
   {
    "title": "Thinking Like a Reviewer",
    "questions": [
     {
      "id": "q3_1",
      "text": "What do you anticipate a reviewer will identify as the key ideas and significance of your work?",
      "guideTitle": "Key Ideas and Significance",
      "guide": "<h3>Anticipating Reviewer Perception</h3>\n<p>Consider how reviewers will identify and evaluate your key ideas and their significance.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Reviewers have a job and are under time pressure, so make their job easier.\"\n</blockquote>\n<blockquote>\n\"What questions does the reviewer need to answer on the review form? <strong>1. Summary. In 3–5 sentences, describe the key ideas and experiments and their significance.</strong> Give them these 3–5 sentences. That is, make sure the key ideas are clear and easy to summarize.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"A reviewer will likely identify these key ideas and their significance:</p>\n<ol>\n<li>The paper introduces a novel end-to-end approach for low-light image recognition that jointly optimizes enhancement and recognition, addressing a significant practical challenge in computer vision applications.</li>\n<li>The illumination-aware loss function represents an innovative technical contribution that specifically addresses the unique challenges of low-light training.</li>\n<li>The synthetic data generation pipeline offers a practical solution to the limited training data problem, which is significant for real-world deployment.</li>\n<li>The comprehensive experiments across multiple datasets provide convincing evidence of substantial performance improvements (15% on average) over state-of-the-art methods.</li>\n<li>The broader methodological insight about joint optimization of traditionally sequential pipelines has significant implications for other computer vision tasks.</li>\n</ol>\"\n</div>\n<p>When anticipating reviewer perception:</p>\n<ul>\n<li>Identify your most novel and significant contributions</li>\n<li>Consider both technical innovations and practical impact</li>\n<li>Think about what aspects will be most interesting to your target audience</li>\n<li>Make these key ideas explicit and easy to find in your paper</li>\n<li>Ensure your abstract and introduction clearly communicate these points</li>\n</ul>"
     },
     {
      "id": "q3_2",
      "text": "What do you expect a reviewer to highlight as the strengths of your paper?",
      "guideTitle": "Paper Strengths",
      "guide": "<h3>Highlighting Your Paper's Strengths</h3>\n<p>Identify the aspects of your paper that reviewers are likely to view positively.</p>\n<p>From the blog:</p>\n<blockquote>\n\"2. What aspects of the paper are particularly good? 3. Strengths. Consider the significance of key ideas, experimental validation, writing quality. Explain clearly why these aspects of the paper are valuable.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Reviewers will likely highlight these strengths:</p>\n<ol>\n<li><strong>Novel insight:</strong> The fundamental reconceptualization of low-light recognition as a joint optimization problem rather than a sequential pipeline</li>\n<li><strong>Technical innovation:</strong> The illumination-aware loss function that dynamically adapts to lighting conditions</li>\n<li><strong>Practical contribution:</strong> The synthetic data generation approach that addresses a key limitation in training data availability</li>\n<li><strong>Strong evaluation:</strong> Comprehensive experiments across multiple datasets with both quantitative metrics and qualitative visualizations</li>\n<li><strong>Significant improvements:</strong> The substantial performance gains (15% on average) over state-of-the-art methods</li>\n<li><strong>Broader impact:</strong> The potential applications in critical domains like autonomous driving and surveillance</li>\n<li><strong>Methodological implications:</strong> The insight that other sequential pipelines might benefit from similar joint optimization</li>\n</ol>\"\n</div>\n<p>When identifying strengths:</p>\n<ul>\n<li>Consider both technical and practical aspects</li>\n<li>Highlight the novelty and significance of your contributions</li>\n<li>Emphasize the thoroughness of your evaluation</li>\n<li>Note any broader implications or applications</li>\n<li>Make these strengths explicit in your paper, particularly in the introduction and conclusion</li>\n</ul>"
     },
     {
      "id": "q3_3",
      "text": "What potential weaknesses or unsupported claims might a reviewer question? (How will you address or mitigate these?)",
      "guideTitle": "Potential Weaknesses",
      "guide": "<h3>Addressing Potential Criticisms</h3>\n<p>Anticipate and prepare for potential criticisms or questions from reviewers.</p>\n<p>From the blog:</p>\n<blockquote>\n\"4. Weaknesses. Consider significance of key ideas, experiments, writing quality. Clearly explain why these are weak aspects of the paper, e.g. why a specific prior work has already demonstrated the key contributions, or why the experiments are insufficient to validate the claims.\"\n</blockquote>\n<blockquote>\n\"What are your weaknesses? Make it very clear how you go beyond prior work. Put the experiments in context so that they understand how the experiments validate the claims.\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example:</strong> \"Reviewers might question these aspects:</p>\n<ol>\n<li><strong>Novelty concern:</strong> Whether joint optimization has been explored in previous work, which I'll address by clearly differentiating our approach from related methods like [Specific Prior Work]</li>\n<li><strong>Evaluation limitation:</strong> Whether synthetic low-light transformations truly represent real-world conditions, which I'll mitigate by including experiments on real-world datasets and discussing the limitations explicitly</li>\n<li><strong>Computational complexity:</strong> Whether the increased complexity justifies the performance gains, which I'll address with a detailed efficiency analysis</li>\n<li><strong>Generalizability question:</strong> Whether the approach works across diverse lighting conditions and scenes, which I'll demonstrate through varied test cases</li>\n<li><strong>Implementation details:</strong> Whether certain design choices are properly justified, which I'll support with ablation studies</li>\n</ol>\n<p>For each potential weakness, I'll provide:</p>\n<ul>\n<li>A clear acknowledgment of the limitation</li>\n<li>Evidence or reasoning that mitigates the concern</li>\n<li>Discussion of how future work might address remaining issues</li>\n</ul>\"\n</div>\n<p>When addressing potential weaknesses:</p>\n<ul>\n<li>Be honest about limitations but don't undermine your contributions</li>\n<li>Provide evidence or reasoning that mitigates each concern</li>\n<li>Clearly differentiate your work from prior approaches</li>\n<li>Use ablation studies to justify design choices</li>\n<li>Acknowledge areas where future work is needed</li>\n<li>Ensure your evaluation methodology is sound and comprehensive</li>\n</ul>"
     }
    ]
   },
   {
    "title": "Readiness and Risks",
    "questions": [
     {
      "id": "q3_4",
      "text": "Do you have all the necessary data to support your claims and evaluations?",
      "guideTitle": "Data Readiness",
      "guide": "<h3>Assessing Data Readiness</h3>\n<p>Evaluate whether you have all the necessary data to support your claims and evaluations.</p>\n<p>From the blog:</p>\n<blockquote>\n\"Do you have all the necessary data to support your claims and evaluations?\"\n</blockquote>\n<blockquote>\n\"What are the key risks? Do you have all the data you need?\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example assessment:</strong></p>\n<p><strong>Data we have:</strong></p>\n<ul>\n<li>ExDark dataset (7,363 low-light images with annotations)</li>\n<li>Our synthetic low-light transformations applied to ImageNet validation set</li>\n<li>500 real-world nighttime images we've collected and annotated</li>\n<li>Implementations of baseline methods for comparison</li>\n</ul>\n<p><strong>Data we still need:</strong></p>\n<ul>\n<li>Additional real-world low-light images to validate generalization</li>\n<li>Sensor-specific noise patterns for more realistic synthetic data</li>\n<li>Performance metrics on edge devices for efficiency claims</li>\n</ul>\n<p><strong>Mitigation plan:</strong></p>\n<ul>\n<li>Collect 200 more diverse real-world images within the next week</li>\n<li>Characterize noise patterns from 3 common camera sensors</li>\n<li>Run benchmarks on mobile GPU by next Tuesday</li>\n</ul>\n</div>\n<p>When assessing data readiness:</p>\n<ul>\n<li>Inventory all datasets and resources you currently have</li>\n<li>Identify any gaps in data needed to support your claims</li>\n<li>Consider both quantity and quality/diversity of data</li>\n<li>Assess whether baseline implementations are available</li>\n<li>Develop a concrete plan to acquire any missing data</li>\n<li>Set realistic timelines for data collection and processing</li>\n</ul>"
     },
     {
      "id": "q3_5",
      "text": "What are the key risks to completing this paper on time or with the desired results? (e.g., missing data, unresolved bugs, lack of specific expertise)",
      "guideTitle": "Key Risks",
      "guide": "<h3>Identifying Key Risks</h3>\n<p>Recognize potential obstacles that could prevent successful completion of your paper.</p>\n<p>From the blog:</p>\n<blockquote>\n\"What are the key risks to completing this paper on time or with the desired results? (e.g., missing data, unresolved bugs, lack of specific expertise)\"\n</blockquote>\n<div class=\"example\">\n<p><strong>Example risk assessment:</strong></p>\n<ol>\n<li><strong>Technical risks:</strong>\n<ul>\n<li><strong>Risk:</strong> Joint model training might be unstable or fail to converge</li>\n<li><strong>Mitigation:</strong> Implement gradient clipping and progressive training strategy</li>\n</ul>\n</li>\n<li><strong>Data risks:</strong>\n<ul>\n<li><strong>Risk:</strong> Insufficient real-world test cases for convincing evaluation</li>\n<li><strong>Mitigation:</strong> Supplement with additional synthetic data and clearly acknowledge limitations</li>\n</ul>\n</li>\n<li><strong>Expertise risks:</strong>\n<ul>\n<li><strong>Risk:</strong> Limited experience with physics-based lighting models</li>\n<li><strong>Mitigation:</strong> Consult with domain expert (Dr. Smith) and review relevant literature</li>\n</ul>\n</li>\n<li><strong>Implementation risks:</strong>\n<ul>\n<li><strong>Risk:</strong> Memory constraints when training on high-resolution images</li>\n<li><strong>Mitigation:</strong> Implement gradient checkpointing and mixed precision training</li>\n</ul>\n</li>\n<li><strong>Timeline risks:</strong>\n<ul>\n<li><strong>Risk:</strong> Ablation studies might take longer than expected</li>\n<li><strong>Mitigation:</strong> Prioritize core experiments and parallelize ablation studies</li>\n</ul>\n</li>\n</ol>\n</div>\n<p>When identifying key risks:</p>\n<ul>\n<li>Consider technical, data, expertise, implementation, and timeline risks</li>\n<li>Assess the likelihood and impact of each risk</li>\n<li>Develop specific mitigation strategies for high-priority risks</li>\n<li>Identify contingency plans for the most critical risks</li>\n<li>Set clear decision points for when to pivot or adjust your approach</li>\n<li>Be realistic about what can be accomplished within your timeframe</li>\n</ul>"
     }
    ]
   }
  ]
 }
];
