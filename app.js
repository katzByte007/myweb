const yearEl = document.getElementById("year");
if (yearEl) {
  yearEl.textContent = new Date().getFullYear().toString();
}

const revealElements = document.querySelectorAll("[data-reveal]");
if (revealElements.length) {
  const observer = new IntersectionObserver(
    entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.15 }
  );

  revealElements.forEach(el => observer.observe(el));
}

// Custom Cursor System
const cursor = document.createElement("div");
cursor.className = "custom-cursor";
document.body.appendChild(cursor);

const cursorFollower = document.createElement("div");
cursorFollower.className = "cursor-follower";
document.body.appendChild(cursorFollower);

let mouseX = 0;
let mouseY = 0;
let followerX = 0;
let followerY = 0;

document.addEventListener("mousemove", (e) => {
  mouseX = e.clientX;
  mouseY = e.clientY;
  cursor.style.left = mouseX + "px";
  cursor.style.top = mouseY + "px";
});

// Smooth follower animation
function animateFollower() {
  followerX += (mouseX - followerX) * 0.1;
  followerY += (mouseY - followerY) * 0.1;
  cursorFollower.style.left = followerX + "px";
  cursorFollower.style.top = followerY + "px";
  requestAnimationFrame(animateFollower);
}
animateFollower();

// Hover effects
const hoverElements = document.querySelectorAll("a, button, .btn, .panel, .solutions-card, .category-card, .showcase-card, .img-frame, figure");
hoverElements.forEach(el => {
  el.addEventListener("mouseenter", () => {
    cursor.classList.add("cursor-hover");
    cursorFollower.classList.add("cursor-follower-hover");
  });
  el.addEventListener("mouseleave", () => {
    cursor.classList.remove("cursor-hover");
    cursorFollower.classList.remove("cursor-follower-hover");
  });
});

