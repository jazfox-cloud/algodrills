function followLegacyLink() {
  if (["#demo", "#designer-demo", "#roster"].includes(location.hash)) {
    location.replace(location.pathname + "studio/" + location.hash);
  }
}
window.addEventListener("hashchange", followLegacyLink);
followLegacyLink();

for (const link of document.querySelectorAll(".style-comparison a")) {
  if (link.pathname !== location.pathname) continue;
  link.setAttribute("aria-current", "page");
  link.querySelector("span").append(" (current)");
}
