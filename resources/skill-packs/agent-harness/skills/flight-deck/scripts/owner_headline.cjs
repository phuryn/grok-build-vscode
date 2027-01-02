#!/usr/bin/env node
// Prints what the owner's page shows for a status: the headline, its ETA line and each phase, then what the page ignores.
// It runs the page's own code out of assets/owner-page.html, so the two can't drift.
// Usage: node owner_headline.cjs <status.json> [owner-page.html]     ("-" reads the JSON from stdin)
//   <status.json> holds the status/current document. TZ sets the owner's time zone (TZ=Europe/Warsaw).
// Exit: 0 clean, 1 with warnings, 2 when it couldn't run.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const FIELDS = ["milestones", "phase", "percent", "done", "now", "next", "board", "see", "updated"];
const MILESTONE = ["name", "state", "duration", "eta", "go", "release", "at"];

function pageLogic(file) {
  const html = fs.readFileSync(file, "utf8");
  const from = html.indexOf("// status-logic:"), to = html.indexOf("// status-logic end");
  if (from < 0 || to < from) throw new Error(`${file} has is older than this script; republish the page from the current owner-page.html`);
  return vm.runInNewContext(`${html.slice(from, to)}\n({ position, eta, doneText, milestonesOf, instant, stamp })`, { Date, Math, JSON, Array, String, Number });
}

function report(status, page) {
  const { position, eta, doneText, milestonesOf, instant, stamp } = page;
  const lines = [], warnings = [];
  const all = milestonesOf(status);
  const ignored = (object, known, where) => Object.keys(object).filter((k) => !known.includes(k)).forEach((k) => warnings.push(`${where}"${k}" is not shown`));
  ignored(status, FIELDS, "field ");
  if (all.length && "phase" in status) warnings.push('field "phase" is not shown while there are milestones');
  if (!instant(status.updated)) warnings.push('"updated" is missing or is not a time with an offset');
  const show = (value, prefix) => { const e = eta(value); return !e ? "No ETA yet" : e.late ? "Late, was " + e.text : prefix + e.text; };
  const { title, until, prefix, waits } = position(status);
  lines.push("HEADLINE  " + (title || "(none)"));
  const under = [until && show(until.eta, prefix), Number.isFinite(status.percent) && Math.round(status.percent) + "% done"].filter(Boolean);
  if (under.length) lines.push("          " + under.join(" · "));
  if (waits) lines.push("          " + waits);
  for (const m of all) {
    const name = String(m.name ?? ""), where = `"${name}": `;
    const done = m.state === "done" && doneText(all, m);
    const said = !done ? show(m.eta, "ETA ") : done.text + (instant(done.live) ? stamp(instant(done.live)) : "") + (done.sub ? ", " + done.sub.toLowerCase() : "");
    lines.push(`  ${m.state === "done" ? "✓" : m.state === "now" ? "●" : "○"} ${m.release ? "[Release] " : ""}${name}  |  ${said}`);
    ignored(m, MILESTONE, where);
    if (!["done", "now", "next"].includes(m.state)) warnings.push(`${where}state "${m.state}" is not one the page knows (done, now, next)`);
    if (!done && !eta(m.eta)) warnings.push(where + "no ETA");
    if (!done && eta(m.eta)?.late) warnings.push(where + "its ETA has passed");
    if (done && m.go && m.release === undefined && all.some((x) => x.release)) warnings.push(where + 'finished on a go but has no "release": say "release": true with its "at" if it was one, or the phases before it look unreleased; false if it wasn\'t');
    if (done && !m.release && m.at !== undefined && !instant(m.at)) warnings.push(where + '"at" is not a time with an offset');
    if (done && m.release && !instant(m.at)) warnings.push(where + '"at", when it went live, is missing or is not a time with an offset');
  }
  for (const x of (Array.isArray(status.see) ? status.see : []).filter((x) => x && !/^https?:\/\//.test(x.link || "")))
    if (!eta(x.eta) || eta(x.eta).late) warnings.push(`see "${x.title}": ${x.link ? "its link doesn't open" : "no link"}, and ${eta(x.eta) ? "its ETA has passed" : "no ETA"}`);
  return { lines, warnings };
}

module.exports = { pageLogic, report };
if (require.main === module) {
  const [input, page = path.join(__dirname, "../assets/owner-page.html")] = process.argv.slice(2);
  try {
    if (!input) throw new Error("usage: node owner_headline.cjs <status.json> [owner-page.html]");
    const status = JSON.parse(fs.readFileSync(input === "-" ? 0 : input, "utf8").replace(/^\uFEFF/, ""));
    if (!status || typeof status !== "object" || Array.isArray(status)) throw new Error("the status is not a JSON object");
    const { lines, warnings } = report(status, pageLogic(page));
    console.log([...lines, ...warnings.map((w) => "WARNING   " + w)].join("\n"));
    process.exitCode = warnings.length ? 1 : 0;
  } catch (error) {
    console.error("owner_headline: " + error.message);
    process.exitCode = 2;
  }
}
