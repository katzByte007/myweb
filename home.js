/* Pixecore — scroll-driven plant story */
(() => {
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = t => Math.max(0, Math.min(1, t));
  const clamp = (x, [a, b]) => Math.max(a, Math.min(b, x));
  const smooth = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  // 1 while within `hold` of the chapter's [start, end], fading to 0 over `fade`
  const win = (p, [a, b], hold = 0.3, fade = 0.4) => {
    const d = Math.max(a - p, p - b, 0);
    return d <= hold ? 1 : clamp01(1 - (d - hold) / fade);
  };

  const yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  // industries: the photo panel follows the item that's open (or hovered)
  {
    const items = [...document.querySelectorAll(".ind")];
    const imgs = [...document.querySelectorAll("#indMedia img")];
    const cap = document.getElementById("indCap");
    const show = i => {
      imgs.forEach((im, k) => im.classList.toggle("on", k === i));
      const s = items[i] && items[i].querySelector("summary");
      if (cap && s) cap.textContent = `${s.querySelector(".n").textContent.replace(".", "")} · ${s.querySelector(".t").textContent}`;
    };
    const current = () => Math.max(0, items.map(d => d.open).lastIndexOf(true));
    items.forEach((d, i) => {
      d.addEventListener("toggle", () => show(d.open ? i : current()));
      d.querySelector("summary").addEventListener("pointerenter", () => show(i));
    });
    const list = document.querySelector(".ind-list");
    list && list.addEventListener("pointerleave", () => show(current()));
  }

  const loader = document.getElementById("loader");
  const loaderBar = document.getElementById("loaderBar");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------- story: real captures, one per chapter ---------------- */
  const story = document.getElementById("story");
  const stage = story.querySelector(".stage");
  const scenes = [...document.querySelectorAll("#scenes .scene")];
  const chaps = [...document.querySelectorAll(".stage .chap")];
  const railBtns = [...document.querySelectorAll("#rail button")];
  const progressBar = document.getElementById("progressBar");
  const nav = document.getElementById("nav");
  const msgs = [...document.querySelectorAll(".feed .msg")];
  // where each scene sits on the scroll track; the third one plays one beat per solution
  const spans = [[0, 0], [1, 1], [2, 3.2], [4.2, 4.2]];
  const N = scenes.length;
  const END = spans[N - 1][1];
  const panels = [...document.querySelectorAll("#trio .panel")];
  const beats = [...document.querySelectorAll("#beats li")];

  // hero: one industry at a time
  const slides = [...document.querySelectorAll("#heroSlides svg")];
  const heroInd = document.getElementById("heroInd");
  const industries = ["manufacturing", "process plants", "warehousing", "marine"];
  let slide = 0;
  const loadSlide = k => {
    const im = slides[k].querySelector("image");
    if (im.dataset.href) {
      im.setAttribute("href", im.dataset.href);
      delete im.dataset.href;
    }
  };
  function showSlide(k) {
    slide = k;
    loadSlide(k);
    loadSlide((k + 1) % slides.length);
    slides.forEach((el, i) => el.classList.toggle("on", i === k));
    heroInd.textContent = industries[k];
  }
  addEventListener("load", () => {
    loadSlide(1);
    if (!reduced) setInterval(() => !document.hidden && target < 0.2 && showSlide((slide + 1) % slides.length), 5000);
  });

  let target = 0;
  function readScroll() {
    const span = story.offsetHeight - innerHeight;
    target = span > 0 ? clamp01(-story.getBoundingClientRect().top / span) * END : 0;
  }
  addEventListener("scroll", readScroll, { passive: true });
  addEventListener("resize", readScroll);

  const goTo = c => {
    const span = story.offsetHeight - innerHeight;
    scrollTo({ top: story.offsetTop + (spans[c][0] / END) * span + 2, behavior: "smooth" });
  };
  railBtns.forEach(b => b.addEventListener("click", () => goTo(+b.dataset.c)));
  document.querySelectorAll("a[data-go]").forEach(a =>
    a.addEventListener("click", e => {
      e.preventDefault();
      goTo(+a.dataset.go);
    })
  );

  function updateStory(p) {
    const mobile = innerWidth <= 760;
    scenes.forEach((el, i) => {
      // each picture fades in over the one before it, so the background never shows through
      const [a, b] = spans[i];
      const o = i === 0 ? 1 : smooth(a - 0.62, a - 0.38, p);
      const covered = i < N - 1 && p > b + 0.65;
      el.style.opacity = covered ? 0 : o;
      if (!reduced && !el.classList.contains("studio")) el.style.transform = `scale(${1.02 + clamp01((p - a + 0.6) / 1.2) * 0.05})`;
    });
    // one screen in focus, the others wait softly behind it
    const focus = smooth(2.18, 2.34, p) + smooth(2.52, 2.68, p) + smooth(2.86, 3.02, p);
    panels.forEach((el, i) => {
      const d = i - focus;
      const far = Math.abs(d);
      el.style.transform = `translate(${d * 9}%, ${far * -9}%) scale(${1 - far * 0.13}) rotateY(${reduced ? 0 : d * -7}deg)`;
      el.style.filter = far > 0.02 ? `blur(${far * 5}px)` : "none";
      el.style.opacity = clamp01(1.55 - far * 0.55) * (1 - Math.min(far, 1) * 0.3);
      el.style.zIndex = 10 - Math.round(far * 2);
    });
    beats.forEach((el, i) => el.classList.toggle("on", i === Math.round(focus)));
    chaps.forEach(el => {
      const c = +el.dataset.c;
      const o = c === 0 ? 1 - smooth(0.12, 0.42, p) : win(p, spans[c], 0.3, 0.18);
      const y = c === 0 ? -smooth(0.12, 0.42, p) * 40 : (clamp(p, spans[c]) - p) * 40;
      const centred = ["card", "feed"].some(k => el.classList.contains(k));
      el.style.opacity = o;
      if (el.classList.contains("scroll-hint")) el.style.transform = "translateX(-50%)";
      else if (centred && !(mobile && el.classList.contains("card"))) el.style.transform = `translateY(calc(-50% + ${y}px))`;
      else el.style.transform = `translateY(${y}px)`;
      el.classList.toggle("on", o > 0.5);
    });
    const fp = clamp01((p - 0.62) / 0.5);
    msgs.forEach((m, i) => m.style.setProperty("--o", clamp01(fp * msgs.length - i) * win(p, spans[1], 0.3, 0.3)));
    const active = Math.max(0, spans.findIndex(([, b]) => p <= b + 0.5));
    railBtns.forEach((b, i) => b.classList.toggle("active", i === active));
    progressBar.style.width = (p / END) * 100 + "%";
    stage.classList.toggle("night", active === 1);
    stage.classList.toggle("lab", active === 2);
  }

  /* ---------------- EYE dashboard ---------------- */
  let eyeVisible = false;
  new IntersectionObserver(en => en.forEach(e => (eyeVisible = e.isIntersecting))).observe(document.getElementById("eyeFrame"));

  const feedEl = document.getElementById("eyeFeed");
  const feedMsgs = [
    ["Camera 1", "PPE check passed at the feed panel.", "ok"],
    ["Cooler fan 3", "Needs attention. Sent to the shift lead.", ""],
    ["Rotary feeder", "Running normally.", "info"],
    ["Camera 2", "One person at the main drive. PPE OK.", "ok"],
    ["Isolator", "Feed pump locked out. Permit active.", "info"]
  ];
  let feedI = 0;
  function pushFeed() {
    const [who, text, cls] = feedMsgs[feedI++ % feedMsgs.length];
    const d = document.createElement("div");
    d.className = "eye-msg " + cls;
    const b = document.createElement("b");
    b.textContent = who;
    d.append(b, text);
    feedEl.prepend(d);
    while (feedEl.children.length > 6) feedEl.lastChild.remove();
  }
  for (let i = 0; i < 4; i++) pushFeed();
  if (!reduced) setInterval(() => eyeVisible && pushFeed(), 3200);

  /* ---------------- other sections ---------------- */
  // word-by-word manifesto reveal
  const revealText = document.getElementById("revealText");
  const manifesto = document.getElementById("manifesto");
  (function splitWords(node) {
    [...node.childNodes].forEach(n => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach(s => {
          if (!s) return;
          if (/^\s+$/.test(s)) frag.appendChild(document.createTextNode(s));
          else {
            const sp = document.createElement("span");
            sp.className = "w";
            sp.textContent = s;
            frag.appendChild(sp);
          }
        });
        n.replaceWith(frag);
      } else splitWords(n);
    });
  })(revealText);
  const words = [...revealText.querySelectorAll(".w")];

  const plates = document.getElementById("plates");
  const plateEls = [...plates.querySelectorAll(".plate")];
  const layerItems = [...document.querySelectorAll("#layerList li")];
  const stackSec = document.getElementById("stack");
  let hoverLayer = -1;
  layerItems.forEach(li => {
    li.addEventListener("mouseenter", () => (hoverLayer = +li.dataset.l));
    li.addEventListener("mouseleave", () => (hoverLayer = -1));
  });

  function sectionProgress(el) {
    const r = el.getBoundingClientRect();
    return clamp01(-r.top / (el.offsetHeight - innerHeight));
  }

  function updateSections() {
    const mp = sectionProgress(manifesto);
    const lit = Math.floor(mp * 1.25 * words.length);
    words.forEach((w, i) => w.classList.toggle("on", i < lit));

    const sp = sectionProgress(stackSec);
    plates.style.setProperty("--gap", lerp(18, innerWidth <= 760 ? 46 : 78, smooth(0.05, 0.55, sp)) + "px");
    const activeL = hoverLayer >= 0 ? hoverLayer : Math.min(4, Math.floor(smooth(0.3, 0.95, sp) * 5));
    plateEls.forEach((pl, i) => pl.classList.toggle("on", i === activeL));
    layerItems.forEach(li => li.classList.toggle("on", +li.dataset.l <= activeL));
  }

  const ladder = document.getElementById("ladder");
  new IntersectionObserver(
    (en, ob) => en.forEach(e => e.isIntersecting && (ladder.classList.add("in"), ob.disconnect())),
    { threshold: 0.3 }
  ).observe(ladder);

  // nav burger
  const burger = document.getElementById("navBurger");
  burger.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    burger.setAttribute("aria-expanded", open);
  });
  document.querySelectorAll("#navLinks a").forEach(a => a.addEventListener("click", () => nav.classList.remove("open")));

  // form: there is no server behind this page, so hand the enquiry to the visitor's email app
  document.getElementById("ctaForm").addEventListener("submit", e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const subject = `Pilot enquiry: ${f.get("company") || f.get("name")}`;
    const body = `Name: ${f.get("name")}\nWork email: ${f.get("email")}\nCompany and site: ${f.get("company")}\nStart with: ${f.get("interest")}\n\n`;
    const a = document.createElement("a");
    a.href = `mailto:info@pixecoreai.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    document.getElementById("formNote").textContent =
      "Your email app should now be open. Press send there to reach us. If nothing opened, write to info@pixecoreai.com.";
  });

  /* ---------------- loop ---------------- */
  readScroll();
  let p = target;
  loaderBar.style.width = "100%";
  setTimeout(() => loader.classList.add("done"), 250);
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    p += (target - p) * (1 - Math.exp(-dt * 5.3));
    if (Math.abs(target - p) < 0.0005) p = target;
    const r = story.getBoundingClientRect();
    if (r.bottom > 0 && r.top < innerHeight) updateStory(p);
    updateSections();
  }
  requestAnimationFrame(frame);
})();
