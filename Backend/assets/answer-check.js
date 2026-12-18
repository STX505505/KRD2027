"use strict";

document.querySelectorAll("form[data-answer-check]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const input = form.querySelector("input");
    const feedback = form.querySelector("[data-feedback]");
    const answer = input.value.trim().replace(/\/$/, "");
    const expected = form.dataset.answer.trim().replace(/\/$/, "");

    if (answer === expected) {
      feedback.textContent = "Exactly. The router prefix and the empty POST path combine to make this endpoint.";
      feedback.className = "feedback success";
      input.setAttribute("aria-invalid", "false");
    } else {
      feedback.textContent = "Not quite. Combine the router prefix in app/reservations.py with the path in @router.post(\"\").";
      feedback.className = "feedback try-again";
      input.setAttribute("aria-invalid", "true");
    }
  });
});
