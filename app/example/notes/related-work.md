# Where attention fits

**Recurrent translation.** Bahdanau, Cho, and Bengio link each decoding step to a weighted combination of source representations. That gives the decoder access to different parts of the input as it translates. The Transformer paper credits this approach in Sections 1 and 3.2.3. [Author record, arXiv:1409.0473](https://arxiv.org/abs/1409.0473)

**Convolutional translation.** Gehring, Auli, Grangier, Yarats, and Dauphin use convolutions to compute positions in parallel during training, with attention in the decoder. See Sections 2 and 3.2.3. Compare the path lengths in Section 4 and the ConvS2S rows in Table 2. [Proceedings of ICML 2017](https://proceedings.mlr.press/v70/gehring17a.html)

**Earlier self-attention.** Section 2 describes earlier uses of self-attention in reading comprehension and textual entailment. The Transformer builds its input and output representations without sequence-aligned recurrent or convolutional layers. [Vaswani et al., §2](https://arxiv.org/abs/1706.03762v7)

**Self-attention in the Transformer.** One encoder position can use information from any other input position in the same layer. Decoder self-attention masks future positions; separate attention layers read the encoder. See Sections 3.1 and 3.2.3. [Vaswani et al., arXiv:1706.03762v7](https://arxiv.org/abs/1706.03762v7)
