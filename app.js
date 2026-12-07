document.addEventListener("DOMContentLoaded", () => {
  // DOM Elements
  const plannerForm = document.getElementById("trip-planner-form");
  const destinationInput = document.getElementById("destination");
  const daysInput = document.getElementById("days");
  const budgetInput = document.getElementById("budget");
  const travelTypeSelect = document.getElementById("travel-type");
  const preferencesInput = document.getElementById("preferences");
  const interestCheckboxes = document.querySelectorAll('input[name="interests"]');

  const submitBtn = document.getElementById("submit-btn");
  const loadingState = document.getElementById("loading-state");
  const loadingSubtext = document.getElementById("loading-subtext");
  const itineraryOutput = document.getElementById("itinerary-output");
  const scrollTriggers = document.querySelectorAll(".js-scroll-trigger");

  const mobileMenuBtn = document.getElementById("mobile-menu-btn");
  const primaryNav = document.getElementById("primary-nav");
  const toastContainer = document.getElementById("toast-container");

  let latestPlainTextItinerary = "";
  let loadingIntervalId = null;

  // ================= TOAST NOTIFICATIONS =================
  function showToast(message, isError = false) {
    if (!toastContainer) return;
    const toast = document.createElement("div");
    toast.className = isError ? "toast toast-error" : "toast";
    toast.textContent = message;
    toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.remove();
    }, 2800);
  }

  // ================= MOBILE NAVIGATION =================
  function closeMobileMenu() {
    if (!mobileMenuBtn || !primaryNav) return;
    primaryNav.classList.remove("is-open");
    mobileMenuBtn.setAttribute("aria-expanded", "false");
  }

  if (mobileMenuBtn && primaryNav) {
    mobileMenuBtn.addEventListener("click", () => {
      const expanded = mobileMenuBtn.getAttribute("aria-expanded") === "true";
      mobileMenuBtn.setAttribute("aria-expanded", String(!expanded));
      primaryNav.classList.toggle("is-open", !expanded);
    });

    primaryNav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", closeMobileMenu);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeMobileMenu();
      }
    });

    document.addEventListener("click", (event) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !primaryNav.contains(target) &&
        !mobileMenuBtn.contains(target)
      ) {
        closeMobileMenu();
      }
    });
  }

  // ================= SMOOTH SCROLLING =================
  scrollTriggers.forEach((trigger) => {
    trigger.addEventListener("click", (event) => {
      const targetId = trigger.getAttribute("href");
      const targetSection = targetId ? document.querySelector(targetId) : null;

      if (targetSection) {
        event.preventDefault();
        closeMobileMenu();
        targetSection.scrollIntoView({ behavior: "smooth", block: "start" });
        if (targetId === "#planner-section") {
          setTimeout(() => {
            destinationInput.focus({ preventScroll: true });
          }, 450);
        }
      }
    });
  });

  // ================= SAFE DOM HELPERS =================
  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) {
      el.className = className;
    }
    if (typeof text === "string") {
      el.textContent = text;
    }
    return el;
  }

  function formatINR(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return "₹0";
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(num);
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }

    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "");
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    document.body.appendChild(helper);
    helper.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(helper);
    return ok;
  }

  // ================= VALIDATION HELPERS =================
  function setFieldError(inputElement, errorId, message) {
    const errorEl = document.getElementById(errorId);
    if (errorEl) {
      errorEl.textContent = message;
    }
    if (inputElement) {
      inputElement.classList.toggle("invalid", Boolean(message));
    }
  }

  function getSelectedInterests() {
    return Array.from(interestCheckboxes)
      .filter((checkbox) => checkbox.checked)
      .map((checkbox) => checkbox.value);
  }

  function validateForm() {
    let isValid = true;

    const destination = destinationInput.value.trim();
    if (!destination) {
      setFieldError(destinationInput, "error-destination", "Please enter a destination.");
      isValid = false;
    } else if (destination.length < 2) {
      setFieldError(destinationInput, "error-destination", "Destination must be at least 2 characters.");
      isValid = false;
    } else {
      setFieldError(destinationInput, "error-destination", "");
    }

    const days = Number(daysInput.value);
    if (!daysInput.value || !Number.isInteger(days) || days < 1 || days > 30) {
      setFieldError(daysInput, "error-days", "Enter a whole number of days between 1 and 30.");
      isValid = false;
    } else {
      setFieldError(daysInput, "error-days", "");
    }

    const budget = Number(budgetInput.value);
    if (!budgetInput.value || Number.isNaN(budget) || budget < 1000) {
      setFieldError(budgetInput, "error-budget", "Please enter a budget of at least ₹1,000.");
      isValid = false;
    } else {
      setFieldError(budgetInput, "error-budget", "");
    }

    if (!travelTypeSelect.value) {
      setFieldError(travelTypeSelect, "error-travel-type", "Please select a travel type.");
      isValid = false;
    } else {
      setFieldError(travelTypeSelect, "error-travel-type", "");
    }

    const selectedInterests = getSelectedInterests();
    if (selectedInterests.length === 0) {
      setFieldError(null, "error-interests", "Select at least one travel interest.");
      isValid = false;
    } else {
      setFieldError(null, "error-interests", "");
    }

    return isValid;
  }

  destinationInput.addEventListener("input", () => setFieldError(destinationInput, "error-destination", ""));
  daysInput.addEventListener("input", () => setFieldError(daysInput, "error-days", ""));
  budgetInput.addEventListener("input", () => setFieldError(budgetInput, "error-budget", ""));
  travelTypeSelect.addEventListener("change", () => setFieldError(travelTypeSelect, "error-travel-type", ""));
  interestCheckboxes.forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      if (getSelectedInterests().length > 0) {
        setFieldError(null, "error-interests", "");
      }
    });
  });

  // ================= BACKEND API CALL (/api/plan) =================
  async function requestItineraryPlan(tripData) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);

    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(tripData),
        signal: controller.signal,
      });

      let payload = null;
      try {
        payload = await response.json();
      } catch {
        throw new Error("Received an invalid response format from the server.");
      }

      if (!response.ok || !payload?.success || !payload?.data) {
        throw new Error(payload?.error || "Could not generate your itinerary right now.");
      }

      return payload.data;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        throw new Error("Request timed out while generating your itinerary. Please try again.");
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // ================= PLAIN TEXT EXPORT FOR COPY BUTTON =================
  function buildPlainTextItinerary(tripData, plan) {
    const lines = [];
    lines.push(`${tripData.days}-Day ${tripData.destination} Itinerary (${tripData.travelType})`);
    lines.push(`Budget: ${formatINR(tripData.budgetINR)} | Interests: ${tripData.interests.join(", ")}`);
    lines.push("");

    if (plan.destinationIntroduction) {
      lines.push("Overview:");
      lines.push(plan.destinationIntroduction);
      lines.push("");
    }

    if (plan.costDisclaimer) {
      lines.push(`Note: ${plan.costDisclaimer}`);
      lines.push("");
    }

    const daysList = Array.isArray(plan.itinerary) ? plan.itinerary : [];
    daysList.forEach((dayItem, index) => {
      const dayNum = dayItem.day || index + 1;
      lines.push(`--- Day ${dayNum}${dayItem.theme ? `: ${dayItem.theme}` : ""} ---`);

      ["morning", "afternoon", "evening"].forEach((period) => {
        const slot = dayItem[period];
        if (!slot) return;
        const label = period.charAt(0).toUpperCase() + period.slice(1);
        const places = Array.isArray(slot.placesToVisit) && slot.placesToVisit.length
          ? ` | Places: ${slot.placesToVisit.join(", ")}`
          : "";
        const cost = slot.estimatedActivityCostINR ? ` | ${slot.estimatedActivityCostINR}` : "";
        lines.push(`${label}: ${slot.activity || ""}${places}${cost}`);
      });

      lines.push("");
    });

    if (plan.budgetBreakdownINR) {
      const b = plan.budgetBreakdownINR;
      lines.push("--- Estimated Budget Breakdown (INR) ---");
      lines.push(`Total Target Budget: ${formatINR(b.totalBudgetINR ?? tripData.budgetINR)}`);
      if (b.accommodationEstimateINR) lines.push(`Accommodation: ${b.accommodationEstimateINR}`);
      if (b.foodEstimateINR) lines.push(`Food: ${b.foodEstimateINR}`);
      if (b.transportEstimateINR) lines.push(`Transport: ${b.transportEstimateINR}`);
      if (b.activitiesEstimateINR) lines.push(`Activities: ${b.activitiesEstimateINR}`);
      if (b.budgetNotes) lines.push(`Notes: ${b.budgetNotes}`);
      lines.push("");
    }

    if (Array.isArray(plan.travelTips) && plan.travelTips.length > 0) {
      lines.push("--- Travel Tips ---");
      plan.travelTips.forEach((tip) => lines.push(`• ${tip}`));
    }

    return lines.join("\n").trim();
  }

  // ================= UI RENDERING (SAFE DOM) =================
  function setLoadingState(isLoading) {
    submitBtn.disabled = isLoading;

    if (loadingIntervalId) {
      clearInterval(loadingIntervalId);
      loadingIntervalId = null;
    }

    if (isLoading) {
      const steps = [
        "Analyzing routes, pacing, and local gems for your trip...",
        "Grouping nearby attractions into morning, afternoon, and evening slots...",
        "Balancing estimated INR costs across stay, food, transport, and activities...",
      ];
      let stepIndex = 0;
      if (loadingSubtext) loadingSubtext.textContent = steps[0];

      loadingIntervalId = setInterval(() => {
        stepIndex = (stepIndex + 1) % steps.length;
        if (loadingSubtext) loadingSubtext.textContent = steps[stepIndex];
      }, 2400);

      itineraryOutput.classList.add("hidden");
      loadingState.classList.remove("hidden");
      loadingState.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else {
      loadingState.classList.add("hidden");
    }
  }

  function renderErrorState(message) {
    itineraryOutput.innerHTML = "";
    itineraryOutput.className = "status-card error-banner";

    const title = createEl("h3", "error-title", "Unable to Generate Itinerary");
    const desc = createEl("p", "error-copy", message);

    const retryBtn = createEl("button", "btn btn-secondary btn-sm", "Try Again");
    retryBtn.type = "button";
    retryBtn.addEventListener("click", () => {
      itineraryOutput.classList.add("hidden");
      plannerForm.scrollIntoView({ behavior: "smooth", block: "start" });
      destinationInput.focus({ preventScroll: true });
    });

    const actions = createEl("div", "results-top-actions");
    actions.appendChild(retryBtn);

    itineraryOutput.append(title, desc, actions);
    itineraryOutput.classList.remove("hidden");
    itineraryOutput.scrollIntoView({ behavior: "smooth", block: "nearest" });
    showToast(message, true);
  }

  function createTimeSlotBlock(periodLabel, slotData) {
    const slotEl = createEl("div", "time-slot");

    const topRow = createEl("div", "time-slot-header");
    const badge = createEl("span", `slot-badge slot-${periodLabel.toLowerCase()}`, periodLabel);
    const costBadge = createEl(
      "span",
      "slot-cost",
      slotData?.estimatedActivityCostINR || "Estimate unavailable"
    );
    topRow.append(badge, costBadge);

    const activityDesc = createEl(
      "p",
      "slot-activity",
      slotData?.activity || "Flexible exploration time."
    );

    slotEl.append(topRow, activityDesc);

    if (Array.isArray(slotData?.placesToVisit) && slotData.placesToVisit.length > 0) {
      const placesWrap = createEl("div", "places-row");
      const placesLabel = createEl("span", "places-label", "Places to visit:");
      const chipsWrap = createEl("div", "places-chips");

      slotData.placesToVisit.forEach((place) => {
        chipsWrap.appendChild(createEl("span", "place-chip", place));
      });

      placesWrap.append(placesLabel, chipsWrap);
      slotEl.appendChild(placesWrap);
    }

    return slotEl;
  }

  function renderItineraryResults(tripData, plan) {
    itineraryOutput.innerHTML = "";
    itineraryOutput.className = "results-container";
    latestPlainTextItinerary = buildPlainTextItinerary(tripData, plan);

    const handleCopy = async (buttonEl) => {
      try {
        const copied = await copyToClipboard(latestPlainTextItinerary);
        if (!copied) throw new Error("Copy failed");
        const prevLabel = buttonEl.textContent;
        buttonEl.textContent = "Copied!";
        showToast("Itinerary copied to clipboard.");
        setTimeout(() => {
          buttonEl.textContent = prevLabel || "Copy Itinerary";
        }, 2000);
      } catch {
        showToast("Could not copy itinerary automatically.", true);
      }
    };

    const handleReset = () => {
      plannerForm.reset();
      itineraryOutput.classList.add("hidden");
      itineraryOutput.innerHTML = "";
      latestPlainTextItinerary = "";
      plannerForm.scrollIntoView({ behavior: "smooth", block: "start" });
      showToast("Form reset. Ready for a new destination!");
      setTimeout(() => {
        destinationInput.focus({ preventScroll: true });
      }, 450);
    };

    // 1. Top Toolbar
    const toolbar = createEl("div", "results-toolbar");
    const summaryPills = createEl("div", "results-meta");
    summaryPills.append(
      createEl("span", "meta-pill", `${tripData.days} ${tripData.days === 1 ? "Day" : "Days"}`),
      createEl("span", "meta-pill", `Budget: ${formatINR(tripData.budgetINR)}`),
      createEl("span", "meta-pill", tripData.travelType),
      ...tripData.interests.map((interest) => createEl("span", "meta-pill meta-pill-subtle", interest))
    );

    const actionButtons = createEl("div", "results-actions");
    const copyBtn = createEl("button", "btn btn-secondary btn-sm", "Copy Itinerary");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", () => handleCopy(copyBtn));

    const resetBtn = createEl("button", "btn btn-primary btn-sm", "Generate Another Trip");
    resetBtn.type = "button";
    resetBtn.addEventListener("click", handleReset);

    actionButtons.append(copyBtn, resetBtn);
    toolbar.append(summaryPills, actionButtons);

    // 2. Destination Heading & Introduction
    const introCard = createEl("div", "results-intro-card");
    const eyebrow = createEl("span", "section-eyebrow", "Your Custom AI Itinerary");
    const destHeading = createEl("h3", "results-destination-title", tripData.destination);
    const introText = createEl(
      "p",
      "results-intro-text",
      plan.destinationIntroduction || `Personalized ${tripData.days}-day plan for ${tripData.destination}.`
    );
    introCard.append(eyebrow, destHeading, introText);

    if (plan.costDisclaimer) {
      introCard.appendChild(createEl("p", "cost-disclaimer", plan.costDisclaimer));
    }

    // 3. Day-wise Itinerary Cards (with empty state fallback)
    const daysSection = createEl("div", "days-section");
    const daysHeading = createEl("h4", "results-block-heading", "Day-by-Day Schedule");
    const daysList = createEl("div", "days-list");

    const itineraryDays = Array.isArray(plan.itinerary) ? plan.itinerary : [];
    if (itineraryDays.length === 0) {
      daysList.appendChild(
        createEl("p", "empty-state-copy", "No day-by-day entries were returned for this trip. Try generating again.")
      );
    } else {
      itineraryDays.forEach((dayEntry, idx) => {
        const dayNumber = dayEntry.day || idx + 1;
        const dayCard = createEl("article", "day-card");

        const dayHeader = createEl("div", "day-card-header");
        const dayBadge = createEl("span", "day-badge", `Day ${dayNumber}`);
        const dayTheme = createEl("h5", "day-theme", dayEntry.theme || "Exploration & Local Highlights");
        dayHeader.append(dayBadge, dayTheme);

        const slotsGrid = createEl("div", "day-slots");
        slotsGrid.append(
          createTimeSlotBlock("Morning", dayEntry.morning),
          createTimeSlotBlock("Afternoon", dayEntry.afternoon),
          createTimeSlotBlock("Evening", dayEntry.evening)
        );

        dayCard.append(dayHeader, slotsGrid);
        daysList.appendChild(dayCard);
      });
    }

    daysSection.append(daysHeading, daysList);

    // 4. Budget Breakdown Card
    const budgetCard = createEl("div", "results-panel");
    const budgetHeading = createEl("h4", "results-block-heading", "Estimated Budget Breakdown (INR)");
    const breakdown = plan.budgetBreakdownINR || {};

    const budgetGrid = createEl("div", "budget-grid");
    const budgetItems = [
      { label: "Accommodation", value: breakdown.accommodationEstimateINR || "Estimate unavailable" },
      { label: "Food & Dining", value: breakdown.foodEstimateINR || "Estimate unavailable" },
      { label: "Local Transport", value: breakdown.transportEstimateINR || "Estimate unavailable" },
      { label: "Activities & Entry", value: breakdown.activitiesEstimateINR || "Estimate unavailable" },
    ];

    budgetItems.forEach((item) => {
      const tile = createEl("div", "budget-item");
      tile.append(
        createEl("span", "budget-item-label", item.label),
        createEl("strong", "budget-item-value", item.value)
      );
      budgetGrid.appendChild(tile);
    });

    budgetCard.append(budgetHeading, budgetGrid);

    if (breakdown.budgetNotes) {
      budgetCard.appendChild(createEl("p", "budget-notes", breakdown.budgetNotes));
    }

    // 5. Travel Tips Card (with empty state fallback)
    const tipsCard = createEl("div", "results-panel");
    const tipsHeading = createEl("h4", "results-block-heading", "Practical Travel Tips");
    const tipsList = createEl("ul", "tips-list");

    const tips = Array.isArray(plan.travelTips) ? plan.travelTips.filter(Boolean) : [];
    if (tips.length === 0) {
      tipsList.appendChild(
        createEl("li", "empty-state-copy", "No specific travel tips were returned. Check local transit and weather advisories before departure.")
      );
    } else {
      tips.forEach((tipText) => {
        const li = createEl("li", "tip-item");
        li.appendChild(createEl("span", "tip-bullet", "•"));
        li.appendChild(createEl("span", "tip-text", tipText));
        tipsList.appendChild(li);
      });
    }

    tipsCard.append(tipsHeading, tipsList);

    // 6. Bottom Action Bar
    const bottomActions = createEl("div", "results-bottom-actions");
    const bottomCopyBtn = createEl("button", "btn btn-secondary btn-lg", "Copy Itinerary");
    bottomCopyBtn.type = "button";
    bottomCopyBtn.addEventListener("click", () => handleCopy(bottomCopyBtn));

    const bottomResetBtn = createEl("button", "btn btn-primary btn-lg", "Generate Another Trip");
    bottomResetBtn.type = "button";
    bottomResetBtn.addEventListener("click", handleReset);

    bottomActions.append(bottomCopyBtn, bottomResetBtn);

    itineraryOutput.append(toolbar, introCard, daysSection, budgetCard, tipsCard, bottomActions);
    itineraryOutput.classList.remove("hidden");
    itineraryOutput.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ================= FORM SUBMISSION HANDLER =================
  plannerForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!validateForm()) {
      const firstInvalid = plannerForm.querySelector(".invalid");
      if (firstInvalid) {
        firstInvalid.focus();
      }
      showToast("Please fix the highlighted form fields.", true);
      return;
    }

    const tripData = {
      destination: destinationInput.value.trim(),
      days: Number(daysInput.value),
      budgetINR: Number(budgetInput.value),
      travelType: travelTypeSelect.value,
      interests: getSelectedInterests(),
      preferences: preferencesInput.value.trim(),
    };

    try {
      setLoadingState(true);
      const planData = await requestItineraryPlan(tripData);
      renderItineraryResults(tripData, planData);
      showToast(`Itinerary ready for ${tripData.destination}!`);
    } catch (error) {
      renderErrorState(
        error instanceof Error ? error.message : "Something went wrong while generating your trip."
      );
    } finally {
      setLoadingState(false);
    }
  });
});