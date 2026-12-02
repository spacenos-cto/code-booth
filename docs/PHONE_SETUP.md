# Phone line: call the booth from any keypad phone

Same keys as the booth page:
- **8** speak a rule, **1** lock it, **3** Kiro builds
- **9** stop or deny, **2** repeat, **5** where am I (shows Kiro credits), **0** help
- Hang up = save the work and wipe the booth

The booth answers with Twilio `<Say>` (voice `Polly.Aditi`, en-IN), or with the recorded booth lines if `BOOTH_PROMPT_BASE` points at them.

## Guards (on by default)

These follow Twilio's own advice on securing voice-agent demos after a $982 traffic-pumping attack:

1. **Inbound only.** The booth never places a call, so there is no "call me" button to abuse.
2. **Allow-listed callers only** (`BOOTH_CALLERS`). Anyone else is rejected before a single line is spoken.
3. **Every request must carry a valid `X-Twilio-Signature`** (HMAC-SHA1 with your auth token). Forged requests get 403.
4. **Per-call caps:** `BOOTH_MAX_MINUTES` (default 10) and `BOOTH_MAX_TASKS` (default 3 Kiro tasks).
5. **One caller at a time.**
6. **Kiro must ask** before running any command, on the phone keypad: 1 allow, 9 deny. No answer means deny.

## Setup

1. Create a Twilio account (trial is fine for a test call; trial calls start with a Twilio message and only reach verified numbers) and get a phone number.
2. Start a tunnel to the bridge:
   ```powershell
   cloudflared tunnel --url http://127.0.0.1:8787
   ```
   Copy the `https://….trycloudflare.com` address it prints.
3. In the Twilio console, under **Phone Numbers → your number → Voice**:
   - **A call comes in:** Webhook, `https://….trycloudflare.com/twilio/voice`, HTTP POST
   - **Call status changes:** `https://….trycloudflare.com/twilio/status`, HTTP POST
4. Start the bridge with the phone line on (PowerShell):
   ```powershell
   $env:TWILIO_AUTH_TOKEN = "<from the Twilio console>"
   $env:BOOTH_PUBLIC_URL = "https://….trycloudflare.com"
   $env:BOOTH_CALLERS = "+91XXXXXXXXXX"
   node bridge/server.mjs --phone --workspace ../booth-workspace
   ```
5. Call the number from an allowed phone.

**Tested** with signed fake Twilio requests and real Kiro (2 Dec):
- a forged request got 403, and a stranger's number was rejected
- the allowed caller locked a rule; Kiro built; the call answered "Rule passed. Works without a screen."
- that call used 2.30 Kiro credits
