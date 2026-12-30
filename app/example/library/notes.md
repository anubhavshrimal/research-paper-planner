# Reader’s notes on Attention Is All You Need

This plan reconstructs the published paper for Research Paper Planner. The original authors did not write or endorse it. In these illustrative conversations, “you” are a reader working from the paper.

## Which claim comes first?

Translation quality or training cost? The big Transformer scored 28.4 BLEU on WMT 2014 English-to-German translation. The base model reached 27.3 BLEU at an estimated 3.3 × 10¹⁸ floating-point operations. Keep each model’s cost with its own score. (Table 2)

## What does attention replace?

- The encoder connects input positions directly through self-attention. A recurrent encoder passes information through a sequence of states. (§4, Table 1)
- Feed-forward layers and positional encodings still do part of the work. Generating the translation still takes successive decoding steps. (§§3, 3.3, 3.5)
- The cost column is an estimate based on training time, GPU count and estimated throughput. It does not measure power use. (§6.1)

**Source:** Vaswani et al., [Attention Is All You Need, arXiv:1706.03762v7](https://arxiv.org/pdf/1706.03762v7). Every section, table and figure number in the plan refers to that version. The table and plot in the draft are new presentations of four rows from its Table 2.

The paper gives no account of the team’s acronym brainstorming or delivery risks. Those two questions are open. Proposed titles, reader expectations, and the suggested lead are editorial choices for this example.
