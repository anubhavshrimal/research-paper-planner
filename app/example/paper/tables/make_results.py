"""Rebuild the table and plot from Table 2 of arXiv:1706.03762v7. Requires matplotlib."""
import base64
import csv
from pathlib import Path

import matplotlib.pyplot as plt

paper = Path(__file__).resolve().parents[1]
project = paper.parent
with (project / "library" / "results.csv").open(newline="") as source:
    rows = list(csv.DictReader(source))

table = [
    r"\begin{table}[ht]",
    r"\centering",
    r"\begin{tabular}{lrr}",
    r"\toprule",
    r"Model & BLEU & Estimated training operations \\",
    r"\midrule",
]
for row in rows:
    value, exponent = row["training_flops"].split("e")
    table.append(rf"{row['model']} & {row['bleu']} & ${value}\times10^{{{exponent}}}$ \\")
table.extend([
    r"\bottomrule",
    r"\end{tabular}",
    r"\caption{WMT 2014 English-to-German test results. Data from Vaswani et al., arXiv:1706.03762v7, Table~2.}",
    r"\label{tab:results}",
    r"\end{table}",
])
(paper / "tables" / "results.tex").write_text("\n".join(table) + "\n")

fig, ax = plt.subplots(figsize=(7, 2.65), layout="constrained")
fig.patch.set_facecolor("white")
ax.set_xscale("log")
ax.set(xlim=(1.6e18, 1.4e20), ylim=(24.5, 29.15))
ax.set_xlabel("Estimated training operations (log scale)")
ax.set_ylabel("Translation score (BLEU)")
ax.set_yticks([25, 26, 27, 28, 29])
ax.grid(axis="y", color="#dedad4", linewidth=0.8)
ax.spines[["top", "right"]].set_visible(False)
for row in rows:
    name = row["model"]
    x, y = float(row["training_flops"]), float(row["bleu"])
    transformer = name.startswith("Transformer")
    ax.scatter(x, y, color="#9a3e2c" if transformer else "#353438",
               marker="o" if transformer else "s", s=53, zorder=3)
    align = "right" if "ensemble" in name else "left"
    dx = -7 if align == "right" else 7
    ax.annotate(name, (x, y), xytext=(dx, 6), textcoords="offset points", ha=align)
figures = paper / "figures"
figures.mkdir(exist_ok=True)
plot = figures / "translation-cost.png"
fig.savefig(plot, dpi=165)
plt.close(fig)

image = base64.b64encode(plot.read_bytes()).decode("ascii")
description = "; ".join(f"{r['model']}: {r['bleu']} BLEU, {r['training_flops']} operations" for r in rows)
shown = f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Translation score and training cost</title>
<style>:root{{color-scheme:light dark}}body{{margin:0;font:14px/1.45 system-ui}}figure{{margin:0}}img{{display:block;width:100%;max-width:680px}}figcaption{{padding:8px}}</style>
<figure><img src="data:image/png;base64,{image}" alt="{description}.">
<figcaption>WMT 2014 English-to-German. Source: Table 2 of Vaswani et al., arXiv:1706.03762v7.</figcaption></figure></html>
"""
(project / "notes" / "shown" / "translation-cost.html").write_text(shown)
