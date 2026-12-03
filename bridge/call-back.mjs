#!/usr/bin/env node
// Booth keeper only: ring an allow-listed student's phone once, so they need no ISD calling.
// Runs on the booth machine; there is deliberately no web button for this (toll-fraud guard).
//   node bridge/call-back.mjs +91XXXXXXXXXX
const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_NUMBER: from, BOOTH_PUBLIC_URL: base, BOOTH_CALLERS = '' } = process.env;
const to = process.argv[2];
if (!sid || !token || !from || !base) throw new Error('Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_NUMBER, BOOTH_PUBLIC_URL');
if (!BOOTH_CALLERS.split(',').map((s) => s.trim()).includes(to)) throw new Error('Number is not in BOOTH_CALLERS');
const body = new URLSearchParams({ To: to, From: from, Url: `${base}/twilio/voice`, Method: 'POST', StatusCallback: `${base}/twilio/status`, StatusCallbackMethod: 'POST', TimeLimit: '480' });
const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
  method: 'POST',
  headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
  body,
});
const j = await r.json();
console.log(r.ok ? `Ringing ${to.slice(0, 5)}… call ${j.sid} (${j.status})` : `Failed: ${j.message}`);
