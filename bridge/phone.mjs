// Code Booth phone line: dial the booth from any keypad phone (Twilio Programmable Voice, TwiML webhooks).
// Same keys as the booth page: 8 speak a rule, 1 lock it, 3 Kiro builds, 9 stop/deny, 0 help, 2 repeat, 5 where am I.
//
// Guards (learned from a Twilio judge's $982 traffic-pumping post): inbound only — the booth never
// places calls; only allow-listed callers; every request's Twilio signature is checked; a call is
// capped in minutes and in Kiro tasks; one caller at a time.
import { createHmac, timingSafeEqual } from 'node:crypto';

const SAMPLE_RULE = 'When I press 2 the app repeats the last answer';
/** Words Twilio's speech recogniser should expect in a spoken rule. */
const SPEECH_HINTS = 'when I press, press, key, one, two, three, four, five, six, seven, eight, nine, zero, the app, repeats, the last answer, says, shows, reads, help, when I say';

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

/** Twilio request signature: base64(HMAC-SHA1(authToken, url + sorted key+value pairs)). */
export function twilioSignature(authToken, url, params) {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  return createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest('base64');
}

export function validSignature(authToken, url, params, header) {
  if (!authToken || !header) return false;
  const want = Buffer.from(twilioSignature(authToken, url, params));
  const got = Buffer.from(String(header));
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * @param {object} o
 * @param {object} o.handlers  bridge handlers: begin, lock, task, stop, end
 * @param {(text: string) => any} o.parseRule  dry-run parse → { ok, rule } | { ok:false, reason }
 * @param {(line: string) => void} o.log
 * @param {{ authToken?: string, publicUrl: string, callers: string[], maxMinutes: number, maxTasks: number, voice: string, promptBase?: string, prompts?: Set<string>, slug?: (line: string) => string }} o.cfg
 */
export function createPhone({ handlers, parseRule, log, cfg }) {
  /** One live call at a time. */
  let call = null;

  const say = (line) => {
    const slug = cfg.slug?.(line);
    if (cfg.promptBase && slug && cfg.prompts?.has(slug)) return `<Play>${esc(`${cfg.promptBase}/${slug}.mp3`)}</Play>`;
    return `<Say voice="${esc(cfg.voice)}" language="en-IN">${esc(line)}</Say>`;
  };
  const sayAll = (lines) => {
    if (call) call.last = lines;
    return lines.map(say).join('');
  };
  const twiml = (body) => `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;
  const keys = (lines, prompt = 'Press a key. 0 for help.') =>
    `${sayAll(lines)}<Gather input="dtmf" numDigits="1" timeout="12" action="/twilio/key" method="POST">${say(prompt)}</Gather><Redirect method="POST">/twilio/key?Digits=timeout</Redirect>`;
  const goodbye = (line) => `${say(line)}<Hangup/>`;

  const overTime = () => call && Date.now() - call.started > cfg.maxMinutes * 60_000;

  /** Called by the bridge when Kiro asks permission during a phone task. */
  function ask(question) {
    return new Promise((resolve) => {
      if (!call) return resolve(false);
      call.asks.push({ question, resolve });
    });
  }

  async function finishTask(callRef) {
    try {
      const r = await handlers.task({ feedback: callRef.feedback });
      callRef.credits += r.credits ?? 0;
      const rep = r.report;
      const failed = rep.rules.find((x) => !x.passed);
      const lines = [];
      if (rep.tamper) lines.push(rep.tamper);
      if (failed) {
        lines.push('Rule failed.', failed.reason, "Kiro's own done counts for nothing.", 'Press 3 to send it back.');
        callRef.feedback = `Locked rule ${failed.ruleId} failed: ${failed.reason}`;
      } else if (!rep.screenFree.passed) {
        const g = rep.screenFree.ghosts;
        lines.push('Rule passed.', `${g.length} ghost${g.length === 1 ? '' : 's'}: ${g[0]?.what ?? 'a hidden control'}.`, 'Press 3 to send it back.');
        callRef.feedback = `Screen-free check failed: ${g.map((x) => x.what).join('; ')}`;
      } else {
        lines.push('Rule passed.', 'Works without a screen.', 'Hang up to save.');
        callRef.feedback = null;
      }
      callRef.result = lines;
    } catch (e) {
      log(`[phone] task failed: ${e.message}`);
      callRef.result = ['Kiro stopped.', 'Nothing was changed.'];
    }
  }

  const routes = {
    async voice(p) {
      // Inbound: the caller is From. A booth-keeper call-back (placed from this machine only,
      // never from a public button) is outbound: the student is To.
      const student = String(p.Direction ?? '').startsWith('outbound') ? p.To : p.From;
      if (!cfg.callers.includes(student)) {
        log(`[phone] rejected caller ${String(student).slice(0, 4)}…`);
        return twiml('<Reject reason="rejected"/>');
      }
      if (call && call.sid !== p.CallSid) return twiml(goodbye('The booth is busy. Please call again soon.'));
      call = { sid: p.CallSid, started: Date.now(), pending: null, tasks: 0, task: null, result: null, feedback: null, asks: [], last: [], credits: 0 };
      try {
        await handlers.begin();
      } catch (e) {
        log(`[phone] begin failed: ${e.message}`);
        call = null;
        return twiml(goodbye('The Kiro line is down. Ask the booth keeper.'));
      }
      log('[phone] call started');
      return twiml(keys(['Code Booth.', 'Project Answer Box.', 'Press 8 and say what done means.']));
    },

    async key(p) {
      if (!call || call.sid !== p.CallSid) return twiml(goodbye('Call ended.'));
      if (overTime()) return twiml(goodbye('Time is up for this call. Your work is saved. Goodbye.'));
      const d = p.Digits;
      if (d === 'timeout') return twiml(keys([], 'Still there? Press a key. 0 for help.'));
      if (call.task) return twiml(`<Redirect method="POST">/twilio/wait</Redirect>`);
      switch (d) {
        case '8':
          call.pending = null;
          // A rule names a key and what the app does then. Say an example first, so nobody has to guess.
          return twiml(
            `<Gather input="speech" language="en-IN" speechModel="phone_call" enhanced="true" speechTimeout="2" timeout="10" hints="${esc(SPEECH_HINTS)}" action="/twilio/rule" method="POST">${say('Say which key, and what the app should do.')}${say('For example: when I press 2, the app repeats the last answer.')}${say('Speak your rule after the tone.')}<Play digits="w9"/></Gather><Redirect method="POST">/twilio/rule</Redirect>`,
          );
        case '7':
          // No speech? The sample rule, so a demo never stalls.
          return twiml(`<Redirect method="POST">/twilio/rule?sample=1</Redirect>`);
        case '1':
        case '#':
          if (!call.pending) return twiml(keys(['Nothing to approve.']));
          try {
            await handlers.lock({ text: call.pending.raw });
          } catch (e) {
            log(`[phone] lock failed: ${e.message}`);
            return twiml(keys(['Could not lock the rule.', 'Press 8 to try again.']));
          }
          call.pending = null;
          call.locked = (call.locked ?? 0) + 1;
          return twiml(keys([`Rule locked as test ${call.locked}.`, 'Kiro cannot edit it.', 'Press 3 and Kiro starts work.']));
        case '3':
          if (!call.locked) return twiml(keys(['No rule yet.', 'Press 8 and say what done means.']));
          if (call.tasks >= cfg.maxTasks) return twiml(keys([`That is ${cfg.maxTasks} Kiro tasks for this call.`, 'Hang up to save.']));
          call.tasks++;
          call.result = null;
          call.task = finishTask(call).finally(() => {
            if (call) call.task = null;
          });
          return twiml(`${say(call.tasks === 1 ? 'Kiro is working.' : 'Sent back to Kiro.')}<Redirect method="POST">/twilio/wait</Redirect>`);
        case '9':
          if (call.pending) {
            call.pending = null;
            return twiml(keys(['Rule cancelled.']));
          }
          return twiml(keys(['Stopped.']));
        case '2':
          return twiml(keys(call.last.length ? call.last : ['Nothing to repeat yet.']));
        case '5':
          return twiml(keys([`${call.locked ?? 0} rule${call.locked === 1 ? '' : 's'} locked.`, `${call.tasks} Kiro task${call.tasks === 1 ? '' : 's'}.`, `${call.credits.toFixed(2)} Kiro credits used.`]));
        case '0':
          return twiml(keys(['8 speak a rule.', '7 sample rule.', '1 lock it.', '3 Kiro builds.', '9 stop.', '2 repeat.', '5 where am I.', 'Hang up to save.']));
        default:
          return twiml(keys(['That key does nothing yet.']));
      }
    },

    async rule(p) {
      if (!call || call.sid !== p.CallSid) return twiml(goodbye('Call ended.'));
      const heard = p.sample ? SAMPLE_RULE : String(p.SpeechResult ?? '').trim();
      log(`[phone] heard rule: "${heard.slice(0, 80)}"${p.Confidence ? ` (confidence ${Number(p.Confidence).toFixed(2)})` : ''}`);
      if (!heard) return twiml(keys(['I did not hear a rule.', 'Press 8 to try again.', 'Or press 7 for the sample rule.']));
      const parsed = parseRule(heard);
      if (!parsed.ok) {
        return twiml(
          keys([`I heard: ${heard.split(/\s+/).slice(0, 8).join(' ')}.`, 'A rule needs a key and what happens.', 'For example: when I press 2, the app repeats the last answer.', 'Press 8 to try again, or 7 for that example.']),
        );
      }
      call.pending = parsed.rule;
      const r = parsed.rule;
      const when = r.trigger.kind === 'key' ? `When you press ${r.trigger.key}` : `When you say ${r.trigger.text}`;
      const then = r.expected.kind === 'spoken' ? `it ${r.expected.text}` : `it shows ${r.expected.selector}`;
      return twiml(keys([`You said: ${when}, ${then}.`], 'Press 1 to lock it. 8 to change. 9 to cancel.'));
    },

    async wait(p) {
      if (!call || call.sid !== p.CallSid) return twiml(goodbye('Call ended.'));
      const q = call.asks[0];
      if (q) {
        return twiml(`<Gather input="dtmf" numDigits="1" timeout="15" action="/twilio/answer" method="POST">${say(q.question)}${say('Press 1 to allow. 9 to deny.')}</Gather><Redirect method="POST">/twilio/answer?Digits=9</Redirect>`);
      }
      if (call.task) return twiml(`${say('Kiro is still working.')}<Pause length="6"/><Redirect method="POST">/twilio/wait</Redirect>`);
      const lines = call.result ?? ['Done.'];
      call.result = null;
      return twiml(keys(lines));
    },

    async answer(p) {
      if (!call || call.sid !== p.CallSid) return twiml(goodbye('Call ended.'));
      const q = call.asks.shift();
      const allow = p.Digits === '1';
      q?.resolve(allow); // no answer or any other key = deny; the booth never approves for the student
      return twiml(`${say(allow ? 'Allowed.' : 'Denied.')}<Redirect method="POST">/twilio/wait</Redirect>`);
    },

    async status(p) {
      if (call && call.sid === p.CallSid && ['completed', 'busy', 'failed', 'no-answer', 'canceled'].includes(p.CallStatus)) {
        call.asks.forEach((a) => a.resolve(false));
        const pending = call.task;
        call = null;
        try {
          if (pending) {
            await handlers.stop();
            await pending.catch(() => undefined);
          }
          const r = await handlers.end();
          log(`[phone] hung up: ${r.line}`);
        } catch (e) {
          log(`[phone] end failed: ${e.message}`);
        }
      }
      return twiml('');
    },
  };

  return {
    active: () => call !== null,
    ask,
    /** Handle POST /twilio/<route>. Returns { status, body } (TwiML). */
    async handle(route, body, query, signature, fullPath) {
      // Twilio signs the full URL (with its query) plus the POST body fields.
      if (!validSignature(cfg.authToken, cfg.publicUrl + fullPath, body, signature)) {
        log('[phone] bad Twilio signature, refused');
        return { status: 403, body: 'forbidden' };
      }
      const r = routes[route];
      if (!r) return { status: 404, body: 'not found' };
      return { status: 200, body: await r({ ...query, ...body }) };
    },
  };
}
