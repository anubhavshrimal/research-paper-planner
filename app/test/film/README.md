# Record the product film

Run these commands in `app/`. Use Node.js 22.18 or later, Python 3.10 or later, FFmpeg with H.264 support, and a LaTeX engine. For Docker, install the `texlive/texlive` image.

```sh
npm ci
npx playwright install chromium-headless-shell
python3 -m venv "$HOME/.venvs/rpp-film"
. "$HOME/.venvs/rpp-film/bin/activate"
python3 -m pip install Pillow numpy 'fonttools[woff]'
npm run film
```

Chromium opens a temporary copy of *Attention Is All You Need*. Scripted agent sessions write the draft, and the app builds its two-page PDF. Each theme produces a 1440 × 900 MP4 and an opening-frame WebP in `site/media/`. Both films use `film.vtt`. Set `RPP_FILM_OUTPUT` to write to another folder.

Edit [cues.json](cues.json) to change the captions, framing, or controls that must stay visible. The renderer checks their positions and the contrast of fading captions.

The README of the repository shows the films as looping pictures. To make them again, run `python3 test/film/loop.py`.

## Feature clips

Each recorder writes a light and dark MP4, matching WebP posters, and one WebVTT track to `site/media/clips/`. Run the command for the clip you need.

| Clip | Command |
| --- | --- |
| 01 Guided questions | `node test/film/questions.ts` |
| 02 Two advisors | `node test/film/advisors.ts` |
| 03 Edit an answer | `node test/film/edit-answer.ts` |
| 08 Assign agents | `node test/film/team.ts` |
| 09 Find related work | `node test/film/literature-results.ts 09-literature` |
| 10 Plot results | `node test/film/literature-results.ts 10-results` |
| 11 Side chat | `node test/film/side-chat.ts` |
| 12 Restore files and answers | `node test/film/go-back.ts` |
| 13 Set permissions | `node test/film/permissions.ts` |
| 14 Add writing rules | `node test/film/guides.ts` |

The literature search uses the public arXiv API. The results plot needs Matplotlib (`python3 -m pip install matplotlib`).

Clips 04–07 show model switching, drafting, PDF building, and review. Export them from a desktop capture.

```sh
frames=$(mktemp -d)
RPP_FILM_DURATIONS=captions RPP_FILM_GEOMETRY_ONLY=1 RPP_FILM_GEOMETRY="$frames" node test/film.ts
python3 test/film/desktop-clips.py "$frames" ../site/media/clips
```

To check a capture without encoding a film, run `python3 test/film/compose.py "$frames" ../site/media light --check`. Repeat with `dark`.
