"""Render the published English-to-German results for the demo writer."""

import csv
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

source, destination, width = sys.argv[1:]
with open(source, newline="", encoding="utf-8") as stream:
    rows = list(csv.DictReader(stream))

width = int(width)
figure, axes = plt.subplots(figsize=(width / 100, (242 if width < 500 else 280) / 100))
axes.set_xscale("log")
axes.set_xlim(2.5e18, 1.1e20)
axes.set_ylim(24.75, 28.95)
axes.set_yticks(range(25, 30))
axes.grid(axis="y", color="#d9d7d2", linewidth=0.7)
axes.set_axisbelow(True)
axes.spines[["right", "top"]].set_visible(False)
axes.spines[["bottom", "left"]].set_color("#706f6b")
axes.tick_params(labelsize=9)
axes.set_xlabel("Estimated training operations (log scale)", fontsize=10)
axes.set_ylabel("Translation score (BLEU)", fontsize=10)
for row in rows:
    name = row["model"]
    x, y = float(row["training_flops"]), float(row["bleu"])
    transformer = name.startswith("Transformer")
    axes.scatter(x, y, marker="o" if transformer else "s", color="#a84228" if transformer else "#353632", s=29)
    right = name.endswith("ensemble")
    axes.annotate(name, (x, y), xytext=(-5 if right else 5, 3), textcoords="offset points",
                  ha="right" if right else "left", fontsize=9)
figure.subplots_adjust(left=0.145 if width < 500 else 0.085, right=0.98, bottom=0.25, top=0.97)
figure.savefig(destination, dpi=200, metadata={"Title": "Vaswani et al., Table 2, WMT 2014 English-to-German"})
