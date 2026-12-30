const isDark = matchMedia("(prefers-color-scheme: dark)");
const isStill = matchMedia("(prefers-reduced-motion: reduce)");
const MOSTLY = 0.6;
// A clip that the reader started plays on while part of it shows.
const PARTLY = 0.2;

const clips = [...document.querySelectorAll(".clip")].map((figure) => ({
  figure,
  button: document.createElement("button"),
  title: figure.closest(".feature, .docs section")?.querySelector("h2, h3").textContent ?? "the film",
  isWanted: !isStill.matches,
  shown: 0,
  video: undefined,
}));
let chosen;

function label(clip, isPlaying) {
  clip.isPlaying = isPlaying;
  clip.button.classList.toggle("playing", isPlaying);
  clip.button.ariaLabel = `${isPlaying ? "Pause" : "Play"}: ${clip.title}`;
}

function load(clip) {
  if (clip.video) return;
  const { figure, button } = clip;
  const video = document.createElement("video");
  Object.assign(video, { muted: true, loop: true, playsInline: true, ariaHidden: "true" });
  video.addEventListener("playing", () => {
    video.classList.add("on");
    label(clip, true);
  });
  video.addEventListener("pause", () => label(clip, false));
  video.addEventListener("error", () => {
    video.remove();
    button.hidden = true;
  });
  video.src = `${figure.dataset.video}-${isDark.matches ? "dark" : "light"}.mp4`;
  figure.querySelector("picture").after(video);
  clip.video = video;
}

function playVisible() {
  if (document.fullscreenElement) return;
  const visible = clips.filter((clip) => clip.isWanted && clip.shown >= (clip === chosen ? PARTLY : MOSTLY));
  const playing = visible.includes(chosen) ? chosen : visible.sort((a, b) => b.shown - a.shown)[0];
  for (const clip of clips) {
    if (clip === playing) {
      load(clip);
      // The browser may refuse, for example to save power. The poster and the button stay.
      if (clip.video.paused) clip.video.play().catch(() => {});
    } else clip.video?.pause();
  }
}

function enlarge(clip) {
  clip.isWanted = true;
  chosen = clip;
  load(clip);
  const { video } = clip;
  video.controls = true;
  video.play().catch(() => {});
  if (video.requestFullscreen) video.requestFullscreen().catch(() => {});
  else video.webkitEnterFullscreen?.();
}

function showClips() {
  const clipOf = new Map(clips.map((clip) => [clip.figure, clip]));
  const near = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const clip = clipOf.get(target);
        if (isIntersecting && clip.isWanted) load(clip);
      }
    },
    { rootMargin: "400px" },
  );
  const visible = new IntersectionObserver(
    (entries) => {
      for (const { target, intersectionRect, boundingClientRect } of entries)
        clipOf.get(target).shown = intersectionRect.height / Math.min(boundingClientRect.height, innerHeight);
      playVisible();
    },
    { threshold: [0, 0.2, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] },
  );
  for (const clip of clips) {
    clip.button.type = "button";
    clip.button.className = "pause";
    clip.button.onclick = () => {
      clip.isWanted = !clip.isPlaying;
      chosen = clip.isWanted ? clip : undefined;
      playVisible();
    };
    label(clip, false);
    const open = document.createElement("button");
    open.type = "button";
    open.className = "enlarge";
    open.ariaLabel = `Full screen: ${clip.title}`;
    open.onclick = () => enlarge(clip);
    clip.figure.append(open);
    near.observe(clip.figure);
    visible.observe(clip.figure);
    // Beside the heading or under the clip, so that it covers nothing.
    const header = clip.figure.closest(".feature")?.querySelector("header");
    if (header) header.append(clip.button);
    else clip.figure.after(clip.button);
  }
  const restart = () => {
    for (const clip of clips) {
      clip.video?.pause();
      clip.video?.remove();
      clip.video = undefined;
      clip.button.hidden = false;
    }
    playVisible();
  };
  isDark.addEventListener("change", restart);
  addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement) return;
    for (const { video } of clips) if (video) video.controls = false;
    playVisible();
  });
}

showClips();
