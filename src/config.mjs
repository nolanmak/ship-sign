// Your settings, from config.json. Nothing in it is secret; it stays out of git
// because it names your company, people and AWS account.
import { readFileSync } from 'node:fs';
import { root } from './assets.mjs';

const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const text = (v) => typeof v === 'string' && v.trim() === v && v.length > 0 && !/\p{Cc}/u.test(v);
const zone = (v) => { try { return text(v) && !!new Intl.DateTimeFormat('en-US', { timeZone: v }); } catch { return false; } };

const RULES = {
  company: [text, 'your company name, as it appears in your documents'],
  host: [(v) => text(v) && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v), 'the address for signing pages, such as sign.example.com'],
  mailDomain: [(v) => text(v) && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v), 'the domain you send email from, such as example.com'],
  from: [(v, c) => EMAIL.test(v) && v.endsWith(`@${c.mailDomain}`), 'the sending address, on mailDomain'],
  owners: [(v) => Array.isArray(v) && v.length > 0 && v.every((e) => EMAIL.test(e)), 'a list of the emails on your side that get signed copies'],
  timezone: [zone, 'a time zone such as America/New_York'],
  awsAccountId: [(v) => typeof v === 'string' && /^\d{12}$/.test(v), 'your 12-digit AWS account number, in quotes'],
  region: [(v) => text(v) && /^[a-z]{2}(-[a-z]+)+-\d$/.test(v), 'an AWS region such as us-east-1'],
  name: [(v) => text(v) && /^[a-z][a-z0-9-]{2,31}$/.test(v), 'a short lower-case name for the AWS resources, such as shipusign'],
  bucket: [(v) => text(v) && /^[a-z0-9][a-z0-9-]{2,53}[a-z0-9]$/.test(v), 'an S3 bucket name nobody else uses'],
};

export function parseConfig(raw) {
  const bad = Object.entries(RULES).filter(([k, [ok]]) => !ok(raw[k], raw)).map(([k, [, want]]) => `  ${k}: ${want}`);
  if (bad.length) throw new Error(`config.json needs fixing:\n${bad.join('\n')}`);
  return {
    ...raw, url: `https://${raw.host}`, table: raw.name, secretName: `/${raw.name}/secret`,
    filesOrigin: `https://${raw.bucket}.s3.${raw.region}.amazonaws.com`,
  };
}

export function loadConfig(path = process.env.SHIPUSIGN_CONFIG ?? `${root.replace(/\/$/, '')}/config.json`) {
  let raw;
  try { raw = readFileSync(path, 'utf8'); }
  catch { throw new Error(`No settings at ${path}. Copy config.example.json to config.json and fill it in.`); }
  try { raw = JSON.parse(raw); } catch (e) { throw new Error(`config.json is not valid JSON: ${e.message}`); }
  return parseConfig(raw);
}
