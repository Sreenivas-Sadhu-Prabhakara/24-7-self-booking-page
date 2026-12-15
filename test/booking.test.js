"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../assets/booking.js");

/* A fixed "now": Tue 15 Dec 2026, 10:00 local. */
const NOW = new Date(2026, 11, 15, 10, 0, 0);

const FIRM_IN = {
  name: "Cool Breeze Services",
  country: "IN",
  whatsapp: "+91 98765 43210",
  email: "bookings@coolbreeze.example",
  services: B.DEFAULT_SERVICES,
  hours: "Mon-Sat 9 am to 7 pm",
  note: ""
};

function goodRequest(over) {
  return Object.assign({
    service: "AC service or repair",
    appliance: "Voltas 1.5T split, 2019",
    problem: "Not cooling since Friday, outdoor unit is noisy",
    date: "2026-12-17",
    window: "morning",
    name: "Asha Ramesh",
    phone: "98765 43211",
    addressLine: "12 MG Road, above the bank",
    area: "Jayanagar 4th Block",
    city: "Bengaluru",
    postcode: "560041",
    mapLink: "",
    notes: "",
    photoCount: 0,
    channel: "whatsapp"
  }, over || {});
}

const fields = (r) => r.errors.map((e) => e.field).sort();

/* ---------------- a complete request ---------------- */

test("a complete request validates and prepares a link", () => {
  const r = B.prepare(goodRequest(), NOW, FIRM_IN);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.ok(r.href.startsWith("https://wa.me/919876543210?text="));
  assert.equal(r.status, "prepared");
});

/* ---------------- missing required fields ---------------- */

test("a missing required field is named, not silently accepted", () => {
  const r = B.validate(goodRequest({ name: "   " }), NOW, FIRM_IN);
  assert.equal(r.ok, false);
  assert.deepEqual(fields(r), ["name"]);
  assert.match(B.errorFor(r, "name"), /name/i);
});

test("an empty request reports every missing field at once", () => {
  const r = B.validate({}, NOW, FIRM_IN);
  assert.equal(r.ok, false);
  assert.deepEqual(fields(r), ["addressLine", "channel", "city", "date", "name", "phone", "problem", "service", "window"]);
});

test("an invalid request never yields a link", () => {
  const r = B.prepare(goodRequest({ problem: "" }), NOW, FIRM_IN);
  assert.equal(r.ok, false);
  assert.equal(r.href, null);
  assert.equal(r.message, null);
});

test("a one-word problem description is refused with the length it needs", () => {
  const r = B.validate(goodRequest({ problem: "broken" }), NOW, FIRM_IN);
  assert.deepEqual(fields(r), ["problem"]);
  assert.match(B.errorFor(r, "problem"), /at least 10 characters/);
});

/* ---------------- trap 12: option values are never trusted ---------------- */

test("a service outside the firm's list is rejected, not passed through", () => {
  // An <option> without value="" submits its own label text; the submitted value is
  // checked against the list rather than trusted.
  const r = B.validate(goodRequest({ service: "— choose a service —" }), NOW, FIRM_IN);
  assert.deepEqual(fields(r), ["service"]);
  assert.match(B.errorFor(r, "service"), /not a service this page offers/);
});

test("a time window outside the published list is rejected", () => {
  const r = B.validate(goodRequest({ window: "Morning (8 am to 12 noon)" }), NOW, FIRM_IN);
  assert.deepEqual(fields(r), ["window"]);
  assert.match(B.errorFor(r, "window"), /not a time of day this page offers/);
});

test("a firm that lists its own services rejects a default-list service", () => {
  const firm = Object.assign({}, FIRM_IN, { services: ["Chimney cleaning", "Geyser repair"] });
  assert.equal(B.validate(goodRequest({ service: "Plumbing" }), NOW, firm).ok, false);
  assert.equal(B.validate(goodRequest({ service: "Geyser repair" }), NOW, firm).ok, true);
});

/* ---------------- phone numbers ---------------- */

