/* 24/7 self-booking page — DOM wiring. All logic lives in booking.js.

   No network calls of any kind: the page builds text and hands it to the customer's
   own WhatsApp or email app. It cannot send, and cannot know whether the customer did. */
(function () {
  "use strict";

  var B = window.Booking;
  var $ = function (id) { return document.getElementById(id); };

  var REQ_FIELDS = ["service", "appliance", "problem", "date", "window", "name", "phone",
    "addressLine", "area", "city", "postcode", "mapLink", "notes"];
  var ERR_FIELDS = ["service", "problem", "date", "window", "name", "phone", "addressLine", "city", "mapLink", "channel"];

  /* ---------------- the firm, read from the link ---------------- */

  var firm = null;
  var firmError = null;

  function hashFirm() {
    var h = String(location.hash || "").replace(/^#/, "");
    if (!h) return null;
    var parts = h.split("&");
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split("=");
      if (kv[0] === "f") return kv.slice(1).join("=");
    }
    return null;
  }

  function loadFirm() {
    var raw = hashFirm();
    if (!raw) {
      firm = { name: "", country: "IN", whatsapp: "", email: "", services: B.DEFAULT_SERVICES.slice(), hours: "", note: "" };
      firmError = "not-set-up";
      return;
    }
    var res = B.decodeFirm(raw);
    if (!res.ok) {
      firm = { name: "", country: "IN", whatsapp: "", email: "", services: B.DEFAULT_SERVICES.slice(), hours: "", note: "" };
      firmError = res.error;
      return;
    }
    firm = res.firm;
    firmError = null;
  }

  function paintFirm() {
    var head = $("firm-head");
    var title = $("page-title");
    if (firm.name) {
      title.textContent = "Ask " + firm.name + " for a service visit";
      document.title = "Request a visit from " + firm.name + " · Open MSME self-booking page";
    }
    var hoursPill = $("hours-pill");
    if (firm.hours) { hoursPill.textContent = firm.hours; hoursPill.hidden = false; }

    var bits = [];
    if (firm.note) bits.push(esc(firm.note));
    if (firmError === "not-set-up") {
      bits.push("<strong>This page has not been set up by a business yet.</strong> It can show you what a request looks like, but it has nowhere to send one. If this is your business, open <em>Are you the business?</em> at the bottom of the page.");
    } else if (firmError) {
      bits.push("<strong>" + esc(firmError) + "</strong>");
    }
    if (bits.length) { head.innerHTML = bits.join("<br>"); head.hidden = false; }

    // Channel hints name the real destination, so nobody wonders where it went.
    var wa = B.normalisePhone(firm.whatsapp, B.countryOf(firm));
    $("ch-whatsapp-hint").textContent = wa.ok
      ? "Opens WhatsApp to " + wa.pretty + " with the message already typed. You press send."
      : "Not available — this page has no WhatsApp number set up.";
    $("ch-email-hint").textContent = B.looksLikeEmail(firm.email)
      ? "Opens your email app, addressed to " + firm.email + ", with the message already written. You press send."
      : "Not available — this page has no booking email address set up.";
    $("ch-whatsapp").disabled = !wa.ok;
    $("ch-email").disabled = !B.looksLikeEmail(firm.email);
    if (!wa.ok && B.looksLikeEmail(firm.email)) $("ch-email").checked = true;

    var c = B.COUNTRIES[B.countryOf(firm)];
    $("phone-example").textContent = "Example: " + c.example + ".";
    $("phone").placeholder = c.example;
  }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* ---------------- selects: every option gets an explicit value ---------------- */

  function fillSelects() {
    var sel = $("service");
    var services = B.servicesOf(firm);
    for (var i = 0; i < services.length; i++) {
      var o = document.createElement("option");
      o.value = services[i];          // explicit: an option with no value submits its label
      o.textContent = services[i];
      sel.appendChild(o);
    }
    var w = $("window");
    for (var j = 0; j < B.TIME_WINDOWS.length; j++) {
      var ow = document.createElement("option");
      ow.value = B.TIME_WINDOWS[j].value;
      ow.textContent = B.TIME_WINDOWS[j].label;
      w.appendChild(ow);
    }
  }

  function datePicker() {
    var now = new Date();
    var d = $("date");
    d.min = B.dayKey(now);
    var max = new Date(now.getFullYear(), now.getMonth(), now.getDate() + B.MAX_DAYS_AHEAD);
    d.max = B.dayKey(max);
  }

  /* ---------------- photos: shown back to the customer, never uploaded ---------------- */

  var shotUrls = [];

  function clearShots() {
    for (var i = 0; i < shotUrls.length; i++) URL.revokeObjectURL(shotUrls[i]);
    shotUrls = [];
    $("shots").textContent = "";
  }

  function showShots() {
    clearShots();
    var files = $("photos").files || [];
    var box = $("shots");
    for (var i = 0; i < files.length; i++) {
      var url = URL.createObjectURL(files[i]);
      shotUrls.push(url);
      var fig = document.createElement("figure");
      var img = document.createElement("img");
      img.src = url;
      img.alt = "Photo you chose: " + files[i].name + " (on your device only)";
      var cap = document.createElement("figcaption");
      cap.textContent = files[i].name;
      fig.appendChild(img);
      fig.appendChild(cap);
      box.appendChild(fig);
    }
  }

  /* ---------------- gather, validate, preview ---------------- */

  function isWhatsapp() {
    var ch = document.querySelector('input[name="channel"]:checked');
    return !ch || ch.value === "whatsapp";
  }

  function gather() {
    var req = {};
    for (var i = 0; i < REQ_FIELDS.length; i++) req[REQ_FIELDS[i]] = $(REQ_FIELDS[i]).value;
    var ch = document.querySelector('input[name="channel"]:checked');
    req.channel = ch ? ch.value : "";
    req.photoCount = ($("photos").files || []).length;
    return req;
  }

  function clearErrors() {
    $("summary").textContent = "";
    for (var i = 0; i < ERR_FIELDS.length; i++) {
      var f = ERR_FIELDS[i];
      $(f + "-err").textContent = "";
      var input = f === "channel" ? null : $(f);
      if (input) input.removeAttribute("aria-invalid");
    }
  }

  function showErrors(errors) {
    clearErrors();
    var items = "";
    for (var i = 0; i < errors.length; i++) {
      var e = errors[i];
      var box = $(e.field + "-err");
      if (box) box.textContent = e.message;
      var input = e.field === "channel" ? $("ch-whatsapp") : $(e.field);
      if (input && input.setAttribute && e.field !== "channel") input.setAttribute("aria-invalid", "true");
      items += '<li><button type="button" class="linky" data-f="' + (e.field === "channel" ? "ch-whatsapp" : e.field) + '">' + esc(e.message) + "</button></li>";
    }
    $("summary").innerHTML = "<h3>" + (errors.length === 1 ? "One thing to fix" : errors.length + " things to fix")
      + " before your message can be built</h3><ul>" + items + "</ul>";
    var first = errors[0].field === "channel" ? $("ch-whatsapp") : $(errors[0].field);
    if (first && first.focus) first.focus();
  }

  function prepared(isWa) {
    $("sentmark").checked = false;
    setStatus("prepared", "Prepared — not sent",
      "Nothing has been sent yet. " + (isWa === false ? "Opening your email app" : "Opening WhatsApp")
      + " puts this text in a new message; you still have to press send, and attach any photos, yourself.");
    $("copied").textContent = "";
  }

  function hidePreview() {
    $("preview-body").hidden = true;
    $("preview-lede").hidden = false;
    prepared(isWhatsapp());
  }

  function setStatus(kind, label, note) {
    var s = $("status");
    s.className = "status " + kind;
    s.textContent = label;
    $("statusnote").textContent = note;
  }

  function showPreview(result) {
    clearErrors();
    var wa = result.message.channel === "whatsapp";
    $("msg").textContent = result.message.body;
    var send = $("send");
    send.href = result.href;
    send.textContent = wa ? "Open WhatsApp" : "Open my email app";
    $("preview-lede").hidden = true;
    $("preview-body").hidden = false;
    prepared(wa);
    $("preview").scrollIntoView({ block: "nearest" });
  }

  function onSubmit(ev) {
    ev.preventDefault();
    var result = B.prepare(gather(), new Date(), firm);
    if (!result.ok) { hidePreview(); showErrors(result.errors); return; }
    showPreview(result);
  }

  /* ---------------- copying ---------------- */

  function copyText(text, target) {
    function done(okMsg) { $(target).textContent = okMsg; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done("Copied."); }, function () { fallback(); });
      return;
    }
    fallback();
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "readonly");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      done(ok ? "Copied." : "Could not copy — select the text and copy it by hand.");
    }
  }

  /* ---------------- the firm's own setup form ---------------- */

  function firmFromForm() {
    return {
      name: $("firmName").value,
      country: $("firmCountry").value,
      whatsapp: $("firmWhatsapp").value,
      email: $("firmEmail").value,
      services: String($("firmServices").value || "").split("\n").map(function (s) { return s.trim(); }).filter(Boolean),
      hours: $("firmHours").value,
      note: $("firmNote").value
    };
  }

  var FIRM_ERR_FIELDS = ["firmName", "firmCountry", "firmWhatsapp", "firmEmail", "firmServices"];

  function showFirmErrors(errors) {
    for (var i = 0; i < FIRM_ERR_FIELDS.length; i++) {
      $(FIRM_ERR_FIELDS[i] + "-err").textContent = "";
      $(FIRM_ERR_FIELDS[i]).removeAttribute("aria-invalid");
    }
    if (!errors.length) { $("firm-summary").textContent = ""; return; }
    var items = "";
    for (var j = 0; j < errors.length; j++) {
      var e = errors[j];
      if ($(e.field + "-err")) $(e.field + "-err").textContent = e.message;
      if ($(e.field)) $(e.field).setAttribute("aria-invalid", "true");
      items += "<li>" + esc(e.message) + "</li>";
    }
    $("firm-summary").innerHTML = "<h3>Fix this before the link is made</h3><ul>" + items + "</ul>";
    if ($(errors[0].field)) $(errors[0].field).focus();
  }

  function onMakeLink(ev) {
    ev.preventDefault();
    var f = firmFromForm();
    var v = B.validateFirm(f);
    showFirmErrors(v.errors);
    if (!v.ok) { $("madelink").hidden = true; return; }
    var url = location.href.split("#")[0] + "#f=" + B.encodeFirm(f);
    $("linkout").textContent = url;
    $("openlink").href = url;
    $("madelink").hidden = false;
    $("linkcopied").textContent = "";
  }

  function loadCurrentIntoFirmForm() {
    $("firmName").value = firm.name || "";
    $("firmCountry").value = B.countryOf(firm);
    $("firmWhatsapp").value = firm.whatsapp || "";
    $("firmEmail").value = firm.email || "";
    $("firmServices").value = B.servicesOf(firm).join("\n");
    $("firmHours").value = firm.hours || "";
    $("firmNote").value = firm.note || "";
  }

  /* ---------------- wiring ---------------- */

  loadFirm();
  fillSelects();
  paintFirm();
  datePicker();
  loadCurrentIntoFirmForm();
  if (firmError === "not-set-up") $("setup").open = true;

  $("form").addEventListener("submit", onSubmit);

  // Any edit after a preview makes the shown text stale, so the preview goes away
  // rather than letting someone send a message that no longer matches the form.
  $("form").addEventListener("input", function () { if (!$("preview-body").hidden) hidePreview(); });
  $("form").addEventListener("change", function (ev) {
    if (ev.target && ev.target.id === "photos") showShots();
    if (!$("preview-body").hidden) hidePreview();
  });

  $("reset").addEventListener("click", function () {
    $("form").reset();
    clearShots();
    clearErrors();
    hidePreview();
    $("service").focus();
  });

  $("send").addEventListener("click", function () {
    // The app opens with the text; whether it is sent is between the customer and the app.
    var isWa = isWhatsapp();
    setStatus("opened", "Opened in your app — still not sent",
      (isWa ? "WhatsApp" : "Your email app") + " should now hold this message. It is sent only when you press send there, and this page has no way to tell whether you did. Attach your photos before sending.");
  });

  $("sentmark").addEventListener("change", function () {
    if (this.checked) {
      setStatus("marked", "You marked it sent",
        "Your own note, kept in this tab only. The firm has not been told anything by this page — wait for their reply, and call them if you do not hear back.");
    } else {
      prepared(isWhatsapp());
    }
  });

  $("summary").addEventListener("click", function (ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest("[data-f]") : null;
    if (b && $(b.getAttribute("data-f"))) $(b.getAttribute("data-f")).focus();
  });

  $("copy").addEventListener("click", function () { copyText($("msg").textContent, "copied"); });
  $("firm-form").addEventListener("submit", onMakeLink);
  $("loadcurrent").addEventListener("click", loadCurrentIntoFirmForm);
  $("copylink").addEventListener("click", function () { copyText($("linkout").textContent, "linkcopied"); });
  // The firm's details ride in the hash, so a new hash is a different firm's page.
  window.addEventListener("hashchange", function () { location.reload(); });
  window.addEventListener("beforeunload", clearShots);
})();
