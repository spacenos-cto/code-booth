# One-time setup for the booth's local speech-to-text (Python 3.10+ and ffmpeg on PATH).
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
python -m venv "$here\.venv"
& "$here\.venv\Scripts\python.exe" -m pip install -q -r "$here\requirements.txt"
Write-Host "Local speech-to-text ready. Start the booth with: npm run dev"