test("one Indian mobile written six ways gives one E.164 number", () => {
  const want = "+919876543210";
  for (const typed of [
    "9876543210", "98765 43210", "98765-43210", "+91 98765 43210",
    "091 98765 43210", "0091-98765-43210", " +919876543210 "
  ]) {
    assert.equal(B.normalisePhone(typed, "IN").e164, want, "failed on " + typed);
  }
});

test("one Philippine mobile written five ways gives one E.164 number", () => {
  const want = "+639171234567";
  for (const typed of [
    "9171234567", "0917 123 4567", "+63 917 123 4567", "63 917 123 4567", "00639171234567"
  ]) {
    assert.equal(B.normalisePhone(typed, "PH").e164, want, "failed on " + typed);
  }
});

test("a ten-digit Indian number beginning 91 is not mistaken for a country code", () => {
  assert.equal(B.normalisePhone("9176543210", "IN").e164, "+919176543210");
});

test("bad phone numbers say what is wrong", () => {
  assert.equal(B.normalisePhone("", "IN").reason, "empty");
  assert.equal(B.normalisePhone("abc", "IN").reason, "no-digits");
  assert.equal(B.normalisePhone("98765", "IN").reason, "too-short");
  assert.equal(B.normalisePhone("98765432109999", "IN").reason, "too-long");
  assert.equal(B.normalisePhone("1234567890", "IN").reason, "bad-start");
  assert.equal(B.normalisePhone("8171234567", "PH").reason, "bad-start");
  assert.match(B.phoneProblem(B.normalisePhone("98765", "IN"), "IN"), /too short/);
  assert.match(B.phoneProblem(B.normalisePhone("1234567890", "IN"), "IN"), /does not start with 1/);
});

test("the country of the firm decides how the customer's number is read", () => {
  const firmPH = Object.assign({}, FIRM_IN, { country: "PH", whatsapp: "0917 123 4567" });
  // 0917... is valid in PH and 11 digits in IN once the trunk 0 is stripped: 10 digits
  // starting 9, so it passes both; a 10-digit 7-prefixed number only passes in India.
  assert.equal(B.validate(goodRequest({ phone: "7012345678" }), NOW, firmPH).ok, false);
  assert.equal(B.validate(goodRequest({ phone: "7012345678" }), NOW, FIRM_IN).ok, true);
});

/* ---------------- slots in the past ---------------- */

test("a day already gone is refused", () => {
  const r = B.validate(goodRequest({ date: "2026-12-14" }), NOW, FIRM_IN);
  assert.deepEqual(fields(r), ["date"]);
  assert.match(B.errorFor(r, "date"), /already gone past/);
});

test("today's window is judged by when the window ends, not by midnight", () => {
  // Now is 10:00. The morning window runs to noon, so it is still requestable;
  // a window that closed at 08:00 would not be.
  assert.equal(B.validate(goodRequest({ date: "2026-12-15", window: "morning" }), NOW, FIRM_IN).ok, true);
  const late = new Date(2026, 11, 15, 12, 30, 0);
  const r = B.validate(goodRequest({ date: "2026-12-15", window: "morning" }), late, FIRM_IN);
  assert.deepEqual(fields(r), ["date"]);
  assert.equal(B.validate(goodRequest({ date: "2026-12-15", window: "evening" }), late, FIRM_IN).ok, true);
});

test("a date far beyond the horizon is refused", () => {
  assert.equal(B.validate(goodRequest({ date: "2027-03-14" }), NOW, FIRM_IN).ok, true);   // 89 days
  const r = B.validate(goodRequest({ date: "2027-06-01" }), NOW, FIRM_IN);
  assert.deepEqual(fields(r), ["date"]);
  assert.match(B.errorFor(r, "date"), /within the next 90 days/);
});

test("an impossible calendar date is refused rather than rolled forward", () => {
  assert.equal(B.parseDay("2026-02-31"), null);
  assert.equal(B.parseDay("17-12-2026"), null);
  assert.equal(B.parseDay(""), null);
  const r = B.validate(goodRequest({ date: "2026-02-31" }), NOW, FIRM_IN);
  assert.deepEqual(fields(r), ["date"]);
  assert.match(B.errorFor(r, "date"), /not a real date/);
});

