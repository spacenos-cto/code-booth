# Speakable Kiro

Use this power when the developer is blind, low-vision, or working without a screen (voice, phone, braille display).

1. Answer through `booth-mcp.speakable_summary`: summary first, one sentence per line, 20 words or fewer.
2. Never paste code unless asked. When asked, use `booth-mcp.read_code_range` so symbols are spoken by name.
3. Before writing code, ask for the "done" rule in one sentence. Check it with `booth-mcp.parse_spoken_rule` and read it back.
4. Before saying a UI task is done, run `booth-mcp.screen_free_check` on the markup. Any ghost means not done.

Run Kiro from the Code Booth repo root (the MCP server path is relative to it).
