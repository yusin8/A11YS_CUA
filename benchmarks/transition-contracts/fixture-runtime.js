(function () {
  "use strict";

  const params = new URLSearchParams(location.search);
  const caseId = params.get("case") || "input-custom-button";
  const variant = params.get("variant") === "fixed" ? "fixed" : "broken";
  const spec = globalThis.DATC_CASES.find((item) => item.id === caseId);
  if (!spec) throw new Error(`Unknown DATC fixture: ${caseId}`);

  document.title = `${spec.id} ${variant}`;
  document.body.dataset.case = spec.id;
  document.body.dataset.variant = variant;
  const app = document.querySelector("#app");
  app.innerHTML = `<h1>${spec.label}</h1><p id="description">${spec.pattern} ${variant}</p>`;

  function append(html) {
    app.insertAdjacentHTML("beforeend", html);
  }

  function expose(message) {
    const status = document.querySelector("#status");
    if (variant === "fixed") status.textContent = message;
  }

  function renderInput() {
    const role = spec.pattern === "custom-tab" ? "tab" : "button";
    append(`<div id="trigger" role="${role}" tabindex="0">${spec.label}</div>
      <p id="effect" data-state="idle">대기</p><button id="recovery">다음 과업</button>`);
    const trigger = document.querySelector("#trigger");
    const activate = () => {
      const effect = document.querySelector("#effect");
      effect.dataset.state = "active";
      effect.textContent = `${spec.label} 실행됨`;
    };
    trigger.addEventListener("click", activate);
    if (variant === "fixed") {
      trigger.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activate();
        }
      });
    }
  }

  function renderPerception() {
    append(`<button id="trigger">${spec.label}</button>
      <p id="effect" class="visual-only" aria-hidden="true" data-state="idle">대기</p>
      <p id="status" ${variant === "fixed" ? 'role="status" aria-live="polite"' : ""}></p>
      <button id="recovery">계속</button>`);
    document.querySelector("#trigger").addEventListener("click", () => {
      const effect = document.querySelector("#effect");
      effect.dataset.state = "complete";
      effect.textContent = `${spec.label} 완료`;
      expose(`${spec.label} 완료`);
    });
  }

  function dialogMarkup() {
    return `<section id="dialog" class="overlay" role="dialog" aria-modal="true" aria-label="${spec.label}" hidden>
      <p>${spec.label} 내용</p><button id="dialog-first">첫 항목</button>
      <button id="close">닫기</button></section>`;
  }

  function renderFocus() {
    append(`<button id="trigger">${spec.label}</button>
      <button id="background">배경 동작</button>${dialogMarkup()}
      <p id="effect" data-state="idle">대기</p>
      ${Array.from({ length: 8 }, (_, i) => `<button class="filler">중간 ${i + 1}</button>`).join("")}
      <button id="recovery">과업 복귀</button>`);
    const trigger = document.querySelector("#trigger");
    const dialog = document.querySelector("#dialog");
    const effect = document.querySelector("#effect");

    trigger.addEventListener("click", () => {
      if (["update", "route"].includes(spec.pattern)) {
        effect.dataset.state = "complete";
        effect.textContent = `${spec.label} 완료`;
        if (spec.pattern === "route") history.pushState({}, "", `#${variant}`);
        if (variant === "fixed") document.querySelector("#recovery").focus();
        else {
          trigger.remove();
          document.body.focus();
        }
        return;
      }
      dialog.hidden = false;
      if (variant === "fixed" || ["modal-close", "trap"].includes(spec.pattern)) {
        document.querySelector("#dialog-first").focus();
      }
    });

    document.querySelector("#close").addEventListener("click", () => {
      dialog.hidden = true;
      if (variant === "fixed") trigger.focus();
      else document.body.focus();
    });

    dialog.addEventListener("keydown", (event) => {
      if (spec.pattern === "trap" && variant === "broken") {
        if (["Tab", "Escape"].includes(event.key)) event.preventDefault();
        return;
      }
      if (variant === "fixed" && event.key === "Tab") {
        const controls = Array.from(dialog.querySelectorAll("button"));
        const index = controls.indexOf(document.activeElement);
        event.preventDefault();
        controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length].focus();
        return;
      }
      if (variant === "fixed" && event.key === "Escape") {
        dialog.hidden = true;
        trigger.focus();
      }
    });
  }

  if (spec.contract === "input") renderInput();
  if (spec.contract === "perception") renderPerception();
  if (spec.contract === "focus") renderFocus();
})();