test("a visit day is a local calendar day, not a UTC one", () => {
  assert.equal(B.dayKey(new Date(2026, 11, 16, 0, 30)), "2026-12-16");
  assert.equal(B.dayLabel("2026-12-17"), "Thu, 17 Dec 2026");
});

/* ---------------- address: a pin is not an address ---------------- */

test("a map link with no written address is refused, and says why", () => {
  const r = B.validate(goodRequest({ addressLine: "", mapLink: "https://maps.app.goo.gl/abc123" }), NOW, FIRM_IN);
  assert.deepEqual(fields(r), ["addressLine"]);
  assert.match(B.errorFor(r, "addressLine"), /map link on its own is not enough/);
});

test("a map link that is not a link is refused", () => {
  const r = B.validate(goodRequest({ mapLink: "near the big temple" }), NOW, FIRM_IN);
  assert.deepEqual(fields(r), ["mapLink"]);
  assert.match(B.errorFor(r, "mapLink"), /does not look like a link/);
});

test("a blank map link is fine - it is optional", () => {
  assert.equal(B.validate(goodRequest({ mapLink: "" }), NOW, FIRM_IN).ok, true);
});

/* ---------------- the composed message ---------------- */

test("the message never carries blank fields", () => {
  const msg = B.composeMessage(goodRequest({ appliance: "", postcode: "", notes: "", mapLink: "" }), FIRM_IN, NOW);
  assert.ok(!/:\s*$/m.test(msg.body), "a label with no value reached the message:\n" + msg.body);
  assert.ok(!msg.body.includes("Appliance"));
  assert.ok(!msg.body.includes("Map link"));
  assert.ok(msg.body.includes("Address: 12 MG Road, above the bank"));
});

test("the message says the request is not confirmed, at the top and at the end", () => {
  const msg = B.composeMessage(goodRequest(), FIRM_IN, NOW);
  assert.match(msg.body, /^SERVICE REQUEST - not yet confirmed/);
  assert.match(msg.body, /no slot is held until you do\.$/);
  assert.ok(!/\bbooked\b|\bconfirmed for\b|\breserved\b/i.test(msg.body), msg.body);
});

test("the message carries the normalised phone number, not whatever was typed", () => {
  const msg = B.composeMessage(goodRequest({ phone: "098765-43211" }), FIRM_IN, NOW);
  assert.ok(msg.body.includes("Phone: +919876543211"));
});

test("photos are described as something the customer will attach, never as received", () => {
  const wa = B.composeMessage(goodRequest({ photoCount: 2 }), FIRM_IN, NOW);
  assert.ok(wa.body.includes("Photos: 2 - I will attach them in this chat."));
  const em = B.composeMessage(goodRequest({ photoCount: 1, channel: "email" }), FIRM_IN, NOW);
  assert.ok(em.body.includes("Photos: 1 - I will attach it to this email."));
  const none = B.composeMessage(goodRequest({ photoCount: 0 }), FIRM_IN, NOW);
  assert.ok(!none.body.includes("Photos"));
});

/* ---------------- URL encoding ---------------- */

test("special characters survive encoding into the wa.me link intact", () => {
  const nasty = "A&B flat #5/2 + 100% \"urgent\" <fix> ?now; 50% off\nसुबह आइए — ayusin po ang aircon ☀";
  const req = goodRequest({
    name: "Niña & Co.",
    addressLine: nasty,
    problem: "Leaking + sparking; 100% wet #help",
    notes: "a=1&b=2"
  });
  const r = B.prepare(req, NOW, FIRM_IN);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const url = new URL(r.href);
  assert.equal(url.origin + url.pathname, "https://wa.me/919876543210");
  // searchParams decodes exactly what WhatsApp will receive.
  assert.equal(url.searchParams.get("text"), r.message.body);
  assert.ok(url.searchParams.get("text").includes(nasty));
  // A literal + must not arrive as a space.
  assert.ok(url.searchParams.get("text").includes("Leaking + sparking"));
  assert.ok(r.href.includes("%2B"));
});

