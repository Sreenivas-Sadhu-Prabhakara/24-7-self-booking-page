/* 24/7 self-booking page — pure request logic. No DOM, no storage, no network.

   This page CANNOT reserve a slot. There is no server and no shared state, so two
   customers can pick the same time and neither is booked. Everything here composes a
   REQUEST the customer sends from their own WhatsApp or email; the firm confirms.
   The wording in this file is part of that promise — do not soften it to "booked".

   Runs as a browser global (window.Booking) and as a CommonJS module, so the same
   code is exercised by `node --test`. */
(function (root) {
  "use strict";

  var SCHEMA = "booking-request-v1";
  var MAX_DAYS_AHEAD = 90;
  var MIN_PROBLEM_CHARS = 10;

  /* Default service list. A firm replaces this in setup; nothing here is a claim
     about what any particular firm offers. */
  var DEFAULT_SERVICES = [
    "AC service or repair",
    "Refrigerator repair",
    "Washing machine repair",
    "Water purifier / RO service",
    "Electrical work",
    "Plumbing",
    "Carpentry",
    "Pest control",
    "Deep cleaning",
    "Something else (described below)"
  ];

  /* Time preferences, not slots: the firm picks the actual hour when it replies. */
  var TIME_WINDOWS = [
    { value: "morning", label: "Morning (8 am to 12 noon)", start: 8, end: 12 },
    { value: "midday", label: "Midday (12 noon to 4 pm)", start: 12, end: 16 },
    { value: "evening", label: "Evening (4 pm to 8 pm)", start: 16, end: 20 }
  ];

  var COUNTRIES = {
    IN: { cc: "91", name: "India", nsn: 10, firstDigits: "6789", example: "98765 43210" },
    PH: { cc: "63", name: "Philippines", nsn: 10, firstDigits: "9", example: "0917 123 4567" }
  };

  var CHANNELS = ["whatsapp", "email"];

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  function str(v) { return v == null ? "" : String(v); }
  function trim(v) { return str(v).trim(); }
  function digitsOnly(v) { return str(v).replace(/[^0-9]/g, ""); }

  /* ---------------- phone numbers ---------------- */

  /* Accepts the shapes people actually type: 98765 43210, +91 98765 43210,
     098765-43210, 0091 98765 43210, 0917 123 4567, +63 917 123 4567.
     Returns one canonical E.164 so the firm never gets two spellings of one number. */
  function normalisePhone(raw, country) {
    var c = COUNTRIES[country] || COUNTRIES.IN;
    var typed = trim(raw);
    var res = { ok: false, reason: "empty", nsn: "", e164: "", pretty: "", country: c === COUNTRIES.PH ? "PH" : country || "IN" };
    if (typed === "") return res;
    var d = digitsOnly(typed);
    if (d === "") { res.reason = "no-digits"; return res; }
    function stripTrunk() { while (d.length > c.nsn && d.charAt(0) === "0") d = d.slice(1); }
    if (d.indexOf("00") === 0) d = d.slice(2);                                  // 00 = international access
    stripTrunk();                                                               // 0 98765 43210, 091 98765 43210
    if (d.length > c.nsn && d.indexOf(c.cc) === 0) d = d.slice(c.cc.length);    // country code
    stripTrunk();                                                               // +91 0 98765 43210
    res.nsn = d;
    if (d.length < c.nsn) { res.reason = "too-short"; return res; }
    if (d.length > c.nsn) { res.reason = "too-long"; return res; }
    if (c.firstDigits.indexOf(d.charAt(0)) < 0) { res.reason = "bad-start"; return res; }
    res.ok = true;
    res.reason = "";
    res.e164 = "+" + c.cc + d;
    res.pretty = prettyPhone(d, c);
    return res;
  }

  function prettyPhone(nsn, c) {
    if (c.cc === "63") return "+63 " + nsn.slice(0, 3) + " " + nsn.slice(3, 6) + " " + nsn.slice(6);
    return "+" + c.cc + " " + nsn.slice(0, 5) + " " + nsn.slice(5);
  }

  function phoneProblem(res, country) {
    var c = COUNTRIES[country] || COUNTRIES.IN;
    var tail = " Example: " + c.example + ".";
    if (res.reason === "no-digits") return "That has no digits in it. Enter your mobile number." + tail;
    if (res.reason === "too-short") return "That number is too short — a " + c.name + " mobile number has " + c.nsn + " digits." + tail;
    if (res.reason === "too-long") return "That number has too many digits — a " + c.name + " mobile number has " + c.nsn + " digits." + tail;
    if (res.reason === "bad-start") return "A " + c.name + " mobile number does not start with " + res.nsn.charAt(0) + "." + tail;
    return "Enter a mobile number we can call to confirm." + tail;
  }

  /* ---------------- dates and time windows ---------------- */

  function windowByValue(v) {
    for (var i = 0; i < TIME_WINDOWS.length; i++) if (TIME_WINDOWS[i].value === v) return TIME_WINDOWS[i];
    return null;
  }

  /* Strict YYYY-MM-DD to a LOCAL midnight Date. A visit day is a local calendar day;
     a UTC-based parse shifts it a day for IST and PHT. Rejects 2026-02-31. */
  function parseDay(s) {
    var t = trim(s);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
    var p = t.split("-");
    var y = +p[0], m = +p[1], d = +p[2];
    var out = new Date(y, m - 1, d);
    if (out.getFullYear() !== y || out.getMonth() !== m - 1 || out.getDate() !== d) return null;
    return out;
  }

  function dayKey(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
  }

  function dayLabel(s) {
    var d = parseDay(s);
    if (!d) return trim(s);
    return WEEKDAYS[d.getDay()] + ", " + d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  }

  /* End of the requested window, as a local timestamp. Used so a morning request
     stays valid until noon rather than expiring at midnight. */
  function windowEnd(day, win) {
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), win.end, 0, 0, 0).getTime();
  }

  function daysBetween(fromDay, toDay) {
    var a = new Date(fromDay.getFullYear(), fromDay.getMonth(), fromDay.getDate()).getTime();
    var b = new Date(toDay.getFullYear(), toDay.getMonth(), toDay.getDate()).getTime();
    return Math.round((b - a) / 86400000);
  }

  function slotLabel(req) {
    var win = windowByValue(req && req.window);
    var day = dayLabel(req && req.date);
    if (!day && !win) return "";
    if (!win) return day;
    if (!day) return win.label;
    return day + " - " + win.label;
  }

  /* ---------------- links ---------------- */

  function looksLikeUrl(v) {
    return /^https?:\/\/[^\s]+\.[^\s]+$/i.test(trim(v));
  }

  function looksLikeEmail(v) {
    return /^[^\s@,;:<>()[\]\\"]+@[^\s@,;:<>()[\]\\"]+\.[A-Za-z]{2,}$/.test(trim(v));
  }

  /* ---------------- request validation ---------------- */

  function servicesOf(firm) {
    var list = firm && firm.services;
    return (list && list.length) ? list : DEFAULT_SERVICES;
  }

  function countryOf(firm) {
    var c = firm && firm.country;
    return COUNTRIES[c] ? c : "IN";
  }

  /* Returns every problem at once, each naming the field and what to do about it.
     An incomplete request must never compose a message with blank fields: an
     unactionable lead is the problem this tool exists to fix. */
  function validate(req, now, firm) {
    req = req || {};
    var at = (now instanceof Date) ? now : new Date(now || Date.now());
    var errors = [];
    function bad(field, message) { errors.push({ field: field, message: message }); }

    var service = trim(req.service);
    var list = servicesOf(firm);
    if (!service) bad("service", "Choose the service you need.");
    else if (list.indexOf(service) < 0) bad("service", "“" + service + "” is not a service this page offers. Pick one from the list.");

    var problem = trim(req.problem);
    if (!problem) bad("problem", "Describe the problem - what is wrong, and since when.");
    else if (problem.length < MIN_PROBLEM_CHARS) bad("problem", "Add a little more detail (at least " + MIN_PROBLEM_CHARS + " characters) so the right technician and parts are sent.");

    var name = trim(req.name);
    if (!name) bad("name", "Enter the name the technician should ask for.");
    else if (name.length < 2) bad("name", "Enter a full name.");

    var phone = normalisePhone(req.phone, countryOf(firm));
    if (!trim(req.phone)) bad("phone", "Enter a mobile number we can call to confirm.");
    else if (!phone.ok) bad("phone", phoneProblem(phone, countryOf(firm)));

    var mapLink = trim(req.mapLink);
    if (!trim(req.addressLine)) {
      bad("addressLine", mapLink
        ? "A map link on its own is not enough - a technician needs a written address too. Enter the house or building number and street."
        : "Enter the house or building number and street.");
    }
    if (!trim(req.city)) bad("city", "Enter the city or town.");
    if (mapLink && !looksLikeUrl(mapLink)) bad("mapLink", "That does not look like a link. Paste the whole link your map app copied, or leave it blank.");

    var day = parseDay(req.date);
    var win = windowByValue(trim(req.window));
    if (!trim(req.date)) bad("date", "Pick the day you would like a visit.");
    else if (!day) bad("date", "“" + trim(req.date) + "” is not a real date.");
    if (!trim(req.window)) bad("window", "Pick a time of day that suits you.");
    else if (!win) bad("window", "“" + trim(req.window) + "” is not a time of day this page offers. Pick one from the list.");
    if (day) {
      // A day gone, or too far ahead, is wrong whatever time of day was picked; only
      // "today, but that window has closed" needs the window to decide.
      var away = daysBetween(at, day);
      if (away < 0) bad("date", "That day has already gone past. Pick a day still to come.");
      else if (away > MAX_DAYS_AHEAD) bad("date", "Pick a day within the next " + MAX_DAYS_AHEAD + " days.");
      else if (win && windowEnd(day, win) <= at.getTime()) bad("date", "That time has already gone past. Pick a later time of day, or another day.");
    }

    var channel = trim(req.channel);
    if (CHANNELS.indexOf(channel) < 0) {
      bad("channel", "Choose whether to send this request by WhatsApp or by email.");
    } else if (channel === "whatsapp" && !(firm && normalisePhone(firm.whatsapp, countryOf(firm)).ok)) {
      bad("channel", "This page has no working WhatsApp number set up, so it cannot prepare a WhatsApp message. Send by email, or ask the firm for a corrected booking link.");
    } else if (channel === "email" && !(firm && looksLikeEmail(firm.email))) {
      bad("channel", "This page has no working email address set up, so it cannot prepare an email. Send by WhatsApp, or ask the firm for a corrected booking link.");
    }

    return { ok: errors.length === 0, errors: errors, phone: phone, slot: slotLabel(req) };
  }

  function errorFor(result, field) {
    for (var i = 0; i < result.errors.length; i++) if (result.errors[i].field === field) return result.errors[i].message;
    return null;
  }

  /* ---------------- message composition ---------------- */

  function line(label, value) { return value ? label + ": " + value + "\n" : ""; }

  /* The message the CUSTOMER will send from their own account. The page never sends
     it, so the last line has the customer state, in their own words, that nothing is
     held until the firm replies. */
  function composeMessage(req, firm, now) {
    req = req || {};
    var channel = trim(req.channel) === "email" ? "email" : "whatsapp";
    var phone = normalisePhone(req.phone, countryOf(firm));
    var photos = Math.max(0, Math.floor(Number(req.photoCount) || 0));
    var firmName = trim(firm && firm.name);

    var body = "SERVICE REQUEST - not yet confirmed\n\n";
    body += line("Service", trim(req.service));
    body += line("Appliance / equipment", trim(req.appliance));
    body += line("Problem", trim(req.problem));
    body += line("Preferred visit", slotLabel(req));
    body += "\n";
    body += line("Name", trim(req.name));
    body += line("Phone", phone.ok ? phone.e164 : trim(req.phone));
    body += line("Address", trim(req.addressLine));
    body += line("Area / landmark", trim(req.area));
    body += line("City", trim(req.city));
    body += line("Postcode", trim(req.postcode));
    body += line("Map link", trim(req.mapLink));
    if (photos > 0) {
      body += "Photos: " + photos + " - I will attach "
        + (photos === 1 ? "it" : "them")
        + (channel === "email" ? " to this email." : " in this chat.") + "\n";
    }
    body += line("Other notes", trim(req.notes));
    body += "\nSent from " + (firmName ? firmName + "'s" : "the") + " self-booking page";
    if (now instanceof Date) body += " on " + dayLabel(dayKey(now));
    body += ". Please reply to confirm a time - I understand no slot is held until you do.";

    var subject = "Service request"
      + (trim(req.service) ? " - " + trim(req.service) : "")
      + (slotLabel(req) ? " - " + slotLabel(req) : "");

    return { channel: channel, subject: subject, body: body };
  }

  function waHref(firm, body) {
    var phone = normalisePhone(firm && firm.whatsapp, countryOf(firm));
    if (!phone.ok) return null;
    return "https://wa.me/" + phone.e164.replace("+", "") + "?text=" + encodeURIComponent(str(body));
  }

  function mailtoHref(firm, msg) {
    var to = trim(firm && firm.email);
    if (!looksLikeEmail(to)) return null;
    return "mailto:" + to + "?subject=" + encodeURIComponent(str(msg.subject)) + "&body=" + encodeURIComponent(str(msg.body));
  }

  /* One call so the UI can never build a link for an invalid request. */
  function prepare(req, now, firm) {
    var v = validate(req, now, firm);
    if (!v.ok) return { ok: false, errors: v.errors, message: null, href: null };
    var msg = composeMessage(req, firm, (now instanceof Date) ? now : new Date(now || Date.now()));
    var href = msg.channel === "email" ? mailtoHref(firm, msg) : waHref(firm, msg.body);
    if (!href) {
      return { ok: false, errors: [{ field: "channel", message: "This page cannot prepare that kind of message - the firm's contact details are missing or malformed." }], message: msg, href: null };
    }
    return { ok: true, errors: [], message: msg, href: href, status: "prepared" };
  }

  /* ---------------- firm setup, carried in the link ---------------- */

  function validateFirm(firm) {
    firm = firm || {};
    var errors = [];
    function bad(field, message) { errors.push({ field: field, message: message }); }
    if (!trim(firm.name)) bad("firmName", "Enter the business name customers will see.");
    if (!COUNTRIES[trim(firm.country)]) bad("firmCountry", "Choose India or the Philippines, so phone numbers are checked correctly.");
    var wa = trim(firm.whatsapp), em = trim(firm.email);
    if (!wa && !em) bad("firmWhatsapp", "Enter a WhatsApp number, an email address, or both - a customer has to be able to send the request somewhere.");
    if (wa && !normalisePhone(wa, COUNTRIES[trim(firm.country)] ? trim(firm.country) : "IN").ok) bad("firmWhatsapp", "That WhatsApp number is not a valid mobile number for the country you chose.");
    if (em && !looksLikeEmail(em)) bad("firmEmail", "That is not a valid email address.");
    if (!firm.services || !firm.services.length) bad("firmServices", "List at least one service, one per line.");
    return { ok: errors.length === 0, errors: errors };
  }

  function b64urlEncode(s) {
    var bin = encodeURIComponent(s).replace(/%([0-9A-F]{2})/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function b64urlDecode(s) {
    var t = str(s).replace(/-/g, "+").replace(/_/g, "/");
    while (t.length % 4) t += "=";
    var bin = atob(t), out = "";
    for (var i = 0; i < bin.length; i++) {
      var h = bin.charCodeAt(i).toString(16);
      out += "%" + (h.length < 2 ? "0" + h : h);
    }
    return decodeURIComponent(out);
  }

  function encodeFirm(firm) {
    return b64urlEncode(JSON.stringify({
      v: SCHEMA,
      name: trim(firm.name),
      country: trim(firm.country),
      whatsapp: normalisePhone(firm.whatsapp, countryOf(firm)).e164 || trim(firm.whatsapp),
      email: trim(firm.email),
      services: (firm.services || []).map(trim).filter(Boolean),
      hours: trim(firm.hours),
      note: trim(firm.note)
    }));
  }

  /* A damaged or truncated link must say so. Silently falling back to an
     unconfigured page looks like success and loses the lead. */
  function decodeFirm(s) {
    if (!trim(s)) return { ok: false, error: "empty" };
    var json;
    try { json = b64urlDecode(s); } catch (e) { return { ok: false, error: "This booking link is damaged - the business details in it could not be read. Ask the firm for the link again." }; }
    var obj;
    try { obj = JSON.parse(json); } catch (e2) { return { ok: false, error: "This booking link is damaged - the business details in it could not be read. Ask the firm for the link again." }; }
    if (!obj || typeof obj !== "object" || obj.v !== SCHEMA) {
      return { ok: false, error: "This booking link was made by a different version of this page and cannot be read. Ask the firm for the link again." };
    }
    var firm = {
      name: trim(obj.name),
      country: COUNTRIES[trim(obj.country)] ? trim(obj.country) : "IN",
      whatsapp: trim(obj.whatsapp),
      email: trim(obj.email),
      services: Array.isArray(obj.services) ? obj.services.map(trim).filter(Boolean) : [],
      hours: trim(obj.hours),
      note: trim(obj.note)
    };
    var v = validateFirm(firm);
    if (!v.ok) return { ok: false, error: "This booking link is incomplete: " + v.errors[0].message, firm: firm };
    return { ok: true, firm: firm };
  }

  var api = {
    SCHEMA: SCHEMA, MAX_DAYS_AHEAD: MAX_DAYS_AHEAD, MIN_PROBLEM_CHARS: MIN_PROBLEM_CHARS,
    DEFAULT_SERVICES: DEFAULT_SERVICES, TIME_WINDOWS: TIME_WINDOWS, COUNTRIES: COUNTRIES, CHANNELS: CHANNELS,
    normalisePhone: normalisePhone, phoneProblem: phoneProblem, looksLikeUrl: looksLikeUrl, looksLikeEmail: looksLikeEmail,
    parseDay: parseDay, dayKey: dayKey, dayLabel: dayLabel, windowByValue: windowByValue, slotLabel: slotLabel,
    servicesOf: servicesOf, countryOf: countryOf,
    validate: validate, errorFor: errorFor, composeMessage: composeMessage,
    waHref: waHref, mailtoHref: mailtoHref, prepare: prepare,
    validateFirm: validateFirm, encodeFirm: encodeFirm, decodeFirm: decodeFirm
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Booking = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