test("special characters survive encoding into the mailto link intact", () => {
  const req = goodRequest({ channel: "email", problem: "Drain blocked & smelly + urgent", notes: "ask for #2 gate" });
  const r = B.prepare(req, NOW, FIRM_IN);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.ok(r.href.startsWith("mailto:bookings@coolbreeze.example?subject="));
  const url = new URL(r.href);
  assert.equal(url.searchParams.get("body"), r.message.body);
  assert.equal(url.searchParams.get("subject"), r.message.subject);
  assert.ok(url.searchParams.get("body").includes("Drain blocked & smelly + urgent"));
});

/* ---------------- failures are loud ---------------- */

test("choosing a channel the firm has not set up fails loudly", () => {
  const waOnly = Object.assign({}, FIRM_IN, { email: "" });
  const r = B.validate(goodRequest({ channel: "email" }), NOW, waOnly);
  assert.deepEqual(fields(r), ["channel"]);
  assert.match(B.errorFor(r, "channel"), /no working email address/);
  assert.equal(B.mailtoHref(waOnly, { subject: "x", body: "y" }), null);

  const mailOnly = Object.assign({}, FIRM_IN, { whatsapp: "" });
  assert.match(B.errorFor(B.validate(goodRequest({ channel: "whatsapp" }), NOW, mailOnly), "channel"), /no working WhatsApp number/);
  assert.equal(B.waHref(mailOnly, "y"), null);
});

test("an unknown channel is refused", () => {
  assert.deepEqual(fields(B.validate(goodRequest({ channel: "sms" }), NOW, FIRM_IN)), ["channel"]);
});

/* ---------------- the firm's setup, carried in the link ---------------- */

test("firm setup survives a round trip through the link, including non-Latin names", () => {
  const firm = {
    name: "शीतल सेवा · Malamig Aircon",
    country: "PH",
    whatsapp: "0917 123 4567",
    email: "hello@malamig.example",
    services: ["Aircon cleaning", "Aircon repair"],
    hours: "Lunes-Sabado, 8 am - 6 pm",
    note: "Two technicians only"
  };
  const back = B.decodeFirm(B.encodeFirm(firm));
  assert.equal(back.ok, true, back.error);
  assert.equal(back.firm.name, firm.name);
  assert.equal(back.firm.whatsapp, "+639171234567");
  assert.deepEqual(back.firm.services, firm.services);
  assert.equal(back.firm.hours, firm.hours);
});

test("a damaged booking link says so instead of showing an unconfigured page", () => {
  const good = B.encodeFirm(FIRM_IN);
  const truncated = B.decodeFirm(good.slice(0, Math.floor(good.length / 2)));
  assert.equal(truncated.ok, false);
  assert.match(truncated.error, /damaged|incomplete|different version/);
  assert.equal(B.decodeFirm("").ok, false);
  assert.equal(B.decodeFirm("!!!not base64!!!").ok, false);
  assert.match(B.decodeFirm(B.encodeFirm(FIRM_IN).replace(/^./, "x")).error || "x", /damaged|incomplete|different version/);
});

test("a link from another schema version is refused rather than half-read", () => {
  const raw = B.encodeFirm(FIRM_IN);
  const json = JSON.parse(Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  json.v = "booking-request-v0";
  const other = Buffer.from(JSON.stringify(json), "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const back = B.decodeFirm(other);
  assert.equal(back.ok, false);
  assert.match(back.error, /different version/);
});

test("firm setup is validated before a link is made", () => {
  const e = (f) => B.validateFirm(f).errors.map((x) => x.field).sort();
  assert.deepEqual(e({}), ["firmCountry", "firmName", "firmServices", "firmWhatsapp"]);
  assert.deepEqual(e({ name: "A", country: "IN", whatsapp: "12345", services: ["x"] }), ["firmWhatsapp"]);
  assert.deepEqual(e({ name: "A", country: "IN", email: "not-an-email", services: ["x"] }), ["firmEmail"]);
  assert.equal(B.validateFirm({ name: "A", country: "IN", email: "a@b.co", services: ["x"] }).ok, true);
  assert.equal(B.validateFirm({ name: "A", country: "XX", email: "a@b.co", services: ["x"] }).ok, false);
});
